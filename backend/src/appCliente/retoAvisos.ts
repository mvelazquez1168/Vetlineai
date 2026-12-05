import { PoolClient } from "pg";
import { puedeEnviar } from "../crm/consentimientos";
import {
  Participante,
  Reto,
  contarPremiosDelPeriodo,
  inicioDelPeriodo,
  inicioDelSiguiente,
  participantes,
  retosVigentes,
} from "./retos";

// ---------------------------------------------------------------------
// AVISAR A QUIEN ESTÁ CERCA — prompt 17b, §5c.
//
// ---------------------------------------------------------------------
// LAS VARIABLES SE CALCULAN AL ENVIAR, NO AL CREAR LA INICIATIVA
// ---------------------------------------------------------------------
//
// Entre que la clínica aprueba la iniciativa y el mensaje sale pueden
// pasar días. «Le faltan 2» escrito el lunes y leído el jueves puede ser
// mentira en las dos direcciones: el cliente ya ganó, o el cupo se
// agotó. Por eso la plantilla guarda `{faltan}` literal y
// `armarMensaje` lo resuelve en el momento, contra la base.
//
// Y por eso mismo hay una EXCLUSIÓN: si al enviar el cliente ya ganó, ya
// llegó a su tope o el cupo se acabó, no se le manda nada y la
// iniciativa informa a cuántos dejó afuera. Mandarle «le faltan 2» a
// quien ya ganó es peor que no mandarle nada.
//
// ---------------------------------------------------------------------
// UN AVISO DE RETO CADA N DÍAS, Y NADA MÁS
// ---------------------------------------------------------------------
//
// El reto es entretenimiento, no salud. Un cliente al que se le
// recuerdan tres retos en una semana desinstala la app, y con ella se
// pierden los recordatorios de vacunas, que sí importan. El tope es por
// CLIENTE y no por reto, a propósito.
// ---------------------------------------------------------------------

export const VARIABLES = [
  "faltan",
  "meta",
  "premio",
  "quedan_premios",
  "dias_para_cierre",
  "publicacion_sugerida",
] as const;

export type Variable = (typeof VARIABLES)[number];

export interface Contexto {
  faltan: number;
  meta: number;
  premio: string;
  quedanPremios: number | null;
  diasParaCierre: number;
  publicacionSugerida: string | null;
}

function diasEntre(a: string, b: string): number {
  const d1 = new Date(`${a}T12:00:00Z`).getTime();
  const d2 = new Date(`${b}T12:00:00Z`).getTime();
  return Math.round((d2 - d1) / 86400000);
}

/**
 * Reemplaza las variables de la plantilla con los datos de AHORA.
 *
 * Una variable que la plantilla usa y el contexto no tiene se deja
 * visible —`{algo}`— en vez de borrarse: un mensaje con un hueco se
 * nota y se corrige; un mensaje al que le faltó un dato sin avisar sale
 * diciendo «le faltan  compartidos».
 */
export function armarMensaje(plantilla: string, c: Contexto): string {
  const valores: Record<string, string> = {
    faltan: String(c.faltan),
    meta: String(c.meta),
    premio: c.premio,
    quedan_premios: c.quedanPremios === null ? "varios" : String(c.quedanPremios),
    dias_para_cierre: String(c.diasParaCierre),
    publicacion_sugerida: c.publicacionSugerida ?? "una de las promociones",
  };
  return plantilla.replace(/\{([a-z_]+)\}/g, (todo, nombre: string) =>
    nombre in valores ? valores[nombre] : todo
  );
}

export interface Destinatario {
  propietarioId: string;
  nombre: string;
  mensaje: string;
}

export interface Excluido {
  propietarioId: string;
  nombre: string;
  motivo: string;
}

export interface Preparado {
  destinatarios: Destinatario[];
  excluidos: Excluido[];
  lectura: string;
}

/**
 * Qué se le manda a quién, resuelto en el momento del envío.
 *
 * `anotar` SEPARA LA VISTA PREVIA DEL ENVÍO DE VERDAD, y no es un
 * detalle: el límite de «un aviso cada N días» se cuenta sobre lo que
 * YA SE MANDÓ. Si la vista previa anotara, mirar a quién le saldría
 * el mensaje bloquearía el envío siguiente; si el envío no anotara,
 * el límite no existiría nunca. Por omisión no anota: una función que
 * se llama «preparar» no puede tener efectos por descuido.
 */
export async function prepararEnvio(
  db: PoolClient,
  tenantId: string,
  reto: Reto,
  plantilla: string,
  candidatos: string[],
  hoy: string,
  anotar = false
): Promise<Preparado> {
  const periodoInicio = inicioDelPeriodo(reto.periodo, hoy);
  const cupo = await contarPremiosDelPeriodo(db, tenantId, reto, periodoInicio);
  const cierre = reto.hasta && reto.hasta < inicioDelSiguiente(reto.periodo, hoy)
    ? reto.hasta
    : inicioDelSiguiente(reto.periodo, hoy);
  const diasParaCierre = Math.max(0, diasEntre(hoy, cierre));
  const cfg = await db.query<{ dias_entre_avisos: number }>(
    `SELECT dias_entre_avisos FROM app_retos_config WHERE tenant_id = $1`,
    [tenantId]
  );
  const diasEntreAvisos = Number(cfg.rows[0]?.dias_entre_avisos ?? 7);

  const sugerida = await publicacionSugerida(db, tenantId, reto);
  const todos = await participantes(db, tenantId, reto, hoy, "todos");
  const porId = new Map(todos.map((p) => [p.propietarioId, p]));

  const destinatarios: Destinatario[] = [];
  const excluidos: Excluido[] = [];

  for (const id of candidatos) {
    const nombre = await nombreDe(db, tenantId, id);
    const p: Participante | undefined = porId.get(id);

    // EL MOTIVO QUE ES DE LA PERSONA VA PRIMERO.
    //
    // Si el cupo se agotó, nadie recibe nada: es cierto para todos y
    // da lo mismo en qué orden se compruebe. Pero el resumen de la
    // iniciativa dice los motivos, y «3 excluidos: el cupo se agotó»
    // esconde que uno de esos tres ya tenía su premio. Decir «ya ganó»
    // de quien ganó es información; decir «se agotó el cupo» de esa
    // misma persona es una verdad que no sirve para nada.
    const mios = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM app_premios
        WHERE tenant_id = $1 AND reto_id = $2 AND propietario_id = $3
          AND periodo_inicio = $4::date`,
      [tenantId, reto.id, id, periodoInicio]
    );
    if (Number(mios.rows[0]?.n ?? 0) >= reto.topePorCliente) {
      excluidos.push({ propietarioId: id, nombre, motivo: "ya ganó" });
      continue;
    }
    if (cupo.restante !== null && cupo.restante <= 0) {
      excluidos.push({ propietarioId: id, nombre, motivo: "el cupo del período se agotó" });
      continue;
    }

    // EL LÍMITE DE AVISOS, por cliente y no por reto.
    const reciente = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM app_reto_avisos
        WHERE tenant_id = $1 AND propietario_id = $2
          AND enviado_en > now() - ($3 || ' days')::interval`,
      [tenantId, id, String(diasEntreAvisos)]
    );
    if (Number(reciente.rows[0]?.n ?? 0) > 0) {
      excluidos.push({
        propietarioId: id,
        nombre,
        motivo: `ya recibió un aviso de reto en los últimos ${diasEntreAvisos} días`,
      });
      continue;
    }

    // Y EL CONSENTIMIENTO, con la misma puerta que todo lo demás. El
    // aviso de reto es una promoción: se apaga en «Mi cuenta», en la
    // línea de promociones.
    const v = await puedeEnviar(db, {
      tenantId,
      propietarioId: id,
      finalidad: "promociones",
      tipo: "aviso_reto",
    });
    if (!v.puede) {
      excluidos.push({ propietarioId: id, nombre, motivo: v.motivo ?? "no autorizó promociones" });
      continue;
    }

    destinatarios.push({
      propietarioId: id,
      nombre,
      mensaje: armarMensaje(plantilla, {
        faltan: p ? p.faltan : reto.meta,
        meta: reto.meta,
        premio: reto.premioEtiqueta,
        quedanPremios: cupo.restante,
        diasParaCierre,
        publicacionSugerida: sugerida,
      }),
    });
  }

  // SE ANOTA AL FINAL, y solo lo que de verdad va a salir: anotar
  // dentro del bucle dejaría anotado al primero aunque el tercero
  // reventara la consulta.
  if (anotar) {
    for (const d of destinatarios) await anotarAviso(db, tenantId, d.propietarioId, reto.id);
  }

  const porMotivo = new Map<string, number>();
  for (const e of excluidos) porMotivo.set(e.motivo, (porMotivo.get(e.motivo) ?? 0) + 1);
  const detalle = [...porMotivo.entries()].map(([m, n]) => `${n} ${m}`).join(", ");

  return {
    destinatarios,
    excluidos,
    lectura: excluidos.length
      ? `${destinatarios.length} por avisar · ${excluidos.length} excluidos: ${detalle}`
      : `${destinatarios.length} por avisar`,
  };
}

async function nombreDe(db: PoolClient, tenantId: string, id: string): Promise<string> {
  const r = await db.query<{ nombre: string }>(
    `SELECT nombre FROM propietarios WHERE id = $1 AND tenant_id = $2`,
    [id, tenantId]
  );
  return r.rows[0]?.nombre ?? "Cliente";
}

/** La siguiente publicación compartible que todavía no sumó, cualquiera. */
async function publicacionSugerida(
  db: PoolClient,
  tenantId: string,
  reto: Reto
): Promise<string | null> {
  const r = await db.query<{ titulo: string }>(
    reto.publicaciones === "todas"
      ? `SELECT titulo FROM app_banners
          WHERE tenant_id = $1 AND compartible AND publicado AND NOT pausado
            AND desde <= now() AND hasta >= now()
          ORDER BY orden LIMIT 1`
      : `SELECT b.titulo FROM app_reto_publicaciones rp
           JOIN app_banners b ON b.id = rp.banner_id
          WHERE rp.tenant_id = $1 AND rp.reto_id = $2 AND b.compartible AND b.publicado
            AND NOT b.pausado AND b.desde <= now() AND b.hasta >= now()
          ORDER BY b.orden LIMIT 1`,
    reto.publicaciones === "todas" ? [tenantId] : [tenantId, reto.id]
  );
  return r.rows[0]?.titulo ?? null;
}

export async function anotarAviso(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  retoId: string
): Promise<void> {
  await db.query(
    `INSERT INTO app_reto_avisos (tenant_id, propietario_id, reto_id) VALUES ($1,$2,$3)`,
    [tenantId, propietarioId, retoId]
  );
}

// ---------------------------------------------------------------------
// LAS SUGERENCIAS AUTOMÁTICAS
// ---------------------------------------------------------------------

export interface Sugerencia {
  retoId: string;
  retoNombre: string;
  umbral: "cerca_de_la_meta" | "pocos_premios" | "cierra_pronto";
  titulo: string;
  diagnostico: string;
  plantilla: string;
  clientes: string[];
}

/**
 * Qué valdría la pena proponerle a la clínica hoy.
 *
 * NO MANDA NADA. Devuelve propuestas; la clínica las aprueba en
 * Iniciativas y recién ahí sale un mensaje. El prompt lo pide así y es
 * lo correcto: un sistema que decide solo a quién escribirle en nombre
 * de la clínica es un sistema que un día manda algo que la clínica no
 * habría mandado.
 */
export async function sugerencias(
  db: PoolClient,
  tenantId: string,
  hoy: string,
  umbrales: { faltan?: number; premios?: number; dias?: number } = {}
): Promise<Sugerencia[]> {
  const faltanMax = umbrales.faltan ?? 3;
  const premiosMin = umbrales.premios ?? 5;
  const diasMin = umbrales.dias ?? 5;

  const salida: Sugerencia[] = [];
  for (const reto of await retosVigentes(db, tenantId, hoy, "compartir")) {
    const periodoInicio = inicioDelPeriodo(reto.periodo, hoy);
    const cupo = await contarPremiosDelPeriodo(db, tenantId, reto, periodoInicio);
    const cierre = inicioDelSiguiente(reto.periodo, hoy);
    const dias = diasEntre(hoy, cierre);
    const todos = await participantes(db, tenantId, reto, hoy, "todos");

    const cerca = todos.filter((p) => !p.gano && p.faltan > 0 && p.faltan <= faltanMax);
    if (cerca.length > 0) {
      salida.push({
        retoId: reto.id,
        retoNombre: reto.nombre,
        umbral: "cerca_de_la_meta",
        titulo: `${cerca.length} clientes están a ${faltanMax} o menos de ganar ${reto.premioEtiqueta}`,
        diagnostico: `${cerca.length} a ${faltanMax} o menos`.slice(0, 48),
        plantilla:
          "Le faltan {faltan} compartidos para ganar {premio}. " +
          "Comparta {publicacion_sugerida} y ya casi lo tiene.",
        clientes: cerca.map((p) => p.propietarioId),
      });
    }

    const conAvance = todos.filter((p) => !p.gano && p.verificados > 0);
    if (cupo.restante !== null && cupo.restante > 0 && cupo.restante <= premiosMin && conAvance.length > 0) {
      salida.push({
        retoId: reto.id,
        retoNombre: reto.nombre,
        umbral: "pocos_premios",
        titulo: `Quedan ${cupo.restante} premios: ${conAvance.length} clientes con avance`,
        diagnostico: `quedan ${cupo.restante} premios`.slice(0, 48),
        plantilla:
          "Quedan {quedan_premios} premios de {premio} este período y a usted le faltan " +
          "{faltan} compartidos.",
        clientes: conAvance.map((p) => p.propietarioId),
      });
    }

    if (dias <= diasMin && conAvance.length > 0) {
      salida.push({
        retoId: reto.id,
        retoNombre: reto.nombre,
        umbral: "cierra_pronto",
        titulo: `El período cierra en ${dias} días: ${conAvance.length} clientes con avance`,
        diagnostico: `cierra en ${dias} días`.slice(0, 48),
        plantilla:
          "Quedan {dias_para_cierre} días y le faltan {faltan} compartidos para ganar {premio}.",
        clientes: conAvance.map((p) => p.propietarioId),
      });
    }
  }
  return salida;
}

// ---------------------------------------------------------------------
// ¿SIRVIÓ AVISAR?
// ---------------------------------------------------------------------

export interface ResultadoDeAvisar {
  avisados: number;
  sumaronDespues: number;
  ganaron: number;
  visitasNuevas: number;
  lectura: string;
}

/**
 * De los que recibieron un aviso de este reto, cuántos sumaron un
 * compartido verificado en los 7 días siguientes, cuántos ganaron y
 * cuántas visitas trajeron sus enlaces.
 */
export async function resultadoDeAvisar(
  db: PoolClient,
  tenantId: string,
  retoId: string,
  dias = 7
): Promise<ResultadoDeAvisar> {
  const r = await db.query<{
    avisados: string;
    sumaron: string;
    ganaron: string;
    visitas: string;
  }>(
    `WITH avisados AS (
       SELECT DISTINCT ON (propietario_id) propietario_id, enviado_en
         FROM app_reto_avisos
        WHERE tenant_id = $1 AND reto_id = $2
        ORDER BY propietario_id, enviado_en DESC
     )
     SELECT count(*)::text AS avisados,
            count(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM app_compartidos c
               WHERE c.tenant_id = $1 AND c.reto_id = $2
                 AND c.propietario_id = a.propietario_id
                 AND c.estado = 'verificado'
                 AND c.verificado_en BETWEEN a.enviado_en
                     AND a.enviado_en + ($3 || ' days')::interval
            ))::text AS sumaron,
            count(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM app_premios p
               WHERE p.tenant_id = $1 AND p.reto_id = $2
                 AND p.propietario_id = a.propietario_id
                 AND p.emitido_en >= a.enviado_en
            ))::text AS ganaron,
            COALESCE(sum((
              SELECT count(*) FROM app_banner_eventos e
               WHERE e.tenant_id = $1 AND e.tipo = 'visita_enlace'
                 AND e.compartidor_id = a.propietario_id
                 AND e.creado_en BETWEEN a.enviado_en
                     AND a.enviado_en + ($3 || ' days')::interval
            )), 0)::text AS visitas
       FROM avisados a`,
    [tenantId, retoId, String(dias)]
  );
  const f = r.rows[0];
  const avisados = Number(f?.avisados ?? 0);
  const sumaron = Number(f?.sumaron ?? 0);
  const ganaron = Number(f?.ganaron ?? 0);
  const visitas = Number(f?.visitas ?? 0);
  return {
    avisados,
    sumaronDespues: sumaron,
    ganaron,
    visitasNuevas: visitas,
    lectura:
      avisados === 0
        ? "Todavía no se avisó a nadie de este reto."
        : `De ${avisados} avisados, ${sumaron} compartieron en los ${dias} días siguientes y ` +
          `${ganaron} ganaron. Sus enlaces recibieron ${visitas} visita(s).`,
  };
}
