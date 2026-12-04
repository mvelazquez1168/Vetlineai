import { PoolClient } from "pg";
import { randomBytes } from "crypto";
import { predicado } from "../crm/segmentos";
import { registrarInteraccion } from "../crm/interacciones";

// ---------------------------------------------------------------------
// COMPARTE Y GANA — prompt 17b.
//
// El reto: el cliente comparte las publicaciones de la clínica y, al
// llegar a una meta en un período, gana un premio.
//
// ---------------------------------------------------------------------
// TRES DECISIONES QUE EXPLICAN TODO EL ARCHIVO
// ---------------------------------------------------------------------
//
// 1. EL PERÍODO SE CALCULA, NO SE GUARDA EN UNA TABLA. `inicioDelPeriodo`
//    de una fecha es una función pura; cada fila que pertenece a un
//    período lleva ese `periodo_inicio`. Una tabla de períodos exigiría
//    que alguien creara la fila del mes que viene antes de la medianoche
//    del 31, y el reto se quedaría quieto esa noche.
//
// 2. UN COMPARTIDO NO SUMA POR TOCAR EL BOTÓN. Tocar «Compartir» abre un
//    menú; no prueba que se publicó nada. Suma cuando el enlace recibe
//    la primera visita de OTRA persona desde Instagram o WhatsApp. Hasta
//    entonces el compartido existe en estado `esperando`, y la app se lo
//    dice al cliente con esas palabras.
//
// 3. EL PREMIO ES UN `fid_beneficios`. No se construye un segundo motor
//    de beneficios: la caja ya sabe aplicar una fila de esa tabla, el
//    tablero ya la suma y `costoDeBeneficios.ts` ya es el único lugar
//    que la cuenta. Lo que no cabía ahí vive en `app_premios`.
// ---------------------------------------------------------------------

export type Periodo = "semanal" | "mensual" | "trimestral";
export type ClaseDeReto = "compartir" | "seguir_instagram";
export type TipoDePremio = "servicio" | "producto" | "descuento" | "credito";

export interface Reto {
  id: string;
  nombre: string;
  clase: ClaseDeReto;
  periodo: Periodo;
  desde: string;
  hasta: string | null;
  meta: number;
  publicaciones: "todas" | "lista";
  premioTipo: TipoDePremio;
  premioEtiqueta: string;
  premioServicioId: string | null;
  premioProductoId: string | null;
  premioUnidades: number | null;
  premioPatrocinioId: string | null;
  premioPorcentaje: number | null;
  premioMonto: number | null;
  cupoPeriodo: number | null;
  topePorCliente: number;
  diasParaCanjear: number;
  vencidoLiberaCupo: boolean;
  participan: "todos" | "segmento";
  segmentoId: string | null;
  reglamentoTexto: string | null;
  reglamentoPdf: string | null;
  activo: boolean;
}

// ---------------------------------------------------------------------
// EL PERÍODO
// ---------------------------------------------------------------------

/** El lunes de la semana de `f`. La semana empieza el lunes. */
function lunesDe(f: Date): Date {
  const d = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate()));
  // getUTCDay(): 0 = domingo. El lunes es 1, y el domingo pertenece a la
  // semana que empezó seis días antes, no a la que empieza mañana.
  const corrimiento = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - corrimiento);
  return d;
}

function aFecha(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * El primer día del período al que pertenece `fecha` (YYYY-MM-DD).
 *
 * El trimestre es natural —enero, abril, julio, octubre— y no «tres
 * meses desde que arrancó el reto»: la clínica piensa en trimestres del
 * calendario, y un reto creado el 14 de febrero con trimestres propios
 * reiniciaría el 14 de mayo, que no es una fecha que nadie espere.
 */
export function inicioDelPeriodo(periodo: Periodo, fecha: string): string {
  const f = new Date(`${fecha}T12:00:00Z`);
  if (periodo === "semanal") return aFecha(lunesDe(f));
  if (periodo === "mensual") {
    return aFecha(new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 1)));
  }
  const trimestre = Math.floor(f.getUTCMonth() / 3) * 3;
  return aFecha(new Date(Date.UTC(f.getUTCFullYear(), trimestre, 1)));
}

/** El día en que el período vuelve a empezar. */
export function inicioDelSiguiente(periodo: Periodo, fecha: string): string {
  const i = new Date(`${inicioDelPeriodo(periodo, fecha)}T12:00:00Z`);
  if (periodo === "semanal") i.setUTCDate(i.getUTCDate() + 7);
  else if (periodo === "mensual") i.setUTCMonth(i.getUTCMonth() + 1);
  else i.setUTCMonth(i.getUTCMonth() + 3);
  return aFecha(i);
}

const ETIQUETA_PERIODO: Record<Periodo, string> = {
  semanal: "esta semana",
  mensual: "este mes",
  trimestral: "este trimestre",
};

export function cuandoSeReinicia(periodo: Periodo, fecha: string): string {
  return inicioDelSiguiente(periodo, fecha);
}

export function etiquetaDelPeriodo(periodo: Periodo): string {
  return ETIQUETA_PERIODO[periodo];
}

// ---------------------------------------------------------------------
// LEER RETOS
// ---------------------------------------------------------------------

const CAMPOS = `id, nombre, clase, periodo, desde::text, hasta::text, meta, publicaciones,
                premio_tipo, premio_etiqueta, premio_servicio_id, premio_producto_id,
                premio_unidades, premio_patrocinio_id, premio_porcentaje::text,
                premio_monto::text, cupo_periodo, tope_por_cliente, dias_para_canjear,
                vencido_libera_cupo, participan, segmento_id, reglamento_texto,
                reglamento_pdf, activo`;

interface FilaReto {
  id: string;
  nombre: string;
  clase: ClaseDeReto;
  periodo: Periodo;
  desde: string;
  hasta: string | null;
  meta: number;
  publicaciones: "todas" | "lista";
  premio_tipo: TipoDePremio;
  premio_etiqueta: string;
  premio_servicio_id: string | null;
  premio_producto_id: string | null;
  premio_unidades: number | null;
  premio_patrocinio_id: string | null;
  premio_porcentaje: string | null;
  premio_monto: string | null;
  cupo_periodo: number | null;
  tope_por_cliente: number;
  dias_para_canjear: number;
  vencido_libera_cupo: boolean;
  participan: "todos" | "segmento";
  segmento_id: string | null;
  reglamento_texto: string | null;
  reglamento_pdf: string | null;
  activo: boolean;
}

function aReto(f: FilaReto): Reto {
  return {
    id: f.id,
    nombre: f.nombre,
    clase: f.clase,
    periodo: f.periodo,
    desde: f.desde,
    hasta: f.hasta,
    meta: Number(f.meta),
    publicaciones: f.publicaciones,
    premioTipo: f.premio_tipo,
    premioEtiqueta: f.premio_etiqueta,
    premioServicioId: f.premio_servicio_id,
    premioProductoId: f.premio_producto_id,
    premioUnidades: f.premio_unidades === null ? null : Number(f.premio_unidades),
    premioPatrocinioId: f.premio_patrocinio_id,
    premioPorcentaje: f.premio_porcentaje === null ? null : Number(f.premio_porcentaje),
    premioMonto: f.premio_monto === null ? null : Number(f.premio_monto),
    cupoPeriodo: f.cupo_periodo === null ? null : Number(f.cupo_periodo),
    topePorCliente: Number(f.tope_por_cliente),
    diasParaCanjear: Number(f.dias_para_canjear),
    vencidoLiberaCupo: f.vencido_libera_cupo === true,
    participan: f.participan,
    segmentoId: f.segmento_id,
    reglamentoTexto: f.reglamento_texto,
    reglamentoPdf: f.reglamento_pdf,
    activo: f.activo === true,
  };
}

export async function verReto(
  db: PoolClient,
  tenantId: string,
  id: string
): Promise<Reto | null> {
  const r = await db.query<FilaReto>(
    `SELECT ${CAMPOS} FROM app_retos WHERE id = $1 AND tenant_id = $2`,
    [id, tenantId]
  );
  return r.rows[0] ? aReto(r.rows[0]) : null;
}

export async function listarRetos(db: PoolClient, tenantId: string): Promise<Reto[]> {
  const r = await db.query<FilaReto>(
    `SELECT ${CAMPOS} FROM app_retos WHERE tenant_id = $1 ORDER BY activo DESC, desde DESC`,
    [tenantId]
  );
  return r.rows.map(aReto);
}

/** Los que están vivos hoy: activos y dentro de su vigencia. */
export async function retosVigentes(
  db: PoolClient,
  tenantId: string,
  hoy: string,
  clase?: ClaseDeReto
): Promise<Reto[]> {
  const r = await db.query<FilaReto>(
    `SELECT ${CAMPOS} FROM app_retos
      WHERE tenant_id = $1 AND activo
        AND desde <= $2::date AND (hasta IS NULL OR hasta >= $2::date)
        AND ($3::varchar IS NULL OR clase = $3)
      ORDER BY desde`,
    [tenantId, hoy, clase ?? null]
  );
  return r.rows.map(aReto);
}

// ---------------------------------------------------------------------
// ¿PARTICIPA ESTE CLIENTE?
// ---------------------------------------------------------------------

/**
 * Sí cuando el reto es para todos, o cuando el cliente cae dentro del
 * segmento del CRM. Es el MISMO `predicado()` que usan las campañas: un
 * segundo evaluador de segmentos daría dos respuestas distintas a la
 * misma pregunta.
 */
export async function participa(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  reto: Reto
): Promise<boolean> {
  // EL CLIENTE TIENE QUE SER DE ESTA CLÍNICA. Por el mismo motivo que
  // `cuentaLaPublicacion`: la RLS mira la fila que se escribe, no a
  // quién apunta.
  const deLaClinica = await db.query(
    `SELECT 1 FROM propietarios WHERE id = $1 AND tenant_id = $2`,
    [propietarioId, tenantId]
  );
  if (deLaClinica.rows.length === 0) return false;
  if (reto.participan === "todos" || !reto.segmentoId) return true;
  const s = await db.query<{ reglas: unknown }>(
    `SELECT reglas FROM crm_segmentos WHERE id = $1 AND tenant_id = $2`,
    [reto.segmentoId, tenantId]
  );
  if (!s.rows[0]) return false;
  const pred = predicado(tenantId, s.rows[0].reglas as never);
  const r = await db.query<{ n: string }>(
    `${pred.cte} SELECT count(*)::int AS n FROM base
      WHERE (${pred.donde}) AND base.id = $${pred.args.length + 1}`,
    [...pred.args, propietarioId]
  );
  return Number(r.rows[0]?.n ?? 0) > 0;
}

/**
 * ¿Este banner suma en este reto?
 *
 * «TODAS» ES TODAS LAS DE ESTA CLÍNICA, no todas las del mundo. La
 * primera versión devolvía `true` sin mirar nada, y el verificador la
 * encontró: un banner de otra clínica entraba en el reto de ésta. La
 * RLS no lo frenaba porque la fila que se insertaba sí era de esta
 * clínica; lo ajeno era aquello a lo que apuntaba.
 */
export async function cuentaLaPublicacion(
  db: PoolClient,
  tenantId: string,
  reto: Reto,
  bannerId: string
): Promise<boolean> {
  const deLaClinica = await db.query(
    `SELECT 1 FROM app_banners WHERE id = $1 AND tenant_id = $2`,
    [bannerId, tenantId]
  );
  if (deLaClinica.rows.length === 0) return false;
  if (reto.publicaciones === "todas") return true;
  const r = await db.query(
    `SELECT 1 FROM app_reto_publicaciones WHERE reto_id = $1 AND banner_id = $2`,
    [reto.id, bannerId]
  );
  return r.rows.length > 0;
}

// ---------------------------------------------------------------------
// EL PROGRESO
// ---------------------------------------------------------------------

export interface Progreso {
  retoId: string;
  nombre: string;
  periodoInicio: string;
  seReinicia: string;
  meta: number;
  verificados: number;
  esperando: number;
  faltan: number;
  /** Premios que este cliente ya ganó en el período. */
  premiosDelCliente: number;
  yaLlegoASuTope: boolean;
  /** `null` cuando el reto no tiene cupo. */
  cupoRestante: number | null;
  /** El cupo del período, para poder decir «quedan 12 de 20». */
  cupoTotal: number | null;
  agotado: boolean;
  premioEtiqueta: string;
}

export async function progresoDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  reto: Reto,
  hoy: string
): Promise<Progreso> {
  const periodoInicio = inicioDelPeriodo(reto.periodo, hoy);

  const c = await db.query<{ verificados: string; esperando: string }>(
    `SELECT count(*) FILTER (WHERE estado = 'verificado')::text AS verificados,
            count(*) FILTER (WHERE estado = 'esperando')::text   AS esperando
       FROM app_compartidos
      WHERE tenant_id = $1 AND reto_id = $2 AND propietario_id = $3
        AND periodo_inicio = $4::date`,
    [tenantId, reto.id, propietarioId, periodoInicio]
  );
  const verificados = Number(c.rows[0]?.verificados ?? 0);
  const esperando = Number(c.rows[0]?.esperando ?? 0);

  const cupo = await contarPremiosDelPeriodo(db, tenantId, reto, periodoInicio);
  const mios = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM app_premios
      WHERE tenant_id = $1 AND reto_id = $2 AND propietario_id = $3
        AND periodo_inicio = $4::date`,
    [tenantId, reto.id, propietarioId, periodoInicio]
  );
  const premiosDelCliente = Number(mios.rows[0]?.n ?? 0);

  return {
    retoId: reto.id,
    nombre: reto.nombre,
    periodoInicio,
    seReinicia: inicioDelSiguiente(reto.periodo, hoy),
    meta: reto.meta,
    verificados,
    esperando,
    faltan: Math.max(0, reto.meta - verificados),
    premiosDelCliente,
    yaLlegoASuTope: premiosDelCliente >= reto.topePorCliente,
    cupoRestante: cupo.restante,
    cupoTotal: reto.cupoPeriodo,
    agotado: cupo.restante !== null && cupo.restante <= 0,
    premioEtiqueta: reto.premioEtiqueta,
  };
}

/**
 * Cuántos premios se emitieron en el período y cuántos quedan.
 *
 * UN PREMIO VENCIDO LIBERA SU CUPO SOLO SI LA CLÍNICA LO DIJO. Por
 * omisión no: el cupo es «cuántos regalo este mes», y un premio que
 * nadie retiró igual se regaló.
 */
export async function contarPremiosDelPeriodo(
  db: PoolClient,
  tenantId: string,
  reto: Reto,
  periodoInicio: string
): Promise<{ emitidos: number; canjeados: number; restante: number | null }> {
  const r = await db.query<{ emitidos: string; canjeados: string; vencidos: string }>(
    `SELECT count(*)::text AS emitidos,
            count(*) FILTER (WHERE estado = 'canjeado')::text AS canjeados,
            count(*) FILTER (WHERE estado = 'vencido')::text  AS vencidos
       FROM app_premios
      WHERE tenant_id = $1 AND reto_id = $2 AND periodo_inicio = $3::date`,
    [tenantId, reto.id, periodoInicio]
  );
  const emitidos = Number(r.rows[0]?.emitidos ?? 0);
  const vencidos = Number(r.rows[0]?.vencidos ?? 0);
  const ocupados = reto.vencidoLiberaCupo ? emitidos - vencidos : emitidos;
  return {
    emitidos,
    canjeados: Number(r.rows[0]?.canjeados ?? 0),
    restante: reto.cupoPeriodo === null ? null : Math.max(0, reto.cupoPeriodo - ocupados),
  };
}

// ---------------------------------------------------------------------
// LA ALERTA DE META IMPOSIBLE
// ---------------------------------------------------------------------

/**
 * Como cada publicación suma una sola vez, la meta exige al menos esa
 * cantidad de publicaciones compartibles válidas.
 *
 * SE RECALCULA, no se guarda: una promoción que vence a mitad de mes
 * vuelve imposible una meta que al crearse era alcanzable, y nadie
 * volvería a tocar el reto para enterarse.
 */
export async function metaImposible(
  db: PoolClient,
  tenantId: string,
  reto: Reto,
  hoy: string
): Promise<{ imposible: boolean; disponibles: number; aviso: string | null }> {
  if (reto.clase !== "compartir") {
    return { imposible: false, disponibles: 0, aviso: null };
  }
  const r = await db.query<{ n: string }>(
    reto.publicaciones === "todas"
      ? `SELECT count(*)::text AS n FROM app_banners b
          WHERE b.tenant_id = $1 AND b.compartible AND b.publicado AND NOT b.pausado
            AND b.desde <= now() AND b.hasta >= now()`
      : `SELECT count(*)::text AS n FROM app_reto_publicaciones rp
           JOIN app_banners b ON b.id = rp.banner_id
          WHERE rp.tenant_id = $1 AND rp.reto_id = $2 AND b.compartible AND b.publicado
            AND NOT b.pausado AND b.desde <= now() AND b.hasta >= now()`,
    reto.publicaciones === "todas" ? [tenantId] : [tenantId, reto.id]
  );
  const disponibles = Number(r.rows[0]?.n ?? 0);
  if (disponibles >= reto.meta) return { imposible: false, disponibles, aviso: null };
  return {
    imposible: true,
    disponibles,
    aviso:
      `Con ${disponibles} publicación(es) compartible(s) nadie puede llegar a ${reto.meta}. ` +
      `Publique más promociones compartibles o baje la meta.`,
  };
}

// ---------------------------------------------------------------------
// COMPARTIR: SE ANOTA, TODAVÍA NO SUMA
// ---------------------------------------------------------------------

export interface Anotado {
  retoId: string;
  nombre: string;
  yaSumaba: boolean;
}

/**
 * El cliente tocó «Compartir» en un banner: se anota un compartido
 * `esperando` en cada reto vigente donde esa publicación cuenta y él
 * participa.
 *
 * EN TODOS LOS RETOS A LA VEZ, porque el prompt lo pide con esas
 * palabras: «un mismo compartido verificado suma en todos los programas
 * activos donde esa publicación cuenta».
 *
 * `ON CONFLICT DO NOTHING` contra el índice único: compartir el mismo
 * banner dos veces en el mismo período no crea un segundo anotado, y eso
 * no es un error —es la regla de «cada promoción cuenta una vez»—.
 */
export async function anotarCompartido(
  db: PoolClient,
  tenantId: string,
  datos: {
    propietarioId: string;
    bannerId: string;
    hoy: string;
    huellaCliente?: string | null;
  }
): Promise<Anotado[]> {
  const retos = await retosVigentes(db, tenantId, datos.hoy, "compartir");
  const anotados: Anotado[] = [];
  for (const reto of retos) {
    if (!(await cuentaLaPublicacion(db, tenantId, reto, datos.bannerId))) continue;
    if (!(await participa(db, tenantId, datos.propietarioId, reto))) continue;
    const periodoInicio = inicioDelPeriodo(reto.periodo, datos.hoy);
    const r = await db.query<{ id: string }>(
      `INSERT INTO app_compartidos
         (tenant_id, reto_id, propietario_id, banner_id, periodo_inicio, huella_cliente)
       VALUES ($1,$2,$3,$4,$5::date,$6)
       ON CONFLICT (reto_id, propietario_id, banner_id, periodo_inicio) DO NOTHING
       RETURNING id`,
      [
        tenantId,
        reto.id,
        datos.propietarioId,
        datos.bannerId,
        periodoInicio,
        datos.huellaCliente ?? null,
      ]
    );
    anotados.push({ retoId: reto.id, nombre: reto.nombre, yaSumaba: r.rows.length === 0 });
  }
  return anotados;
}

// ---------------------------------------------------------------------
// LA VERIFICACIÓN
// ---------------------------------------------------------------------
//
// Un compartido pasa a `verificado` cuando su enlace recibe una visita
// que cumple TODO lo del §3:
//
//   · de otra persona (huella distinta a la del dispositivo del cliente);
//   · desde Instagram o WhatsApp;
//   · nunca desde Facebook;
//   · con el referer vacío se toma como WhatsApp.
//
// LO ÚLTIMO NO ES UN ATAJO. WhatsApp no manda `referer` cuando se abre
// un enlace desde un chat, así que exigirlo dejaría afuera al canal que
// más se usa en Costa Rica. Facebook SÍ lo manda, y por eso se puede
// descartar con certeza.
// ---------------------------------------------------------------------

/** Los orígenes que suman. `directo` entra: ver arriba. */
const ORIGENES_QUE_SUMAN = new Set(["instagram", "whatsapp", "directo"]);

export function elOrigenSuma(origen: string): boolean {
  return ORIGENES_QUE_SUMAN.has(origen);
}

export interface ResultadoVerificacion {
  verificados: number;
  enRevision: number;
  premios: string[];
}

interface Rafaga {
  visitas: number;
  minutos: number;
}

async function parametros(db: PoolClient, tenantId: string): Promise<Rafaga & { dias: number }> {
  const r = await db.query<{
    rafaga_visitas: number;
    rafaga_minutos: number;
    dias_entre_avisos: number;
  }>(
    `SELECT rafaga_visitas, rafaga_minutos, dias_entre_avisos
       FROM app_retos_config WHERE tenant_id = $1`,
    [tenantId]
  );
  const f = r.rows[0];
  return {
    visitas: Number(f?.rafaga_visitas ?? 8),
    minutos: Number(f?.rafaga_minutos ?? 10),
    dias: Number(f?.dias_entre_avisos ?? 7),
  };
}

export async function configuracionDeRetos(
  db: PoolClient,
  tenantId: string
): Promise<{ rafagaVisitas: number; rafagaMinutos: number; diasEntreAvisos: number }> {
  const p = await parametros(db, tenantId);
  return { rafagaVisitas: p.visitas, rafagaMinutos: p.minutos, diasEntreAvisos: p.dias };
}

/**
 * Llega una visita al enlace de `compartidorId` para `bannerId`: se
 * intenta verificar lo que esté esperando.
 *
 * Devuelve los premios emitidos, si al verificar alguien llegó a su
 * meta. Quien llama no necesita hacer nada con ellos salvo avisar.
 */
export async function verificarPorVisita(
  db: PoolClient,
  tenantId: string,
  datos: {
    compartidorId: string;
    bannerId: string;
    origen: string;
    visitante: string;
    eventoId: string | null;
    hoy: string;
  }
): Promise<ResultadoVerificacion> {
  const salida: ResultadoVerificacion = { verificados: 0, enRevision: 0, premios: [] };
  if (!elOrigenSuma(datos.origen)) return salida;

  const esperando = await db.query<{
    id: string;
    reto_id: string;
    periodo_inicio: string;
    huella_cliente: string | null;
  }>(
    `SELECT id, reto_id, periodo_inicio::text, huella_cliente
       FROM app_compartidos
      WHERE tenant_id = $1 AND propietario_id = $2 AND banner_id = $3
        AND estado = 'esperando'`,
    [tenantId, datos.compartidorId, datos.bannerId]
  );
  if (esperando.rows.length === 0) return salida;

  // ¿LA VISITA ES DEL PROPIO CLIENTE? Mismo hash, mismo dispositivo. Un
  // cliente que abre su propio enlace para ver cómo quedó no está
  // trayendo a nadie.
  const propia = esperando.rows.some((f) => f.huella_cliente === datos.visitante);
  if (propia) return salida;

  const p = await parametros(db, tenantId);
  // ¿RÁFAGA? Muchas visitas al mismo cliente en pocos minutos desde el
  // mismo origen no se premian solas: quedan para que la clínica mire.
  // No se rechazan —puede ser una historia que funcionó— pero tampoco
  // se pagan sin que nadie las vea.
  const rafaga = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM app_banner_eventos
      WHERE tenant_id = $1 AND compartidor_id = $2 AND tipo = 'visita_enlace'
        AND origen = $3 AND creado_en > now() - ($4 || ' minutes')::interval`,
    [tenantId, datos.compartidorId, datos.origen, String(p.minutos)]
  );
  const esRafaga = Number(rafaga.rows[0]?.n ?? 0) >= p.visitas;

  for (const f of esperando.rows) {
    if (esRafaga) {
      await db.query(
        `UPDATE app_compartidos SET estado = 'revision' WHERE id = $1 AND tenant_id = $2`,
        [f.id, tenantId]
      );
      salida.enRevision += 1;
      continue;
    }
    await db.query(
      `UPDATE app_compartidos
          SET estado = 'verificado', via = 'enlace', evento_id = $3, verificado_en = now()
        WHERE id = $1 AND tenant_id = $2`,
      [f.id, tenantId, datos.eventoId]
    );
    salida.verificados += 1;
  }

  if (salida.verificados > 0) {
    const retos = new Set(esperando.rows.map((f) => f.reto_id));
    for (const retoId of retos) {
      const reto = await verReto(db, tenantId, retoId);
      if (!reto) continue;
      const premio = await emitirSiLlego(db, tenantId, datos.compartidorId, reto, datos.hoy);
      if (premio) salida.premios.push(premio);
    }
  }
  return salida;
}

/**
 * Una mención en una historia de Instagram también verifica (§3). La
 * mención no dice QUÉ publicación compartió, así que verifica el
 * compartido más viejo que esté esperando: es el que lleva más tiempo
 * sin que nadie lo abra, y premiar el más antiguo es lo que el cliente
 * espera.
 */
export async function verificarPorMencion(
  db: PoolClient,
  tenantId: string,
  datos: { propietarioId: string; hoy: string }
): Promise<ResultadoVerificacion> {
  const salida: ResultadoVerificacion = { verificados: 0, enRevision: 0, premios: [] };
  const f = await db.query<{ id: string; reto_id: string }>(
    `SELECT id, reto_id FROM app_compartidos
      WHERE tenant_id = $1 AND propietario_id = $2 AND estado = 'esperando'
      ORDER BY creado_en LIMIT 1`,
    [tenantId, datos.propietarioId]
  );
  if (f.rows.length === 0) return salida;
  await db.query(
    `UPDATE app_compartidos
        SET estado = 'verificado', via = 'mencion', verificado_en = now()
      WHERE id = $1 AND tenant_id = $2`,
    [f.rows[0].id, tenantId]
  );
  salida.verificados = 1;
  const reto = await verReto(db, tenantId, f.rows[0].reto_id);
  if (reto) {
    const premio = await emitirSiLlego(db, tenantId, datos.propietarioId, reto, datos.hoy);
    if (premio) salida.premios.push(premio);
  }
  return salida;
}

// ---------------------------------------------------------------------
// EL PREMIO
// ---------------------------------------------------------------------

/** Sin vocales ni caracteres que se confundan dictando por teléfono. */
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function codigoNuevo(): string {
  const b = randomBytes(4);
  let s = "";
  for (let i = 0; i < 4; i++) s += ALFABETO[b[i] % ALFABETO.length];
  return `PRM-${s}`;
}

/** El tipo del motor de beneficios que corresponde al premio. */
function tipoDeBeneficio(reto: Reto): string {
  if (reto.premioTipo === "servicio") return "servicio_gratis";
  if (reto.premioTipo === "producto") return "producto";
  return reto.premioTipo; // descuento | credito
}

/**
 * Emite el premio si el cliente llegó a la meta y hay con qué.
 *
 * Devuelve el id del premio, o `null` si no corresponde. Las razones
 * para que no corresponda son cuatro y ninguna es un error: todavía no
 * llegó, ya llegó a su tope, el cupo del período se agotó, o el
 * patrocinador se quedó sin unidades.
 */
export async function emitirSiLlego(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  reto: Reto,
  hoy: string
): Promise<string | null> {
  const prog = await progresoDe(db, tenantId, propietarioId, reto, hoy);
  if (prog.verificados < reto.meta) return null;
  if (prog.yaLlegoASuTope) return null;
  if (prog.agotado) return null;

  // EL PATROCINADOR TIENE QUE TENER UNIDADES. Se descuentan al EMITIR y
  // no al canjear: si se descontaran al canjear, la clínica podría
  // prometer veinte premios de un patrocinador que aportó cuatro, y el
  // que llega quinto se encuentra con la mala noticia en el mostrador.
  if (reto.premioPatrocinioId) {
    const u = await db.query(
      `UPDATE app_patrocinios
          SET unidades_usadas = unidades_usadas + $3
        WHERE id = $1 AND tenant_id = $2
          AND unidades_usadas + $3 <= unidades_aportadas
          AND desde <= $4::date AND (hasta IS NULL OR hasta >= $4::date)`,
      [reto.premioPatrocinioId, tenantId, reto.premioUnidades ?? 1, hoy]
    );
    if ((u.rowCount ?? 0) === 0) return null;
  }

  const vence = new Date(`${hoy}T12:00:00Z`);
  vence.setUTCDate(vence.getUTCDate() + reto.diasParaCanjear);

  // EL BENEFICIO, con el motor de siempre.
  const ben = await db.query<{ id: string }>(
    `INSERT INTO fid_beneficios
       (tenant_id, propietario_id, rol, tipo, monto, porcentaje, servicio_id,
        producto_id, unidades, patrocinio_id, estado, vence_en)
     VALUES ($1,$2,'premio',$3,$4,$5,$6,$7,$8,$9,'pendiente',$10::date)
     RETURNING id`,
    [
      tenantId,
      propietarioId,
      tipoDeBeneficio(reto),
      reto.premioMonto,
      reto.premioPorcentaje,
      reto.premioServicioId,
      reto.premioProductoId,
      reto.premioUnidades,
      reto.premioPatrocinioId,
      aFecha(vence),
    ]
  );

  // EL CÓDIGO SE REINTENTA. Son 32^4 combinaciones y la colisión es
  // rarísima, pero «rarísima» en una tabla con índice único significa
  // un 500 al cliente que justo ganó.
  let premioId: string | null = null;
  for (let intento = 0; intento < 5 && premioId === null; intento++) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO app_premios
         (tenant_id, reto_id, propietario_id, periodo_inicio, codigo, beneficio_id,
          patrocinio_id, vence_en)
       VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8::date)
       ON CONFLICT (tenant_id, codigo) DO NOTHING
       RETURNING id`,
      [
        tenantId,
        reto.id,
        propietarioId,
        prog.periodoInicio,
        codigoNuevo(),
        ben.rows[0].id,
        reto.premioPatrocinioId,
        aFecha(vence),
      ]
    );
    premioId = r.rows[0]?.id ?? null;
  }
  if (!premioId) return null;

  // Y EN LA FICHA DEL CLIENTE (§5). La línea de tiempo del CRM es la
  // que ya existe: quien abre la ficha ve el premio ahí, junto a las
  // visitas y las compras, y no en una pantalla aparte a la que nadie
  // va a entrar.
  await registrarInteraccion(db, {
    tenantId,
    tipo: "premio_ganado",
    propietarioId,
    origenTabla: "app_premios",
    origenId: premioId,
    resumen: `Ganó ${reto.premioEtiqueta} en «${reto.nombre}»`,
  });

  // LA TRAZABILIDAD: qué compartidos lo ganaron. Se atan los del
  // período que todavía no estaban atados a ningún premio.
  await db.query(
    `INSERT INTO app_premio_compartidos (premio_id, compartido_id, tenant_id)
     SELECT $1, c.id, $2
       FROM app_compartidos c
      WHERE c.tenant_id = $2 AND c.reto_id = $3 AND c.propietario_id = $4
        AND c.periodo_inicio = $5::date AND c.estado = 'verificado'
        AND NOT EXISTS (
          SELECT 1 FROM app_premio_compartidos pc WHERE pc.compartido_id = c.id
        )
     ON CONFLICT DO NOTHING`,
    [premioId, tenantId, reto.id, propietarioId, prog.periodoInicio]
  );

  return premioId;
}

// ---------------------------------------------------------------------
// EL ESTADO DE CADA BANNER PARA UN CLIENTE (§5b)
// ---------------------------------------------------------------------

export type EstadoDeReto =
  | "suma"
  | "ya_sumo"
  | "esperando"
  | "agotado"
  | "no_aplica";

export interface RetoDelBanner {
  estado: EstadoDeReto;
  /** En cuántos retos suma. 0 cuando no aplica. */
  retos: number;
  /** Para armar la frase: «+1 en el reto de diciembre». */
  nombres: string[];
  lectura: string;
}

/**
 * Qué decirle al cliente de ESTE banner, antes de que lo comparta.
 *
 * El orden de las respuestas importa y no es alfabético: «ya sumó» gana
 * sobre «esperando», y «esperando» sobre «suma», porque lo que el
 * cliente necesita saber primero es si ya hizo lo suyo.
 */
export async function estadoDelBanner(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  bannerId: string,
  hoy: string,
  retosVivos?: Reto[]
): Promise<RetoDelBanner> {
  const retos = retosVivos ?? (await retosVigentes(db, tenantId, hoy, "compartir"));
  const nombres: string[] = [];
  let yaSumo = false;
  let esperando = false;
  let agotado = false;

  for (const reto of retos) {
    if (!(await cuentaLaPublicacion(db, tenantId, reto, bannerId))) continue;
    if (!(await participa(db, tenantId, propietarioId, reto))) continue;

    const periodoInicio = inicioDelPeriodo(reto.periodo, hoy);
    const c = await db.query<{ estado: string }>(
      `SELECT estado FROM app_compartidos
        WHERE tenant_id = $1 AND reto_id = $2 AND propietario_id = $3
          AND banner_id = $4 AND periodo_inicio = $5::date`,
      [tenantId, reto.id, propietarioId, bannerId, periodoInicio]
    );
    const estadoAca = c.rows[0]?.estado ?? null;
    if (estadoAca === "verificado") {
      yaSumo = true;
      continue;
    }
    if (estadoAca === "esperando" || estadoAca === "revision") {
      esperando = true;
      continue;
    }

    const prog = await progresoDe(db, tenantId, propietarioId, reto, hoy);
    if (prog.agotado || prog.yaLlegoASuTope) {
      agotado = true;
      continue;
    }
    nombres.push(reto.nombre);
  }

  if (yaSumo) {
    return { estado: "ya_sumo", retos: 0, nombres: [], lectura: "Ya compartido · sumó en el reto" };
  }
  if (esperando) {
    return {
      estado: "esperando",
      retos: 0,
      nombres: [],
      lectura: "Compartido · esperando la primera visita",
    };
  }
  if (nombres.length === 1) {
    return { estado: "suma", retos: 1, nombres, lectura: `+1 en ${nombres[0]}` };
  }
  if (nombres.length > 1) {
    return {
      estado: "suma",
      retos: nombres.length,
      nombres,
      lectura: `+1 en ${nombres.length} retos`,
    };
  }
  if (agotado) {
    return {
      estado: "agotado",
      retos: 0,
      nombres: [],
      lectura: "Reto agotado: compartir no suma",
    };
  }
  return { estado: "no_aplica", retos: 0, nombres: [], lectura: "" };
}

// ---------------------------------------------------------------------
// LOS PREMIOS DEL CLIENTE, Y EL CANJE
// ---------------------------------------------------------------------

export interface PremioDelCliente {
  id: string;
  codigo: string;
  retoNombre: string;
  premioEtiqueta: string;
  tipo: TipoDePremio;
  servicioId: string | null;
  estado: "emitido" | "canjeado" | "vencido";
  venceEn: string;
  emitidoEn: string;
  canjeadoEn: string | null;
  beneficioId: string | null;
}

export async function premiosDe(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<PremioDelCliente[]> {
  const r = await db.query<{
    id: string;
    codigo: string;
    reto_nombre: string;
    premio_etiqueta: string;
    premio_tipo: TipoDePremio;
    premio_servicio_id: string | null;
    estado: "emitido" | "canjeado" | "vencido";
    vence_en: string;
    emitido_en: string;
    canjeado_en: string | null;
    beneficio_id: string | null;
  }>(
    `SELECT p.id, p.codigo, r.nombre AS reto_nombre, r.premio_etiqueta, r.premio_tipo,
            r.premio_servicio_id, p.estado, p.vence_en::text, p.emitido_en::text,
            p.canjeado_en::text, p.beneficio_id
       FROM app_premios p JOIN app_retos r ON r.id = p.reto_id
      WHERE p.tenant_id = $1 AND p.propietario_id = $2
      ORDER BY (p.estado = 'emitido') DESC, p.emitido_en DESC`,
    [tenantId, propietarioId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    codigo: f.codigo,
    retoNombre: f.reto_nombre,
    premioEtiqueta: f.premio_etiqueta,
    tipo: f.premio_tipo,
    servicioId: f.premio_servicio_id,
    estado: f.estado,
    venceEn: f.vence_en,
    emitidoEn: f.emitido_en,
    canjeadoEn: f.canjeado_en,
    beneficioId: f.beneficio_id,
  }));
}

export interface PremioEnCaja {
  id: string;
  codigo: string;
  cliente: string;
  propietarioId: string;
  retoNombre: string;
  premioEtiqueta: string;
  tipo: TipoDePremio;
  servicioId: string | null;
  productoId: string | null;
  unidades: number | null;
  beneficioId: string | null;
  patrocinioId: string | null;
  estado: string;
  venceEn: string;
  /** Lo que la caja puede hacer, dicho en una frase. */
  lectura: string;
}

/**
 * Buscar el premio por su código, para la caja.
 *
 * El QR lleva exactamente este código: escanearlo y teclearlo son el
 * mismo camino. Un QR con un identificador distinto al que el cliente
 * ve en la pantalla obligaría a dos búsquedas y a explicarle al cajero
 * cuál usar.
 */
export async function buscarPremio(
  db: PoolClient,
  tenantId: string,
  codigo: string
): Promise<PremioEnCaja | null> {
  const r = await db.query<{
    id: string;
    codigo: string;
    cliente: string;
    propietario_id: string;
    reto_nombre: string;
    premio_etiqueta: string;
    premio_tipo: TipoDePremio;
    premio_servicio_id: string | null;
    premio_producto_id: string | null;
    premio_unidades: number | null;
    beneficio_id: string | null;
    patrocinio_id: string | null;
    estado: string;
    vence_en: string;
  }>(
    `SELECT p.id, p.codigo, pr.nombre AS cliente, p.propietario_id,
            r.nombre AS reto_nombre, r.premio_etiqueta, r.premio_tipo,
            r.premio_servicio_id, r.premio_producto_id, r.premio_unidades,
            p.beneficio_id, p.patrocinio_id, p.estado, p.vence_en::text
       FROM app_premios p
       JOIN app_retos r ON r.id = p.reto_id
       JOIN propietarios pr ON pr.id = p.propietario_id
      WHERE p.tenant_id = $1 AND upper(p.codigo) = upper($2)`,
    [tenantId, codigo.trim()]
  );
  const f = r.rows[0];
  if (!f) return null;
  const lectura =
    f.estado === "canjeado"
      ? "Ya se canjeó."
      : f.estado === "vencido"
        ? `Venció el ${f.vence_en}.`
        : `${f.premio_etiqueta} · vence el ${f.vence_en}`;
  return {
    id: f.id,
    codigo: f.codigo,
    cliente: f.cliente,
    propietarioId: f.propietario_id,
    retoNombre: f.reto_nombre,
    premioEtiqueta: f.premio_etiqueta,
    tipo: f.premio_tipo,
    servicioId: f.premio_servicio_id,
    productoId: f.premio_producto_id,
    unidades: f.premio_unidades === null ? null : Number(f.premio_unidades),
    beneficioId: f.beneficio_id,
    patrocinioId: f.patrocinio_id,
    estado: f.estado,
    venceEn: f.vence_en,
    lectura,
  };
}

export interface ResultadoCanje {
  ok: boolean;
  error?: string;
  premioId?: string;
  movimientoId?: string | null;
}

/**
 * Marcar el premio como canjeado.
 *
 * LO QUE MUEVE PLATA NO PASA POR ACÁ. Un premio de servicio o de
 * descuento se aplica a una línea de la cuenta con
 * `aplicarBeneficioALinea`, que es el camino que la caja ya tiene; esta
 * función solo cierra el premio y deja la trazabilidad. Lo único que sí
 * hace de más es la SALIDA DE INVENTARIO del premio de producto, porque
 * un producto que se regala y no se descarga es stock que existe en el
 * sistema y no en la estantería.
 */
export async function canjear(
  db: PoolClient,
  tenantId: string,
  datos: {
    premioId: string;
    personaId: string | null;
    cargoId?: string | null;
    hoy: string;
    /** La da quien llama: acá no se decide de qué bodega sale. */
    bodegaId?: string | null;
    registrarSalida?: (p: {
      productoId: string;
      unidades: number;
      patrocinioId: string | null;
      bodegaId: string;
    }) => Promise<string | null>;
  }
): Promise<ResultadoCanje> {
  const p = await db.query<{
    estado: string;
    vence_en: string;
    beneficio_id: string | null;
    patrocinio_id: string | null;
    premio_tipo: TipoDePremio;
    premio_producto_id: string | null;
    premio_unidades: number | null;
  }>(
    `SELECT p.estado, p.vence_en::text, p.beneficio_id, p.patrocinio_id,
            r.premio_tipo, r.premio_producto_id, r.premio_unidades
       FROM app_premios p JOIN app_retos r ON r.id = p.reto_id
      WHERE p.id = $1 AND p.tenant_id = $2`,
    [datos.premioId, tenantId]
  );
  const f = p.rows[0];
  if (!f) return { ok: false, error: "No encontramos ese premio." };
  if (f.estado === "canjeado") return { ok: false, error: "Ese premio ya se canjeó." };
  if (f.estado === "vencido") {
    return { ok: false, error: `Ese premio venció el ${f.vence_en} y ya no se puede canjear.` };
  }
  if (f.vence_en < datos.hoy) {
    // VENCIÓ Y NADIE LO MARCÓ: el job corre una vez al día y esto puede
    // pasar a las 00:05. Se marca acá y se rechaza, en vez de dejar
    // pasar un premio vencido porque el job todavía no corrió.
    await db.query(`UPDATE app_premios SET estado = 'vencido' WHERE id = $1`, [datos.premioId]);
    return { ok: false, error: `Ese premio venció el ${f.vence_en} y ya no se puede canjear.` };
  }

  let movimientoId: string | null = null;
  if (f.premio_tipo === "producto" && f.premio_producto_id && datos.registrarSalida) {
    if (!datos.bodegaId) {
      return { ok: false, error: "Falta decir de qué bodega sale el producto." };
    }
    movimientoId = await datos.registrarSalida({
      productoId: f.premio_producto_id,
      unidades: Number(f.premio_unidades ?? 1),
      patrocinioId: f.patrocinio_id,
      bodegaId: datos.bodegaId,
    });
    if (f.beneficio_id && movimientoId) {
      await db.query(`UPDATE fid_beneficios SET movimiento_id = $2 WHERE id = $1`, [
        f.beneficio_id,
        movimientoId,
      ]);
    }
  }

  await db.query(
    `UPDATE app_premios
        SET estado = 'canjeado', canjeado_en = now(), canjeado_por = $2, cargo_id = $3
      WHERE id = $1`,
    [datos.premioId, datos.personaId, datos.cargoId ?? null]
  );
  if (f.beneficio_id) {
    await db.query(
      `UPDATE fid_beneficios SET estado = 'aplicado', aplicado_en = now()
        WHERE id = $1 AND estado = 'pendiente'`,
      [f.beneficio_id]
    );
  }

  // EN LA FICHA TAMBIÉN. Un premio que se gana y se canjea son dos
  // hechos distintos y meses distintos; una sola línea los taparía.
  const dueno = await db.query<{ propietario_id: string; etiqueta: string }>(
    `SELECT p.propietario_id, r.premio_etiqueta AS etiqueta
       FROM app_premios p JOIN app_retos r ON r.id = p.reto_id WHERE p.id = $1`,
    [datos.premioId]
  );
  if (dueno.rows[0]) {
    await registrarInteraccion(db, {
      tenantId,
      tipo: "premio_canjeado",
      propietarioId: dueno.rows[0].propietario_id,
      personaId: datos.personaId,
      origenTabla: "app_premios",
      origenId: datos.premioId,
      resumen: `Canjeó ${dueno.rows[0].etiqueta}`,
    });
  }
  return { ok: true, premioId: datos.premioId, movimientoId };
}

/**
 * Los premios que pasaron su fecha. Los corre el job diario.
 *
 * NO SE BORRAN: quedan en `vencido`, que es lo que el prompt pide y lo
 * que permite contestar «¿cuántos premios se perdieron?» el mes que
 * viene.
 */
export async function vencerPremios(
  db: PoolClient,
  tenantId: string,
  hoy: string
): Promise<number> {
  const r = await db.query(
    `UPDATE app_premios SET estado = 'vencido'
      WHERE tenant_id = $1 AND estado = 'emitido' AND vence_en < $2::date`,
    [tenantId, hoy]
  );
  // El beneficio sigue al premio: un `fid_beneficios` pendiente de un
  // premio vencido es un descuento que la caja aplicaría sin saber.
  await db.query(
    `UPDATE fid_beneficios b SET estado = 'vencido'
       FROM app_premios p
      WHERE p.beneficio_id = b.id AND p.tenant_id = $1 AND p.estado = 'vencido'
        AND b.estado = 'pendiente'`,
    [tenantId]
  );
  return r.rowCount ?? 0;
}

// ---------------------------------------------------------------------
// GUARDAR UN RETO
// ---------------------------------------------------------------------

export interface DatosDeReto {
  nombre?: string;
  clase?: ClaseDeReto;
  periodo?: Periodo;
  desde?: string;
  hasta?: string | null;
  meta?: number;
  publicaciones?: "todas" | "lista";
  banners?: string[];
  premioTipo?: TipoDePremio;
  premioEtiqueta?: string;
  premioServicioId?: string | null;
  premioProductoId?: string | null;
  premioUnidades?: number | null;
  premioPatrocinioId?: string | null;
  premioPorcentaje?: number | null;
  premioMonto?: number | null;
  cupoPeriodo?: number | null;
  topePorCliente?: number;
  diasParaCanjear?: number;
  vencidoLiberaCupo?: boolean;
  participan?: "todos" | "segmento";
  segmentoId?: string | null;
  reglamentoTexto?: string | null;
  reglamentoPdf?: string | null;
  reglamentoNombre?: string | null;
  activo?: boolean;
}

export type ResultadoGuardar = { ok: true; id: string } | { ok: false; error: string };

/**
 * Lo que falta, dicho como se lo diría una persona a otra.
 *
 * La base también lo impide con sus CHECK —un reto con premio de
 * servicio y sin servicio no entra—, pero un error de restricción no se
 * le puede mostrar a nadie. Acá se revisa para poder explicarlo; allá
 * se revisa para que no pase.
 */
function queFalta(d: DatosDeReto): string | null {
  if (!d.nombre?.trim()) return "Falta el nombre del reto.";
  if (d.nombre.trim().length > 80) return "El nombre no puede pasar de 80 caracteres.";
  if (!d.periodo) return "Falta decir cada cuánto se reinicia.";
  if (!d.desde) return "Falta la fecha de inicio.";
  if (d.hasta && d.hasta < d.desde) return "La fecha de fin no puede ser anterior al inicio.";
  if (!d.meta || d.meta < 1) return "La meta tiene que ser al menos 1.";
  if (d.clase === "seguir_instagram" && d.meta !== 1) {
    return "El reto de seguir en Instagram se cumple una sola vez: su meta es 1.";
  }
  if (!d.premioEtiqueta?.trim()) return "Falta decir cuál es el premio.";
  if (!d.premioTipo) return "Falta el tipo de premio.";
  if (d.premioTipo === "servicio" && !d.premioServicioId) {
    return "Elija el servicio que se regala.";
  }
  if (d.premioTipo === "producto" && (!d.premioProductoId || !d.premioUnidades)) {
    return "Elija el producto y cuántas unidades se regalan.";
  }
  if (d.premioTipo === "descuento" && !d.premioPorcentaje) {
    return "Falta el porcentaje del descuento.";
  }
  if (d.premioTipo === "credito" && !d.premioMonto) return "Falta el monto del crédito.";
  if (d.participan === "segmento" && !d.segmentoId) return "Elija el segmento que participa.";
  if (d.publicaciones === "lista" && (d.banners ?? []).length === 0) {
    return "Elija al menos una publicación, o deje «todas».";
  }
  return null;
}

export async function guardarReto(
  db: PoolClient,
  tenantId: string,
  d: DatosDeReto,
  id?: string
): Promise<ResultadoGuardar> {
  const falta = queFalta(d);
  if (falta) return { ok: false, error: falta };

  const valores = [
    tenantId,
    d.nombre!.trim(),
    d.clase ?? "compartir",
    d.periodo,
    d.desde,
    d.hasta ?? null,
    d.meta,
    d.publicaciones ?? "todas",
    d.premioTipo,
    d.premioEtiqueta!.trim(),
    d.premioServicioId ?? null,
    d.premioProductoId ?? null,
    d.premioUnidades ?? null,
    d.premioPatrocinioId ?? null,
    d.premioPorcentaje ?? null,
    d.premioMonto ?? null,
    d.cupoPeriodo ?? null,
    d.topePorCliente ?? 1,
    d.diasParaCanjear ?? 60,
    d.vencidoLiberaCupo === true,
    d.participan ?? "todos",
    d.segmentoId ?? null,
    d.reglamentoTexto ?? null,
    d.reglamentoPdf ?? null,
    d.reglamentoNombre ?? null,
    d.activo === true,
  ];

  let retoId: string;
  if (id) {
    const r = await db.query<{ id: string }>(
      `UPDATE app_retos SET
         nombre = $2, clase = $3, periodo = $4, desde = $5::date, hasta = $6::date,
         meta = $7, publicaciones = $8, premio_tipo = $9, premio_etiqueta = $10,
         premio_servicio_id = $11, premio_producto_id = $12, premio_unidades = $13,
         premio_patrocinio_id = $14, premio_porcentaje = $15, premio_monto = $16,
         cupo_periodo = $17, tope_por_cliente = $18, dias_para_canjear = $19,
         vencido_libera_cupo = $20, participan = $21, segmento_id = $22,
         reglamento_texto = $23, reglamento_pdf = $24, reglamento_nombre = $25,
         activo = $26, actualizado_en = now()
       WHERE id = $27 AND tenant_id = $1
       RETURNING id`,
      [...valores, id]
    );
    if (r.rows.length === 0) return { ok: false, error: "No encontramos ese reto." };
    retoId = r.rows[0].id;
  } else {
    const r = await db.query<{ id: string }>(
      `INSERT INTO app_retos
         (tenant_id, nombre, clase, periodo, desde, hasta, meta, publicaciones,
          premio_tipo, premio_etiqueta, premio_servicio_id, premio_producto_id,
          premio_unidades, premio_patrocinio_id, premio_porcentaje, premio_monto,
          cupo_periodo, tope_por_cliente, dias_para_canjear, vencido_libera_cupo,
          participan, segmento_id, reglamento_texto, reglamento_pdf, reglamento_nombre, activo)
       VALUES ($1,$2,$3,$4,$5::date,$6::date,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,
               $17,$18,$19,$20,$21,$22,$23,$24,$25,$26)
       RETURNING id`,
      valores
    );
    retoId = r.rows[0].id;
  }

  // La lista de publicaciones se reescribe entera. Un diff de dos
  // listas cortas no ahorra nada y es un lugar más donde equivocarse.
  if (d.publicaciones === "lista" || d.banners) {
    await db.query(`DELETE FROM app_reto_publicaciones WHERE reto_id = $1`, [retoId]);
    for (const b of d.banners ?? []) {
      await db.query(
        `INSERT INTO app_reto_publicaciones (reto_id, banner_id, tenant_id)
         VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [retoId, b, tenantId]
      );
    }
  }
  return { ok: true, id: retoId };
}

export async function publicacionesDelReto(
  db: PoolClient,
  retoId: string
): Promise<string[]> {
  const r = await db.query<{ banner_id: string }>(
    `SELECT banner_id FROM app_reto_publicaciones WHERE reto_id = $1`,
    [retoId]
  );
  return r.rows.map((f) => f.banner_id);
}

// ---------------------------------------------------------------------
// LO QUE VE LA CLÍNICA
// ---------------------------------------------------------------------

export type FiltroParticipantes = "todos" | "cerca" | "ganaron" | "sin_avance";

export interface Participante {
  propietarioId: string;
  nombre: string;
  verificados: number;
  esperando: number;
  faltan: number;
  gano: boolean;
  ultimoAvance: string | null;
}

/**
 * Los participantes con su progreso, el que está más cerca primero.
 *
 * ORDENADA POR CERCANÍA y no por nombre: la lista existe para decidir a
 * quién llamar, y a quien le faltan dos es a quien hay que llamar.
 */
export async function participantes(
  db: PoolClient,
  tenantId: string,
  reto: Reto,
  hoy: string,
  filtro: FiltroParticipantes = "todos"
): Promise<Participante[]> {
  const periodoInicio = inicioDelPeriodo(reto.periodo, hoy);
  const r = await db.query<{
    propietario_id: string;
    nombre: string;
    verificados: string;
    esperando: string;
    gano: boolean;
    ultimo: string | null;
  }>(
    `WITH av AS (
       SELECT c.propietario_id,
              count(*) FILTER (WHERE c.estado = 'verificado') AS verificados,
              count(*) FILTER (WHERE c.estado = 'esperando')  AS esperando,
              max(c.verificado_en)                            AS ultimo
         FROM app_compartidos c
        WHERE c.tenant_id = $1 AND c.reto_id = $2 AND c.periodo_inicio = $3::date
        GROUP BY c.propietario_id
     )
     SELECT av.propietario_id, p.nombre,
            av.verificados::text, av.esperando::text, av.ultimo::text AS ultimo,
            EXISTS (
              SELECT 1 FROM app_premios pr
               WHERE pr.tenant_id = $1 AND pr.reto_id = $2
                 AND pr.periodo_inicio = $3::date AND pr.propietario_id = av.propietario_id
            ) AS gano
       FROM av JOIN propietarios p ON p.id = av.propietario_id
      ORDER BY gano, av.verificados DESC, p.nombre`,
    [tenantId, reto.id, periodoInicio]
  );

  const todos = r.rows.map((f) => ({
    propietarioId: f.propietario_id,
    nombre: f.nombre,
    verificados: Number(f.verificados),
    esperando: Number(f.esperando),
    faltan: Math.max(0, reto.meta - Number(f.verificados)),
    gano: f.gano === true,
    ultimoAvance: f.ultimo,
  }));

  if (filtro === "ganaron") return todos.filter((p) => p.gano);
  if (filtro === "cerca") return todos.filter((p) => !p.gano && p.faltan > 0 && p.faltan <= 3);
  if (filtro === "sin_avance") return todos.filter((p) => p.verificados === 0);
  return todos;
}

export interface ResumenDelReto {
  retoId: string;
  periodoInicio: string;
  seReinicia: string;
  participantes: number;
  verificados: number;
  visitas: number;
  premiosEmitidos: number;
  premiosCanjeados: number;
  cupoRestante: number | null;
  /** Clientes nuevos que llegaron por esos enlaces, en 30 días. */
  clientesNuevos: number;
  metaImposible: string | null;
}

export async function resumenDelReto(
  db: PoolClient,
  tenantId: string,
  reto: Reto,
  hoy: string
): Promise<ResumenDelReto> {
  const periodoInicio = inicioDelPeriodo(reto.periodo, hoy);
  const c = await db.query<{ participantes: string; verificados: string }>(
    `SELECT count(DISTINCT propietario_id)::text AS participantes,
            count(*) FILTER (WHERE estado = 'verificado')::text AS verificados
       FROM app_compartidos
      WHERE tenant_id = $1 AND reto_id = $2 AND periodo_inicio = $3::date`,
    [tenantId, reto.id, periodoInicio]
  );
  const v = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM app_banner_eventos e
      WHERE e.tenant_id = $1 AND e.tipo = 'visita_enlace'
        AND e.compartidor_id IN (
          SELECT DISTINCT propietario_id FROM app_compartidos
           WHERE tenant_id = $1 AND reto_id = $2 AND periodo_inicio = $3::date
        )
        AND e.creado_en >= $3::date`,
    [tenantId, reto.id, periodoInicio]
  );
  // CLIENTES NUEVOS: los que entraron después de que empezó el período
  // y tuvieron su primera cita o compra dentro de los 30 días. No se
  // les puede atribuir el enlace con certeza —el visitante es anónimo,
  // y así tiene que ser—, así que el número es «clientes nuevos del
  // período», y el reporte lo dice con esas palabras.
  const nuevos = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM propietarios p
      WHERE p.tenant_id = $1 AND p.creado_en >= $2::date
        AND (EXISTS (
          -- LA CITA CUELGA DEL PACIENTE, no del cliente: la tabla citas
          -- no tiene columna de propietario. Lo encontró el verificador.
          SELECT 1 FROM citas ci
            JOIN pacientes pa ON pa.id = ci.paciente_id
           WHERE ci.tenant_id = $1 AND pa.propietario_id = p.id
             AND ci.fecha < (p.creado_en + interval '30 days')::date
        ) OR EXISTS (
          SELECT 1 FROM vta_cuentas cu
           WHERE cu.tenant_id = $1 AND cu.propietario_id = p.id
             AND cu.estado = 'cobrada'
             AND cu.cerrada_en < p.creado_en + interval '30 days'
        ))`,
    [tenantId, periodoInicio]
  );
  const cupo = await contarPremiosDelPeriodo(db, tenantId, reto, periodoInicio);
  const mi = await metaImposible(db, tenantId, reto, hoy);

  return {
    retoId: reto.id,
    periodoInicio,
    seReinicia: inicioDelSiguiente(reto.periodo, hoy),
    participantes: Number(c.rows[0]?.participantes ?? 0),
    verificados: Number(c.rows[0]?.verificados ?? 0),
    visitas: Number(v.rows[0]?.n ?? 0),
    premiosEmitidos: cupo.emitidos,
    premiosCanjeados: cupo.canjeados,
    cupoRestante: cupo.restante,
    clientesNuevos: Number(nuevos.rows[0]?.n ?? 0),
    metaImposible: mi.aviso,
  };
}

// ---------------------------------------------------------------------
// EL RETO DE SEGUIR EN INSTAGRAM (§3b)
// ---------------------------------------------------------------------

export interface ResultadoSeguir {
  cumplido: boolean;
  premioId: string | null;
  mensaje: string;
}

/**
 * El cliente sigue a la clínica: se cumple el reto y se emite el premio.
 *
 * NO SE ESCRIBE EN `app_compartidos`. Sería cómodo —el progreso ya se
 * cuenta ahí— pero esa tabla exige un `banner_id`, y seguir a la
 * clínica no es compartir ninguna publicación: habría que inventarle
 * un banner y después explicar por qué una promoción aparece con un
 * compartido que nadie hizo. El cumplimiento vive en
 * `app_seguimientos_instagram` con su evidencia (IGSID, usuario y
 * fecha), que es lo que el prompt pide guardar.
 */
export async function completarRetoDeSeguir(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  reto: Reto,
  hoy: string,
  evidencia: { igsid: string; usuario: string | null }
): Promise<ResultadoSeguir> {
  if (reto.clase !== "seguir_instagram") {
    return { cumplido: false, premioId: null, mensaje: "Ese reto no es de seguir en Instagram." };
  }
  if (!(await participa(db, tenantId, propietarioId, reto))) {
    return { cumplido: false, premioId: null, mensaje: "Este reto no es para usted." };
  }
  const periodoInicio = inicioDelPeriodo(reto.periodo, hoy);
  const ya = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM app_premios
      WHERE tenant_id = $1 AND reto_id = $2 AND propietario_id = $3`,
    [tenantId, reto.id, propietarioId]
  );
  // EL TOPE DEL RETO DE SEGUIR SE CUENTA DE POR VIDA, no por período:
  // se sigue a una cuenta una vez. Dejar de seguir y volver a seguir
  // cada mes para cobrar otra vez es exactamente el fraude obvio.
  if (Number(ya.rows[0]?.n ?? 0) >= reto.topePorCliente) {
    return {
      cumplido: true,
      premioId: null,
      mensaje: "Ya ganó este premio antes.",
    };
  }

  await db.query(
    `INSERT INTO app_seguimientos_instagram
       (tenant_id, reto_id, propietario_id, periodo_inicio, igsid, usuario)
     VALUES ($1,$2,$3,$4::date,$5,$6)
     ON CONFLICT (reto_id, propietario_id) DO UPDATE
       SET igsid = EXCLUDED.igsid, usuario = EXCLUDED.usuario, verificado_en = now()`,
    [tenantId, reto.id, propietarioId, periodoInicio, evidencia.igsid, evidencia.usuario]
  );

  const premioId = await emitirPremioDirecto(db, tenantId, propietarioId, reto, hoy);
  return {
    cumplido: true,
    premioId,
    mensaje: premioId
      ? `¡Listo! Ganó: ${reto.premioEtiqueta}.`
      : "Sigue a la clínica, pero por ahora no quedan premios de este reto.",
  };
}

/**
 * Emitir sin pasar por el conteo de compartidos.
 *
 * Es `emitirSiLlego` sin la primera pregunta: lo usa el reto de seguir,
 * donde «llegar a la meta» es un hecho verificado contra Meta y no una
 * suma de filas. Todo lo demás —tope, cupo, patrocinador, código,
 * vencimiento— es idéntico y por eso comparte el cuerpo.
 */
async function emitirPremioDirecto(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  reto: Reto,
  hoy: string
): Promise<string | null> {
  const periodoInicio = inicioDelPeriodo(reto.periodo, hoy);
  const cupo = await contarPremiosDelPeriodo(db, tenantId, reto, periodoInicio);
  if (cupo.restante !== null && cupo.restante <= 0) return null;

  if (reto.premioPatrocinioId) {
    const u = await db.query(
      `UPDATE app_patrocinios
          SET unidades_usadas = unidades_usadas + $3
        WHERE id = $1 AND tenant_id = $2
          AND unidades_usadas + $3 <= unidades_aportadas
          AND desde <= $4::date AND (hasta IS NULL OR hasta >= $4::date)`,
      [reto.premioPatrocinioId, tenantId, reto.premioUnidades ?? 1, hoy]
    );
    if ((u.rowCount ?? 0) === 0) return null;
  }

  const vence = new Date(`${hoy}T12:00:00Z`);
  vence.setUTCDate(vence.getUTCDate() + reto.diasParaCanjear);

  const ben = await db.query<{ id: string }>(
    `INSERT INTO fid_beneficios
       (tenant_id, propietario_id, rol, tipo, monto, porcentaje, servicio_id,
        producto_id, unidades, patrocinio_id, estado, vence_en)
     VALUES ($1,$2,'premio',$3,$4,$5,$6,$7,$8,$9,'pendiente',$10::date)
     RETURNING id`,
    [
      tenantId,
      propietarioId,
      tipoDeBeneficio(reto),
      reto.premioMonto,
      reto.premioPorcentaje,
      reto.premioServicioId,
      reto.premioProductoId,
      reto.premioUnidades,
      reto.premioPatrocinioId,
      aFecha(vence),
    ]
  );

  for (let intento = 0; intento < 5; intento++) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO app_premios
         (tenant_id, reto_id, propietario_id, periodo_inicio, codigo, beneficio_id,
          patrocinio_id, vence_en)
       VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8::date)
       ON CONFLICT (tenant_id, codigo) DO NOTHING
       RETURNING id`,
      [
        tenantId,
        reto.id,
        propietarioId,
        periodoInicio,
        codigoNuevo(),
        ben.rows[0].id,
        reto.premioPatrocinioId,
        aFecha(vence),
      ]
    );
    if (r.rows[0]) return r.rows[0].id;
  }
  return null;
}
