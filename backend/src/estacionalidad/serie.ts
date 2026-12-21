import { PoolClient } from "pg";
import { ingresos } from "../metricas/diccionario";
import { JOIN_LINEA_DEL_CARGO, LINEA_DEL_CARGO } from "../finanzas/lineaDelCargo";

// ---------------------------------------------------------------------
// LA SERIE DE VENTAS — prompt 13b, §1 y §2.
//
// UNA SOLA SERIE para todo el módulo: el resumen, los índices
// estacionales, la descomposición y la proyección leen de acá. Sin esto,
// «las ventas de diciembre» se calcularía cuatro veces y tendría cuatro
// valores el día que una de las cuatro consultas olvide excluir lo
// anulado.
//
// DE DÓNDE SALE, Y LA DIFERENCIA QUE NO SE ESCONDE: ver el encabezado de
// la migración 183. En resumen: sale de `vta_cargos` porque la línea de
// negocio, el producto, el servicio, el médico y la hora solo existen
// ahí; el diccionario del 12 define «ingresos» sobre
// `fact_comprobantes`, que es la definición contable; y las dos cifras
// NO tienen por qué coincidir. `reconciliacion()` mide la diferencia y
// la pantalla la muestra, en vez de afirmar que cuadran.
// ---------------------------------------------------------------------

/** El eje sobre el que se calcula una serie. */
export type Alcance = "total" | "linea" | "categoria" | "producto";

export interface Periodo {
  desde: string;
  hasta: string;
}

/**
 * LAS MISMAS EXCLUSIONES DEL 12, EN UN SOLO LUGAR.
 *
 * Está como constante y no copiada en cada consulta por el motivo de
 * siempre: el día que se agregue una exclusión, se agrega una vez. El
 * `$1` es el tenant.
 */
const CARGOS_DE_VENTA = `
  c.tenant_id = $1
  AND c.anulado_en IS NULL
`;

/** El monto sin IVA, igual que el corte por línea del 12. */
const MONTO = `((c.cantidad * c.precio_unitario) - COALESCE(c.descuento, 0))`;

// ---------------------------------------------------------------------
// EL RECÁLCULO
// ---------------------------------------------------------------------

export interface EstadoSerie {
  calculadoEn: string | null;
  primerDia: string | null;
  ultimoDia: string | null;
  meses: number;
  cargos: number;
  monto: number;
  /** El «ingresos» del 12 sobre el mismo período, para comparar. */
  ingresos12: number | null;
  diferencia12: number | null;
  /** En lenguaje simple: por qué las dos cifras no son la misma. */
  lecturaDiferencia: string;
}

/**
 * Reconstruye la serie entera de una clínica.
 *
 * BORRA Y VUELVE A INSERTAR, como `recalcularBase` del 13: el GROUP BY
 * garantiza una fila por combinación, así que no hace falta ON CONFLICT
 * ni llave primaria sobre seis columnas con tres nulos.
 */
export async function recalcularSerie(
  db: PoolClient,
  tenantId: string
): Promise<EstadoSerie> {
  await db.query(`DELETE FROM vta_serie_dia WHERE tenant_id = $1`, [tenantId]);
  await db.query(`DELETE FROM vta_serie_hora WHERE tenant_id = $1`, [tenantId]);

  // -------------------------------------------------------------------
  // EL DETALLE DIARIO.
  //
  // `presentacion_id` apunta a una presentación, no al producto: el
  // producto se resuelve uniendo `inv_presentaciones`. Agrupar por
  // presentación sería más fino y menos útil — la estacionalidad es del
  // producto, no del frasco de 100 ml contra el de 250 ml.
  //
  // El costo sale de `inv_movimientos` por el mismo camino que usa el
  // margen del 12, y `sin_costo` cuenta los cargos que salieron de
  // inventario sin costo cargado. No se fuerza a cero: un costo
  // desconocido no es un costo de cero, porque eso convertiría el
  // ingreso entero en margen.
  // -------------------------------------------------------------------
  await db.query(
    `INSERT INTO vta_serie_dia
       (tenant_id, dia, linea, producto_id, servicio_id, medico_id,
        unidades, monto, costo, cargos, sin_costo)
     SELECT $1,
            c.creado_en::date,
            ${LINEA_DEL_CARGO},
            pres.producto_id,
            c.servicio_id,
            COALESCE(c.realizado_por, c.creado_por),
            sum(c.cantidad),
            sum(${MONTO})::numeric(14,2),
            -- EL COSTO CONGELADO DE LA VENTA (migracion 327), no el del
            -- movimiento leido de nuevo: el costo de una venta pasada no
            -- puede cambiar porque hoy se compre mas caro.
            COALESCE(sum(c.costo_congelado), 0)::numeric(14,2),
            count(*)::int,
            -- SOLO LOS CARGOS DE INVENTARIO, como antes de la 327: esta serie
            -- cuenta «sin costo» a lo que salio de una presentacion y no tiene
            -- costo. Un servicio sin receta no se cuenta aca --lo cuenta
            -- Rentabilidad, con SIN_COSTO-- y una linea escrita a mano no
            -- tiene nada que costar.
            count(*) FILTER (
              WHERE c.presentacion_id IS NOT NULL
                AND COALESCE(c.costo_congelado, 0) = 0
            )::int
       FROM vta_cargos c
       LEFT JOIN inv_presentaciones pres ON pres.id = c.presentacion_id
       LEFT JOIN inv_movimientos m ON m.id = c.movimiento_id
       ${JOIN_LINEA_DEL_CARGO}
      WHERE ${CARGOS_DE_VENTA}
      GROUP BY 2, 3, 4, 5, 6`,
    [tenantId]
  );

  // -------------------------------------------------------------------
  // LA SERIE POR HORA, EN LA ZONA DE LA CLÍNICA.
  //
  // `creado_en` es un `timestamptz`, así que el contenedor en UTC
  // devolvería las 19:30 de Costa Rica como la hora 1 del día
  // siguiente. `AT TIME ZONE` lo corrige, y la zona sale de
  // `tenants.zona_horaria` con América/Costa_Rica como respaldo —el
  // mismo respaldo que usa `fecha.ts`—.
  //
  // EL DÍA TAMBIÉN SE CONVIERTE, no solo la hora: si solo se convirtiera
  // la hora, la venta de las 19:30 del martes aparecería como la hora 19
  // del miércoles, y el índice por día de la semana quedaría corrido.
  // -------------------------------------------------------------------
  await db.query(
    `INSERT INTO vta_serie_hora (tenant_id, dia, hora, linea, monto, cargos)
     SELECT $1,
            (c.creado_en AT TIME ZONE COALESCE(t.zona_horaria, 'America/Costa_Rica'))::date,
            EXTRACT(hour FROM (c.creado_en AT TIME ZONE COALESCE(t.zona_horaria, 'America/Costa_Rica')))::smallint,
            ${LINEA_DEL_CARGO},
            sum(${MONTO})::numeric(14,2),
            count(*)::int
       FROM vta_cargos c
       JOIN tenants t ON t.id = c.tenant_id
       ${JOIN_LINEA_DEL_CARGO}
      WHERE ${CARGOS_DE_VENTA}
      GROUP BY 2, 3, 4`,
    [tenantId]
  );

  return await guardarEstado(db, tenantId);
}

async function guardarEstado(db: PoolClient, tenantId: string): Promise<EstadoSerie> {
  const r = await db.query<{
    primer: string | null;
    ultimo: string | null;
    cargos: number;
    monto: string;
  }>(
    `SELECT min(dia)::text AS primer, max(dia)::text AS ultimo,
            COALESCE(sum(cargos), 0)::int AS cargos,
            COALESCE(sum(monto), 0)::numeric(14,2)::text AS monto
       FROM vta_serie_dia WHERE tenant_id = $1`,
    [tenantId]
  );
  const f = r.rows[0];
  const meses = mesesEntre(f.primer, f.ultimo);

  // LA RECONCILIACIÓN CONTRA EL 12, sobre el período entero de la serie.
  const rec =
    f.primer && f.ultimo
      ? await reconciliacion(db, tenantId, { desde: f.primer, hasta: f.ultimo })
      : null;

  await db.query(
    `INSERT INTO vta_serie_calculo
       (tenant_id, calculado_en, primer_dia, ultimo_dia, meses, cargos, monto,
        ingresos_12, diferencia_12)
     VALUES ($1, now(), $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (tenant_id) DO UPDATE SET
       calculado_en = now(), primer_dia = $2, ultimo_dia = $3, meses = $4,
       cargos = $5, monto = $6, ingresos_12 = $7, diferencia_12 = $8`,
    [
      tenantId,
      f.primer,
      f.ultimo,
      meses,
      f.cargos,
      f.monto,
      rec?.ingresos12 ?? null,
      rec?.diferencia ?? null,
    ]
  );

  return {
    calculadoEn: new Date().toISOString(),
    primerDia: f.primer,
    ultimoDia: f.ultimo,
    meses,
    cargos: f.cargos,
    monto: Number(f.monto),
    ingresos12: rec?.ingresos12 ?? null,
    diferencia12: rec?.diferencia ?? null,
    lecturaDiferencia: rec?.lectura ?? "Todavía no hay ventas en la serie.",
  };
}

/** Cuántos meses distintos abarca el rango, contando los dos extremos. */
function mesesEntre(desde: string | null, hasta: string | null): number {
  if (!desde || !hasta) return 0;
  const a = new Date(`${desde}T00:00:00Z`);
  const b = new Date(`${hasta}T00:00:00Z`);
  return (
    (b.getUTCFullYear() - a.getUTCFullYear()) * 12 +
    (b.getUTCMonth() - a.getUTCMonth()) +
    1
  );
}

export async function estadoDeLaSerie(
  db: PoolClient,
  tenantId: string
): Promise<EstadoSerie | null> {
  const r = await db.query<{
    calculado_en: Date;
    primer_dia: string | null;
    ultimo_dia: string | null;
    meses: number;
    cargos: number;
    monto: string;
    ingresos_12: string | null;
    diferencia_12: string | null;
  }>(
    `SELECT calculado_en, primer_dia::text, ultimo_dia::text, meses, cargos,
            monto::text, ingresos_12::text, diferencia_12::text
       FROM vta_serie_calculo WHERE tenant_id = $1`,
    [tenantId]
  );
  if (r.rows.length === 0) return null;
  const f = r.rows[0];
  const dif = f.diferencia_12 === null ? null : Number(f.diferencia_12);
  return {
    calculadoEn: f.calculado_en.toISOString(),
    primerDia: f.primer_dia,
    ultimoDia: f.ultimo_dia,
    meses: f.meses,
    cargos: f.cargos,
    monto: Number(f.monto),
    ingresos12: f.ingresos_12 === null ? null : Number(f.ingresos_12),
    diferencia12: dif,
    lecturaDiferencia: lecturaDeLaDiferencia(Number(f.monto), f.ingresos_12 === null ? null : Number(f.ingresos_12), dif),
  };
}

// ---------------------------------------------------------------------
// LA RECONCILIACIÓN CONTRA EL DICCIONARIO DEL 12
// ---------------------------------------------------------------------

/**
 * Compara la serie contra «ingresos» del 12 sobre el mismo período.
 *
 * NO ES UNA PRUEBA QUE TENGA QUE DAR CERO. Son dos definiciones del
 * mismo negocio:
 *
 *   · la serie cuenta CARGOS por el día en que se hicieron;
 *   · «ingresos» cuenta COMPROBANTES por su fecha de emisión.
 *
 * Un cargo del 31 de enero facturado el 2 de febrero cae en meses
 * distintos. Un cobro de contado sin comprobante electrónico está en la
 * serie y no en los ingresos. Una nota de crédito resta en los ingresos
 * y en la serie se ve como un cargo anulado —si lo anularon— o no se ve.
 *
 * Por eso esto devuelve la diferencia CON SU LECTURA, y la pantalla la
 * muestra. Decir «cuadran» cuando no cuadran es el defecto que esta
 * función existe para no cometer.
 */
export async function reconciliacion(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ serie: number; ingresos12: number; diferencia: number; lectura: string }> {
  const r = await db.query<{ monto: string }>(
    `SELECT COALESCE(sum(monto), 0)::numeric(14,2)::text AS monto
       FROM vta_serie_dia
      WHERE tenant_id = $1 AND dia BETWEEN $2::date AND $3::date`,
    [tenantId, p.desde, p.hasta]
  );
  const serie = Number(r.rows[0].monto);
  const ing = await ingresos(db, tenantId, p);
  const diferencia = Math.round((serie - ing) * 100) / 100;
  return {
    serie,
    ingresos12: ing,
    diferencia,
    lectura: lecturaDeLaDiferencia(serie, ing, diferencia),
  };
}

function lecturaDeLaDiferencia(
  serie: number,
  ing: number | null,
  diferencia: number | null
): string {
  if (ing === null || diferencia === null) {
    return "Todavía no se comparó contra los ingresos del dashboard.";
  }
  if (serie === 0 && ing === 0) {
    return "No hay ventas en el período: las dos cifras son cero.";
  }
  const base = Math.max(Math.abs(serie), Math.abs(ing));
  const pct = base > 0 ? Math.abs(diferencia) / base : 0;
  const comun =
    "Esta serie cuenta los CARGOS por el día en que se hicieron; los «Ingresos» del " +
    "dashboard cuentan los COMPROBANTES por su fecha de emisión. Un cargo de fin de mes " +
    "facturado al mes siguiente cae en meses distintos, y un cobro de contado sin " +
    "comprobante electrónico está acá y no allá.";
  if (pct < 0.01) {
    return `La serie y los «Ingresos» del dashboard coinciden dentro del 1 %. ${comun}`;
  }
  return (
    `La serie suma ${moneda(serie)} y los «Ingresos» del dashboard ${moneda(ing)}: ` +
    `una diferencia de ${moneda(Math.abs(diferencia))} (${(pct * 100).toFixed(1)} %). ` +
    `No es un error. ${comun}`
  );
}

function moneda(n: number): string {
  return `₡${new Intl.NumberFormat("es-CR", { maximumFractionDigits: 0 }).format(Math.round(n))}`;
}

// ---------------------------------------------------------------------
// LECTURAS DE LA SERIE
// ---------------------------------------------------------------------

export interface PuntoMes {
  /** El primer día del mes, para que ordene y agrupe sin ambigüedad. */
  mes: string;
  monto: number;
  unidades: number;
  cargos: number;
}

/**
 * La serie MENSUAL de un alcance, con los meses vacíos incluidos.
 *
 * LOS MESES VACÍOS TIENEN QUE ESTAR, y es la parte que se olvida: una
 * descomposición estacional que recibe «enero, febrero, abril» cree que
 * marzo no existe en vez de que marzo vendió cero, y el índice de marzo
 * sale del promedio de los otros. `generate_series` los rellena.
 */
export async function serieMensual(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  p: Periodo
): Promise<PuntoMes[]> {
  const r = await db.query<{
    mes: string;
    monto: string;
    unidades: string;
    cargos: number;
  }>(
    `WITH meses AS (
       SELECT generate_series(
         date_trunc('month', $2::date),
         date_trunc('month', $3::date),
         interval '1 month'
       )::date AS mes
     ),
     venta AS (
       SELECT date_trunc('month', s.dia)::date AS mes,
              sum(s.monto) AS monto,
              sum(s.unidades) AS unidades,
              sum(s.cargos)::int AS cargos
         FROM vta_serie_dia s
         ${unionDeAlcance(alcance)}
        WHERE s.tenant_id = $1
          AND s.dia BETWEEN $2::date AND $3::date
          ${filtroDeAlcance(alcance)}
        GROUP BY 1
     )
     SELECT m.mes::text AS mes,
            COALESCE(v.monto, 0)::numeric(14,2)::text AS monto,
            COALESCE(v.unidades, 0)::numeric(14,3)::text AS unidades,
            COALESCE(v.cargos, 0) AS cargos
       FROM meses m LEFT JOIN venta v ON v.mes = m.mes
      ORDER BY m.mes`,
    alcance === "total" ? [tenantId, p.desde, p.hasta] : [tenantId, p.desde, p.hasta, clave]
  );
  return r.rows.map((f) => ({
    mes: f.mes,
    monto: Number(f.monto),
    unidades: Number(f.unidades),
    cargos: f.cargos,
  }));
}

/**
 * Las piezas de SQL que cambian según el alcance.
 *
 * Están como funciones y no como un `switch` en cada consulta porque la
 * serie mensual, la semanal y los índices necesitan exactamente el mismo
 * filtro: tres copias del mismo `JOIN` divergen en la primera
 * modificación.
 *
 * `$4` es siempre la clave del alcance.
 */
function unionDeAlcance(alcance: Alcance): string {
  // La categoría vive en `inv_productos`, así que hay que llegar hasta
  // el producto. Un servicio no tiene categoría de producto: queda
  // afuera del corte por categoría, y eso es correcto, no un olvido.
  return alcance === "categoria" ? `JOIN inv_productos pr ON pr.id = s.producto_id` : "";
}

function filtroDeAlcance(alcance: Alcance): string {
  switch (alcance) {
    case "total":
      return "";
    case "linea":
      return "AND s.linea = $4";
    case "categoria":
      return "AND pr.categoria = $4";
    case "producto":
      return "AND s.producto_id = $4::uuid";
  }
}

export interface PuntoSemana {
  /** El lunes de la semana. */
  semana: string;
  monto: number;
  cargos: number;
}

/** La serie SEMANAL, para el pronóstico de 4 a 13 semanas del 10b. */
export async function serieSemanal(
  db: PoolClient,
  tenantId: string,
  alcance: Alcance,
  clave: string,
  p: Periodo
): Promise<PuntoSemana[]> {
  const r = await db.query<{ semana: string; monto: string; cargos: number }>(
    `WITH semanas AS (
       SELECT generate_series(
         date_trunc('week', $2::date),
         date_trunc('week', $3::date),
         interval '1 week'
       )::date AS semana
     ),
     venta AS (
       SELECT date_trunc('week', s.dia)::date AS semana,
              sum(s.monto) AS monto, sum(s.cargos)::int AS cargos
         FROM vta_serie_dia s
         ${unionDeAlcance(alcance)}
        WHERE s.tenant_id = $1 AND s.dia BETWEEN $2::date AND $3::date
          ${filtroDeAlcance(alcance)}
        GROUP BY 1
     )
     SELECT w.semana::text AS semana,
            COALESCE(v.monto, 0)::numeric(14,2)::text AS monto,
            COALESCE(v.cargos, 0) AS cargos
       FROM semanas w LEFT JOIN venta v ON v.semana = w.semana
      ORDER BY w.semana`,
    alcance === "total" ? [tenantId, p.desde, p.hasta] : [tenantId, p.desde, p.hasta, clave]
  );
  return r.rows.map((f) => ({
    semana: f.semana,
    monto: Number(f.monto),
    cargos: f.cargos,
  }));
}

// ---------------------------------------------------------------------
// §2 — VOLUMEN Y DETALLE
// ---------------------------------------------------------------------

export interface FilaResumen {
  clave: string;
  etiqueta: string;
  monto: number;
  unidades: number;
  cargos: number;
  costo: number;
  /** Margen, o `null` si hay cargos sin costo cargado: ver abajo. */
  margen: number | null;
  sinCosto: number;
  /** El mismo corte en el período de comparación. */
  anterior: number;
  variacion: number | null;
}

export interface Filtros {
  linea?: string | null;
  categoria?: string | null;
  medicoId?: string | null;
}

/**
 * El resumen por un eje, con su comparación.
 *
 * EL MARGEN ES `null` CUANDO HAY CARGOS SIN COSTO, y no «ingreso menos
 * cero». Es el criterio del 12 y acá se respeta: un producto sin costo
 * cargado no tiene 100 % de margen, tiene margen desconocido. La
 * pantalla muestra cuántos cargos lo causan para que se pueda arreglar.
 */
export async function resumenPor(
  db: PoolClient,
  tenantId: string,
  eje: "linea" | "categoria" | "producto" | "servicio" | "medico",
  p: Periodo,
  comparacion: Periodo,
  filtros: Filtros = {}
): Promise<FilaResumen[]> {
  const { clave, etiqueta, union } = ejeSql(eje);
  const cond: string[] = [];
  const args: unknown[] = [tenantId, p.desde, p.hasta, comparacion.desde, comparacion.hasta];
  if (filtros.linea) {
    args.push(filtros.linea);
    cond.push(`s.linea = $${args.length}`);
  }
  if (filtros.categoria) {
    args.push(filtros.categoria);
    cond.push(`pr.categoria = $${args.length}`);
  }
  if (filtros.medicoId) {
    args.push(filtros.medicoId);
    cond.push(`s.medico_id = $${args.length}::uuid`);
  }
  // El filtro por categoría necesita el producto incluso cuando el eje
  // no lo necesita.
  const unionProducto =
    union.includes("inv_productos") || !filtros.categoria
      ? union
      : `${union}\n       LEFT JOIN inv_productos pr ON pr.id = s.producto_id`;

  const r = await db.query<{
    clave: string;
    etiqueta: string;
    monto: string;
    unidades: string;
    cargos: number;
    costo: string;
    sin_costo: number;
    anterior: string;
  }>(
    `SELECT ${clave} AS clave,
            ${etiqueta} AS etiqueta,
            COALESCE(sum(s.monto) FILTER (WHERE s.dia BETWEEN $2::date AND $3::date), 0)
              ::numeric(14,2)::text AS monto,
            COALESCE(sum(s.unidades) FILTER (WHERE s.dia BETWEEN $2::date AND $3::date), 0)
              ::numeric(14,3)::text AS unidades,
            COALESCE(sum(s.cargos) FILTER (WHERE s.dia BETWEEN $2::date AND $3::date), 0)
              ::int AS cargos,
            COALESCE(sum(s.costo) FILTER (WHERE s.dia BETWEEN $2::date AND $3::date), 0)
              ::numeric(14,2)::text AS costo,
            COALESCE(sum(s.sin_costo) FILTER (WHERE s.dia BETWEEN $2::date AND $3::date), 0)
              ::int AS sin_costo,
            COALESCE(sum(s.monto) FILTER (WHERE s.dia BETWEEN $4::date AND $5::date), 0)
              ::numeric(14,2)::text AS anterior
       FROM vta_serie_dia s
       ${unionProducto}
      WHERE s.tenant_id = $1
        AND (s.dia BETWEEN $2::date AND $3::date OR s.dia BETWEEN $4::date AND $5::date)
        ${cond.length > 0 ? `AND ${cond.join(" AND ")}` : ""}
      GROUP BY 1, 2
     HAVING COALESCE(sum(s.monto) FILTER (WHERE s.dia BETWEEN $2::date AND $3::date), 0) <> 0
         OR COALESCE(sum(s.monto) FILTER (WHERE s.dia BETWEEN $4::date AND $5::date), 0) <> 0
      ORDER BY 3 DESC`,
    args
  );

  return r.rows.map((f) => {
    const monto = Number(f.monto);
    const costo = Number(f.costo);
    const sinCosto = f.sin_costo;
    const anterior = Number(f.anterior);
    return {
      clave: f.clave,
      etiqueta: f.etiqueta,
      monto,
      unidades: Number(f.unidades),
      cargos: f.cargos,
      costo,
      margen: sinCosto > 0 ? null : Math.round((monto - costo) * 100) / 100,
      sinCosto,
      anterior,
      variacion: anterior > 0 ? Math.round(((monto - anterior) / anterior) * 10000) / 10000 : null,
    };
  });
}

function ejeSql(eje: "linea" | "categoria" | "producto" | "servicio" | "medico"): {
  clave: string;
  etiqueta: string;
  union: string;
} {
  switch (eje) {
    case "linea":
      return { clave: "s.linea", etiqueta: "s.linea", union: "" };
    case "categoria":
      // «Sin categoría» incluye los servicios, que no tienen categoría
      // de producto. Se dice así y no se los esconde.
      return {
        clave: `COALESCE(pr.categoria, 'sin_categoria')`,
        etiqueta: `COALESCE(pr.categoria, 'Sin categoría')`,
        union: `LEFT JOIN inv_productos pr ON pr.id = s.producto_id`,
      };
    case "producto":
      return {
        clave: `s.producto_id::text`,
        etiqueta: `pr.nombre`,
        union: `JOIN inv_productos pr ON pr.id = s.producto_id`,
      };
    case "servicio":
      return {
        clave: `s.servicio_id::text`,
        etiqueta: `sv.nombre`,
        union: `JOIN inv_servicios sv ON sv.id = s.servicio_id`,
      };
    case "medico":
      return {
        clave: `s.medico_id::text`,
        etiqueta: `COALESCE(per.nombre, 'Sin asignar')`,
        union: `LEFT JOIN personas per ON per.id = s.medico_id`,
      };
  }
}

/**
 * La descomposición transacciones × ticket.
 *
 * Es la versión de dos factores, que contesta «¿vendemos más porque
 * viene más gente o porque cada uno gasta más?». La de tres factores
 * —clientes × frecuencia × ticket— ya existe en el 13
 * (`diagnosticoLinea.ts`) y NO SE REIMPLEMENTA acá: el prompt pide
 * reutilizarla, y dos descomposiciones del mismo cambio darían dos
 * explicaciones.
 */
export function descomponerTransaccionTicket(
  actual: { monto: number; cargos: number },
  anterior: { monto: number; cargos: number }
): {
  cambio: number;
  porTransacciones: number;
  porTicket: number;
  residuo: number;
  palanca: "transacciones" | "ticket" | "ninguna";
  lectura: string;
} {
  const t1 = anterior.cargos;
  const t2 = actual.cargos;
  const k1 = t1 > 0 ? anterior.monto / t1 : 0;
  const k2 = t2 > 0 ? actual.monto / t2 : 0;
  const cambio = Math.round((actual.monto - anterior.monto) * 100) / 100;

  // Efectos sucesivos, igual que el 13: primero el volumen al ticket
  // viejo, después el ticket al volumen nuevo. El residuo es lo que
  // queda y SE MUESTRA, no se reparte: repartirlo es inventar una
  // atribución que la aritmética no da.
  const porTransacciones = Math.round((t2 - t1) * k1 * 100) / 100;
  const porTicket = Math.round(t2 * (k2 - k1) * 100) / 100;
  const residuo = Math.round((cambio - porTransacciones - porTicket) * 100) / 100;

  const palanca =
    Math.abs(cambio) < 1
      ? "ninguna"
      : Math.abs(porTransacciones) >= Math.abs(porTicket)
        ? "transacciones"
        : "ticket";

  const lectura =
    palanca === "ninguna"
      ? "La venta no cambió de forma apreciable."
      : palanca === "transacciones"
        ? `Se vendió ${cambio >= 0 ? "más" : "menos"} sobre todo porque hubo ${
            cambio >= 0 ? "más" : "menos"
          } transacciones: ${t1} → ${t2}. El ticket pasó de ${moneda(k1)} a ${moneda(k2)}.`
        : `Se vendió ${cambio >= 0 ? "más" : "menos"} sobre todo porque cada transacción dejó ` +
          `${cambio >= 0 ? "más" : "menos"}: ${moneda(k1)} → ${moneda(k2)}. Las transacciones ` +
          `pasaron de ${t1} a ${t2}.`;

  return { cambio, porTransacciones, porTicket, residuo, palanca, lectura };
}
