import { PoolClient } from "pg";
import { registrarInteraccion } from "./interacciones";
import { puedeEnviar } from "./consentimientos";
import { emitirNotificacion } from "../notificaciones";
import { TipoCorreo, construirCorreo } from "../correos";
import { resolverMarca } from "../marcaCorreo";
import { avisoActivo } from "../notificaciones";
import { Regla, guardarSegmento } from "./segmentos";
import { descartar, marcarContactada } from "./oportunidades";
import { ETIQUETA_MODULO, Modulo, moduloHabilitado } from "../tenantModulos";
import { nombreDePila } from "../nombreDePila";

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
  oportunidadId: string
): Promise<MensajeDeOportunidad | null> {
  const o = await db.query<{
    origen: string;
    cliente: string;
    mascota: string | null;
    clinica: string;
    datos: Record<string, unknown> | null;
    fecha_limite: string | null;
  }>(
    `SELECT o.origen, p.nombre AS cliente, pa.nombre AS mascota, t.nombre AS clinica,
            o.datos, o.fecha_limite::text
       FROM crm_oportunidades o
       JOIN propietarios p ON p.id = o.propietario_id
       JOIN tenants t ON t.id = o.tenant_id
       LEFT JOIN pacientes pa ON pa.id = o.paciente_id
      WHERE o.id = $2 AND o.tenant_id = $1`,
    [tenantId, oportunidadId]
  );
  if (o.rows.length === 0) return null;
  const f = o.rows[0];

  const plantilla = await plantillaDeOportunidad(db, tenantId, f.origen);
  if (!plantilla) return null;

  const contexto = {
    cliente: f.cliente,
    mascota: f.mascota,
    clinica: f.clinica,
    fecha: fechaDelHecho(f.origen, f.datos, f.fecha_limite),
  };
  return {
    asunto: resolverVariables(plantilla.asunto, contexto),
    cuerpo: resolverVariables(plantilla.cuerpo, contexto),
  };
}


// =====================================================================
// LA PLANTILLA CONFIGURABLE DE CADA TIPO — §2 del paquete de la noche
// del 2026-11-30.
// =====================================================================
//
// QUE REEMPLAZA. «Contactar» abria un modal que solo servia para decir
// que no se podia hacer nada: los cuatro origenes fuera de
// `TIPO_POR_ORIGEN` caian en «este caso se trabaja llamando», y una fila
// sin `datos` —2 de las 19 abiertas de control sin agendar, verificado
// en la base— tampoco podia armar su correo a medida.
//
// Y habia un defecto que nadie reporto: el modal dejaba EDITAR el
// mensaje y el envio ignoraba lo editado.
//
// COMO FUNCIONA AHORA. La clinica tiene una plantilla por tipo
// (`crm_plantillas_oportunidad`, migracion 208) con asunto y cuerpo, y
// cuatro variables. El mensaje sugerido sale de ahi, se puede editar, y
// LO QUE SE MANDA ES LO QUE SE VE.
//
// LAS VARIABLES NO RESUELTAS SE BORRAN, no se dejan crudas: es la misma
// decision del job de fidelizacion. «{{fecha}}» en un correo al cliente
// es peor que una frase sin fecha.

/** El texto en sí, que es lo que necesita quien va a mandar el mensaje. */
export interface TextoDePlantilla {
  origen: string;
  asunto: string;
  cuerpo: string;
  propia: boolean;
}

/**
 * El texto MÁS de qué módulo depende, que es lo que necesita la
 * pantalla de configuración y nadie más. Separados a propósito: quien
 * va a mandar un mensaje no tiene por qué resolver una consulta de
 * módulos que no va a mirar.
 */
export interface PlantillaDeOportunidad extends TextoDePlantilla {
  /** De qué módulo sale el hecho que dispara esta oportunidad. */
  moduloRequerido: string | null;
  moduloEtiqueta: string | null;
  /** `true` si no depende de ninguno o si el suyo está encendido. */
  moduloEncendido: boolean;
}

/**
 * La plantilla de un origen: la de la clinica, o la de la plataforma.
 *
 * `null` cuando ese origen no tiene ninguna. Es lo que hace que el boton
 * «Contactar» sepa si tiene algo que ofrecer ANTES de abrirse.
 */
export async function plantillaDeOportunidad(
  db: PoolClient,
  tenantId: string,
  origen: string
): Promise<TextoDePlantilla | null> {
  const r = await db.query<{
    origen: string;
    asunto: string;
    cuerpo: string;
    propia: boolean;
  }>(
    `SELECT origen, asunto, cuerpo, (tenant_id IS NOT NULL) AS propia
       FROM crm_plantillas_oportunidad
      WHERE origen = $2 AND activa
        AND (tenant_id = $1 OR tenant_id IS NULL)
      ORDER BY tenant_id NULLS LAST
      LIMIT 1`,
    [tenantId, origen]
  );
  return r.rows[0] ?? null;
}

/** Todas, para la pantalla de configuracion. */
/**
 * De qué módulo depende cada oportunidad para EXISTIR.
 *
 * No es un permiso: es de dónde sale el hecho. «Se le está acabando»
 * lo detecta comparando lo vendido contra la duración del producto, así
 * que en una clínica sin caja ese detector nunca encuentra nada y la
 * plantilla, por buena que sea, no se va a usar nunca.
 *
 * Decirlo es mejor que esconderlo: quien entra a Notificaciones tiene
 * que entender por qué hay plantillas que no hacen nada todavía, y que
 * se van a encender solas cuando el módulo se encienda.
 */
const MODULO_QUE_LA_ALIMENTA: Record<string, Modulo | null> = {
  preventivo_vencido: null,
  preventivo_por_vencer: null,
  control_no_agendado: null,
  cambio_etapa_vida: null,
  capacidad_ociosa: null,
  recompra: "ventas",
  presupuesto_sin_convertir: "ventas",
  inventario_por_vencer: "inventario",
};

export async function plantillasDeOportunidad(
  db: PoolClient,
  tenantId: string
): Promise<PlantillaDeOportunidad[]> {
  const r = await db.query<{
    origen: string;
    asunto: string;
    cuerpo: string;
    propia: boolean;
  }>(
    `SELECT DISTINCT ON (origen) origen, asunto, cuerpo, (tenant_id IS NOT NULL) AS propia
       FROM crm_plantillas_oportunidad
      WHERE activa AND (tenant_id = $1 OR tenant_id IS NULL)
      ORDER BY origen, tenant_id NULLS LAST`,
    [tenantId]
  );

  const filas: PlantillaDeOportunidad[] = [];
  for (const fila of r.rows) {
    const modulo = MODULO_QUE_LA_ALIMENTA[fila.origen] ?? null;
    filas.push({
      ...fila,
      moduloRequerido: modulo,
      moduloEtiqueta: modulo ? ETIQUETA_MODULO[modulo] : null,
      // Se resuelve acá, en el servidor, y no en la pantalla: la
      // pantalla tendría que pedir la lista de módulos por su cuenta y
      // ese pedido es justamente el que no queremos hacer.
      moduloEncendido: modulo ? await moduloHabilitado(db, tenantId, modulo) : true,
    });
  }
  return filas;
}

export async function guardarPlantillaDeOportunidad(
  db: PoolClient,
  tenantId: string,
  personaId: string | null,
  datos: { origen: string; asunto: string; cuerpo: string }
): Promise<void> {
  if (datos.asunto.trim().length < 3) {
    throw new Error("El asunto no puede quedar vacio.");
  }
  if (datos.cuerpo.trim().length < 10) {
    throw new Error("El mensaje no puede quedar vacio.");
  }
  await db.query(
    `INSERT INTO crm_plantillas_oportunidad
       (tenant_id, origen, asunto, cuerpo, actualizado_por, actualizado_en)
     VALUES ($1,$2,$3,$4,$5,now())
     ON CONFLICT (tenant_id, origen) WHERE tenant_id IS NOT NULL
     DO UPDATE SET asunto = EXCLUDED.asunto, cuerpo = EXCLUDED.cuerpo,
                   actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`,
    [tenantId, datos.origen, datos.asunto.trim(), datos.cuerpo.trim(), personaId]
  );
}

/** Las variables de la plantilla, resueltas con el hecho y el cliente. */
export function resolverVariables(
  texto: string,
  d: {
    cliente: string;
    mascota: string | null;
    clinica: string;
    fecha: string | null;
  }
): string {
  return texto
    .replace(/\{\{cliente\}\}/g, d.cliente)
    .replace(/\{\{mascota\}\}/g, d.mascota ?? "su mascota")
    .replace(/\{\{clinica\}\}/g, d.clinica)
    .replace(/\{\{fecha\}\}/g, d.fecha ?? "")
    // Lo que no se pudo resolver se borra. Ver la nota de arriba.
    .replace(/\{\{[a-z_]+\}\}/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** La fecha del hecho, para la variable: la que cada origen tenga. */
export function fechaDelHecho(
  origen: string,
  datos: Record<string, unknown> | null,
  fechaLimite: string | null
): string | null {
  const texto = (k: string) =>
    datos && typeof datos[k] === "string" ? (datos[k] as string) : null;
  const cruda =
    texto("propuesto") ?? texto("vence") ?? texto("seAcaba") ?? fechaLimite ?? null;
  if (!cruda) return null;
  const m = cruda.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : cruda;
}

export interface ResultadoContacto {
  enviado: boolean;
  motivo?: string;
  asunto: string;
}

export async function contactarPorCorreo(
  db: PoolClient,
  tenantId: string,
  datos: {
    oportunidadId: string;
    /** Lo que la persona dejo escrito. Si viene, es lo que se manda. */
    mensaje?: string | null;
    asunto?: string | null;
    personaId: string | null;
  }
): Promise<ResultadoContacto> {
  const o = await db.query<{
    propietario_id: string;
    paciente_id: string | null;
    origen: string;
    titulo: string;
    estado: string;
  }>(
    `SELECT o.propietario_id, o.paciente_id, o.origen, o.titulo, o.estado
       FROM crm_oportunidades o
      WHERE o.id = $2 AND o.tenant_id = $1`,
    [tenantId, datos.oportunidadId]
  );
  if (o.rows.length === 0) throw new Error("Esa oportunidad no existe en esta clínica.");
  const op = o.rows[0];
  if (op.estado !== "detectada" && op.estado !== "contactada") {
    throw new Error(`Esa oportunidad está «${op.estado}»: no se le manda nada.`);
  }

  // EL MENSAJE: el de la plantilla, o el que la persona escribió. Antes
  // esto se ignoraba —el modal dejaba editar y salía la plantilla—, que
  // es la clase de defecto que nadie reporta porque el correo se va y
  // nadie vuelve a mirarlo.
  const sugerido = await mensajeSugerido(db, tenantId, datos.oportunidadId);
  if (!sugerido) {
    return {
      enviado: false,
      motivo:
        `Las oportunidades de tipo «${op.origen}» no tienen un mensaje configurado. Se escribe ` +
        `en Administración › Notificaciones › Mensajes de las oportunidades, o trabájelo ` +
        `llamando con «Llamar y registrar el resultado».`,
      asunto: op.titulo,
    };
  }
  const asunto = (datos.asunto ?? "").trim() || sugerido.asunto;
  const cuerpo = (datos.mensaje ?? "").trim() || sugerido.cuerpo;

  // EL INTERRUPTOR DEL AVISO AUTOMATICO NO GOBIERNA ESTO, y es un cambio
  // de criterio del §2 del paquete de la noche del 2026-11-30.
  //
  // Antes el boton exigia que el aviso de ese tipo estuviera encendido,
  // con este argumento: «si el boton mandara con el aviso apagado, el
  // interruptor de la clinica valdria solo de noche». El argumento era
  // bueno y la conclusion estaba mal, porque seis de los siete avisos
  // nacen APAGADOS: el boton fallaba para casi todas las clinicas, y eso
  // es el mismo callejon sin salida que se vino a arreglar.
  //
  // Son dos decisiones distintas. El interruptor dice «mandenlo solo»;
  // esto es una persona mirando una oportunidad y decidiendo escribirle
  // a un cliente ahora. Lo que las dos comparten —y lo unico que no se
  // puede saltear— es el consentimiento, que es del cliente y no de la
  // clinica.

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
    tipo: "oportunidad_contacto",
  });
  if (!veredicto.puede) {
    return {
      enviado: false,
      motivo: veredicto.explicacion ?? veredicto.motivo ?? "No se puede contactar.",
      asunto,
    };
  }

  const nombres = await db.query<{ cliente: string; mascota: string | null }>(
    `SELECT p.nombre AS cliente, pa.nombre AS mascota
       FROM crm_oportunidades o
       JOIN propietarios p ON p.id = o.propietario_id
       LEFT JOIN pacientes pa ON pa.id = o.paciente_id
      WHERE o.id = $1`,
    [datos.oportunidadId]
  );

  await emitirNotificacion(db, {
    tenantId,
    // UN TIPO PROPIO (migración 208): el cuerpo lo escribió la clínica,
    // así que la plantilla del correo solo lo envuelve —el mismo molde
    // que los seis de fidelización—. Con el tipo a medida, el texto
    // editado no habría llegado: esa plantilla arma el cuerpo sola.
    tipo: "oportunidad_contacto",
    destinatarioTipo: "propietario",
    destinatarioId: op.propietario_id,
    pacienteId: op.paciente_id,
    asunto,
    contenido: cuerpo,
    datosCorreo: {
      nombreCliente: nombreDePila(nombres.rows[0]?.cliente),
      nombrePaciente: nombres.rows[0]?.mascota ?? "su mascota",
      asunto,
      cuerpo,
      enlace: null,
    } as never,
  });

  if (op.estado === "detectada") {
    await marcarContactada(
      db,
      tenantId,
      datos.oportunidadId,
      datos.personaId,
      "Correo con el mensaje de la oportunidad"
    );
  }
  return { enviado: true, asunto };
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
