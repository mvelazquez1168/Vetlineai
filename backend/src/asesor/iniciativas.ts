import { PoolClient } from "pg";
import { fechaHoyEnZona, hoyEnLaClinica } from "../fecha";
import { ContextoAsesor } from "./herramientas";
import { Periodo, porLineaDeNegocio } from "../metricas/diccionario";
import { stockMuerto, quiebres } from "../inventario/diagnosticos";
import { reporteNps } from "../fidelizacion/encuestas";

// ---------------------------------------------------------------------
// INICIATIVAS Y SEGUIMIENTO — prompt 16b, §4.
//
// «Toda recomendación ejecutada queda como iniciativa» con **la métrica
// que debe moverse, su punto de partida y su horizonte**. Al vencer, el
// asesor informa el resultado medido con la misma métrica.
//
// ---------------------------------------------------------------------
// POR QUÉ EL PUNTO DE PARTIDA SE CONGELA
// ---------------------------------------------------------------------
//
// `valor_inicial` se mide y se guarda al crear la iniciativa, y no se
// vuelve a tocar. Si se recalculara al medir, el punto de partida se
// movería junto con los datos y la mejora siempre sería cero: es el
// mismo error que haría que un presupuesto revisado a mitad de año
// esconda el desvío.
//
// ---------------------------------------------------------------------
// Y POR QUÉ LA MEDICIÓN PUEDE DECIR «NO SE PUEDE MEDIR»
// ---------------------------------------------------------------------
//
// Algunas métricas no son medibles con lo que hay: «capital
// inmovilizado» sí, «clientes recuperados» sí, pero el margen de una
// campaña depende de la atribución del 14 y puede quedar en null. Una
// iniciativa que no se puede medir se cierra diciéndolo, no con un cero:
// un cero diría que la acción no sirvió, y lo que pasa es que no se
// sabe.
// ---------------------------------------------------------------------

export interface Iniciativa {
  id: string;
  titulo: string;
  diagnostico: string | null;
  accion: string;
  destinoTabla: string | null;
  destinoId: string | null;
  lista: unknown[];
  metrica: string;
  valorInicial: number | null;
  horizonteDias: number;
  venceEn: string;
  valorFinal: number | null;
  medidoEn: string | null;
  resultado: string | null;
  estado: string;
  aPedidoDe: string | null;
  creadoEn: string;
}

/** Las métricas que una iniciativa puede seguir, y cómo se miden. */
export const METRICAS: Record<
  string,
  { nombre: string; medir: (db: PoolClient, tenantId: string, p: Periodo, iniciativa: Iniciativa) => Promise<number | null>; comoSeLee: string }
> = {
  venta_atribuida: {
    nombre: "Venta atribuida a la campaña",
    comoSeLee: "sube",
    medir: async (db, tenantId, p, i) => {
      if (i.destinoTabla !== "crm_campanas" || !i.destinoId) return null;
      const r = await db.query<{ total: string }>(
        `SELECT COALESCE(sum(d.venta_atribuida), 0)::numeric(14,2)::text AS total
           FROM crm_campana_destinatarios d
          WHERE d.campana_id = $1 AND d.grupo = 'tratamiento'`,
        [i.destinoId]
      );
      void p;
      return Number(r.rows[0].total);
    },
  },
  clientes_recuperados: {
    nombre: "Clientes de la lista que volvieron",
    comoSeLee: "sube",
    medir: async (db, tenantId, p, i) => {
      const ids = (i.lista as string[]).filter((x) => typeof x === "string");
      if (ids.length === 0) return null;
      const r = await db.query<{ n: number }>(
        `SELECT count(DISTINCT pa.propietario_id)::int AS n
           FROM atenciones a
           JOIN pacientes pa ON pa.id = a.paciente_id
          WHERE a.tenant_id = $1 AND a.estado = 'cerrada'
            AND a.cerrada_en::date BETWEEN $2::date AND $3::date
            AND pa.propietario_id = ANY($4::uuid[])`,
        [tenantId, p.desde, p.hasta, ids]
      );
      return r.rows[0].n;
    },
  },
  capital_inmovilizado: {
    nombre: "Capital inmovilizado en stock parado",
    comoSeLee: "baja",
    medir: async (db, tenantId) => (await stockMuerto(db, tenantId)).capitalTotal,
  },
  venta_perdida: {
    nombre: "Venta perdida estimada por quiebres",
    comoSeLee: "baja",
    medir: async (db, tenantId, p) => (await quiebres(db, tenantId, p)).totalEstimado,
  },
  quiebres: {
    nombre: "Productos que estuvieron sin stock",
    comoSeLee: "baja",
    medir: async (db, tenantId, p) => (await quiebres(db, tenantId, p)).filas.length,
  },
  margen: {
    nombre: "Margen de contribución",
    comoSeLee: "sube",
    medir: async (db, tenantId, p) =>
      (await porLineaDeNegocio(db, tenantId, p)).reduce((s, l) => s + l.margen, 0),
  },
  items_sin_costo: {
    nombre: "Ítems vendidos sin costo cargado",
    comoSeLee: "baja",
    medir: async (db, tenantId, p) => {
      const lineas = await porLineaDeNegocio(db, tenantId, p);
      return lineas.reduce((s, l) => s + l.sin_costo, 0);
    },
  },
  nps: {
    nombre: "NPS",
    comoSeLee: "sube",
    medir: async (db, tenantId, p) => (await reporteNps(db, tenantId, p)).nps,
  },
  tareas_cerradas: {
    nombre: "Tareas de la lista que se cerraron",
    comoSeLee: "sube",
    medir: async (db, tenantId, p, i) => {
      const ids = (i.lista as string[]).filter((x) => typeof x === "string");
      if (ids.length === 0) return null;
      const r = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM crm_tareas
          WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND estado IN ('hecha', 'descartada')`,
        [tenantId, ids]
      );
      void p;
      return r.rows[0].n;
    },
  },
  oportunidades_convertidas: {
    nombre: "Oportunidades que se convirtieron",
    comoSeLee: "sube",
    medir: async (db, tenantId, p) => {
      const r = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM crm_oportunidades
          WHERE tenant_id = $1 AND estado = 'convertida'
            AND cerrada_en::date BETWEEN $2::date AND $3::date`,
        [tenantId, p.desde, p.hasta]
      );
      return r.rows[0].n;
    },
  },
  clientes_con_segunda_linea: {
    nombre: "Clientes de la lista que usaron la otra línea",
    comoSeLee: "sube",
    medir: async (db, tenantId, p, i) => {
      const ids = (i.lista as string[]).filter((x) => typeof x === "string");
      if (ids.length === 0) return null;
      const r = await db.query<{ n: number }>(
        `SELECT count(DISTINCT cu.propietario_id)::int AS n
           FROM vta_cuentas cu JOIN vta_cargos c ON c.cuenta_id = cu.id
          WHERE cu.tenant_id = $1 AND c.anulado_en IS NULL
            AND c.creado_en::date BETWEEN $2::date AND $3::date
            AND cu.propietario_id = ANY($4::uuid[])`,
        [tenantId, p.desde, p.hasta, ids]
      );
      return r.rows[0].n;
    },
  },
  preventivos_al_dia: {
    nombre: "Preventivos vencidos pendientes",
    comoSeLee: "baja",
    medir: async (db, tenantId) => {
      // POR LA DEFINICIÓN ÚNICA (`preventivos_vigentes`, migración 234).
      //
      // Antes leía la tabla y filtraba solo por el estado del paciente,
      // así que contaba las aplicaciones ya reemplazadas por una
      // posterior: en Medicavet decía 2 760 donde hay 1 634. La
      // iniciativa se mide contra este número, así que el número
      // equivocado también medía mal la mejora.
      const r = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n
           FROM preventivos_vigentes cp
          WHERE cp.tenant_id = $1
            AND cp.fecha_proxima_recomendada < CURRENT_DATE`,
        [tenantId]
      );
      return r.rows[0].n;
    },
  },
  controles_agendados: {
    nombre: "Controles recomendados con cita",
    comoSeLee: "sube",
    medir: async () => null,
  },
  comentarios_abiertos: {
    nombre: "Comentarios abiertos de la voz del cliente",
    comoSeLee: "baja",
    medir: async (db, tenantId) => {
      const r = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM voz_cliente
          WHERE tenant_id = $1 AND estado <> 'cerrado'`,
        [tenantId]
      );
      return r.rows[0].n;
    },
  },
};

function sumarDias(iso: string, dias: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export async function crearIniciativa(
  db: PoolClient,
  ctx: ContextoAsesor,
  d: {
    titulo: string;
    diagnostico: string | null;
    accion: string;
    destinoTabla: string | null;
    destinoId: string | null;
    lista: unknown[];
    metrica: string;
    horizonteDias: 30 | 60 | 90;
    mensajeId: string | null;
  }
): Promise<{ id: string; valorInicial: number | null; yaExistia: boolean; venceEn: string }> {
  // UNA SOLA POR RESPUESTA Y ACCIÓN (migración 212). Miguel apretó el
  // botón tres veces —porque no pasaba nada visible— y quedaron tres
  // iniciativas idénticas con sus tres campañas.
  //
  // SE BUSCA ANTES DE INSERTAR y además hay un índice único: lo primero
  // cubre el doble clic, que es el caso real; lo segundo cubre dos
  // transacciones simultáneas, que es el caso raro. El índice todavía no
  // existe en esta base —las tres duplicadas siguen ahí y Miguel las
  // cancela a mano—, y por eso esto no se puede escribir como un
  // `ON CONFLICT`.
  if (d.mensajeId) {
    const ya = await db.query<{ id: string; valor_inicial: string | null; vence_en: string }>(
      `SELECT id, valor_inicial::text, vence_en::text FROM iniciativas
        WHERE tenant_id = $1 AND mensaje_id = $2 AND accion = $3
        ORDER BY creado_en LIMIT 1`,
      [ctx.tenantId, d.mensajeId, d.accion]
    );
    if (ya.rows.length > 0) {
      return {
        id: ya.rows[0].id,
        valorInicial: ya.rows[0].valor_inicial === null ? null : Number(ya.rows[0].valor_inicial),
        yaExistia: true,
        venceEn: ya.rows[0].vence_en,
      };
    }
  }

  // LA ZONA VIENE EN EL CONTEXTO, que la rutas arman con
  // `req.auth!.zonaHoraria`: no hace falta ir a la base por ella.
  const hoy = fechaHoyEnZona(ctx.zonaHoraria);
  const periodoPrevio: Periodo = { desde: sumarDias(hoy, -d.horizonteDias), hasta: hoy };

  // EL PUNTO DE PARTIDA SE MIDE AHORA. Sin esto no hay con qué comparar
  // al vencer, y la iniciativa se convierte en una anécdota.
  let valorInicial: number | null = null;
  const def = METRICAS[d.metrica];
  if (def) {
    valorInicial = await def
      .medir(db, ctx.tenantId, periodoPrevio, {
        id: "",
        titulo: d.titulo,
        diagnostico: d.diagnostico,
        accion: d.accion,
        destinoTabla: d.destinoTabla,
        destinoId: d.destinoId,
        lista: d.lista,
        metrica: d.metrica,
        valorInicial: null,
        horizonteDias: d.horizonteDias,
        venceEn: hoy,
        valorFinal: null,
        medidoEn: null,
        resultado: null,
        estado: "en_curso",
        aPedidoDe: null,
        creadoEn: hoy,
      })
      .catch(() => null);
  }

  const r = await db.query<{ id: string; vence_en: string }>(
    `INSERT INTO iniciativas
       (tenant_id, titulo, diagnostico, accion, destino_tabla, destino_id, lista,
        metrica, valor_inicial, horizonte_dias, vence_en, a_pedido_de, mensaje_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11::date,$12,$13)
     RETURNING id, vence_en::text`,
    [
      ctx.tenantId,
      d.titulo.slice(0, 160),
      d.diagnostico,
      d.accion,
      d.destinoTabla,
      d.destinoId,
      JSON.stringify(d.lista),
      d.metrica,
      valorInicial,
      d.horizonteDias,
      sumarDias(hoy, d.horizonteDias),
      ctx.personaId,
      d.mensajeId,
    ]
  );
  return {
    id: r.rows[0].id,
    valorInicial,
    yaExistia: false,
    venceEn: r.rows[0].vence_en,
  };
}

export async function iniciativas(
  db: PoolClient,
  tenantId: string,
  filtros: { estado?: string } = {}
): Promise<Array<Iniciativa & { metricaNombre: string; comoSeLee: string; persona: string | null }>> {
  const r = await db.query<{
    id: string;
    titulo: string;
    diagnostico: string | null;
    accion: string;
    destino_tabla: string | null;
    destino_id: string | null;
    lista: unknown[];
    metrica: string;
    valor_inicial: string | null;
    horizonte_dias: number;
    vence_en: string;
    valor_final: string | null;
    medido_en: string | null;
    resultado: string | null;
    estado: string;
    a_pedido_de: string | null;
    persona: string | null;
    creado_en: string;
  }>(
    // DEFECTO REAL, ENCONTRADO POR EL VERIFICADOR: esto decía `i.*`, y
    // entonces `vence_en`, `medido_en` y `creado_en` volvían como `Date`
    // aunque el tipo dijera `string`. Dos consecuencias, las dos graves:
    //
    //   · `i.venceEn <= hoy` comparaba un Date con un string y daba
    //     SIEMPRE FALSO, así que `medirVencidas` no medía NUNCA nada y el
    //     job de la mañana no habría informado un solo resultado;
    //   · `i.creadoEn.slice(0, 10)` habría explotado sobre un Date.
    //
    // Las fechas se castean a texto acá, que es el único lugar donde se
    // leen. Es la misma clase de error que el repo ya tuvo con
    // `String(Date)` en las notificaciones.
    `SELECT i.id, i.titulo, i.diagnostico, i.accion, i.destino_tabla, i.destino_id,
            i.lista, i.metrica, i.valor_inicial, i.horizonte_dias,
            i.vence_en::text AS vence_en, i.valor_final,
            i.medido_en::text AS medido_en, i.resultado, i.estado,
            i.a_pedido_de, i.creado_en::text AS creado_en,
            p.nombre AS persona
       FROM iniciativas i
       LEFT JOIN personas p ON p.id = i.a_pedido_de
      WHERE i.tenant_id = $1 AND ($2::varchar IS NULL OR i.estado = $2::varchar)
      ORDER BY i.creado_en DESC`,
    [tenantId, filtros.estado ?? null]
  );
  return r.rows.map((f) => ({
    id: f.id,
    titulo: f.titulo,
    diagnostico: f.diagnostico,
    accion: f.accion,
    destinoTabla: f.destino_tabla,
    destinoId: f.destino_id,
    lista: Array.isArray(f.lista) ? f.lista : [],
    metrica: f.metrica,
    valorInicial: f.valor_inicial === null ? null : Number(f.valor_inicial),
    horizonteDias: f.horizonte_dias,
    venceEn: f.vence_en,
    valorFinal: f.valor_final === null ? null : Number(f.valor_final),
    medidoEn: f.medido_en,
    resultado: f.resultado,
    estado: f.estado,
    aPedidoDe: f.a_pedido_de,
    persona: f.persona,
    creadoEn: f.creado_en,
    metricaNombre: METRICAS[f.metrica]?.nombre ?? f.metrica,
    comoSeLee: METRICAS[f.metrica]?.comoSeLee ?? "sube",
  }));
}

/**
 * Mide las iniciativas que vencieron.
 *
 * LA MEDICIÓN ES DEL CÓDIGO, con la misma función que midió el punto de
 * partida. El modelo no entra: una medición que depende de una
 * redacción no es una medición.
 */
export async function medirVencidas(
  db: PoolClient,
  tenantId: string
): Promise<Array<{ id: string; titulo: string; resultado: string }>> {
  // EL DÍA DE LA CLÍNICA (D-010): con el del servidor, una iniciativa
  // que vence mañana se medía hoy a partir de las 18:00 de Costa Rica.
  const hoy = await hoyEnLaClinica(db, tenantId);
  const pendientes = (await iniciativas(db, tenantId, { estado: "en_curso" })).filter(
    (i) => i.venceEn <= hoy
  );
  const salida: Array<{ id: string; titulo: string; resultado: string }> = [];

  for (const i of pendientes) {
    const def = METRICAS[i.metrica];
    const periodo: Periodo = { desde: i.creadoEn.slice(0, 10), hasta: i.venceEn };
    const valor = def ? await def.medir(db, tenantId, periodo, i).catch(() => null) : null;

    let resultado: string;
    if (valor === null) {
      // NO SE PUEDE MEDIR NO ES CERO. Se dice, y la iniciativa se cierra
      // igual: dejarla abierta para siempre sería peor.
      resultado =
        `No se pudo medir «${def?.nombre ?? i.metrica}» con los datos que hay. ` +
        `La iniciativa se cierra sin resultado: un cero diría que no sirvió, y lo que pasa es que no se sabe.`;
    } else {
      const inicial = i.valorInicial;
      const mejoro =
        inicial === null
          ? null
          : def?.comoSeLee === "baja"
            ? valor < inicial
            : valor > inicial;
      resultado =
        `${def?.nombre ?? i.metrica}: ` +
        (inicial === null
          ? `${redondear(valor)} al cierre (no había punto de partida medido).`
          : `${redondear(inicial)} al empezar y ${redondear(valor)} a los ${i.horizonteDias} días. ` +
            (mejoro ? "Mejoró." : valor === inicial ? "No cambió." : "Empeoró.")) +
        ` Es una medición de la métrica, no una prueba de causa: en el mismo período pasaron otras cosas.`;
    }

    await db.query(
      `UPDATE iniciativas
          SET valor_final = $2, medido_en = now(), resultado = $3, estado = 'medida'
        WHERE id = $1`,
      [i.id, valor, resultado]
    );
    salida.push({ id: i.id, titulo: i.titulo, resultado });
  }
  return salida;
}

function redondear(n: number): string {
  return Math.abs(n) >= 1000
    ? `₡${Math.round(n).toLocaleString("es-CR")}`
    : String(Math.round(n * 100) / 100);
}

export async function cancelarIniciativa(
  db: PoolClient,
  tenantId: string,
  id: string,
  motivo: string
): Promise<void> {
  await db.query(
    `UPDATE iniciativas SET estado = 'cancelada', resultado = $3, medido_en = now()
      WHERE id = $1 AND tenant_id = $2 AND estado = 'en_curso'`,
    [id, tenantId, `Cancelada: ${motivo}`]
  );
}

/**
 * La historia de las iniciativas, para estimar la próxima (§2).
 *
 * «El valor estimado de una acción usa la historia de la propia
 * clínica». Esto es esa historia: de las campañas medidas, cuánta venta
 * atribuida trajo cada cliente contactado. Si no hay ninguna, devuelve
 * `null` y quien estima usa el supuesto de la política, DICIÉNDOLO.
 */
export async function historiaParaEstimar(
  db: PoolClient,
  tenantId: string
): Promise<{ porCliente: number | null; campanas: number }> {
  const r = await db.query<{ campanas: number; total: string; contactados: string }>(
    `SELECT count(DISTINCT i.id)::int AS campanas,
            COALESCE(sum(i.valor_final), 0)::numeric(14,2)::text AS total,
            COALESCE(sum(jsonb_array_length(i.lista)), 0)::text AS contactados
       FROM iniciativas i
      WHERE i.tenant_id = $1 AND i.estado = 'medida'
        AND i.accion = 'campana_borrador' AND i.valor_final IS NOT NULL`,
    [tenantId]
  );
  const contactados = Number(r.rows[0].contactados);
  return {
    porCliente: contactados > 0 ? Math.round((Number(r.rows[0].total) / contactados) * 100) / 100 : null,
    campanas: r.rows[0].campanas,
  };
}

/**
 * La iniciativa que esta respuesta del asesor ya creó, si la creó.
 *
 * SE PREGUNTA ANTES DE HACER NADA, y por eso vive acá y no dentro de
 * `crearIniciativa`: la campaña se arma en tres pasos —segmento,
 * campaña, iniciativa— y descubrir el duplicado en el último paso deja
 * un segmento y una campaña de más. Fue exactamente lo que pasó: tres
 * clics dejaron tres de cada cosa.
 */
export async function iniciativaDeLaRespuesta(
  db: PoolClient,
  tenantId: string,
  mensajeId: string | null | undefined,
  accion: string
): Promise<{
  id: string;
  destinoTabla: string | null;
  destinoId: string | null;
  venceEn: string;
  clientes: number;
} | null> {
  if (!mensajeId) return null;
  const r = await db.query<{
    id: string;
    destino_tabla: string | null;
    destino_id: string | null;
    vence_en: string;
    clientes: number;
  }>(
    `SELECT id, destino_tabla, destino_id, vence_en::text,
            COALESCE(jsonb_array_length(lista), 0)::int AS clientes
       FROM iniciativas
      WHERE tenant_id = $1 AND mensaje_id = $2 AND accion = $3
      ORDER BY creado_en LIMIT 1`,
    [tenantId, mensajeId, accion]
  );
  if (r.rows.length === 0) return null;
  const f = r.rows[0];
  return {
    id: f.id,
    destinoTabla: f.destino_tabla,
    destinoId: f.destino_id,
    venceEn: f.vence_en,
    clientes: f.clientes,
  };
}

/**
 * ¿Ya hay una iniciativa EN CURSO con esta misma acción y esta misma
 * lista de clientes?
 *
 * No es lo mismo que la de arriba: esto atrapa el caso de dos respuestas
 * distintas del asesor —dos preguntas, dos mensajes— que terminan
 * proponiendo lo mismo. Ahí no se bloquea: se avisa y se deja decidir,
 * porque repetir una campaña a los mismos clientes puede ser deliberado.
 */
export async function iniciativaIgualEnCurso(
  db: PoolClient,
  tenantId: string,
  accion: string,
  ids: string[]
): Promise<{ id: string; desde: Date } | null> {
  if (ids.length === 0) return null;
  // EL INSTANTE, NO SU TEXTO: con `creado_en::text` la fecha llegaba
  // en UTC y el aviso decía un día de más a partir de las 18:00 de Costa
  // Rica (D-010). Quien lo muestra la convierte a la zona de la clinica.
  const r = await db.query<{ id: string; creado_en: Date }>(
    `SELECT id, creado_en
       FROM iniciativas
      WHERE tenant_id = $1 AND accion = $2 AND estado = 'en_curso'
        -- LA MISMA LISTA, sin importar el orden: los dos sentidos del
        -- «contiene» es la forma de preguntar «son iguales como
        -- conjunto» en jsonb.
        AND lista @> $3::jsonb AND lista <@ $3::jsonb
      ORDER BY creado_en DESC LIMIT 1`,
    [tenantId, accion, JSON.stringify(ids)]
  );
  if (r.rows.length === 0) return null;
  return { id: r.rows[0].id, desde: r.rows[0].creado_en };
}
