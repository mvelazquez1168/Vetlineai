import { PoolClient } from "pg";
import { registrarInteraccion } from "./interacciones";
import { puedeEnviar } from "./consentimientos";
import { emitirNotificacion } from "../notificaciones";
import { TipoCorreo, construirCorreo } from "../correos";
import { resolverMarca } from "../marcaCorreo";
import { avisoActivo } from "../notificaciones";
import { Regla, guardarSegmento } from "./segmentos";
import { descartar, marcarContactada } from "./oportunidades";

// ---------------------------------------------------------------------
// LAS ACCIONES SOBRE UNA OPORTUNIDAD — revisión de la tarde del
// 2026-11-30, §3.
//
// ---------------------------------------------------------------------
// LO QUE FALTABA, Y POR QUÉ IMPORTA
// ---------------------------------------------------------------------
//
// El 14 pedía «la acción a un clic». Lo construido llegaba hasta
// detectar y listar: la pantalla solo podía abrir la ficha del cliente,
// así que una lista de cincuenta oportunidades era una lista de cosas
// para mirar. Un CRM que no deja HACER es una planilla con colores.
//
// ---------------------------------------------------------------------
// «CONTACTADA» NO ES UN RESULTADO
// ---------------------------------------------------------------------
//
// Hasta hoy el único estado era «contactada», que mete en la misma bolsa
// a un cliente que dijo «no me interesa» y a uno que no contestó el
// teléfono. Son dos trabajos opuestos: al segundo se lo vuelve a llamar.
//
// Los cinco resultados del §3, y qué hace cada uno:
//
//   · `contesto` — se habló. Queda contactada; la oportunidad sigue
//     abierta porque hablar no es cerrar.
//   · `agendo` — se habló y se agendó. También queda contactada, no
//     convertida: LA CONVERSIÓN LA DECIDE LA CITA, no el teléfono. El
//     job de atribución liga la cita cuando existe, y eso es lo que
//     hace que «el CRM vendió X» sea auditable.
//   · `no_le_interesa` — se descarta con ese motivo. Es un no del
//     cliente, y respetarlo es la diferencia entre un CRM y un acosador.
//   · `no_contesta` — NO cambia el estado. Queda el intento, para que la
//     próxima persona sepa que ya se intentó dos veces.
//   · `numero_equivocado` — tampoco descarta la oportunidad: el dato
//     malo es el TELÉFONO. Cierra el canal, no el trabajo, y se anota
//     para que alguien corrija la ficha.
// ---------------------------------------------------------------------

export type ResultadoLlamada =
  | "contesto"
  | "agendo"
  | "no_le_interesa"
  | "numero_equivocado"
  | "no_contesta";

export const ETIQUETA_RESULTADO: Record<ResultadoLlamada, string> = {
  contesto: "Contestó",
  agendo: "Contestó y agendó",
  no_le_interesa: "No le interesa",
  numero_equivocado: "Número equivocado",
  no_contesta: "No contesta",
};

export interface LlamadaRegistrada {
  llamadaId: string;
  /** En qué quedó la oportunidad después de la llamada. */
  estado: "detectada" | "contactada" | "descartada";
  lectura: string;
}

export async function registrarLlamada(
  db: PoolClient,
  tenantId: string,
  datos: {
    oportunidadId: string;
    resultado: ResultadoLlamada;
    nota?: string | null;
    personaId: string | null;
  }
): Promise<LlamadaRegistrada> {
  const o = await db.query<{ propietario_id: string; titulo: string; estado: string }>(
    `SELECT propietario_id, titulo, estado FROM crm_oportunidades
      WHERE id = $2 AND tenant_id = $1`,
    [tenantId, datos.oportunidadId]
  );
  if (o.rows.length === 0) throw new Error("Esa oportunidad no existe en esta clínica.");
  const op = o.rows[0];
  if (op.estado === "descartada" || op.estado === "convertida") {
    throw new Error(`Esa oportunidad ya está «${op.estado}»: no se le registran llamadas.`);
  }

  const r = await db.query<{ id: string }>(
    `INSERT INTO crm_llamadas
       (tenant_id, oportunidad_id, propietario_id, resultado, nota, llamada_por)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [
      tenantId,
      datos.oportunidadId,
      op.propietario_id,
      datos.resultado,
      datos.nota?.trim() || null,
      datos.personaId,
    ]
  );

  // LA LLAMADA VA A LA LÍNEA DE TIEMPO SIEMPRE, incluso la que no
  // contestó: «lo llamamos tres veces» es información sobre la relación
  // con ese cliente, y es lo que evita la cuarta llamada.
  await registrarInteraccion(db, {
    tenantId,
    propietarioId: op.propietario_id,
    tipo: "llamada_registrada",
    origenTabla: "crm_llamadas",
    origenId: r.rows[0].id,
    resumen: `${ETIQUETA_RESULTADO[datos.resultado]} — ${op.titulo}`.slice(0, 160),
    nota: datos.nota?.trim() || null,
    personaId: datos.personaId ?? undefined,
  }).catch(() => undefined);

  let estado: LlamadaRegistrada["estado"] = op.estado as LlamadaRegistrada["estado"];
  let lectura = "";

  if (datos.resultado === "contesto" || datos.resultado === "agendo") {
    if (op.estado === "detectada") {
      await marcarContactada(db, tenantId, datos.oportunidadId, datos.personaId, datos.nota ?? undefined);
    }
    estado = "contactada";
    lectura =
      datos.resultado === "agendo"
        ? "Queda contactada. La conversión se marca sola cuando la cita exista: así «el CRM " +
          "vendió esto» se puede auditar contra una cita de verdad."
        : "Queda contactada y sigue abierta: hablar no es cerrar.";
  } else if (datos.resultado === "no_le_interesa") {
    await descartar(
      db,
      tenantId,
      datos.oportunidadId,
      `No le interesa${datos.nota?.trim() ? `: ${datos.nota.trim()}` : ""}`,
      datos.personaId
    );
    estado = "descartada";
    lectura = "Descartada con ese motivo. Un no del cliente se respeta.";
  } else if (datos.resultado === "numero_equivocado") {
    estado = op.estado as LlamadaRegistrada["estado"];
    lectura =
      "La oportunidad sigue abierta: el dato malo es el teléfono, no el trabajo. Corrija el " +
      "número en la ficha del cliente y vuelva a llamar.";
  } else {
    estado = op.estado as LlamadaRegistrada["estado"];
    const cuantas = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM crm_llamadas
        WHERE oportunidad_id = $1 AND resultado = 'no_contesta'`,
      [datos.oportunidadId]
    );
    lectura =
      `Queda el intento (${cuantas.rows[0].n} sin respuesta). La oportunidad sigue abierta y la ` +
      `próxima persona va a ver que ya se intentó.`;
  }

  return { llamadaId: r.rows[0].id, estado, lectura };
}

/** Las llamadas que ya se le hicieron a una oportunidad. */
export async function llamadasDe(
  db: PoolClient,
  oportunidadId: string
): Promise<Array<{ resultado: string; nota: string | null; quien: string | null; cuando: string }>> {
  const r = await db.query<{
    resultado: string;
    nota: string | null;
    quien: string | null;
    cuando: Date;
  }>(
    `SELECT l.resultado, l.nota, p.nombre AS quien, l.llamada_en AS cuando
       FROM crm_llamadas l LEFT JOIN personas p ON p.id = l.llamada_por
      WHERE l.oportunidad_id = $1 ORDER BY l.llamada_en DESC`,
    [oportunidadId]
  );
  return r.rows.map((f) => ({
    resultado: f.resultado,
    nota: f.nota,
    quien: f.quien,
    cuando: f.cuando.toISOString(),
  }));
}

// ---------------------------------------------------------------------
// CONTACTAR POR CORREO, CON EL MENSAJE SUGERIDO
// ---------------------------------------------------------------------
//
// EL CONSENTIMIENTO SE CONSULTA ANTES DE ESCRIBIR, con el mismo
// `puedeEnviar` de las campañas: si el envío de una oportunidad tuviera
// su propia puerta, un cliente que pidió no recibir promociones las
// recibiría de a una.
//
// WhatsApp queda para el 20, y se dice en vez de ofrecerlo y fallar.

export interface MensajeDeOportunidad {
  asunto: string;
  cuerpo: string;
}

/**
 * DE QUE ORIGEN SALE QUE TIPO DE CORREO, y con que datos.
 *
 * ESTO VIVIA EN `jobs/crm.job.ts` y se mudo aca el 2026-11-30: el §3
 * necesita mandar el mismo correo desde la pantalla, de a uno, y la
 * primera version de este archivo lo resolvio escribiendo SU PROPIO
 * texto para cada origen. Eran dos redacciones del mismo mensaje —una
 * para el job de la madrugada y otra para el boton—, y el dia que
 * alguien mejore una, la otra queda vieja.
 *
 * Ahora el mapa vive en el modulo del CRM y lo importan los dos. El
 * TEXTO sale de `construirCorreo`, que es la plantilla de verdad: lo que
 * el usuario ve en el cuadro de «mensaje sugerido» es, letra por letra,
 * lo que el cliente va a recibir.
 *
 * LOS TRES COMERCIALES DEL 14 Y NADA MAS. Los tipos de correo son los
 * que la clinica ENCIENDE Y APAGA en Administracion › Notificaciones, y
 * estos tres salen apagados a proposito. Un tipo nuevo «oportunidad_crm»
 * habria pasado por fuera de ese interruptor y mandaria promociones que
 * la clinica no encendio. Y los origenes que no tienen un tipo que los
 * describa NO SE MANDAN: mapear un presupuesto a «control_no_agendado»
 * para que el correo salga seria ponerle a una cosa el nombre de otra.
 */
export const TIPO_POR_ORIGEN: Record<
  string,
  { aviso: AvisoDelCrm; tipo: TipoCorreo } | undefined
> = {
  recompra: { aviso: "recompra_activo", tipo: "recompra_sugerida" },
  preventivo_por_vencer: {
    aviso: "preventivo_por_vencer_activo",
    tipo: "preventivo_por_vencer",
  },
  // EL VENCIDO USA LA MISMA PLANTILLA que el por vencer: el correo dice
  // «le toca el <fecha>», y una fecha pasada se lee igual de bien.
  preventivo_vencido: {
    aviso: "preventivo_por_vencer_activo",
    tipo: "preventivo_por_vencer",
  },
  control_no_agendado: {
    aviso: "control_no_agendado_activo",
    tipo: "control_no_agendado",
  },
};

/** Los avisos del CRM que la clínica enciende. */
export type AvisoDelCrm =
  | "recompra_activo"
  | "preventivo_por_vencer_activo"
  | "control_no_agendado_activo";

/**
 * Los datos del correo, desde `crm_oportunidades.datos`.
 *
 * SE VALIDA LO QUE HACE FALTA Y SE SALTEA LO QUE NO LLEGO. Una
 * oportunidad vieja —detectada antes de la migracion 186— no tiene
 * `datos`, y armar el correo con «undefined» en el nombre de la mascota
 * es peor que no mandarlo.
 */
export function datosDelCorreo(
  tipo: TipoCorreo,
  datos: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!datos) return null;
  const texto = (k: string) => (typeof datos[k] === "string" ? (datos[k] as string) : null);
  if (tipo === "recompra_sugerida") {
    const n = texto("nombrePaciente");
    const p = texto("producto");
    const f = texto("seAcaba");
    return n && p && f ? { nombrePaciente: n, producto: p, seAcaba: f } : null;
  }
  if (tipo === "preventivo_por_vencer") {
    const n = texto("nombrePaciente");
    const q = texto("que");
    const v = texto("vence");
    return n && q && v ? { nombrePaciente: n, que: q, vence: v } : null;
  }
  if (tipo === "control_no_agendado") {
    const n = texto("nombrePaciente");
    const pr = texto("propuesto");
    return n && pr ? { nombrePaciente: n, propuesto: pr, motivo: texto("motivo") } : null;
  }
  return null;
}

/**
 * El mensaje que se le va a mandar, para mostrarlo ANTES de mandarlo.
 *
 * Sale de `construirCorreo`, la plantilla de verdad. No se redacta acá:
 * un «mensaje sugerido» que no sea exactamente el que se envía es una
 * mentira cómoda.
 */
export async function mensajeSugerido(
  db: PoolClient,
  tenantId: string,
  origen: string,
  datos: Record<string, unknown> | null
): Promise<MensajeDeOportunidad | null> {
  const cfg = TIPO_POR_ORIGEN[origen];
  if (!cfg) return null;
  const d = datosDelCorreo(cfg.tipo, datos);
  if (!d) return null;
  // LA MARCA HACE FALTA PARA ARMAR EL CORREO, y es la de la clínica: el
  // mensaje que el usuario previsualiza sale con el nombre de su
  // clínica, igual que el que va a recibir el cliente.
  const marca = await resolverMarca(db, cfg.tipo, tenantId);
  const armado = construirCorreo(cfg.tipo, d as never, marca);
  return { asunto: armado.asunto, cuerpo: armado.texto };
}

export interface ResultadoContacto {
  enviado: boolean;
  motivo?: string;
  asunto: string;
}

export async function contactarPorCorreo(
  db: PoolClient,
  tenantId: string,
  datos: { oportunidadId: string; mensaje?: string | null; personaId: string | null }
): Promise<ResultadoContacto> {
  const o = await db.query<{
    propietario_id: string;
    paciente_id: string | null;
    cliente: string;
    origen: string;
    titulo: string;
    estado: string;
    datos: Record<string, unknown> | null;
  }>(
    `SELECT o.propietario_id, o.paciente_id, p.nombre AS cliente, o.origen, o.titulo, o.estado,
            o.datos
       FROM crm_oportunidades o JOIN propietarios p ON p.id = o.propietario_id
      WHERE o.id = $2 AND o.tenant_id = $1`,
    [tenantId, datos.oportunidadId]
  );
  if (o.rows.length === 0) throw new Error("Esa oportunidad no existe en esta clínica.");
  const op = o.rows[0];
  if (op.estado !== "detectada" && op.estado !== "contactada") {
    throw new Error(`Esa oportunidad está «${op.estado}»: no se le manda nada.`);
  }

  const cfg = TIPO_POR_ORIGEN[op.origen];
  if (!cfg) {
    return {
      enviado: false,
      motivo:
        `Las oportunidades de tipo «${op.origen}» no tienen un correo automático: este caso se ` +
        `trabaja llamando. Use «Llamar y registrar el resultado».`,
      asunto: op.titulo,
    };
  }
  const datosCorreo = datosDelCorreo(cfg.tipo, op.datos);
  if (!datosCorreo) {
    return {
      enviado: false,
      motivo:
        "A esta oportunidad le faltan los datos del hecho (es anterior a la migración 186), así " +
        "que el correo saldría con huecos. Llámelo, o espere a que se vuelva a detectar.",
      asunto: op.titulo,
    };
  }
  const marca = await resolverMarca(db, cfg.tipo, tenantId);
  const sugerido = construirCorreo(cfg.tipo, datosCorreo as never, marca);

  // EL AVISO TIENE QUE ESTAR ENCENDIDO, igual que para el job. Si el
  // botón mandara con el aviso apagado, el interruptor de la clínica
  // valdría solo de noche.
  if (!(await avisoActivo(db, tenantId, cfg.aviso, false))) {
    return {
      enviado: false,
      motivo:
        `La clínica tiene apagado este tipo de aviso («${cfg.aviso}»). Se enciende en ` +
        `Administración › Notificaciones.`,
      asunto: sugerido.asunto,
    };
  }

  // EL CONSENTIMIENTO, con el MISMO `puedeEnviar` de las campañas y la
  // misma finalidad «promociones»: si el envío de a una tuviera su
  // propia puerta, un cliente que pidió no recibir promociones las
  // recibiría de a una.
  const veredicto = await puedeEnviar(db, {
    tenantId,
    propietarioId: op.propietario_id,
    pacienteId: op.paciente_id,
    canal: "correo",
    finalidad: "promociones",
    tipo: cfg.tipo,
  });
  if (!veredicto.puede) {
    return {
      enviado: false,
      motivo: veredicto.explicacion ?? veredicto.motivo ?? "No se puede contactar.",
      asunto: sugerido.asunto,
    };
  }

  await emitirNotificacion(db, {
    tenantId,
    tipo: cfg.tipo,
    destinatarioTipo: "propietario",
    destinatarioId: op.propietario_id,
    pacienteId: op.paciente_id,
    asunto: sugerido.asunto,
    contenido: sugerido.texto,
    datosCorreo: datosCorreo as never,
  });

  if (op.estado === "detectada") {
    await marcarContactada(
      db,
      tenantId,
      datos.oportunidadId,
      datos.personaId,
      "Correo con el mensaje sugerido"
    );
  }
  return { enviado: true, asunto: sugerido.asunto };
}

// ---------------------------------------------------------------------
// LAS ACCIONES EN BLOQUE
// ---------------------------------------------------------------------
//
// Trabajar una bandeja de cincuenta oportunidades de a una es lo que
// hace que nadie la trabaje. Las cuatro del §3: asignar, descartar,
// guardar como segmento y armar una campaña.
//
// LAS DOS ÚLTIMAS NO DUPLICAN NADA: el segmento se guarda con la regla
// `en_lista` —la que el 16b agregó justo para esto, «estos 48 clientes
// no vuelven»— y la campaña se arma después sobre ese segmento con el
// camino normal. Un segundo camino para crear campañas sería un segundo
// lugar donde se puede equivocar la aprobación.

export interface ResultadoEnBloque {
  tocadas: number;
  salteadas: number;
  /** Qué se saltó y por qué, para que no desaparezca en silencio. */
  avisos: string[];
}

export async function asignarVarias(
  db: PoolClient,
  tenantId: string,
  ids: string[],
  responsableId: string | null
): Promise<ResultadoEnBloque> {
  if (ids.length === 0) return { tocadas: 0, salteadas: 0, avisos: [] };
  const r = await db.query(
    `UPDATE crm_oportunidades
        SET responsable_id = $3
      WHERE tenant_id = $1 AND id = ANY($2::uuid[])
        AND estado IN ('detectada', 'contactada')`,
    [tenantId, ids, responsableId]
  );
  const tocadas = r.rowCount ?? 0;
  return {
    tocadas,
    salteadas: ids.length - tocadas,
    avisos:
      ids.length - tocadas > 0
        ? [
            `${ids.length - tocadas} ya estaban cerradas (convertidas o descartadas) y no se ` +
              `reasignan: su trabajo ya pasó.`,
          ]
        : [],
  };
}

export async function descartarVarias(
  db: PoolClient,
  tenantId: string,
  ids: string[],
  motivo: string,
  personaId: string | null
): Promise<ResultadoEnBloque> {
  if (!motivo.trim()) {
    throw new Error("Descartar en bloque lleva su motivo: si no, nadie va a saber por qué.");
  }
  let tocadas = 0;
  const avisos: string[] = [];
  for (const id of ids) {
    try {
      await descartar(db, tenantId, id, motivo, personaId);
      tocadas++;
    } catch (err) {
      avisos.push(`${id.slice(0, 8)}: ${(err as Error).message}`);
    }
  }
  return { tocadas, salteadas: ids.length - tocadas, avisos };
}

/**
 * Los clientes de estas oportunidades, como segmento.
 *
 * ES UNA FOTO, y por eso el nombre lleva la fecha: `en_lista` es la
 * única regla del motor que no se recalcula. Lo dice el comentario de
 * `crm/segmentos.ts` desde el 16b, y acá se respeta.
 */
export async function segmentoDesdeOportunidades(
  db: PoolClient,
  tenantId: string,
  ids: string[],
  datos: { nombre: string; personaId: string | null }
): Promise<{ segmentoId: string; clientes: number }> {
  if (ids.length === 0) throw new Error("No hay oportunidades seleccionadas.");
  const r = await db.query<{ propietario_id: string }>(
    `SELECT DISTINCT propietario_id FROM crm_oportunidades
      WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
    [tenantId, ids]
  );
  const clientes = r.rows.map((f) => f.propietario_id);
  const reglas: Regla = { todas: [{ campo: "en_lista", ids: clientes }] };
  const hoy = (
    await db.query<{ d: string }>(`SELECT CURRENT_DATE::text AS d`)
  ).rows[0].d;
  const segmentoId = await guardarSegmento(db, tenantId, datos.personaId, {
    nombre: `${datos.nombre.trim()} (${hoy})`,
    descripcion:
      `${clientes.length} cliente(s) tomados de la lista de oportunidades el ${hoy}. ` +
      `Es una FOTO: no se recalcula, a diferencia de los demás segmentos.`,
    reglas,
  });
  return { segmentoId, clientes: clientes.length };
}
