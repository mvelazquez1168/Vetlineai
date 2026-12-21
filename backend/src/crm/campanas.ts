import { PoolClient } from "pg";
import { puedeAprobar } from "./aprobacionCampana";
import { Regla, evaluar } from "./segmentos";
import { puedeEnviar } from "./consentimientos";
import { enviarMensaje, proveedorMensajeria } from "./mensajeria";
import { registrarInteraccion } from "./interacciones";
import { politicaNumero } from "../clinica/politicas";

// ---------------------------------------------------------------------
// CAMPAÑAS — prompt 14, §4.
//
// ---------------------------------------------------------------------
// LO QUE SE MIDE NO ES CUÁNTOS MENSAJES SALIERON
// ---------------------------------------------------------------------
//
// Es cuánta venta apareció, y de esa, cuánta NO habría aparecido igual.
// Para lo segundo está el grupo de control: un porcentaje del segmento
// que no recibe nada. Si el grupo que recibió gastó ₡180 000 por cliente
// y el que no recibió gastó ₡165 000, la campaña agregó ₡15 000 por
// cliente, no ₡180 000.
//
// Y si el segmento es chico, la diferencia no es concluyente y la
// pantalla lo dice con las mismas reglas del 13: una diferencia sobre
// doce clientes es ruido con nombre.
//
// ---------------------------------------------------------------------
// LA FOTO SE TOMA AL APROBAR, NO AL ENVIAR
// ---------------------------------------------------------------------
//
// El segmento está vivo: entre aprobar y enviar pueden entrar clientes
// nuevos. Si la foto se tomara al enviar, el grupo de control quedaría
// definido después de que alguien ya decidió el tamaño de la prueba, y
// los dos grupos no serían comparables.
//
// Al tomar la foto se evalúa `puedeEnviar()` CLIENTE POR CLIENTE y los
// no contactables se guardan con su motivo. Eso es lo que permite decir
// «de 340 del segmento, 212 contactables» con el detalle de los 128, en
// vez de un número sin explicación que nadie puede arreglar.
// ---------------------------------------------------------------------

export type EstadoCampana = "borrador" | "aprobada" | "enviando" | "enviada" | "cancelada";
export type CanalCampana = "whatsapp" | "correo";

export interface Oferta {
  tipo: "descuento" | "servicio" | "ninguna";
  /** Para 'descuento': el porcentaje. */
  porcentaje?: number;
  /** Para 'servicio': qué se regala o se bonifica. */
  servicioId?: string;
  descripcion?: string;
}

export interface Campana {
  id: string;
  nombre: string;
  segmentoId: string | null;
  segmento: string | null;
  canal: CanalCampana;
  asunto: string | null;
  cuerpo: string;
  oferta: Oferta | null;
  desde: string;
  hasta: string | null;
  ventanaDias: number;
  controlPct: number;
  estado: EstadoCampana;
  costoEstimado: number | null;
  impactoMargen: number | null;
  creadoPor: string | null;
  creadaEn: string;
  aprobadaPor: string | null;
  aprobadaEn: string | null;
  /** La aprobó quien la creó. Visible siempre: es parte del rastro. */
  autoaprobada?: boolean;
  autoaprobadaMotivo?: string | null;
  enviadaEn: string | null;
}

/**
 * EL COSTO DE UNA CONVERSACIÓN DE WHATSAPP.
 *
 * Es un número de Meta, no nuestro, y cambia por país y por categoría.
 * Está como política de la clínica para que no quede escrito en el
 * código: cuando Converza se conecte, el costo real lo dirá la factura y
 * esto se ajusta sin tocar una línea.
 *
 * El correo no tiene costo por mensaje en el plan actual, y por eso vale
 * cero — que es un dato, no un olvido.
 */
const COSTO_POR_OMISION = { whatsapp: 25, correo: 0 };

async function costoPorMensaje(
  db: PoolClient,
  tenantId: string,
  canal: CanalCampana
): Promise<number> {
  if (canal === "correo") return COSTO_POR_OMISION.correo;
  return await politicaNumero(db, tenantId, "crm.costo_whatsapp").catch(
    () => COSTO_POR_OMISION.whatsapp
  );
}

// ---------------------------------------------------------------------
// LA PREVISUALIZACIÓN, QUE ES LO QUE SE APRUEBA
// ---------------------------------------------------------------------

export interface Previsualizacion {
  total: number;
  contactables: number;
  /** Cuántos quedan afuera, por motivo. */
  noContactables: Array<{ motivo: string; cuantos: number; explicacion: string }>;
  /** Cuántos irían al grupo de control. */
  control: number;
  /** Cuántos recibirían el mensaje. */
  recibirian: number;
  costoEstimado: number;
  impactoMargen: number | null;
  lecturaImpacto: string;
  /** Si el tamaño alcanza para que el grupo de control diga algo. */
  controlConcluyente: boolean;
  lecturaControl: string;
  /** Una muestra del mensaje con las variables resueltas. */
  ejemplo: string | null;
}

const EXPLICACION_MOTIVO: Record<string, string> = {
  sin_consentimiento: "No autorizó recibir promociones por ningún canal.",
  mascota_de_baja: "Su mascota está dada de baja o falleció.",
  sin_contacto: "No tiene teléfono ni correo cargado.",
  fuera_de_horario: "Está fuera de la franja horaria; se reprograma, no se pierde.",
  tope_promociones: "Ya recibió el máximo de mensajes promocionales del mes.",
  tope_de_frecuencia:
    "Ya recibió un mensaje esta semana: se pospone para la semana que viene, no se pierde.",
  duplicado: "Ya recibió un mensaje de este tipo hace muy poco.",
  paciente_delicado: "Tiene una mascota en tratamiento delicado.",
};

/**
 * Cuánto margen cuesta la oferta.
 *
 * SE CALCULA SOBRE LO QUE ESOS CLIENTES GASTAN, no sobre un ticket
 * inventado: el gasto promedio del segmento en los últimos doce meses,
 * por el porcentaje de descuento, por cuántos lo usarían.
 *
 * LA TASA DE USO ES UN SUPUESTO Y SE DICE: 20 %. No hay forma de saberla
 * antes de la primera campaña, y poner 100 % haría que ninguna oferta
 * parezca rentable. Después de la primera campaña medida, este número se
 * puede reemplazar por el real — y queda anotado para cuando haya datos.
 */
const TASA_DE_USO_SUPUESTA = 0.2;

export async function previsualizar(
  db: PoolClient,
  tenantId: string,
  datos: {
    reglas: Regla;
    canal: CanalCampana;
    cuerpo: string;
    oferta?: Oferta | null;
    controlPct?: number;
  }
): Promise<Previsualizacion> {
  const { clientes, total } = await evaluar(db, tenantId, datos.reglas);

  // CLIENTE POR CLIENTE, con `puedeEnviar()`. Es más lento que una
  // consulta agregada y es la única forma de que el número coincida con
  // lo que realmente va a pasar al enviar: la misma función decide las
  // dos veces.
  const motivos = new Map<string, number>();
  const contactables: string[] = [];
  for (const propietarioId of clientes) {
    const v = await puedeEnviar(db, {
      tenantId,
      propietarioId,
      canal: datos.canal,
      finalidad: "promociones",
      tipo: "campana",
      // EL TOPE DE UN MENSAJE CADA 7 DÍAS POR CLIENTE. Una campaña es un
      // envío automático: nadie aprieta un botón por cada cliente de los
      // cuatrocientos. Sin esta línea el tope no corría y la campaña le
      // escribía a quien recibió su recordatorio de vacuna ayer.
      automatico: true,
    });
    if (v.puede) contactables.push(propietarioId);
    else motivos.set(v.motivo ?? "sin_consentimiento", (motivos.get(v.motivo ?? "sin_consentimiento") ?? 0) + 1);
  }

  const controlPct = Math.max(0, Math.min(50, datos.controlPct ?? 0));
  const control = Math.round((contactables.length * controlPct) / 100);
  const recibirian = contactables.length - control;

  const costo = recibirian * (await costoPorMensaje(db, tenantId, datos.canal));

  // El impacto en margen de la oferta.
  let impacto: number | null = null;
  let lecturaImpacto = "La campaña no lleva oferta, así que no cuesta margen.";
  if (datos.oferta && datos.oferta.tipo === "descuento" && datos.oferta.porcentaje) {
    const g = await db.query<{ promedio: string }>(
      `SELECT COALESCE(avg(gasto), 0)::numeric(14,2)::text AS promedio
         FROM (
           SELECT u.cliente_id, sum(u.monto) AS gasto
             FROM analisis_uso_linea u
            WHERE u.tenant_id = $1 AND u.cliente_id = ANY($2::uuid[])
              AND u.dia > CURRENT_DATE - interval '12 months'
            GROUP BY 1
         ) x`,
      [tenantId, contactables.length > 0 ? contactables : [null]]
    );
    const promedio = Number(g.rows[0].promedio);
    impacto = -Math.round(
      promedio * (datos.oferta.porcentaje / 100) * recibirian * TASA_DE_USO_SUPUESTA * 100
    ) / 100;
    lecturaImpacto =
      `Los ${recibirian} que recibirían gastaron en promedio ${moneda(promedio)} en el último ` +
      `año. Con un ${datos.oferta.porcentaje} % de descuento y suponiendo que lo use 1 de cada 5, ` +
      `el costo en margen es de ${moneda(Math.abs(impacto))}. ` +
      `La tasa de uso del 20 % ES UN SUPUESTO: después de la primera campaña medida se puede ` +
      `reemplazar por la real.`;
  } else if (datos.oferta && datos.oferta.tipo === "servicio") {
    lecturaImpacto =
      "La oferta es un servicio. Su costo en margen depende del servicio y no se estima acá: " +
      "ponerle un número inventado sería peor que no ponerle ninguno.";
  }

  // ¿El grupo de control dice algo? El mínimo del 13 es de clientes,
  // y acá aplica igual: por debajo, la diferencia entre los dos grupos
  // es ruido.
  const minimo = await politicaNumero(db, tenantId, "analisis.min_clientes").catch(() => 30);
  const controlConcluyente = control >= minimo && recibirian >= minimo;

  return {
    total,
    contactables: contactables.length,
    noContactables: [...motivos.entries()].map(([motivo, cuantos]) => ({
      motivo,
      cuantos,
      explicacion: EXPLICACION_MOTIVO[motivo] ?? motivo,
    })),
    control,
    recibirian,
    costoEstimado: costo,
    impactoMargen: impacto,
    lecturaImpacto,
    controlConcluyente,
    lecturaControl:
      controlPct === 0
        ? "Sin grupo de control. Se va a poder medir cuánta venta apareció, pero no cuánta de esa " +
          "no habría aparecido igual."
        : controlConcluyente
          ? `${control} clientes no van a recibir el mensaje, contra ${recibirian} que sí. Con esos ` +
            `tamaños, la diferencia entre los dos grupos se puede leer.`
          : `${control} en el grupo de control y ${recibirian} que reciben: por debajo de ${minimo} ` +
            `en alguno de los dos, la diferencia NO es concluyente. Sirve para mirar, no para ` +
            `decidir.`,
    ejemplo:
      contactables.length > 0
        ? await resolverVariables(db, tenantId, datos.cuerpo, contactables[0])
        : null,
  };
}

/**
 * Las variables de la plantilla.
 *
 * SON POCAS Y SON LAS QUE EXISTEN. No hay un lenguaje de plantillas: lo
 * que no se puede resolver con un dato de la ficha no es una variable,
 * es una frase que hay que escribir.
 */
export const VARIABLES = [
  { clave: "{{cliente}}", descripcion: "El nombre del cliente" },
  { clave: "{{mascota}}", descripcion: "El nombre de su mascota (la primera, si tiene varias)" },
  { clave: "{{clinica}}", descripcion: "El nombre de la clínica" },
];

export async function resolverVariables(
  db: PoolClient,
  tenantId: string,
  texto: string,
  propietarioId: string
): Promise<string> {
  const r = await db.query<{ cliente: string; mascota: string | null; clinica: string }>(
    `SELECT p.nombre AS cliente,
            (SELECT pa.nombre FROM pacientes pa
              WHERE pa.propietario_id = p.id AND COALESCE(pa.estado,'activo') = 'activo'
              ORDER BY pa.creado_en LIMIT 1) AS mascota,
            (SELECT t.nombre FROM tenants t WHERE t.id = $1) AS clinica
       FROM propietarios p WHERE p.id = $2`,
    [tenantId, propietarioId]
  );
  if (r.rows.length === 0) return texto;
  const f = r.rows[0];
  return texto
    .replace(/\{\{cliente\}\}/g, f.cliente)
    // SIN MASCOTA, LA FRASE SE AJUSTA: «su mascota» antes que un hueco
    // vacío o la palabra «null» en un WhatsApp.
    .replace(/\{\{mascota\}\}/g, f.mascota ?? "su mascota")
    .replace(/\{\{clinica\}\}/g, f.clinica);
}

// ---------------------------------------------------------------------
// CREAR, APROBAR, ENVIAR
// ---------------------------------------------------------------------

export async function guardarCampana(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  datos: {
    id?: string | null;
    nombre: string;
    segmentoId: string;
    canal: CanalCampana;
    asunto?: string | null;
    cuerpo: string;
    oferta?: Oferta | null;
    desde: string;
    hasta?: string | null;
    ventanaDias?: number;
    controlPct?: number;
  }
): Promise<string> {
  const nombre = datos.nombre.trim();
  if (nombre.length < 3) throw new Error("La campaña necesita un nombre.");
  if (datos.cuerpo.trim().length < 10) {
    throw new Error("Escriba el mensaje: con menos de diez letras no hay nada que enviar.");
  }
  if (datos.canal === "correo" && !(datos.asunto ?? "").trim()) {
    throw new Error("Un correo sin asunto se lee como spam. Escriba el asunto.");
  }

  // EL TOPE DE DESCUENTO DE LAS POLÍTICAS (§4). Una campaña no puede
  // ofrecer más descuento del que la clínica autoriza a dar en el
  // mostrador: si no, la promoción sería la forma de saltearse el tope.
  if (datos.oferta?.tipo === "descuento" && datos.oferta.porcentaje) {
    // LA CLAVE ES «descuento.maximo_sin_autorizacion», y la busqué en
    // la tabla antes de escribirla: la primera versión decía
    // «descuentos.tope_general», que no existe, y el `.catch(() => 100)`
    // la habría dejado pasar sin tope para siempre sin que nadie se
    // enterara. Un respaldo silencioso sobre una clave mal escrita es
    // peor que un error.
    const tope = await politicaNumero(db, tenantId, "descuento.maximo_sin_autorizacion").catch(
      () => 100
    );
    if (datos.oferta.porcentaje > tope) {
      throw new Error(
        `El descuento de la campaña (${datos.oferta.porcentaje} %) pasa el tope de la clínica ` +
          `(${tope} %). Súbalo en Administración › Políticas si corresponde, o baje la oferta.`
      );
    }
  }

  const campos = [
    tenantId,
    nombre,
    datos.segmentoId,
    datos.canal,
    datos.asunto ?? null,
    datos.cuerpo,
    datos.oferta ? JSON.stringify(datos.oferta) : null,
    datos.desde,
    datos.hasta ?? null,
    datos.ventanaDias ?? 30,
    Math.max(0, Math.min(50, datos.controlPct ?? 0)),
  ];

  if (datos.id) {
    const r = await db.query<{ id: string }>(
      `UPDATE crm_campanas
          SET nombre = $2, segmento_id = $3, canal = $4, asunto = $5, cuerpo = $6,
              oferta = $7::jsonb, desde = $8::date, hasta = $9::date,
              ventana_dias = $10, control_pct = $11
        WHERE id = $12 AND tenant_id = $1 AND estado = 'borrador'
        RETURNING id`,
      [...campos, datos.id]
    );
    if (r.rows.length === 0) {
      // UNA CAMPAÑA APROBADA NO SE EDITA. El que aprobó aprobó un texto
      // concreto; cambiarlo después convierte la aprobación en un
      // trámite.
      throw new Error(
        "Esa campaña no existe o ya está aprobada. Una campaña aprobada no se edita: duplíquela."
      );
    }
    return datos.id;
  }

  const r = await db.query<{ id: string }>(
    `INSERT INTO crm_campanas
       (tenant_id, nombre, segmento_id, canal, asunto, cuerpo, oferta, desde, hasta,
        ventana_dias, control_pct, creado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::date,$9::date,$10,$11,$12)
     RETURNING id`,
    [...campos, personaId]
  );
  return r.rows[0].id;
}

export interface ResultadoAprobacion {
  campanaId: string;
  total: number;
  contactables: number;
  control: number;
  aEnviar: number;
  excluidos: number;
  /** La aprobó quien la creó (revisión de la tarde del 2026-11-30, §2). */
  autoaprobada: boolean;
  autoaprobadaMotivo: "politica_opcional" | "sin_otro_aprobador" | null;
}

/**
 * Aprueba la campaña Y TOMA LA FOTO.
 *
 * El reparto al grupo de control es DETERMINISTA por el id del cliente y
 * el id de la campaña: no usa azar. Dos motivos:
 *
 *   · reproducibilidad — aprobar dos veces la misma campaña daría el
 *     mismo reparto, y un verificador puede comprobarlo;
 *   · equidad entre campañas — con azar puro, el mismo cliente podría
 *     caer en el control de todas las campañas del año y no recibir
 *     nunca nada. Mezclando el id de la campaña, cada campaña reparte
 *     distinto.
 */
export async function aprobar(
  db: PoolClient,
  tenantId: string,
  campanaId: string,
  personaId: string
): Promise<ResultadoAprobacion> {
  const c = await db.query<{
    creado_por: string | null;
    estado: string;
    canal: CanalCampana;
    control_pct: number;
    segmento_id: string | null;
    reglas: Regla | null;
  }>(
    `SELECT c.creado_por, c.estado, c.canal, c.control_pct, c.segmento_id, s.reglas
       FROM crm_campanas c
       LEFT JOIN crm_segmentos s ON s.id = c.segmento_id
      WHERE c.id = $2 AND c.tenant_id = $1`,
    [tenantId, campanaId]
  );
  if (c.rows.length === 0) throw new Error("Esa campaña no existe en esta clínica.");
  const f = c.rows[0];
  if (f.estado !== "borrador") throw new Error("Esa campaña ya no está en borrador.");
  if (!f.reglas) throw new Error("La campaña no tiene segmento: no hay a quién enviarle.");
  // LA REGLA DE CUATRO OJOS, AHORA CONFIGURABLE (revisión de la tarde
  // del 2026-11-30, §2). Era incondicional, y en una clínica donde la
  // dueña es la única con el permiso eso no era un control: era una
  // campaña que nunca se podía enviar. Ver `crm/aprobacionCampana.ts`.
  const veredicto = await puedeAprobar(db, tenantId, {
    creadaPor: f.creado_por,
    personaId,
  });
  if (!veredicto.puede) throw new Error(veredicto.error);

  const { clientes, total } = await evaluar(db, tenantId, f.reglas);

  await db.query(`DELETE FROM crm_campana_destinatarios WHERE campana_id = $1`, [campanaId]);

  let contactables = 0;
  let excluidos = 0;
  const elegibles: string[] = [];
  for (const propietarioId of clientes) {
    const v = await puedeEnviar(db, {
      tenantId,
      propietarioId,
      canal: f.canal,
      finalidad: "promociones",
      tipo: "campana",
      // EL TOPE DE UN MENSAJE CADA 7 DÍAS POR CLIENTE. Una campaña es un
      // envío automático: nadie aprieta un botón por cada cliente de los
      // cuatrocientos. Sin esta línea el tope no corría y la campaña le
      // escribía a quien recibió su recordatorio de vacuna ayer.
      automatico: true,
    });
    if (v.puede) {
      contactables++;
      elegibles.push(propietarioId);
    } else {
      excluidos++;
      await db.query(
        `INSERT INTO crm_campana_destinatarios
           (campana_id, tenant_id, propietario_id, grupo, motivo)
         VALUES ($1, $2, $3, 'excluido', $4)
         ON CONFLICT (campana_id, propietario_id) DO NOTHING`,
        [campanaId, tenantId, propietarioId, v.motivo ?? "sin_consentimiento"]
      );
    }
  }

  // El reparto determinista: el hash del par (campaña, cliente) decide.
  const control: string[] = [];
  const envio: string[] = [];
  for (const propietarioId of elegibles) {
    const h = hashDeterminista(`${campanaId}:${propietarioId}`);
    if (f.control_pct > 0 && h % 100 < f.control_pct) control.push(propietarioId);
    else envio.push(propietarioId);
  }

  for (const [grupo, lista] of [
    ["control", control],
    ["envio", envio],
  ] as const) {
    for (const propietarioId of lista) {
      await db.query(
        `INSERT INTO crm_campana_destinatarios
           (campana_id, tenant_id, propietario_id, grupo)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (campana_id, propietario_id) DO UPDATE SET grupo = $4`,
        [campanaId, tenantId, propietarioId, grupo]
      );
    }
  }

  const costo = envio.length * (await costoPorMensaje(db, tenantId, f.canal));
  await db.query(
    `UPDATE crm_campanas
        SET estado = 'aprobada', aprobada_por = $3, aprobada_en = now(),
            reglas_usadas = $4::jsonb, costo_estimado = $5,
            -- SE GUARDA EL HECHO, no se deduce comparando con
            -- la columna de quien la creo: esa comparacion funciona hasta
            -- que la persona que creo la campana se da de baja.
            autoaprobada = $6, autoaprobada_motivo = $7
      WHERE id = $2 AND tenant_id = $1`,
    [
      tenantId,
      campanaId,
      personaId,
      JSON.stringify(f.reglas),
      costo,
      veredicto.autoaprobada,
      veredicto.motivo,
    ]
  );

  return {
    campanaId,
    total,
    contactables,
    control: control.length,
    aEnviar: envio.length,
    excluidos,
    autoaprobada: veredicto.autoaprobada,
    autoaprobadaMotivo: veredicto.motivo,
  };
}

/**
 * Hash estable y barato. No es criptográfico y no tiene que serlo: lo
 * único que se le pide es repartir parejo y dar siempre lo mismo para la
 * misma entrada.
 */
function hashDeterminista(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export interface ResultadoEnvioCampana {
  enviados: number;
  bloqueados: number;
  reprogramados: number;
  pendientes: number;
  simulado: boolean;
}

/**
 * Envía en lotes.
 *
 * ESCALONADO Y NO TODO DE GOLPE (§4): se envía `lote` por llamada y la
 * pantalla vuelve a llamar. Dos motivos: el tope de frecuencia por
 * cliente se evalúa en cada envío —así que mandar 300 de una vez haría
 * que los últimos choquen con el tope del mes— y una clínica que manda
 * 300 WhatsApp en un minuto se ve como spam para el proveedor.
 *
 * CADA ENVÍO PASA POR `puedeEnviar()` OTRA VEZ, aunque ya pasó al tomar
 * la foto. No es redundante: entre la aprobación y el envío el cliente
 * pudo haber pedido la baja, y lo que vale es el consentimiento del
 * momento del envío.
 */
export async function enviar(
  db: PoolClient,
  tenantId: string,
  campanaId: string,
  lote = 50
): Promise<ResultadoEnvioCampana> {
  const c = await db.query<{
    estado: string;
    canal: CanalCampana;
    cuerpo: string;
    nombre: string;
  }>(
    `SELECT estado, canal, cuerpo, nombre FROM crm_campanas
      WHERE id = $2 AND tenant_id = $1`,
    [tenantId, campanaId]
  );
  if (c.rows.length === 0) throw new Error("Esa campaña no existe en esta clínica.");
  const f = c.rows[0];
  if (f.estado !== "aprobada" && f.estado !== "enviando") {
    throw new Error(
      f.estado === "borrador"
        ? "La campaña todavía no está aprobada."
        : "La campaña ya se envió o se canceló."
    );
  }

  await db.query(
    `UPDATE crm_campanas SET estado = 'enviando' WHERE id = $2 AND tenant_id = $1`,
    [tenantId, campanaId]
  );

  const destinos = await db.query<{ propietario_id: string }>(
    `SELECT propietario_id FROM crm_campana_destinatarios
      WHERE campana_id = $1 AND grupo = 'envio' AND enviado_en IS NULL
      ORDER BY propietario_id
      LIMIT ${Math.max(1, Math.min(500, lote))}`,
    [campanaId]
  );

  let enviados = 0;
  let bloqueados = 0;
  let reprogramados = 0;

  for (const d of destinos.rows) {
    const texto = await resolverVariables(db, tenantId, f.cuerpo, d.propietario_id);
    const r = await enviarMensaje(db, tenantId, {
      propietarioId: d.propietario_id,
      canal: f.canal,
      finalidad: "promociones",
      tipo: "campana",
      texto,
      // EL ENVÍO REAL TAMBIÉN, y es el que de verdad importa: los dos de
      // arriba solo cuentan. Sin esto, la vista previa diría «este
      // cliente no, recibió algo hace dos días» y el envío se lo
      // mandaría igual.
      automatico: true,
    });
    await db.query(
      `UPDATE crm_campana_destinatarios
          SET mensaje_id = $3, enviado_en = now(),
              motivo = CASE WHEN $4 THEN NULL ELSE $5 END,
              grupo = CASE WHEN $4 THEN grupo ELSE 'excluido' END
        WHERE campana_id = $1 AND propietario_id = $2`,
      [campanaId, d.propietario_id, r.mensajeId, r.enviado, r.motivo ?? "bloqueado"]
    );
    if (r.enviado) {
      enviados++;
      await registrarInteraccion(db, {
        tenantId,
        propietarioId: d.propietario_id,
        tipo: "campana_enviada",
        origenTabla: "crm_campanas",
        origenId: campanaId,
        resumen: f.nombre.slice(0, 160),
        canal: f.canal,
      }).catch(() => undefined);
    } else if (r.reprogramadoPara) reprogramados++;
    else bloqueados++;
  }

  const quedan = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM crm_campana_destinatarios
      WHERE campana_id = $1 AND grupo = 'envio' AND enviado_en IS NULL`,
    [campanaId]
  );

  if (quedan.rows[0].n === 0) {
    await db.query(
      `UPDATE crm_campanas SET estado = 'enviada', enviada_en = now()
        WHERE id = $2 AND tenant_id = $1`,
      [tenantId, campanaId]
    );
  }

  return {
    enviados,
    bloqueados,
    reprogramados,
    pendientes: quedan.rows[0].n,
    // SE DICE QUE ES SIMULADO (§5). Mientras el proveedor sea el
    // simulado, la pantalla tiene que decirlo: un «enviado» que no salió
    // a ningún lado es la clase de cosa que se descubre tarde.
    simulado: proveedorMensajeria().nombre === "simulado",
  };
}

// ---------------------------------------------------------------------
// LA MEDICIÓN (§4)
// ---------------------------------------------------------------------

export interface MedicionCampana {
  campanaId: string;
  nombre: string;
  estado: EstadoCampana;
  simulado: boolean;
  enviados: number;
  /**
   * `null` CUANDO EL PROVEEDOR NO LOS INFORMA.
   *
   * `crm_mensajes.estado` admite enviado, fallido, bloqueado y
   * reprogramado: no hay «entregado» ni «leído», porque esos dos los
   * trae el webhook del proveedor REAL y Converza todavía no está
   * conectado (§5). Devolver 0 diría «nadie lo leyó», que es una
   * afirmación falsa; `null` dice «no se sabe», que es la verdadera.
   */
  entregados: number | null;
  leidos: number | null;
  respondidos: number;
  excluidos: number;
  control: number;
  /** Venta atribuida al grupo que recibió, dentro de la ventana. */
  ventaEnvio: number;
  ventaControl: number;
  /** Promedio por cliente de cada grupo. */
  promedioEnvio: number;
  promedioControl: number;
  /** La diferencia por cliente: lo que la campaña agregó. */
  diferenciaPorCliente: number | null;
  /** La venta incremental total, si el control es concluyente. */
  ventaIncremental: number | null;
  citasEnvio: number;
  citasControl: number;
  costo: number;
  /** Margen neto estimado: incremental menos costo de envío y oferta. */
  neto: number | null;
  concluyente: boolean;
  lectura: string;
}

/**
 * Mide la campaña.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ LA VENTA SE MIDE POR CLIENTE Y NO EN TOTAL
 * ---------------------------------------------------------------------
 *
 * Porque los dos grupos tienen tamaños distintos: el control es el 10 %
 * y el envío el 90 %. Comparar los totales diría siempre que la campaña
 * funcionó, porque nueve veces más gente gasta nueve veces más. Lo que
 * se compara es el PROMEDIO POR CLIENTE, y la venta incremental es esa
 * diferencia por la cantidad que recibió.
 *
 * SIN GRUPO DE CONTROL NO HAY VENTA INCREMENTAL, y se dice: lo que se
 * puede informar es cuánta venta apareció, no cuánta apareció POR la
 * campaña. Son dos cosas distintas y la segunda es la que importa.
 */
export async function medir(
  db: PoolClient,
  tenantId: string,
  campanaId: string
): Promise<MedicionCampana> {
  const c = await db.query<{
    nombre: string;
    estado: EstadoCampana;
    ventana_dias: number;
    costo_estimado: string | null;
    impacto_margen: string | null;
    enviada_en: Date | null;
    aprobada_en: Date | null;
  }>(
    `SELECT nombre, estado, ventana_dias, costo_estimado::text, impacto_margen::text,
            enviada_en, aprobada_en
       FROM crm_campanas WHERE id = $2 AND tenant_id = $1`,
    [tenantId, campanaId]
  );
  if (c.rows.length === 0) throw new Error("Esa campaña no existe en esta clínica.");
  const f = c.rows[0];

  // LA VENTANA ARRANCA EN EL ENVÍO, y si todavía no se envió, en la
  // aprobación. Nunca en la creación: una campaña creada en enero y
  // enviada en marzo no puede atribuirse las ventas de febrero.
  const desde = f.enviada_en ?? f.aprobada_en ?? new Date();

  const m = await db.query<{
    grupo: string;
    cuantos: number;
    enviados: number;
    confirmados: number;
    respondidos: number;
    venta: string;
    citas: number;
  }>(
    `SELECT d.grupo,
            count(*)::int AS cuantos,
            count(d.enviado_en)::int AS enviados,
            -- Lo ENVIADO sí se sabe. Entregado y leído los informa el
            -- webhook del proveedor real, que no está conectado.
            count(*) FILTER (WHERE me.estado = 'enviado')::int AS confirmados,
            count(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM crm_respuestas rr WHERE rr.mensaje_id = d.mensaje_id
            ))::int AS respondidos,
            COALESCE(sum((
              SELECT COALESCE(sum((ca.cantidad * ca.precio_unitario) - COALESCE(ca.descuento, 0)), 0)
                FROM vta_cuentas cu
                JOIN vta_cargos ca ON ca.cuenta_id = cu.id AND ca.anulado_en IS NULL
               WHERE cu.tenant_id = $1 AND cu.propietario_id = d.propietario_id
                 AND cu.cerrada_en >= $3::timestamptz
                 AND cu.cerrada_en <= $3::timestamptz + ($4::int || ' days')::interval
            )), 0)::numeric(14,2)::text AS venta,
            count(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM citas ci
                JOIN pacientes pa ON pa.id = ci.paciente_id
               WHERE pa.propietario_id = d.propietario_id AND ci.tenant_id = $1
                 AND ci.creado_en >= $3::timestamptz
                 AND ci.creado_en <= $3::timestamptz + ($4::int || ' days')::interval
                 AND ci.estado NOT IN ('cancelada', 'no_show')
            ))::int AS citas
       FROM crm_campana_destinatarios d
       LEFT JOIN crm_mensajes me ON me.id = d.mensaje_id
      WHERE d.campana_id = $2
      GROUP BY d.grupo`,
    [tenantId, campanaId, desde, f.ventana_dias]
  );

  const g = (grupo: string) => m.rows.find((x) => x.grupo === grupo);
  const envio = g("envio");
  const ctrl = g("control");
  const excl = g("excluido");

  const nEnvio = envio?.cuantos ?? 0;
  const nControl = ctrl?.cuantos ?? 0;
  const ventaEnvio = Number(envio?.venta ?? 0);
  const ventaControl = Number(ctrl?.venta ?? 0);
  const promedioEnvio = nEnvio > 0 ? ventaEnvio / nEnvio : 0;
  const promedioControl = nControl > 0 ? ventaControl / nControl : 0;

  const minimo = await politicaNumero(db, tenantId, "analisis.min_clientes").catch(() => 30);
  const concluyente = nControl >= minimo && nEnvio >= minimo;

  const diferencia = nControl > 0 ? promedioEnvio - promedioControl : null;
  const incremental = diferencia !== null && concluyente ? diferencia * nEnvio : null;
  const costo = Number(f.costo_estimado ?? 0);
  const costoOferta = Math.abs(Number(f.impacto_margen ?? 0));
  const neto = incremental !== null ? incremental - costo - costoOferta : null;

  return {
    campanaId,
    nombre: f.nombre,
    estado: f.estado,
    simulado: proveedorMensajeria().nombre === "simulado",
    enviados: envio?.enviados ?? 0,
    // Con el simulado no hay entrega ni lectura confirmadas por el
    // proveedor. Ver el comentario del tipo.
    entregados: proveedorMensajeria().nombre === "simulado" ? null : (envio?.confirmados ?? 0),
    leidos: null,
    respondidos: envio?.respondidos ?? 0,
    excluidos: excl?.cuantos ?? 0,
    control: nControl,
    ventaEnvio,
    ventaControl,
    promedioEnvio: Math.round(promedioEnvio * 100) / 100,
    promedioControl: Math.round(promedioControl * 100) / 100,
    diferenciaPorCliente: diferencia === null ? null : Math.round(diferencia * 100) / 100,
    ventaIncremental: incremental === null ? null : Math.round(incremental * 100) / 100,
    citasEnvio: envio?.citas ?? 0,
    citasControl: ctrl?.citas ?? 0,
    costo,
    neto: neto === null ? null : Math.round(neto * 100) / 100,
    concluyente,
    lectura: lecturaDeMedicion({
      nEnvio,
      nControl,
      ventaEnvio,
      promedioEnvio,
      promedioControl,
      incremental,
      costo,
      costoOferta,
      neto,
      concluyente,
      minimo,
    }),
  };
}

function lecturaDeMedicion(d: {
  nEnvio: number;
  nControl: number;
  ventaEnvio: number;
  promedioEnvio: number;
  promedioControl: number;
  incremental: number | null;
  costo: number;
  costoOferta: number;
  neto: number | null;
  concluyente: boolean;
  minimo: number;
}): string {
  if (d.nEnvio === 0) return "Todavía no se envió nada.";

  const base =
    `Los ${d.nEnvio} que recibieron gastaron ${moneda(d.ventaEnvio)} en la ventana ` +
    `(${moneda(d.promedioEnvio)} por cliente). `;

  if (d.nControl === 0) {
    return (
      base +
      "Sin grupo de control no se puede decir cuánto de eso apareció POR la campaña: una parte " +
      "de esos clientes habría venido igual. Para medirlo, la próxima campaña necesita un " +
      "porcentaje que no reciba el mensaje."
    );
  }

  const comparacion =
    `El grupo de control —${d.nControl} clientes que no recibieron nada— gastó ` +
    `${moneda(d.promedioControl)} por cliente. `;

  if (!d.concluyente) {
    return (
      base +
      comparacion +
      `Con esos tamaños la diferencia NO ES CONCLUYENTE: hacen falta al menos ${d.minimo} ` +
      `clientes en cada grupo. El número está, pero no alcanza para decidir con él.`
    );
  }

  const incremental = d.incremental ?? 0;
  return (
    base +
    comparacion +
    `La diferencia por cliente es ${moneda(d.promedioEnvio - d.promedioControl)}, así que la ` +
    `campaña agregó alrededor de ${moneda(incremental)}. Descontando ${moneda(d.costo)} de ` +
    `envío` +
    (d.costoOferta > 0 ? ` y ${moneda(d.costoOferta)} de la oferta` : "") +
    `, el neto es ${moneda(d.neto ?? 0)}: ` +
    ((d.neto ?? 0) > 0 ? "la campaña se pagó." : "la campaña no se pagó.")
  );
}

export async function campanasDe(
  db: PoolClient,
  tenantId: string
): Promise<Campana[]> {
  const r = await db.query<{
    id: string;
    nombre: string;
    segmento_id: string | null;
    segmento: string | null;
    canal: CanalCampana;
    asunto: string | null;
    cuerpo: string;
    oferta: Oferta | null;
    desde: string;
    hasta: string | null;
    ventana_dias: number;
    control_pct: number;
    estado: EstadoCampana;
    costo_estimado: string | null;
    impacto_margen: string | null;
    creado_por: string | null;
    creada_en: Date;
    aprobada_por: string | null;
    aprobada_en: Date | null;
    autoaprobada: boolean;
    autoaprobada_motivo: string | null;
    enviada_en: Date | null;
  }>(
    `SELECT c.id, c.nombre, c.segmento_id, s.nombre AS segmento, c.canal, c.asunto, c.cuerpo,
            c.oferta, c.desde::text, c.hasta::text, c.ventana_dias, c.control_pct, c.estado,
            c.costo_estimado::text, c.impacto_margen::text,
            pc.nombre AS creado_por, c.creado_en AS creada_en,
            pa.nombre AS aprobada_por, c.aprobada_en, c.enviada_en,
            c.autoaprobada, c.autoaprobada_motivo
       FROM crm_campanas c
       LEFT JOIN crm_segmentos s ON s.id = c.segmento_id
       LEFT JOIN personas pc ON pc.id = c.creado_por
       LEFT JOIN personas pa ON pa.id = c.aprobada_por
      WHERE c.tenant_id = $1
      ORDER BY c.creado_en DESC`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    nombre: f.nombre,
    segmentoId: f.segmento_id,
    segmento: f.segmento,
    canal: f.canal,
    asunto: f.asunto,
    cuerpo: f.cuerpo,
    oferta: f.oferta,
    desde: f.desde,
    hasta: f.hasta,
    ventanaDias: f.ventana_dias,
    controlPct: f.control_pct,
    estado: f.estado,
    costoEstimado: f.costo_estimado === null ? null : Number(f.costo_estimado),
    impactoMargen: f.impacto_margen === null ? null : Number(f.impacto_margen),
    creadoPor: f.creado_por,
    creadaEn: f.creada_en.toISOString(),
    aprobadaPor: f.aprobada_por,
    aprobadaEn: f.aprobada_en ? f.aprobada_en.toISOString() : null,
    autoaprobada: f.autoaprobada,
    autoaprobadaMotivo: f.autoaprobada_motivo,
    enviadaEn: f.enviada_en ? f.enviada_en.toISOString() : null,
  }));
}

function moneda(n: number): string {
  return `₡${new Intl.NumberFormat("es-CR", { maximumFractionDigits: 0 }).format(Math.round(n))}`;
}
