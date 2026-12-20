import { PoolClient } from "pg";
import { deudores, resumenPorCobrar } from "../finanzas/cobranza";
import {
  CARGOS_DEL_PERIODO,
  COSTO_DIRECTO,
  CTE_COMISION_POR_CARGO,
  CTE_COSTO_RECETA,
  FROM_CARGOS_CON_COSTO,
  INGRESO_CARGO,
  SIN_COSTO,
} from "../finanzas/costos";
import { JOIN_LINEA_DEL_CARGO, LINEA_DEL_CARGO } from "../finanzas/lineaDelCargo";

// ---------------------------------------------------------------------
// EL DICCIONARIO DE MÉTRICAS — prompt 12, §1.
//
// UNA SOLA DEFINICIÓN POR NÚMERO. Cada métrica se define una vez, acá, y
// el mismo cálculo alimenta la tarjeta, el gráfico, la lista del
// drill-down, la exportación y —cuando llegue— el agente del 16.
//
// POR QUÉ ESTO ES EL CENTRO DEL PROMPT: un indicador calculado en dos
// lugares es dos indicadores. El día que uno excluye las notas de
// crédito y el otro no, la clínica tiene dos cifras de ingresos y
// ninguna forma de saber cuál es. Acá cada métrica declara **qué
// excluye**, **a qué fecha se imputa** y **de dónde sale**, y la lista
// del drill-down se arma con el MISMO `FROM` y el MISMO `WHERE` que el
// total.
//
// LA REGLA QUE SE VERIFICA: la suma de la lista es igual al número de
// la tarjeta. Si no, hay dos definiciones y una está mal.
// ---------------------------------------------------------------------

export type ClaveMetrica =
  | "ingresos"
  | "ticket_promedio"
  | "atenciones"
  | "clientes_nuevos"
  | "ocupacion"
  | "inasistencias"
  | "por_cobrar"
  | "cargos_fugados"
  | "margen"
  | "retencion"
  // La vista FISCAL de la venta, que es otra cosa que la venta (D-022).
  | "facturado_electronicamente"
  // Del 13b. Vive acá porque el diccionario es UNA sola lista: una
  // métrica que existiera solo en su módulo sería una métrica que los
  // dashboards no pueden mostrar.
  | "ventas_desestacionalizadas";

export interface DefinicionMetrica {
  clave: ClaveMetrica;
  nombre: string;
  /** En lenguaje simple: lo que ve quien toca el ícono de información. */
  descripcion: string;
  formula: string;
  /** Las tablas de las que sale, para el diccionario publicado. */
  fuente: string;
  /** Qué NO cuenta. Es la mitad de la definición. */
  excluye: string;
  /** A qué fecha se imputa, y por qué esa. */
  imputacion: string;
  /** Cómo se muestra. */
  formato: "dinero" | "entero" | "porcentaje";
  /** Si necesita el permiso de ver costos (§10). */
  requierePermiso?: string;
  /** Si tiene lista: qué se ve al hacer clic. */
  drillDown?: string;
}

export const METRICAS: DefinicionMetrica[] = [
  {
    clave: "ingresos",
    nombre: "Ingresos",
    descripcion: "Lo que la clínica vendió en el período, sin el IVA y sin los descuentos.",
    formula: "suma(cantidad × precio − descuento) de los cargos no anulados",
    fuente: "vta_cargos",
    excluye:
      "los cargos anulados; el IVA, que es de Hacienda y está de paso; lo que consume un paquete prepagado ya cobrado se cuenta por su valor reconocido, no otra vez",
    imputacion:
      "la fecha del cargo. Es cuando la clínica hizo el trabajo, y no cambia si el cliente paga tarde ni si la factura electrónica sale otro día",
    formato: "dinero",
    drillDown: "los cargos del período, con su cuenta, su paciente y su ítem",
  },
  {
    clave: "facturado_electronicamente",
    nombre: "Facturado electrónicamente",
    descripcion:
      "De esa venta, cuánto pasó por Hacienda. Es la vista fiscal, y es OTRA cifra que los ingresos: no se suman.",
    formula: "suma(comprobantes de venta sin IVA) − suma(notas de crédito sin IVA)",
    fuente: "fact_comprobantes",
    excluye: "los comprobantes rechazados por Hacienda y los anulados",
    imputacion: "la fecha de emisión del comprobante, que es la que usa el contador",
    formato: "dinero",
  },
  {
    clave: "ticket_promedio",
    nombre: "Ticket promedio",
    descripcion: "Cuánto deja, en promedio, cada cuenta que se cobró.",
    formula: "ingresos ÷ cantidad de cuentas con cargos en el período",
    fuente: "vta_cargos, vta_cuentas",
    excluye:
      "las cuentas sin ningún cargo del período: el divisor y el dividendo tienen que mirar los mismos días, o el promedio no significa nada",
    imputacion: "la del ingreso que promedia",
    formato: "dinero",
  },
  {
    clave: "atenciones",
    nombre: "Atenciones",
    descripcion: "Las consultas que se cerraron y se firmaron en el período.",
    formula: "cantidad de atenciones con estado cerrada",
    fuente: "atenciones",
    excluye:
      "las atenciones abiertas o a medio escribir: una consulta sin firmar todavía no pasó del todo",
    imputacion: "la fecha de cierre, no la de apertura",
    formato: "entero",
    drillDown: "las atenciones cerradas, con su paciente y su médico",
  },
  {
    clave: "clientes_nuevos",
    nombre: "Clientes nuevos",
    descripcion: "Clientes cuya PRIMERA atención o compra cayó en el período.",
    formula: "clientes cuya primera actividad está dentro del período",
    fuente: "propietarios, atenciones, vta_cuentas",
    excluye:
      "los que se dieron de alta pero nunca vinieron: un cliente cargado en el sistema no es un cliente",
    imputacion: "la fecha de su primera actividad real",
    formato: "entero",
    drillDown: "los clientes y la fecha de su primera visita",
  },
  {
    clave: "ocupacion",
    nombre: "Ocupación de la agenda",
    descripcion: "Qué parte del tiempo disponible de la clínica está citado.",
    formula: "minutos citados ÷ minutos disponibles según el horario de la clínica",
    fuente: "citas, clinica_horario",
    excluye: "las citas canceladas; los días que la clínica no abre",
    imputacion: "la fecha de la cita",
    formato: "porcentaje",
  },
  {
    clave: "inasistencias",
    nombre: "Inasistencias",
    descripcion: "De las citas del período, cuántas no se presentaron.",
    formula: "citas no presentadas ÷ citas del período",
    fuente: "citas",
    excluye:
      "las canceladas con aviso: avisar que no se puede venir no es faltar, y contarlas igual castiga al cliente que avisó",
    imputacion: "la fecha de la cita",
    formato: "porcentaje",
    drillDown: "las citas no presentadas, con su cliente",
  },
  {
    clave: "por_cobrar",
    nombre: "Cuentas por cobrar",
    descripcion: "Lo que los clientes deben hoy, venga del período que venga.",
    formula: "facturas a crédito − abonos aplicados",
    fuente: "fact_comprobantes, vta_abono_aplicaciones",
    excluye: "lo que se cobró al contado",
    imputacion:
      "no se imputa a un período: es un saldo de HOY. Cambiar el período no lo cambia, y la pantalla lo dice",
    formato: "dinero",
    drillDown: "los deudores con su saldo",
  },
  {
    clave: "cargos_fugados",
    nombre: "Cargos fugados",
    descripcion:
      "Lo que se registró en una atención ya cerrada y nunca se cobró. Es plata que la clínica hizo y no facturó.",
    formula: "cargos de cuentas abiertas cuya atención ya cerró, más las cuentas abiertas hace más de N días",
    fuente: "vta_cargos, vta_cuentas, atenciones",
    excluye:
      "los cargos anulados y las cuentas ya cobradas. Y TODO, si la clínica cobra en otro sistema: mientras «Esta clínica cobra fuera de Vetline» esté encendido, un cargo que nadie cobra acá es lo normal y no una fuga",
    imputacion: "la fecha del cargo",
    formato: "dinero",
    drillDown: "los cargos sin cobrar, con su cuenta y su paciente, para poder recuperarlos",
  },
  {
    clave: "margen",
    nombre: "Margen de contribución",
    descripcion: "Lo que queda después de pagar lo que costó: ingresos menos costo directo.",
    formula:
      "ingresos − costo directo (producto del inventario + insumos de la receta del servicio + comisión aprobada)",
    fuente: "vta_cargos, inv_movimientos, inv_servicio_insumos, com_liquidacion_lineas",
    excluye:
      "los ítems SIN COSTO CARGADO, que se cuentan aparte y nunca como 100 % de margen: eso sería inventar que algo no costó nada",
    imputacion:
      "la del ingreso. El insumo de una receta se valora al ÚLTIMO costo conocido de ese producto —el costo de reponerlo— porque la receta no dice de qué lote salió",
    formato: "dinero",
    requierePermiso: "catalogo.ver_costos",
    drillDown: "los cargos con su ingreso, su costo y su margen",
  },
  {
    clave: "retencion",
    nombre: "Retención",
    descripcion:
      "De los clientes que vinieron en el período anterior, cuántos volvieron en este.",
    formula: "clientes con actividad en los dos períodos ÷ clientes con actividad en el anterior",
    fuente: "atenciones, vta_cuentas",
    excluye: "los clientes nuevos de este período: no se puede retener a quien todavía no estaba",
    imputacion: "la fecha de la actividad",
    formato: "porcentaje",
  },
  {
    clave: "ventas_desestacionalizadas",
    nombre: "Ventas desestacionalizadas",
    descripcion:
      "La venta del mes dividida por su índice estacional: cuánto se habría vendido si hubiera sido un mes promedio. Sirve para saber si la clínica crece de verdad o si solo tuvo un buen diciembre.",
    formula: "venta del mes ÷ índice estacional de ese mes",
    fuente: "vta_serie_dia, est_indices (prompt 13b)",
    excluye:
      "los meses que la dirección marcó como atípicos y confirmó; los meses sin índice por falta de historia, que quedan sin valor en vez de contarse como índice 1",
    imputacion: "el día del cargo, igual que el resto de la serie de ventas",
    formato: "dinero",
    drillDown: "la serie mensual con su observado, su tendencia y su índice",
  },
];

export function definicion(clave: ClaveMetrica): DefinicionMetrica {
  const d = METRICAS.find((m) => m.clave === clave);
  if (!d) throw new Error(`No existe la métrica «${clave}».`);
  return d;
}

export interface Periodo {
  desde: string;
  hasta: string;
}

export interface FiltrosMetrica {
  lineaNegocio?: string | null;
  medicoId?: string | null;
}

/**
 * EL `WHERE` DE LOS COMPROBANTES DE VENTA, en un solo lugar.
 *
 * Lo comparten el total de ingresos, el desglose por línea y la lista
 * del drill-down. Está escrito una vez para que no puedan divergir:
 * ese es el defecto que este módulo existe para evitar.
 */
export const MONTO_SIN_IVA = `
  (f.total_comprobante - COALESCE(f.total_impuesto, 0))
  * CASE WHEN f.moneda = 'CRC' THEN 1 ELSE COALESCE(f.tipo_cambio, 1) END
`;

/**
 * Los estados en los que un comprobante CUENTA como venta.
 *
 * Exportado junto con el monto para que quien arme otra consulta sobre
 * comprobantes —la salud del negocio del 16c, por ejemplo— no escriba
 * su propia lista. Una lista distinta de estados es una venta distinta.
 */
export const ESTADOS_DE_VENTA = ["aceptado", "aceptado_parcial", "enviado", "en_cola"];

/**
 * Los comprobantes que cuentan, de venta y de nota de crédito juntos,
 * con el signo en un `CASE`.
 *
 * Antes eran dos `WHERE` separados y dos subconsultas. Lo usa
 * `facturadoElectronicamente()` y `resumenFacturacion()`, que son los
 * dos únicos lugares que miran comprobantes para dar una cifra de
 * dinero: desde D-022, el ingreso **no** sale de acá.
 */
const COMPROBANTES_QUE_CUENTAN = `
  f.tenant_id = $1
  AND f.fecha_emision::date BETWEEN $2::date AND $3::date
  AND f.tipo_comprobante IN ('01', '03', '04')
  AND f.estado IN ('aceptado', 'aceptado_parcial', 'enviado', 'en_cola')
`;

export interface ValorMetrica {
  clave: ClaveMetrica;
  valor: number;
  /** El mismo cálculo en el período anterior, para la variación. */
  anterior: number | null;
  /** Cuántos ítems quedaron fuera por no tener costo (solo margen). */
  sinCosto?: number;
}

/** Ingresos: comprobantes de venta sin IVA, menos notas de crédito. */
/**
 * EL INGRESO ES LA VENTA, Y SALE DE UNA SOLA FUNCIÓN (D-022).
 *
 * Esto sumaba **solo `fact_comprobantes`**, y Medicavet no tiene ni uno
 * —la factura electrónica arranca en enero—, así que Reportes, Inicio,
 * el asesor y las exportaciones mostraban **₡0** mientras Finanzas
 * mostraba ₡7,2 millones del mismo mes. Dos pantallas del mismo sistema
 * contestando distinto a la misma pregunta.
 *
 * Ahora delega en `ingresoDeVenta` de `finanzas/costos.ts`, que es la
 * que ya usaban el estado de resultados y la rentabilidad. No pueden
 * volver a divergir porque no hay dos definiciones.
 *
 * Lo facturado electrónicamente tiene su propia cifra:
 * `facturadoElectronicamente()`, acá abajo.
 */
export async function ingresos(db: PoolClient, tenantId: string, p: Periodo): Promise<number> {
  const { ingresoDeVenta } = await import("../finanzas/costos");
  return ingresoDeVenta(db, tenantId, { desde: p.desde, hasta: p.hasta });
}

/**
 * Lo que pasó por Hacienda. Es la vista FISCAL de la venta, no la venta:
 * para una clínica que todavía no factura electrónicamente es ₡0 y está
 * bien que lo sea.
 *
 * NO se suma con el ingreso: `fact_comprobantes` no tiene ninguna
 * columna que lo ligue a `vta_cuentas` —verificado—, así que no hay por
 * dónde unirlos sin contar doble. Está en el backlog para antes del 1 de
 * enero.
 */
export async function facturadoElectronicamente(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<number> {
  // Una sola pasada, con el signo en un CASE: la nota de crédito resta.
  // Es el mismo molde de `resumenFacturacion` más abajo.
  const r = await db.query<{ total: string }>(
    `SELECT COALESCE(sum(
              CASE WHEN f.tipo_comprobante = '03' THEN -1 ELSE 1 END
              * ${MONTO_SIN_IVA}
            ), 0)::numeric(14,2)::text AS total
       FROM fact_comprobantes f
      WHERE ${COMPROBANTES_QUE_CUENTAN}`,
    [tenantId, p.desde, p.hasta]
  );
  return Number(r.rows[0].total);
}

/** La lista que compone los ingresos. Mismo `WHERE` que el total. */
/** El detalle del ingreso: los cargos, no los comprobantes (D-022). */
export async function listaDeIngresos(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<Array<Record<string, unknown>>> {
  const { listaDeIngresoDeVenta } = await import("../finanzas/costos");
  return listaDeIngresoDeVenta(db, tenantId, { desde: p.desde, hasta: p.hasta });
}

export async function atenciones(db: PoolClient, tenantId: string, p: Periodo): Promise<number> {
  const r = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM atenciones a
      WHERE a.tenant_id = $1 AND a.estado = 'cerrada'
        AND a.cerrada_en::date BETWEEN $2::date AND $3::date`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows[0].n;
}

export async function listaDeAtenciones(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<Array<Record<string, unknown>>> {
  const r = await db.query(
    `SELECT a.cerrada_en::date::text AS fecha,
            pac.nombre AS paciente,
            -- EL MÉDICO, Y SI NO HAY, DE DÓNDE SALIÓ LA ATENCIÓN.
            --
            -- Las importadas de Digital Vet pueden no tener médico
            -- ligado —el archivo trae el nombre como texto, no una
            -- persona de esta clínica— y la columna mostraba «—», que
            -- no dice nada. Ahora dice el nombre del archivo si está, y
            -- si no, que vino importada: «—» hacía pensar en un dato
            -- perdido cuando lo que pasa es que la atención es vieja.
            --
            -- El título va con persona_nombre_con_titulo: la
            -- migración 269 sacó el «Dra.» de personas.nombre, así que
            -- per.nombre a secas mostraba el nombre pelado.
            COALESCE(
              persona_nombre_con_titulo(per.titulo, per.nombre),
              NULLIF(btrim(COALESCE(a.medico_nombre_origen, '')), ''),
              CASE WHEN a.origen_sistema = 'digital_vet'
                   THEN 'Importada de Digital Vet' END
            ) AS medico,
            -- EL TIPO COMO SE LEE, no como se guarda. La columna decía
            -- consulta_general; la función es la única que traduce.
            COALESCE(
              tipo_consulta_visible(a.tenant_id, a.tipo_consulta),
              CASE WHEN a.origen_sistema = 'digital_vet'
                   THEN 'Importada de Digital Vet' END
            ) AS tipo_consulta,
            a.id,
            -- EL PACIENTE, PARA PODER ABRIR SU FICHA. Sin esto el
            -- enlace no tenía a dónde ir y caía en la lista.
            a.paciente_id
       FROM atenciones a
       JOIN pacientes pac ON pac.id = a.paciente_id
       LEFT JOIN personas per ON per.id = a.medico_id
      WHERE a.tenant_id = $1 AND a.estado = 'cerrada'
        AND a.cerrada_en::date BETWEEN $2::date AND $3::date
      ORDER BY a.cerrada_en DESC`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows;
}

export async function clientesNuevos(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<number> {
  const r = await db.query<{ n: number }>(
    `WITH primera AS (
       SELECT pr.id, min(act.fecha) AS fecha
         FROM propietarios pr
         JOIN LATERAL (
           SELECT min(a.creado_en::date) AS fecha
             FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
            WHERE pa.propietario_id = pr.id
           UNION ALL
           SELECT min(c.abierta_en::date) FROM vta_cuentas c WHERE c.propietario_id = pr.id
         ) act ON true
        WHERE pr.tenant_id = $1
        GROUP BY pr.id
     )
     SELECT count(*)::int AS n FROM primera
      WHERE fecha BETWEEN $2::date AND $3::date`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows[0].n;
}

export async function listaDeClientesNuevos(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<Array<Record<string, unknown>>> {
  const r = await db.query(
    `WITH primera AS (
       SELECT pr.id, pr.nombre, pr.telefono, min(act.fecha) AS fecha
         FROM propietarios pr
         JOIN LATERAL (
           SELECT min(a.creado_en::date) AS fecha
             FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
            WHERE pa.propietario_id = pr.id
           UNION ALL
           SELECT min(c.abierta_en::date) FROM vta_cuentas c WHERE c.propietario_id = pr.id
         ) act ON true
        WHERE pr.tenant_id = $1
        GROUP BY pr.id, pr.nombre, pr.telefono
     )
     SELECT nombre AS cliente, telefono, fecha::text, id FROM primera
      WHERE fecha BETWEEN $2::date AND $3::date
      ORDER BY fecha DESC`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows;
}

/**
 * Inasistencias: no presentadas sobre el total de citas del período.
 *
 * Las canceladas **con aviso** no cuentan ni arriba ni abajo: avisar no
 * es faltar, y dejarlas en el denominador le bajaría el indicador a la
 * clínica que tiene clientes que avisan.
 */
export async function inasistencias(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ porcentaje: number; noShow: number; total: number }> {
  const r = await db.query<{ no_show: number; total: number }>(
    `SELECT count(*) FILTER (WHERE estado = 'no_show')::int AS no_show,
            count(*) FILTER (WHERE estado <> 'cancelada')::int AS total
       FROM citas
      WHERE tenant_id = $1 AND fecha BETWEEN $2::date AND $3::date`,
    [tenantId, p.desde, p.hasta]
  );
  const { no_show, total } = r.rows[0];
  return {
    porcentaje: total > 0 ? Math.round((no_show / total) * 1000) / 10 : 0,
    noShow: no_show,
    total,
  };
}

export async function listaDeInasistencias(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<Array<Record<string, unknown>>> {
  const r = await db.query(
    `SELECT c.fecha::text, c.hora_inicio::text, pac.nombre AS paciente,
            pr.nombre AS cliente, pr.telefono, per.nombre AS medico, c.id
       FROM citas c
       JOIN pacientes pac ON pac.id = c.paciente_id
       LEFT JOIN propietarios pr ON pr.id = pac.propietario_id
       LEFT JOIN personas per ON per.id = c.medico_id
      WHERE c.tenant_id = $1 AND c.estado = 'no_show'
        AND c.fecha BETWEEN $2::date AND $3::date
      ORDER BY c.fecha DESC`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows;
}

/**
 * Ocupación: minutos citados sobre minutos que la clínica abre.
 *
 * SIN HORARIO CONFIGURADO NO HAY OCUPACIÓN, y se devuelve `null` en vez
 * de 0: un 0 % diría «la agenda está vacía» cuando lo que pasa es que
 * nadie configuró el horario.
 */
export async function ocupacion(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ porcentaje: number | null; minutosCitados: number; minutosDisponibles: number }> {
  const citados = await db.query<{ minutos: number }>(
    `SELECT COALESCE(sum(duracion_minutos), 0)::int AS minutos
       FROM citas
      WHERE tenant_id = $1 AND fecha BETWEEN $2::date AND $3::date
        AND estado <> 'cancelada'`,
    [tenantId, p.desde, p.hasta]
  );

  const disponibles = await db.query<{ minutos: number }>(
    `WITH dias AS (
       SELECT d::date AS dia FROM generate_series($2::date, $3::date, '1 day') d
     ),
     abiertos AS (
       SELECT dias.dia, h.bloques
         FROM dias
         JOIN clinica_horario h
           ON h.tenant_id = $1
          AND h.dia_semana = EXTRACT(DOW FROM dias.dia)::int
          AND h.abierto
        WHERE NOT EXISTS (
          SELECT 1 FROM clinica_excepciones e
           WHERE e.tenant_id = $1 AND e.bloquea AND e.medico_id IS NULL
             AND e.estado = 'aprobada'
             AND dias.dia BETWEEN e.desde AND e.hasta
        )
     )
     SELECT COALESCE(sum(
       EXTRACT(EPOCH FROM ((b->>'hasta')::time - (b->>'desde')::time)) / 60
     ), 0)::int AS minutos
       FROM abiertos, jsonb_array_elements(abiertos.bloques) b`,
    [tenantId, p.desde, p.hasta]
  );

  const minutosCitados = citados.rows[0].minutos;
  const minutosDisponibles = disponibles.rows[0].minutos;
  return {
    porcentaje:
      minutosDisponibles > 0
        ? Math.round((minutosCitados / minutosDisponibles) * 1000) / 10
        : null,
    minutosCitados,
    minutosDisponibles,
  };
}

/**
 * Cargos fugados: lo que se hizo y no se cobró.
 *
 * Son los cargos de cuentas **abiertas** cuya atención **ya cerró**: el
 * médico registró lo que hizo, la consulta terminó, y la cuenta sigue
 * abierta. Más las cuentas abiertas hace más de N días, que es la misma
 * fuga por otra puerta.
 */
/**
 * ¿La clínica cobra en otro sistema?
 *
 * Mientras lo haga, «cargos fugados» no significa nada: un cargo que
 * nace de una atención escrita acá y nadie cobra ACÁ es lo normal —se
 * cobró allá—. Medicavet está así durante el arranque, y la métrica
 * acusaba ₡486 254 de fuga que no eran fuga.
 *
 * Se lee una vez y lo usan el total y la lista, para que no puedan
 * discrepar.
 */
export async function cobraFueraDeVetline(db: PoolClient, tenantId: string): Promise<boolean> {
  const r = await db.query<{ v: boolean }>(
    `SELECT COALESCE(bool_or(cobra_fuera_de_vetline), false) AS v
       FROM vta_parametros WHERE tenant_id = $1`,
    [tenantId]
  );
  return r.rows[0]?.v === true;
}

export async function cargosFugados(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  diasDeGracia = 2
): Promise<{ total: number; cantidad: number }> {
  // SI LA CLÍNICA COBRA AFUERA, NO HAY FUGA QUE CONTAR. Y se devuelve
  // cero, no `null`: la tarjeta sigue existiendo con su explicación, que
  // es más útil que una tarjeta que desaparece sin decir por qué.
  if (await cobraFueraDeVetline(db, tenantId)) return { total: 0, cantidad: 0 };

  const r = await db.query<{ total: string; cantidad: number }>(
    `SELECT COALESCE(sum((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0)), 0)
              ::numeric(14,2)::text AS total,
            count(*)::int AS cantidad
       FROM vta_cargos c
       JOIN vta_cuentas cu ON cu.id = c.cuenta_id
       LEFT JOIN atenciones a ON a.id::text = c.origen_id::text AND c.origen = 'atencion'
      WHERE c.tenant_id = $1
        AND c.anulado_en IS NULL
        AND cu.estado = 'abierta'
        AND c.creado_en::date BETWEEN $2::date AND $3::date
        AND (
          (a.id IS NOT NULL AND a.estado = 'cerrada')
          OR cu.abierta_en < now() - ($4 || ' days')::interval
        )`,
    [tenantId, p.desde, p.hasta, diasDeGracia]
  );
  return { total: Number(r.rows[0].total), cantidad: r.rows[0].cantidad };
}

export async function listaDeCargosFugados(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  diasDeGracia = 2
): Promise<Array<Record<string, unknown>>> {
  // MISMA REGLA QUE EL TOTAL. Si la lista trajera filas con el total en
  // cero, serían dos respuestas distintas a la misma pregunta: es el
  // defecto que el diccionario existe para evitar.
  if (await cobraFueraDeVetline(db, tenantId)) return [];

  const r = await db.query(
    `SELECT c.creado_en::date::text AS fecha, c.descripcion,
            COALESCE(pr.nombre, cu.cliente_nombre) AS cliente,
            pac.nombre AS paciente,
            ((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0))::numeric(14,2) AS monto,
            cu.numero AS cuenta, c.id
       FROM vta_cargos c
       JOIN vta_cuentas cu ON cu.id = c.cuenta_id
       LEFT JOIN propietarios pr ON pr.id = cu.propietario_id
       LEFT JOIN pacientes pac ON pac.id = c.paciente_id
       LEFT JOIN atenciones a ON a.id::text = c.origen_id::text AND c.origen = 'atencion'
      WHERE c.tenant_id = $1
        AND c.anulado_en IS NULL
        AND cu.estado = 'abierta'
        AND c.creado_en::date BETWEEN $2::date AND $3::date
        AND (
          (a.id IS NOT NULL AND a.estado = 'cerrada')
          OR cu.abierta_en < now() - ($4 || ' days')::interval
        )
      ORDER BY c.creado_en DESC`,
    [tenantId, p.desde, p.hasta, diasDeGracia]
  );
  return r.rows;
}

/**
 * Ingresos y margen por línea de negocio.
 *
 * EL MARGEN SALE DE LOS CARGOS Y NO DE LOS COMPROBANTES, porque el costo
 * vive en el movimiento de inventario que el cargo generó. Y **lo que no
 * tiene costo se cuenta aparte**: mostrarlo con 100 % de margen sería
 * inventar que no costó nada, que es la regla de la guía §8.3.
 *
 * EL COSTO DIRECTO TIENE TRES COMPONENTES desde el 10b —producto, insumos
 * del servicio y comisión aprobada—, y los tres se definen en
 * `finanzas/costos.ts`. Antes solo contaba el producto, así que una
 * cirugía aparecía con el 100 % de margen: tenía costo, pero estaba en
 * movimientos de la atención que nadie sumaba. El estado de resultados
 * del 10b usa ESTA función para que no haya dos márgenes.
 */
export async function porLineaDeNegocio(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<
  Array<{ linea: string; ingresos: number; costo: number; margen: number; sin_costo: number }>
> {
  const r = await db.query<{
    linea: string;
    ingresos: string;
    costo: string;
    sin_costo: number;
  }>(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO}
     SELECT ${LINEA_DEL_CARGO} AS linea,
            sum(${INGRESO_CARGO})::numeric(14,2)::text AS ingresos,
            COALESCE(sum(${COSTO_DIRECTO}), 0)::numeric(14,2)::text AS costo,
            count(*) FILTER (WHERE ${SIN_COSTO})::int AS sin_costo
       ${FROM_CARGOS_CON_COSTO}
       ${JOIN_LINEA_DEL_CARGO}
      WHERE ${CARGOS_DEL_PERIODO}
      GROUP BY 1
      ORDER BY 2 DESC`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows.map((f) => ({
    linea: f.linea,
    ingresos: Number(f.ingresos),
    costo: Number(f.costo),
    margen: Math.round((Number(f.ingresos) - Number(f.costo)) * 100) / 100,
    sin_costo: f.sin_costo,
  }));
}

/**
 * El margen de contribución del período, y cuántos ítems quedaron sin
 * costo cargado.
 *
 * MISMA DEFINICIÓN QUE LA LISTA. El total de la tarjeta y la suma de la
 * lista salen de los mismos tres componentes de costo: es la regla que
 * el diccionario existe para sostener.
 */
export async function margen(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ total: number; sinCosto: number }> {
  const r = await db.query<{ total: string; sin_costo: number }>(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO}
     SELECT COALESCE(sum(${INGRESO_CARGO} - ${COSTO_DIRECTO}), 0)::numeric(14,2)::text AS total,
            count(*) FILTER (WHERE ${SIN_COSTO})::int AS sin_costo
       ${FROM_CARGOS_CON_COSTO}
      WHERE ${CARGOS_DEL_PERIODO}`,
    [tenantId, p.desde, p.hasta]
  );
  return { total: Number(r.rows[0].total), sinCosto: r.rows[0].sin_costo };
}

/** Los cargos del período con su ingreso, su costo y su margen. */
export async function listaDeMargen(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<Array<Record<string, unknown>>> {
  const r = await db.query(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO}
     SELECT c.creado_en::date::text AS fecha,
            ${LINEA_DEL_CARGO} AS linea,
            COALESCE(pr.nombre, s.nombre, c.descripcion) AS item,
            c.cantidad,
            ${INGRESO_CARGO}::numeric(14,2) AS ingreso,
            ${COSTO_DIRECTO}::numeric(14,2) AS costo,
            (${INGRESO_CARGO} - ${COSTO_DIRECTO})::numeric(14,2) AS monto,
            CASE WHEN ${SIN_COSTO} THEN 'sin costo' ELSE '' END AS aviso,
            c.id
       ${FROM_CARGOS_CON_COSTO}
       LEFT JOIN inv_presentaciones pre ON pre.id = c.presentacion_id
       LEFT JOIN inv_productos pr ON pr.id = pre.producto_id
       LEFT JOIN inv_servicios s ON s.id = c.servicio_id
       ${JOIN_LINEA_DEL_CARGO}
      WHERE ${CARGOS_DEL_PERIODO}
      ORDER BY c.creado_en DESC`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows;
}

/** El top de productos y servicios, por ingresos o por margen. */
export async function topDeItems(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  por: "ingresos" | "margen" = "ingresos",
  limite = 10
): Promise<
  Array<{
    item: string;
    tipo: "producto" | "servicio";
    cantidad: number;
    ingresos: number;
    costo: number;
    margen: number;
    sin_costo: boolean;
  }>
> {
  const r = await db.query<{
    item: string;
    tipo: "producto" | "servicio";
    cantidad: string;
    ingresos: string;
    costo: string;
    sin_costo: boolean;
  }>(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO}
     SELECT COALESCE(pr.nombre, s.nombre, c.descripcion) AS item,
            CASE WHEN c.servicio_id IS NOT NULL THEN 'servicio' ELSE 'producto' END AS tipo,
            sum(c.cantidad)::text AS cantidad,
            sum(${INGRESO_CARGO})::numeric(14,2)::text AS ingresos,
            COALESCE(sum(${COSTO_DIRECTO}), 0)::numeric(14,2)::text AS costo,
            bool_and(${SIN_COSTO}) AS sin_costo
       ${FROM_CARGOS_CON_COSTO}
       LEFT JOIN inv_presentaciones pre ON pre.id = c.presentacion_id
       LEFT JOIN inv_productos pr ON pr.id = pre.producto_id
       LEFT JOIN inv_servicios s ON s.id = c.servicio_id
      WHERE ${CARGOS_DEL_PERIODO}
      GROUP BY 1, 2
      ORDER BY ${por === "margen" ? `(sum(${INGRESO_CARGO}) - COALESCE(sum(${COSTO_DIRECTO}), 0))` : `sum(${INGRESO_CARGO})`} DESC
      LIMIT $4`,
    [tenantId, p.desde, p.hasta, limite]
  );
  return r.rows.map((f) => ({
    item: f.item,
    tipo: f.tipo,
    cantidad: Number(f.cantidad),
    ingresos: Number(f.ingresos),
    costo: Number(f.costo),
    margen: Math.round((Number(f.ingresos) - Number(f.costo)) * 100) / 100,
    sin_costo: f.sin_costo,
  }));
}

/** El período inmediatamente anterior, del mismo largo. */
export function periodoAnterior(p: Periodo): Periodo {
  const desde = new Date(p.desde);
  const hasta = new Date(p.hasta);
  const dias = Math.max(1, Math.round((hasta.getTime() - desde.getTime()) / 86400000) + 1);
  const finAnterior = new Date(desde.getTime() - 86400000);
  const inicioAnterior = new Date(finAnterior.getTime() - (dias - 1) * 86400000);
  return {
    desde: inicioAnterior.toISOString().slice(0, 10),
    hasta: finAnterior.toISOString().slice(0, 10),
  };
}

/**
 * Cuentas por cobrar: un SALDO DE HOY, no un total del período.
 *
 * NO SE CALCULA ACÁ. Ya existía en `finanzas/cobranza.ts` desde el 10a,
 * con la regla del deudor —el receptor de la factura, que puede no ser
 * el dueño del paciente— y con la antigüedad. Volver a escribirlo acá
 * habría creado el segundo número que este archivo existe para evitar:
 * la pantalla de cobranza y el dashboard dirían distinto y las dos
 * tendrían razón.
 *
 * Lo único que agrega esta función es la forma que la tarjeta espera.
 */
export async function porCobrar(
  db: PoolClient,
  tenantId: string
): Promise<{ total: number; documentos: number }> {
  const r = await resumenPorCobrar(db, tenantId);
  return { total: r.total, documentos: r.clientes };
}

/** La lista del drill-down: los mismos deudores de la pantalla del 10a. */
export async function listaDePorCobrar(
  db: PoolClient,
  tenantId: string
): Promise<Array<Record<string, unknown>>> {
  const lista = await deudores(db, tenantId);
  return lista.map((d) => ({
    cliente: d.nombre,
    telefono: d.telefono,
    facturas: d.facturas,
    monto: Number(d.saldo),
    vencido: Number(d.vencido),
    dias: d.dias_mas_vencida,
    id: d.propietario_id,
  }));
}

/**
 * CLIENTES ACTIVOS EN UN PERIODO — la definicion, una sola vez.
 *
 * Un cliente esta ACTIVO si en el periodo tuvo **una atencion o una
 * venta**. Las dos cosas: una venta de mostrador sin consulta es un
 * cliente que vino, y una atencion sin cobrar tambien.
 *
 * POR QUE ESTA EXPORTADA, y es un hallazgo del relevamiento del 16c:
 * habia DOS definiciones vivas. Esta, y la del tablero de fidelizacion
 * (15a), que contaba **solo atenciones cerradas** mientras su propio
 * comentario afirmaba ser «la misma definicion que la metrica de
 * retencion del 12» y advertia que «dos definiciones de cliente activo
 * darian dos tasas de retencion». No era la misma: el comentario
 * describia la intencion, no el codigo.
 *
 * En la clinica de demostracion las dos daban 57 -> 40, pero coinciden
 * por casualidad —ahi todas las atenciones estan cerradas y todo
 * cliente con venta tiene atencion—. En una clinica real divergen con
 * la primera venta de mostrador a alguien que no paso por consulta.
 *
 * Importa mas que de costumbre porque la retencion es la metrica guia
 * del 16c: dos tasas distintas serian dos potenciales de crecimiento
 * distintos.
 */
export async function clientesConActividad(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<Set<string>> {
  const r = await db.query<{ id: string }>(
    `SELECT DISTINCT pa.propietario_id AS id
       FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
      WHERE a.tenant_id = $1 AND pa.propietario_id IS NOT NULL
        AND a.creado_en::date BETWEEN $2::date AND $3::date
     UNION
     SELECT DISTINCT c.propietario_id
       FROM vta_cuentas c
      WHERE c.tenant_id = $1 AND c.propietario_id IS NOT NULL
        AND c.abierta_en::date BETWEEN $2::date AND $3::date`,
    [tenantId, p.desde, p.hasta]
  );
  return new Set(r.rows.map((f) => f.id));
}

export async function retencion(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ porcentaje: number | null; volvieron: number; base: number }> {
  const anterior = periodoAnterior(p);
  const [antes, ahora] = await Promise.all([
    clientesConActividad(db, tenantId, anterior),
    clientesConActividad(db, tenantId, p),
  ]);
  let volvieron = 0;
  for (const id of antes) if (ahora.has(id)) volvieron++;
  return {
    porcentaje: antes.size > 0 ? Math.round((volvieron / antes.size) * 1000) / 10 : null,
    volvieron,
    base: antes.size,
  };
}

/**
 * Cobros por medio de pago, en colones, NETOS DEL VUELTO.
 *
 * Lee `vta_cobro_medios_neto` --la vista de la migración 323-- y no la
 * tabla: sumando la tabla, una venta de ₡1 356 pagada con ₡2 000 le
 * contaba ₡2 000 de efectivo al asesor, que después razona sobre eso.
 */
export async function cobrosPorMedio(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<Array<{ medio: string; monto: number; cantidad: number }>> {
  const r = await db.query<{ medio: string; monto: string; cantidad: number }>(
    `SELECT m.medio, sum(m.monto_crc)::numeric(14,2)::text AS monto, count(*)::int AS cantidad
       FROM vta_cobro_medios_neto m
       JOIN vta_cobros co ON co.id = m.cobro_id
      WHERE m.tenant_id = $1 AND co.anulado_en IS NULL
        AND co.creado_en::date BETWEEN $2::date AND $3::date
      GROUP BY m.medio ORDER BY 2 DESC`,
    [tenantId, p.desde, p.hasta]
  );
  return r.rows.map((f) => ({
    medio: f.medio,
    monto: Number(f.monto),
    cantidad: f.cantidad,
  }));
}

/**
 * La serie de ingresos, por día o por mes.
 *
 * Alimenta el sparkline de la tarjeta y la tendencia del gráfico: el
 * mismo cálculo que el total, agrupado. Si el sparkline saliera de otra
 * consulta, un día no sumaría lo que dice la tarjeta.
 */
export async function serieDeIngresos(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  grano: "dia" | "semana" | "mes" = "dia"
): Promise<Array<{ fecha: string; valor: number }>> {
  // `date_trunc` habla inglés: 'dia' no es una unidad para Postgres y
  // el error sale recién en ejecución. El grano se traduce acá.
  const unidad = grano === "dia" ? "day" : grano === "semana" ? "week" : "month";
  const r = await db.query<{ fecha: string; valor: string }>(
    `SELECT date_trunc($4, f.fecha_emision)::date::text AS fecha,
            sum(CASE WHEN f.tipo_comprobante = '03' THEN -1 ELSE 1 END * ${MONTO_SIN_IVA})
              ::numeric(14,2)::text AS valor
       FROM fact_comprobantes f
      WHERE f.tenant_id = $1
        AND f.fecha_emision::date BETWEEN $2::date AND $3::date
        AND f.tipo_comprobante IN ('01', '03', '04')
        AND f.estado IN ('aceptado', 'aceptado_parcial', 'enviado', 'en_cola')
      GROUP BY 1 ORDER BY 1`,
    [tenantId, p.desde, p.hasta, unidad]
  );
  return r.rows.map((f) => ({ fecha: f.fecha, valor: Number(f.valor) }));
}

/** Cuentas cobradas en el período: el denominador del ticket promedio. */
/**
 * Las cuentas del período, para el ticket promedio.
 *
 * Filtraba por `cerrada_en::date` **sin la zona de la clínica**, y en
 * Medicavet **21 306 de 21 313** cuentas cobradas tienen el día de
 * cierre distinto al de apertura por eso: el ticket salía de dividir el
 * ingreso de unos días entre las cuentas de otros. Ahora cuenta las
 * cuentas que tienen cargos del período, con el mismo filtro que el
 * ingreso.
 */
export async function cuentasCobradas(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<number> {
  const { cuentasDeVenta } = await import("../finanzas/costos");
  return cuentasDeVenta(db, tenantId, { desde: p.desde, hasta: p.hasta });
}
