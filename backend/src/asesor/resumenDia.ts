import { PoolClient } from "pg";
import { cuentasAbiertasAtrasadas } from "../ventas/cuentas";
import { requerirAnthropic } from "../anthropic";
import { config } from "../config";
import { registrarUsoApi, verificarAntesDeGenerar } from "../tarifas";
import { fechaEnZona, fechaHoyEnZona } from "../fecha";
import { Periodo, cargosFugados, porCobrar } from "../metricas/diccionario";
import { alertasDeInventario } from "../inventario/consultas";
import { controlesNoAgendados } from "../metricas/diagnosticoLinea";
import { tendenciaPorLinea } from "../estacionalidad/diagnosticos";
import { iniciativas } from "./iniciativas";
import { PANTALLA } from "../pantallas";

// ---------------------------------------------------------------------
// EL RESUMEN DE LA MAÑANA — prompt 16b, §5.
//
// ---------------------------------------------------------------------
// LAS ALERTAS LAS DETECTA EL CÓDIGO; EL MODELO PRIORIZA Y REDACTA
// ---------------------------------------------------------------------
//
// Es textual en el prompt y es la decisión que hace que esto se pueda
// confiar: si el modelo decidiera qué es urgente, un día no vería el
// stock crítico porque la ventana de contexto se llenó con la agenda.
// Las ocho reglas están en código, cada una con su umbral, y lo que el
// modelo hace es ordenarlas y escribir tres frases.
//
// SE GENERA UNA VEZ POR DÍA Y POR CLÍNICA, no una por persona que abre
// la app: es el mismo resumen para toda la dirección. `bloques` guarda
// los datos con los que se redactó, así que abrir el de ayer no vuelve a
// llamar al modelo ni cambia los números debajo.
//
// SI NO HAY NADA QUE DECIR, SE DICE EN UNA LÍNEA y no se llama al
// modelo. Un resumen diario que todas las mañanas tiene ocho bloques
// aunque no pase nada es un resumen que nadie lee a la tercera semana.
// ---------------------------------------------------------------------

export interface BloqueDelDia {
  clave: string;
  titulo: string;
  /** El número que importa, ya formateado. */
  valor: string;
  /** Qué tan urgente es: decide el orden y el color. */
  urgencia: "alta" | "media" | "baja";
  detalle: string;
  /** A dónde ir. */
  pantalla: string | null;
  /** La pregunta del asesor que lo explica, si hay una. */
  pregunta: string | null;
  /** Las filas, para poder abrirlo. */
  filas?: Array<Record<string, unknown>>;
}

export interface ResumenDelDia {
  fecha: string;
  bloques: BloqueDelDia[];
  texto: string | null;
  modelo: string | null;
  generadoEn: string;
}

const colones = (n: number) => `₡${Math.round(n).toLocaleString("es-CR")}`;

/**
 * Las ocho reglas del §5, en código.
 *
 * Cada una decide sola si tiene algo que decir: si no, no devuelve
 * bloque. Eso es lo que hace que el resumen de un día tranquilo sea
 * corto.
 */
export async function bloquesDelDia(
  db: PoolClient,
  tenantId: string,
  zonaHoraria?: string | null
): Promise<BloqueDelDia[]> {
  const hoy = fechaHoyEnZona(zonaHoraria);
  const bloques: BloqueDelDia[] = [];

  // 1. LA AGENDA DEL DÍA.
  const agenda = await db.query<{ total: number; sin_confirmar: number; primera: string | null }>(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE estado = 'programada')::int AS sin_confirmar,
            min(hora_inicio)::text AS primera
       FROM citas
      WHERE tenant_id = $1 AND fecha = $2::date
        AND estado NOT IN ('cancelada', 'no_show')`,
    [tenantId, hoy]
  );
  if (agenda.rows[0].total > 0) {
    bloques.push({
      clave: "agenda",
      titulo: "Agenda de hoy",
      valor: `${agenda.rows[0].total} cita(s)`,
      urgencia: "media",
      detalle:
        `La primera a las ${agenda.rows[0].primera?.slice(0, 5) ?? "—"}.` +
        (agenda.rows[0].sin_confirmar > 0
          ? ` ${agenda.rows[0].sin_confirmar} sin confirmar.`
          : " Todas confirmadas."),
      pantalla: PANTALLA.agenda,
      pregunta: null,
    });
  }

  // 2. CARGOS FUGADOS: plata que se hizo y no se cobró.
  const mes: Periodo = { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy };
  const fugados = await cargosFugados(db, tenantId, mes);
  if (fugados.total > 0) {
    bloques.push({
      clave: "cargos_fugados",
      titulo: "Cargos sin cobrar del mes",
      valor: colones(fugados.total),
      urgencia: fugados.total > 50000 ? "alta" : "media",
      detalle: "Son servicios o productos entregados que no entraron en ninguna cuenta cobrada.",
      pantalla: PANTALLA.cargosFugados,
      pregunta: null,
    });
  }

  // 3. CUENTAS VENCIDAS.
  const cobrar = await porCobrar(db, tenantId);
  if (cobrar.total > 0) {
    bloques.push({
      clave: "por_cobrar",
      titulo: "Por cobrar",
      valor: colones(cobrar.total),
      urgencia: "media",
      detalle: `Repartidos en ${cobrar.documentos} cliente(s).`,
      pantalla: PANTALLA.finanzasPorCobrar,
      pregunta: null,
    });
  }

  // 4. STOCK CRÍTICO Y VENCIMIENTOS.
  const inv = await alertasDeInventario(db);
  if (inv.bajoMinimo.length > 0 || inv.enPuntoReorden.length > 0) {
    bloques.push({
      clave: "stock",
      titulo: "Stock que hay que pedir",
      valor: `${inv.bajoMinimo.length} bajo el mínimo`,
      urgencia: inv.bajoMinimo.length > 0 ? "alta" : "media",
      detalle:
        `${inv.bajoMinimo.length} producto(s) debajo del mínimo y ${inv.enPuntoReorden.length} en ` +
        `punto de reorden. «Bajo el mínimo» es que ya es tarde; «reorden» es que hay que pedir.`,
      pantalla: PANTALLA.inventario,
      pregunta: "que_pedir",
      filas: inv.bajoMinimo.slice(0, 10) as unknown as Array<Record<string, unknown>>,
    });
  }
  if (inv.porVencer30.length > 0 || inv.lotesVencidosConExistencia.length > 0) {
    bloques.push({
      clave: "vencimientos",
      titulo: "Vencimientos",
      valor: `${inv.porVencer30.length} en 30 días`,
      urgencia: inv.lotesVencidosConExistencia.length > 0 ? "alta" : "media",
      detalle:
        inv.lotesVencidosConExistencia.length > 0
          ? `Y hay ${inv.lotesVencidosConExistencia.length} lote(s) YA VENCIDOS con existencia: eso no se puede vender ni aplicar.`
          : "Todavía hay tiempo de rotarlos.",
      pantalla: PANTALLA.inventario,
      pregunta: "que_se_vence",
    });
  }

  // 5. LABORATORIOS SIN VER.
  // La tabla es `exp_estudios_lab`: lo busqué en el esquema. El nombre
  // que había escrito primero —`exp_laboratorios`— no existe, y con el
  // `.catch(() => 0)` que tenía al lado el bloque habría desaparecido
  // del resumen para siempre sin que nadie se enterara.
  const labs = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM exp_estudios_lab
      WHERE tenant_id = $1 AND fecha_resultado IS NOT NULL AND visto_en IS NULL`,
    [tenantId]
  );
  if (labs.rows[0].n > 0) {
    bloques.push({
      clave: "laboratorios",
      titulo: "Laboratorios con resultado sin ver",
      valor: `${labs.rows[0].n}`,
      urgencia: "alta",
      detalle: "Un resultado que nadie miró es un resultado que no sirvió de nada.",
      pantalla: PANTALLA.pacientes,
      pregunta: null,
    });
  }

  // 5 bis. CUENTAS ABIERTAS ATRASADAS (§4 del paquete de la noche del
  // 2026-11-30). El servicio ya se entregó y nadie lo cobró: de todo lo
  // que este resumen enumera, es lo único donde la clínica ya puso la
  // plata. El umbral lo decide la clínica en Políticas y sale de la
  // misma función que la lista de la caja y la bandeja del día.
  const atrasadas = await cuentasAbiertasAtrasadas(db, tenantId);
  if (atrasadas.cuentas.length > 0) {
    const plata = atrasadas.cuentas.reduce((t, c) => t + c.total, 0);
    bloques.push({
      clave: "cuentas_atrasadas",
      titulo: `Cuentas abiertas hace más de ${atrasadas.dias} día(s)`,
      valor: `${atrasadas.cuentas.length}`,
      urgencia: "alta",
      detalle:
        `Suman ${colones(plata)} entregados y sin cobrar. La más vieja lleva ` +
        `${atrasadas.cuentas[0].dias} día(s) abierta.`,
      pantalla: PANTALLA.caja,
      pregunta: null,
      filas: atrasadas.cuentas.slice(0, 10) as unknown as Array<Record<string, unknown>>,
    });
  }

  // 6. CONTROLES RECOMENDADOS SIN AGENDAR.
  const controles = await controlesNoAgendados(db, tenantId);
  if (controles.length > 0) {
    bloques.push({
      clave: "controles",
      titulo: "Controles recomendados sin cita",
      valor: `${controles.length}`,
      urgencia: "media",
      detalle: "El médico los indicó al cerrar la atención y nadie los agendó.",
      pantalla: PANTALLA.agenda,
      pregunta: null,
      filas: controles.slice(0, 10) as unknown as Array<Record<string, unknown>>,
    });
  }

  // 7. VARIACIONES RELEVANTES DE UNA LÍNEA, contra su propia historia.
  const tendencias = await tendenciaPorLinea(db, tenantId);
  const cayendo = tendencias.filter(
    (t) => t.significativa && (t.pendienteRelativa ?? 0) < -0.1
  );
  if (cayendo.length > 0) {
    bloques.push({
      clave: "lineas_en_baja",
      titulo: "Líneas en baja sostenida",
      valor: cayendo.map((t) => t.linea).join(", "),
      urgencia: "media",
      detalle:
        `Baja sostenida sobre la serie desestacionalizada, no un mes flojo: ` +
        cayendo.map((t) => t.lectura).join(" "),
      pantalla: PANTALLA.ventasTendencia,
      pregunta: "por_que_bajaron_ventas",
    });
  }

  // 8. EL ESTADO DE LAS INICIATIVAS.
  const abiertas = await iniciativas(db, tenantId, { estado: "en_curso" });
  const vencidas = abiertas.filter((i) => i.venceEn <= hoy);
  // «MEDIDA HOY» EN EL DÍA DE LA CLÍNICA, no en el del servidor (defecto
  // real encontrado el 2026-11-30 a las 19:50 de Costa Rica).
  //
  // `medidoEn` viene como el texto del `timestamptz`, que Postgres
  // escribe en UTC, y `hoy` sale de `fechaHoyEnZona`. A las 19:50 de
  // Costa Rica son las 01:50 UTC del día siguiente, así que
  // `slice(0, 10)` daba «2026-12-01» contra un «2026-11-30»: entre las
  // 18:00 y la medianoche, una iniciativa medida hoy NO entraba en el
  // resumen. Lo encontró el verificador del 16b, que a esa hora empezó
  // a fallar sin que nadie hubiera tocado su código.
  const medidasHoy = (await iniciativas(db, tenantId, { estado: "medida" })).filter(
    (i) => i.medidoEn !== null && fechaEnZona(new Date(i.medidoEn), zonaHoraria) === hoy
  );
  if (abiertas.length > 0 || medidasHoy.length > 0) {
    bloques.push({
      clave: "iniciativas",
      titulo: "Iniciativas",
      valor: `${abiertas.length} en curso`,
      urgencia: vencidas.length > 0 ? "media" : "baja",
      detalle:
        (vencidas.length > 0 ? `${vencidas.length} llegaron a su horizonte y se van a medir hoy. ` : "") +
        (medidasHoy.length > 0
          ? medidasHoy.map((i) => `${i.titulo}: ${i.resultado}`).join(" ")
          : ""),
      pantalla: PANTALLA.iniciativas,
      pregunta: null,
    });
  }

  // El orden es por urgencia y, dentro de la misma, el del código: la
  // plata que se escapa antes que la agenda.
  const peso = { alta: 0, media: 1, baja: 2 };
  return bloques.sort((a, b) => peso[a.urgencia] - peso[b.urgencia]);
}

const INSTRUCCION = `Sos el asesor de gestión de una clínica veterinaria y estás escribiendo el resumen de la mañana para la dirección.

Te paso los bloques que las reglas del sistema detectaron, cada uno con su número ya calculado.

REGLAS:

1. NO INVENTES NINGÚN NÚMERO ni ningún bloque. Si no está en lo que te paso, no existe.
2. Tres frases como máximo. La primera es lo más urgente.
3. No repitas todos los números: los bloques se muestran abajo con su cifra. Decí QUÉ MIRAR PRIMERO y por qué.
4. No saludes, no te despidas, no digas "espero que tengas un buen día".
5. Si lo único que hay es la agenda del día, decilo en una frase: es una buena mañana.
6. ESPAÑOL DE COSTA RICA Y TRATO DE USTED, SIEMPRE. Nunca «podés», «revisá»,
   «fijate»: siempre «puede», «revise», «fíjese». Es lo primero que ve la
   clínica cada mañana y todo el producto la trata de usted.`;

/**
 * Genera (o devuelve) el resumen del día.
 *
 * Si ya existe el de hoy, se devuelve tal cual: una segunda llamada al
 * modelo para el mismo día y la misma clínica sería cobrarle dos veces
 * el mismo texto.
 */
export async function resumenDelDia(
  db: PoolClient,
  tenantId: string,
  opciones: { zonaHoraria?: string | null; regenerar?: boolean; personaId?: string | null } = {}
): Promise<ResumenDelDia> {
  const hoy = fechaHoyEnZona(opciones.zonaHoraria);
  if (!opciones.regenerar) {
    const existente = await db.query<{
      bloques: BloqueDelDia[];
      texto: string | null;
      modelo: string | null;
      generado_en: string;
    }>(
      `SELECT bloques, texto, modelo, generado_en::text FROM agente_resumen_dia
        WHERE tenant_id = $1 AND fecha = $2::date`,
      [tenantId, hoy]
    );
    if (existente.rowCount) {
      const f = existente.rows[0];
      return {
        fecha: hoy,
        bloques: Array.isArray(f.bloques) ? f.bloques : [],
        texto: f.texto,
        modelo: f.modelo,
        generadoEn: f.generado_en,
      };
    }
  }

  const bloques = await bloquesDelDia(db, tenantId, opciones.zonaHoraria);

  let texto: string | null = null;
  let modelo: string | null = null;

  // SIN NADA QUE DECIR, NO SE LLAMA AL MODELO.
  const soloAgenda = bloques.every((b) => b.clave === "agenda" || b.urgencia === "baja");
  if (bloques.length === 0) {
    texto = "Nada que reportar: ni cargos sin cobrar, ni stock crítico, ni vencimientos.";
  } else if (soloAgenda) {
    texto = `Mañana tranquila: ${bloques.map((b) => `${b.titulo.toLowerCase()} (${b.valor})`).join(", ")}.`;
  } else {
    const verificacion = await verificarAntesDeGenerar(db, {
      tenantId,
      agenteId: null,
      tipoOperacion: "chat",
      // NO ES «usuario»: lo dispara el job de la mañana. La compuerta
      // trata distinto lo automático, y está bien que lo haga.
      disparadoPor: "sistema",
    });
    if (verificacion.permitido) {
      try {
        const anthropic = requerirAnthropic();
        modelo = config.modeloAsesor;
        const r = await anthropic.messages.create({
          model: modelo,
          max_tokens: 400,
          system: [
            { type: "text", text: INSTRUCCION },
            {
              type: "text",
              text: `Bloques detectados:\n${JSON.stringify(
                bloques.map((b) => ({
                  titulo: b.titulo,
                  valor: b.valor,
                  urgencia: b.urgencia,
                  detalle: b.detalle,
                }))
              )}`,
            },
          ],
          messages: [{ role: "user", content: `Resumen del ${hoy}.` }],
        });
        const bloque = r.content.find((b) => b.type === "text") as { text: string } | undefined;
        texto = bloque?.text?.trim() ?? null;
        await registrarUsoApi(db, {
          tenantId,
          casoId: null,
          medicoAgenteId: null,
          personaId: opciones.personaId ?? null,
          modelo,
          tokensEntrada: r.usage.input_tokens,
          tokensSalida: r.usage.output_tokens,
          tokensCacheEscritura: 0,
          tokensCacheLectura: 0,
          tipoConsumo: "operativo",
          disparadoPor: "sistema",
        });
      } catch {
        // SIN MODELO, EL RESUMEN SIGUE SIRVIENDO: los bloques están.
        texto = null;
        modelo = null;
      }
    }
  }

  await db.query(
    `INSERT INTO agente_resumen_dia (tenant_id, fecha, bloques, texto, modelo)
     VALUES ($1,$2::date,$3::jsonb,$4,$5)
     ON CONFLICT (tenant_id, fecha) DO UPDATE
       SET bloques = EXCLUDED.bloques, texto = EXCLUDED.texto, modelo = EXCLUDED.modelo,
           generado_en = now()`,
    [tenantId, hoy, JSON.stringify(bloques), texto, modelo]
  );

  return { fecha: hoy, bloques, texto, modelo, generadoEn: new Date().toISOString() };
}
