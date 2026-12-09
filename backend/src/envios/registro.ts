import { PoolClient } from "pg";
import { origenDelTipo } from "../correos";
import { etiquetaDeTipoDeEnvio } from "./etiquetas";

// ---------------------------------------------------------------------
// EL REGISTRO ÚNICO DE ENVÍOS A CLIENTES (punto 25)
//
// Un solo lugar donde ver todo lo que se le mandó a un cliente, sin
// importar qué lo originó.
//
// ---------------------------------------------------------------------
// POR QUÉ SE CALCULA Y NO SE COPIA
// ---------------------------------------------------------------------
//
// No hay tabla «envios». `correos_enviados` YA ES el registro del
// correo: todo correo pasa por `enviarCorreoTransaccional`, que escribe
// una fila por intento —salga, se simule o falle—. Y lo que no es correo
// tiene su propia tabla.
//
// Una tabla nueva que los juntara sería el mismo dato en dos lugares,
// mantenido desde seis caminos de escritura. Acá se unen al LEER, que es
// cuando hace falta que estén juntos.
//
// ---------------------------------------------------------------------
// CÓMO SE EVITA CONTAR DOS VECES EL MISMO ENVÍO
// ---------------------------------------------------------------------
//
// Un recordatorio de cita existe en DOS tablas: en `notificaciones` (el
// aviso, con su contenido y su paciente) y en `correos_enviados` (el
// correo que salió), unidas por `notificaciones.correo_enviado_id`. Lo
// mismo un mensaje del CRM.
//
// La regla: **una fila por correo**, tomada de `correos_enviados`, y lo
// que sepan las otras tablas se le AGREGA con un LEFT JOIN. Más las
// filas de los canales que no son correo (el WhatsApp asistido, y los
// avisos cuyo canal no era correo).
//
// Así, sumar las filas del registro da la cantidad de mensajes que
// salieron, que es lo que la clínica quiere contar.
//
// ---------------------------------------------------------------------
// LO QUE TODAVÍA NO ENTRA, Y POR QUÉ
// ---------------------------------------------------------------------
//
// El PUSH de la app del cliente. Sus tablas (`app_cli_*`) viven en la
// rama de la app y **no existen en producción**: consultarlas acá haría
// que esta pantalla fallara con «relation does not exist». Cuando esa
// rama se una, entra por `FUENTES` de abajo y por ningún otro lado.
// ---------------------------------------------------------------------

export type GrupoDeEnvio = "servicio" | "comercial" | "transaccional" | "interno";

/**
 * A qué grupo pertenece cada origen.
 *
 * TRES GRUPOS PORQUE SON TRES CONVERSACIONES DISTINTAS: lo que la
 * clínica le debe al paciente (servicio), lo que le ofrece (comercial) y
 * lo que la ley o el sistema exigen (transaccional). Mezclarlos haría
 * que «le escribimos mucho» no se pudiera contestar: cuatro
 * recordatorios de vacuna no son cuatro promociones.
 */
const GRUPO_POR_ORIGEN: Record<string, GrupoDeEnvio> = {
  aviso_automatico: "servicio",
  encuesta: "servicio",
  documento: "servicio",
  campana: "comercial",
  fidelizacion: "comercial",
  facturacion: "transaccional",
  acceso: "transaccional",
  suscripcion: "transaccional",
  interno: "interno",
  otro: "transaccional",
};

export function grupoDeOrigen(origen: string | null): GrupoDeEnvio {
  return GRUPO_POR_ORIGEN[origen ?? "otro"] ?? "transaccional";
}

export interface EnvioDelRegistro {
  /** De qué tabla salió la fila. Hace falta para pedir su contenido. */
  fuente: "correo" | "whatsapp_asistido" | "aviso";
  id: string;
  enviadoEn: string;
  tipo: string;
  /** El nombre que lee una persona. */
  tipoEtiqueta: string;
  origen: string;
  grupo: GrupoDeEnvio;
  canal: string;
  estado: string;
  error: string | null;
  asunto: string | null;
  destinatario: string | null;
  propietarioId: string | null;
  propietario: string | null;
  /** El cliente se resolvió por la dirección de correo, no por su id. */
  propietarioPorCorreo: boolean;
  pacienteId: string | null;
  paciente: string | null;
  /** Hay contenido guardado que se puede abrir. */
  tieneContenido: boolean;
  purgadoEn: string | null;
  /** La campaña, cuando el envío salió de una. */
  campana: string | null;
  abiertoEn: string | null;
  rebotadoEn: string | null;
}

export interface FiltrosDeEnvios {
  desde?: string | null;
  hasta?: string | null;
  tipo?: string | null;
  origen?: string | null;
  grupo?: GrupoDeEnvio | null;
  canal?: string | null;
  estado?: string | null;
  propietarioId?: string | null;
  pacienteId?: string | null;
  /** Busca por nombre de cliente, de mascota o dirección de correo. */
  texto?: string | null;
  pagina?: number;
  porPagina?: number;
}

/**
 * La consulta que une las tres fuentes.
 *
 * Se escribe una vez y la usan el listado, el resumen y la exportación:
 * tres consultas distintas serían tres definiciones de «un envío», y el
 * día que no coincidieran nadie sabría cuál creer.
 */
const SQL_ENVIOS = `
  WITH correo AS (
    SELECT 'correo'::text              AS fuente,
           e.id,
           e.enviado_en,
           e.tipo,
           COALESCE(e.origen, 'otro')  AS origen,
           'correo'::text              AS canal,
           e.resultado                 AS estado,
           e.error,
           e.asunto,
           e.destinatario,
           -- EL CLIENTE: el que el remitente pasó; si no lo pasó, el que
           -- coincide por dirección de correo, y la bandera lo dice.
           COALESCE(e.propietario_id, pc.id) AS propietario_id,
           (e.propietario_id IS NULL AND pc.id IS NOT NULL) AS propietario_por_correo,
           COALESCE(e.paciente_id, n.paciente_id) AS paciente_id,
           -- El contenido vive en el aviso o en el mensaje del CRM: el
           -- correo guarda el asunto, no el cuerpo.
           (n.contenido IS NOT NULL OR cm.contenido IS NOT NULL) AS tiene_contenido,
           COALESCE(n.contenido_purgado_en, cm.contenido_purgado_en, e.contenido_purgado_en)
             AS purgado_en,
           camp.nombre                 AS campana,
           NULL::timestamptz           AS abierto_en,
           e.rebotado_en
      FROM correos_enviados e
      LEFT JOIN notificaciones n ON n.correo_enviado_id = e.id
      LEFT JOIN crm_mensajes cm ON cm.correo_enviado_id = e.id
      LEFT JOIN crm_campana_destinatarios cd ON cd.mensaje_id = cm.id
      LEFT JOIN crm_campanas camp ON camp.id = cd.campana_id
      LEFT JOIN propietarios pc ON lower(pc.email) = lower(e.destinatario)
                                AND pc.tenant_id = e.tenant_id
     WHERE e.tenant_id = $1
  ),
  avisos_sin_correo AS (
    -- LOS AVISOS QUE NO SALIERON POR CORREO: WhatsApp, push, o los que
    -- quedaron bloqueados antes de enviarse. Están en el registro porque
    -- la pregunta «qué se le mandó a este cliente» incluye «y qué no se
    -- le pudo mandar, y por qué».
    SELECT 'aviso'::text               AS fuente,
           n.id,
           COALESCE(n.enviada_en, n.creado_en) AS enviado_en,
           n.tipo,
           'aviso_automatico'::text    AS origen,
           COALESCE(n.canal, 'correo') AS canal,
           n.estado,
           n.error,
           n.asunto,
           NULL::varchar               AS destinatario,
           CASE WHEN n.destinatario_tipo = 'propietario' THEN n.destinatario_id END
             AS propietario_id,
           false                       AS propietario_por_correo,
           n.paciente_id,
           (n.contenido IS NOT NULL)   AS tiene_contenido,
           n.contenido_purgado_en      AS purgado_en,
           NULL::varchar               AS campana,
           NULL::timestamptz           AS abierto_en,
           NULL::timestamptz           AS rebotado_en
      FROM notificaciones n
     WHERE n.tenant_id = $1 AND n.correo_enviado_id IS NULL
  ),
  whatsapp AS (
    SELECT 'whatsapp_asistido'::text   AS fuente,
           w.id,
           COALESCE(w.enviado_en, w.creado_en) AS enviado_en,
           w.tipo,
           'aviso_automatico'::text    AS origen,
           'whatsapp_asistido'::text   AS canal,
           w.estado,
           w.nota_omision              AS error,
           NULL::text                  AS asunto,
           w.telefono_e164             AS destinatario,
           w.propietario_id,
           false                       AS propietario_por_correo,
           w.paciente_id,
           (w.texto IS NOT NULL)       AS tiene_contenido,
           w.texto_purgado_en          AS purgado_en,
           NULL::varchar               AS campana,
           w.abierto_en,
           NULL::timestamptz           AS rebotado_en
      FROM wa_envios w
     WHERE w.tenant_id = $1
  ),
  todo AS (
    SELECT * FROM correo
    UNION ALL SELECT * FROM avisos_sin_correo
    UNION ALL SELECT * FROM whatsapp
  )
  SELECT t.*,
         pr.nombre AS propietario,
         pa.nombre AS paciente
    FROM todo t
    LEFT JOIN propietarios pr ON pr.id = t.propietario_id
    LEFT JOIN pacientes pa ON pa.id = t.paciente_id
`;

interface FilaCruda {
  fuente: "correo" | "whatsapp_asistido" | "aviso";
  id: string;
  enviado_en: string;
  tipo: string;
  origen: string;
  canal: string;
  estado: string;
  error: string | null;
  asunto: string | null;
  destinatario: string | null;
  propietario_id: string | null;
  propietario_por_correo: boolean;
  paciente_id: string | null;
  tiene_contenido: boolean;
  purgado_en: string | null;
  campana: string | null;
  abierto_en: string | null;
  rebotado_en: string | null;
  propietario: string | null;
  paciente: string | null;
}

function aEnvio(f: FilaCruda): EnvioDelRegistro {
  const origen = f.origen ?? "otro";
  return {
    fuente: f.fuente,
    id: f.id,
    enviadoEn: f.enviado_en,
    tipo: f.tipo,
    tipoEtiqueta: etiquetaDeTipoDeEnvio(f.tipo),
    origen,
    grupo: grupoDeOrigen(origen),
    canal: f.canal,
    estado: f.estado,
    error: f.error,
    asunto: f.asunto,
    destinatario: f.destinatario,
    propietarioId: f.propietario_id,
    propietario: f.propietario,
    propietarioPorCorreo: f.propietario_por_correo === true,
    pacienteId: f.paciente_id,
    paciente: f.paciente,
    tieneContenido: f.tiene_contenido === true,
    purgadoEn: f.purgado_en,
    campana: f.campana,
    abiertoEn: f.abierto_en,
    rebotadoEn: f.rebotado_en,
  };
}

/** Las condiciones del filtro, compartidas por el listado y el resumen. */
function condiciones(
  filtros: FiltrosDeEnvios,
  valores: unknown[]
): string {
  const partes: string[] = [];
  const agregar = (sql: string, valor: unknown) => {
    valores.push(valor);
    // TODAS las ocurrencias: el filtro de texto usa el mismo parámetro
    // cuatro veces (cliente, mascota, dirección y asunto), y con un
    // `replace` simple las otras tres quedaban con «$n» literal.
    partes.push(sql.split("$n").join(`$${valores.length}`));
  };
  if (filtros.desde) agregar("t.enviado_en >= $n::timestamptz", filtros.desde);
  if (filtros.hasta) agregar("t.enviado_en < ($n::date + 1)", filtros.hasta);
  if (filtros.tipo) agregar("t.tipo = $n", filtros.tipo);
  if (filtros.origen) agregar("t.origen = $n", filtros.origen);
  if (filtros.canal) agregar("t.canal = $n", filtros.canal);
  if (filtros.estado) agregar("t.estado = $n", filtros.estado);
  if (filtros.propietarioId) agregar("t.propietario_id = $n", filtros.propietarioId);
  if (filtros.pacienteId) agregar("t.paciente_id = $n", filtros.pacienteId);
  if (filtros.texto) {
    agregar(
      "(pr.nombre ILIKE '%' || $n || '%' OR pa.nombre ILIKE '%' || $n || '%' " +
        "OR t.destinatario ILIKE '%' || $n || '%' OR t.asunto ILIKE '%' || $n || '%')",
      filtros.texto
    );
  }
  // EL GRUPO SE FILTRA POR SUS ORÍGENES, no con una columna calculada:
  // la correspondencia vive en `GRUPO_POR_ORIGEN`, una sola vez, y acá
  // se usa esa misma lista.
  if (filtros.grupo) {
    const origenes = Object.keys(GRUPO_POR_ORIGEN).filter(
      (o) => GRUPO_POR_ORIGEN[o] === filtros.grupo
    );
    valores.push(origenes);
    partes.push(`t.origen = ANY($${valores.length}::text[])`);
  }
  return partes.length > 0 ? `WHERE ${partes.join(" AND ")}` : "";
}

export interface PaginaDeEnvios {
  envios: EnvioDelRegistro[];
  total: number;
  pagina: number;
  porPagina: number;
}

export async function listarEnvios(
  db: PoolClient,
  tenantId: string,
  filtros: FiltrosDeEnvios = {}
): Promise<PaginaDeEnvios> {
  const porPagina = Math.min(Math.max(filtros.porPagina ?? 50, 1), 500);
  const pagina = Math.max(filtros.pagina ?? 0, 0);

  const valores: unknown[] = [tenantId];
  const where = condiciones(filtros, valores);

  // Se cuenta sobre la MISMA subconsulta y con el MISMO filtro que el
  // listado: un total calculado de otra forma sería otro total.
  const cuenta = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM (${SQL_ENVIOS} ${where}) q`,
    valores
  );

  valores.push(porPagina, pagina * porPagina);
  const r = await db.query<FilaCruda>(
    `${SQL_ENVIOS} ${where}
      ORDER BY t.enviado_en DESC NULLS LAST
      LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
    valores
  );

  return {
    envios: r.rows.map(aEnvio),
    total: Number(cuenta.rows[0].n),
    pagina,
    porPagina,
  };
}

export interface ResumenDeEnvios {
  enviados: number;
  simulados: number;
  fallidos: number;
  rebotados: number;
  /** Cuántos no se pudieron atribuir a un cliente. */
  sinCliente: number;
  porGrupo: Array<{ grupo: GrupoDeEnvio; n: number }>;
}

export async function resumenDeEnvios(
  db: PoolClient,
  tenantId: string,
  filtros: FiltrosDeEnvios = {}
): Promise<ResumenDeEnvios> {
  const valores: unknown[] = [tenantId];
  const where = condiciones(filtros, valores);
  const r = await db.query<{
    estado: string;
    origen: string;
    rebotados: string;
    sin_cliente: string;
    n: string;
  }>(
    `SELECT t.estado, t.origen,
            count(*)::text AS n,
            count(*) FILTER (WHERE t.rebotado_en IS NOT NULL)::text AS rebotados,
            count(*) FILTER (WHERE t.propietario_id IS NULL)::text AS sin_cliente
       FROM (${SQL_ENVIOS} ${where}) t
      GROUP BY t.estado, t.origen`,
    valores
  );

  const resumen: ResumenDeEnvios = {
    enviados: 0,
    simulados: 0,
    fallidos: 0,
    rebotados: 0,
    sinCliente: 0,
    porGrupo: [],
  };
  const porGrupo = new Map<GrupoDeEnvio, number>();
  for (const f of r.rows) {
    const n = Number(f.n);
    // LOS ESTADOS DE LAS TRES FUENTES NO SE LLAMAN IGUAL, y traducirlos
    // acá es más honesto que forzar un vocabulario común en la base: en
    // `correos_enviados` es `enviado`, en `notificaciones` es `enviada`,
    // y el WhatsApp asistido tiene `omitido` y `vencido`, que no son
    // fallos del sistema sino decisiones de una persona.
    if (f.estado === "enviado" || f.estado === "enviada" || f.estado === "asistida") {
      resumen.enviados += n;
    } else if (f.estado === "simulado" || f.estado === "simulada") {
      resumen.simulados += n;
    } else if (f.estado === "fallido" || f.estado === "fallida") {
      resumen.fallidos += n;
    } else if (f.estado === "frenado") {
      // FRENADO NO ES FALLIDO (migración 282). Se decidió no mandarlo
      // —clínica de demostración, avisos apagados—, así que cuenta con
      // los simulados: la pregunta que contesta este número es «¿está
      // llegando el correo?», y un freno deliberado no la responde con
      // un no.
      resumen.simulados += n;
    }
    resumen.rebotados += Number(f.rebotados);
    resumen.sinCliente += Number(f.sin_cliente);
    const g = grupoDeOrigen(f.origen);
    porGrupo.set(g, (porGrupo.get(g) ?? 0) + n);
  }
  resumen.porGrupo = [...porGrupo.entries()]
    .map(([grupo, n]) => ({ grupo, n }))
    .sort((a, b) => b.n - a.n);
  return resumen;
}

/**
 * El contenido de un envío, cuando se guardó y no se purgó.
 *
 * NO SE RECONSTRUYE DESDE LA PLANTILLA. Un correo armado hoy con los
 * datos de hoy no es el que se mandó hace un año: mostrarlo como si lo
 * fuera sería mentir sobre lo que el cliente leyó.
 */
export async function contenidoDelEnvio(
  db: PoolClient,
  tenantId: string,
  fuente: string,
  id: string
): Promise<{
  asunto: string | null;
  contenido: string | null;
  purgadoEn: string | null;
  motivoSinContenido: string | null;
}> {
  if (fuente === "aviso") {
    const r = await db.query<{ asunto: string; contenido: string; purgado: string | null }>(
      `SELECT asunto, contenido, contenido_purgado_en::text AS purgado
         FROM notificaciones WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    const f = r.rows[0];
    if (!f) throw new Error("Ese envío no existe.");
    return {
      asunto: f.asunto,
      contenido: f.contenido,
      purgadoEn: f.purgado,
      motivoSinContenido: f.contenido ? null : f.purgado ? "purgado" : "no_guardado",
    };
  }
  if (fuente === "whatsapp_asistido") {
    const r = await db.query<{ texto: string; purgado: string | null }>(
      `SELECT texto, texto_purgado_en::text AS purgado
         FROM wa_envios WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId]
    );
    const f = r.rows[0];
    if (!f) throw new Error("Ese envío no existe.");
    return {
      asunto: null,
      contenido: f.texto,
      purgadoEn: f.purgado,
      motivoSinContenido: f.texto ? null : f.purgado ? "purgado" : "no_guardado",
    };
  }

  // El correo: el cuerpo está en el aviso o en el mensaje del CRM que lo
  // originó. Un correo sin ninguno de los dos —un comprobante, un
  // certificado— guardó su asunto y su adjunto, no su cuerpo.
  const r = await db.query<{
    asunto: string | null;
    contenido: string | null;
    purgado: string | null;
    tipo: string;
  }>(
    `SELECT e.asunto,
            COALESCE(n.contenido, cm.contenido) AS contenido,
            COALESCE(n.contenido_purgado_en, cm.contenido_purgado_en,
                     e.contenido_purgado_en)::text AS purgado,
            e.tipo
       FROM correos_enviados e
       LEFT JOIN notificaciones n ON n.correo_enviado_id = e.id
       LEFT JOIN crm_mensajes cm ON cm.correo_enviado_id = e.id
      WHERE e.id = $1 AND e.tenant_id = $2`,
    [id, tenantId]
  );
  const f = r.rows[0];
  if (!f) throw new Error("Ese envío no existe.");
  return {
    asunto: f.asunto,
    contenido: f.contenido,
    purgadoEn: f.purgado,
    motivoSinContenido: f.contenido ? null : f.purgado ? "purgado" : "no_guardado",
  };
}

/** Los tipos y orígenes que esta clínica tiene de verdad, para el filtro. */
export async function opcionesDeFiltro(
  db: PoolClient,
  tenantId: string
): Promise<{
  tipos: Array<{ tipo: string; etiqueta: string; n: number }>;
  origenes: Array<{ origen: string; grupo: GrupoDeEnvio; n: number }>;
  canales: string[];
  estados: string[];
}> {
  const r = await db.query<{ tipo: string; origen: string; canal: string; estado: string; n: string }>(
    `SELECT t.tipo, t.origen, t.canal, t.estado, count(*)::text AS n
       FROM (${SQL_ENVIOS}) t
      GROUP BY t.tipo, t.origen, t.canal, t.estado`,
    [tenantId]
  );
  const tipos = new Map<string, number>();
  const origenes = new Map<string, number>();
  const canales = new Set<string>();
  const estados = new Set<string>();
  for (const f of r.rows) {
    const n = Number(f.n);
    tipos.set(f.tipo, (tipos.get(f.tipo) ?? 0) + n);
    origenes.set(f.origen, (origenes.get(f.origen) ?? 0) + n);
    canales.add(f.canal);
    estados.add(f.estado);
  }
  return {
    tipos: [...tipos.entries()]
      .map(([tipo, n]) => ({ tipo, etiqueta: etiquetaDeTipoDeEnvio(tipo), n }))
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, "es")),
    origenes: [...origenes.entries()]
      .map(([origen, n]) => ({ origen, grupo: grupoDeOrigen(origen), n }))
      .sort((a, b) => b.n - a.n),
    canales: [...canales].sort(),
    estados: [...estados].sort(),
  };
}

/** El origen que le corresponde a un tipo. Reexportado para el verificador. */
export { origenDelTipo };
