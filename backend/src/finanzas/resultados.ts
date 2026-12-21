import { PoolClient } from "pg";
import { Periodo, periodoAnterior, porLineaDeNegocio } from "../metricas/diccionario";
import { tipoCambioDelDia } from "./cuentasPagar";
import {
  CARGOS_DEL_PERIODO,
  COSTO_DIRECTO,
  CTE_COMISION_POR_CARGO,
  CTE_COSTO_RECETA,
  CUENTA_NO_ANULADA,
  FROM_CARGOS_CON_COSTO,
  INGRESO_CARGO,
} from "./costos";
import { JOIN_LINEA_DEL_CARGO, LINEA_DEL_CARGO, lineaDelCargo, ETIQUETA_SIN_LINEA } from "./lineaDelCargo";

// ---------------------------------------------------------------------
// ESTADO DE RESULTADOS POR LÍNEA DE NEGOCIO — prompt 10b, §1.
//
// ES UN ESTADO DE RESULTADOS **DE GESTIÓN**, y eso no es una salvedad
// legal de adorno: no lleva depreciación, no lleva provisiones, no sigue
// una norma contable y no sirve para declarar nada. Sirve para contestar
// «¿cuál de mis líneas me deja plata?», que es la pregunta que el
// contador no contesta porque su estado de resultados es de toda la
// clínica junta.
//
// FINANZAS CONSOLIDA, NO RECAPTURA (guía §8.2). Ninguna cifra de este
// archivo se escribe en ninguna parte: los ingresos y el costo directo
// salen de `porLineaDeNegocio` del diccionario del 12 —la MISMA función
// que alimenta el dashboard—, y los gastos de `fin_gastos` del 10a.
//
// ---------------------------------------------------------------------
// EL REPARTO DE GASTOS GENERALES SE MUESTRA APARTE, SIEMPRE
// ---------------------------------------------------------------------
//
// El alquiler, la luz y la contabilidad no son de ninguna línea. Se
// pueden repartir, y repartirlos cambia cuál línea «parece» rentable:
// por ingresos, la farmacia carga con la mitad del alquiler; por metros,
// con el 5 %. Las dos son defendibles y ninguna es verdad.
//
// Por eso el margen de contribución y el resultado ANTES del reparto se
// calculan igual en todos los criterios, y el reparto se suma al final,
// en una fila propia, con su criterio escrito. La pantalla lo dice y el
// verificador lo comprueba: cambiar el criterio no mueve ni un colón de
// ningún margen de contribución.
// ---------------------------------------------------------------------

export type CriterioReparto = "por_ingresos" | "por_horas" | "por_metros";

export interface LineaDelResultado {
  linea: string;
  nombre: string;
  ingresos: number;
  costoDirecto: number;
  margen: number;
  margenPct: number | null;
  /** Cuántos cargos de la línea no tienen costo cargado. */
  sinCosto: number;
  /** Gastos de `fin_gastos` asignados explícitamente a esta línea. */
  gastosDirectos: number;
  resultadoAntesDelReparto: number;
  /** Gastos generales que le tocan con el criterio activo. `null` si está apagado. */
  generalesRepartidos: number | null;
  /** El peso con que se le repartió, para que el reparto sea auditable. */
  pesoDelReparto: number | null;
  resultadoOperativo: number | null;
}

export interface EstadoDeResultados {
  periodo: Periodo;
  lineas: LineaDelResultado[];
  totales: {
    ingresos: number;
    costoDirecto: number;
    margen: number;
    margenPct: number | null;
    gastosDirectos: number;
    gastosGenerales: number;
    resultadoOperativo: number;
  };
  reparto: {
    activo: boolean;
    criterio: CriterioReparto;
    /** Lo que la pantalla muestra junto al criterio. */
    explicacion: string;
    /** Qué falta para que el criterio elegido se pueda aplicar. */
    faltante: string | null;
  };
  /** Cuántos cargos del período no tienen costo, en toda la clínica. */
  sinCosto: number;
  comparacion: {
    anterior: ResumenComparable | null;
    anioAnterior: ResumenComparable | null;
  };
  salvedades: string[];
}

export interface ResumenComparable {
  periodo: Periodo;
  ingresos: number;
  costoDirecto: number;
  margen: number;
  gastos: number;
  resultadoOperativo: number;
}

const NOMBRE_CRITERIO: Record<CriterioReparto, string> = {
  por_ingresos: "por ingresos de cada línea",
  por_horas: "por horas de agenda de cada línea",
  por_metros: "por metros cuadrados de cada línea",
};

export async function configuracionDelReparto(
  db: PoolClient,
  tenantId: string
): Promise<{ activo: boolean; criterio: CriterioReparto; metros: Array<{ linea: string; metros: number }> }> {
  const r = await db.query<{ criterio: CriterioReparto; activo: boolean }>(
    `SELECT criterio, activo FROM fin_reparto WHERE tenant_id = $1`,
    [tenantId]
  );
  const m = await db.query<{ linea_negocio: string; metros: string }>(
    `SELECT linea_negocio, metros::text FROM fin_reparto_metros WHERE tenant_id = $1`,
    [tenantId]
  );
  return {
    activo: r.rows[0]?.activo ?? false,
    criterio: r.rows[0]?.criterio ?? "por_ingresos",
    metros: m.rows.map((f) => ({ linea: f.linea_negocio, metros: Number(f.metros) })),
  };
}

export async function guardarReparto(
  db: PoolClient,
  tenantId: string,
  personaId: string,
  d: { criterio: CriterioReparto; activo: boolean; metros?: Array<{ linea: string; metros: number }> }
): Promise<void> {
  await db.query(
    `INSERT INTO fin_reparto (tenant_id, criterio, activo, actualizado_por, actualizado_en)
     VALUES ($1,$2,$3,$4, now())
     ON CONFLICT (tenant_id) DO UPDATE
       SET criterio = EXCLUDED.criterio, activo = EXCLUDED.activo,
           actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`,
    [tenantId, d.criterio, d.activo, personaId]
  );
  for (const m of d.metros ?? []) {
    await db.query(
      `INSERT INTO fin_reparto_metros (tenant_id, linea_negocio, metros)
       VALUES ($1,$2,$3)
       ON CONFLICT (tenant_id, linea_negocio) DO UPDATE SET metros = EXCLUDED.metros`,
      [tenantId, m.linea, m.metros]
    );
  }
}

/**
 * Los gastos del 10a, separados en «de una línea» y «generales».
 *
 * LOS DÓLARES SE CONVIERTEN. `fin_gastos` guarda la moneda y el 10a
 * sumaba `monto` sin mirarla, así que un gasto de US$ 300 entraba como
 * ₡300. Acá se convierte con el mismo tipo de cambio que usa el resto
 * del módulo; si no hay ninguno cargado, `tipoCambioDelDia` devuelve 1 y
 * la salvedad lo dice, que es lo honesto: no inventa un tipo de cambio.
 */
async function gastosDelPeriodo(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<{ porLinea: Map<string, number>; generales: number; dolaresSinConvertir: boolean }> {
  const tc = await tipoCambioDelDia(db, tenantId, "USD");
  const r = await db.query<{ linea: string | null; total: string; dolares: number }>(
    `SELECT g.linea_negocio AS linea,
            sum(g.monto * CASE WHEN g.moneda = 'USD' THEN $4::numeric ELSE 1 END)
              ::numeric(14,2)::text AS total,
            count(*) FILTER (WHERE g.moneda = 'USD')::int AS dolares
       FROM fin_gastos g
      WHERE g.tenant_id = $1
        AND g.estado = 'real'
        AND g.fecha BETWEEN $2::date AND $3::date
      GROUP BY 1`,
    [tenantId, p.desde, p.hasta, tc]
  );
  const porLinea = new Map<string, number>();
  let generales = 0;
  let dolares = 0;
  for (const f of r.rows) {
    if (f.linea === null) generales += Number(f.total);
    else porLinea.set(f.linea, Number(f.total));
    dolares += f.dolares;
  }
  return { porLinea, generales, dolaresSinConvertir: dolares > 0 && tc === 1 };
}

/**
 * Horas de agenda por línea, para el criterio `por_horas`.
 *
 * LA LÍNEA DE UNA CITA SALE DE SUS CARGOS: la cita no tiene línea de
 * negocio propia, y agregarle una sería un dato nuevo que nadie llena.
 * Cuando una atención tiene cargos de varias líneas, los minutos van
 * ENTEROS a la línea que más facturó en esa atención —`DISTINCT ON`—, no
 * a cada una: contar la misma hora dos veces infla el total y hace que
 * los pesos del reparto no sumen 1.
 */
async function horasPorLinea(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<Map<string, number>> {
  const r = await db.query<{ linea: string; minutos: string }>(
    `SELECT linea, COALESCE(sum(minutos), 0)::text AS minutos
       FROM (
         SELECT DISTINCT ON (ci.id)
                ci.id,
                COALESCE(ci.duracion_minutos, 0) AS minutos,
                COALESCE(ca.linea_negocio, 'sin_linea') AS linea
           FROM citas ci
           JOIN atenciones a ON a.cita_id = ci.id
           JOIN vta_cargos ca ON ca.origen = 'atencion' AND ca.origen_id = a.id
                             AND ca.anulado_en IS NULL
          WHERE ci.tenant_id = $1
            AND ci.fecha BETWEEN $2::date AND $3::date
            AND ci.estado NOT IN ('cancelada', 'no_show')
          ORDER BY ci.id, (ca.cantidad * ca.precio_unitario) DESC
       ) t
      GROUP BY linea`,
    [tenantId, p.desde, p.hasta]
  );
  const m = new Map<string, number>();
  for (const f of r.rows) m.set(f.linea, Number(f.minutos) / 60);
  return m;
}

export async function estadoDeResultados(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  opciones: { reparto?: boolean } = {}
): Promise<EstadoDeResultados> {
  const cfg = await configuracionDelReparto(db, tenantId);
  const activo = opciones.reparto ?? cfg.activo;

  const [lineasBase, gastos, nombres] = await Promise.all([
    porLineaDeNegocio(db, tenantId, p),
    gastosDelPeriodo(db, tenantId, p),
    nombresDeLinea(db),
  ]);

  // Los pesos del reparto. Se calculan ANTES de armar las filas para que
  // el peso de cada línea se vea en la fila: un reparto que no se puede
  // auditar es un número que nadie va a creer dos veces.
  let pesos = new Map<string, number>();
  let faltante: string | null = null;
  if (cfg.criterio === "por_ingresos") {
    const total = lineasBase.reduce((s, l) => s + l.ingresos, 0);
    for (const l of lineasBase) pesos.set(l.linea, total > 0 ? l.ingresos / total : 0);
    if (total === 0) faltante = "no hay ingresos en el período: no hay con qué repartir";
  } else if (cfg.criterio === "por_metros") {
    const total = cfg.metros.reduce((s, m) => s + m.metros, 0);
    for (const m of cfg.metros) pesos.set(m.linea, total > 0 ? m.metros / total : 0);
    const sinMetros = lineasBase.filter(
      (l) => l.ingresos > 0 && !cfg.metros.some((m) => m.linea === l.linea && m.metros > 0)
    );
    if (total === 0) faltante = "no hay metros cargados para ninguna línea";
    else if (sinMetros.length > 0) {
      faltante =
        `${sinMetros.length} línea(s) con ingresos no tienen metros cargados ` +
        `(${sinMetros.map((l) => nombres.get(l.linea) ?? l.linea).join(", ")}): ` +
        `el alquiler de esas líneas se le carga a las demás`;
    }
  } else {
    const horas = await horasPorLinea(db, tenantId, p);
    const total = [...horas.values()].reduce((s, h) => s + h, 0);
    for (const [linea, h] of horas) pesos.set(linea, total > 0 ? h / total : 0);
    if (total === 0) faltante = "no hay citas con cargos en el período: no hay horas que repartir";
  }
  // Si el criterio no se puede aplicar, se reparte por ingresos y la
  // pantalla lo dice. Dejar el reparto en cero mostraría cada línea con
  // su resultado completo como si los gastos generales no existieran.
  if (faltante && cfg.criterio !== "por_ingresos") {
    const total = lineasBase.reduce((s, l) => s + l.ingresos, 0);
    pesos = new Map(lineasBase.map((l) => [l.linea, total > 0 ? l.ingresos / total : 0]));
  }

  const lineas: LineaDelResultado[] = lineasBase.map((l) => {
    const gastosDirectos = gastos.porLinea.get(l.linea) ?? 0;
    const antes = Math.round((l.margen - gastosDirectos) * 100) / 100;
    const peso = pesos.get(l.linea) ?? 0;
    const repartido = activo ? Math.round(gastos.generales * peso * 100) / 100 : null;
    return {
      linea: l.linea,
      nombre: nombres.get(l.linea) ?? l.linea,
      ingresos: l.ingresos,
      costoDirecto: l.costo,
      margen: l.margen,
      margenPct: l.ingresos > 0 ? Math.round((l.margen / l.ingresos) * 1000) / 10 : null,
      sinCosto: l.sin_costo,
      gastosDirectos,
      resultadoAntesDelReparto: antes,
      generalesRepartidos: repartido,
      pesoDelReparto: activo ? Math.round(peso * 1000) / 10 : null,
      resultadoOperativo: repartido === null ? null : Math.round((antes - repartido) * 100) / 100,
    };
  });

  const ingresos = suma(lineas.map((l) => l.ingresos));
  const costoDirecto = suma(lineas.map((l) => l.costoDirecto));
  const margenTotal = suma(lineas.map((l) => l.margen));
  const gastosDirectos = suma(lineas.map((l) => l.gastosDirectos));

  const salvedades = [
    "Es un estado de resultados de gestión: no incluye depreciación, provisiones ni cargas " +
      "patronales que no estén asentadas como gasto, y no reemplaza al estado financiero del contador.",
    "El margen de contribución es la medida principal y NO depende del reparto de gastos generales.",
  ];
  if (gastos.dolaresSinConvertir) {
    salvedades.push(
      "Hay gastos en dólares y no hay tipo de cambio cargado: se sumaron como colones. " +
        "Cargue el tipo de cambio del período para que el resultado sea comparable."
    );
  }
  const sinCosto = lineas.reduce((s, l) => s + l.sinCosto, 0);
  if (sinCosto > 0) {
    salvedades.push(
      `${sinCosto} cargo(s) del período no tienen costo cargado: su margen está sobrevaluado. ` +
        `No se cuentan como 100 % de margen, pero el costo que falta tampoco se puede inventar.`
    );
  }

  return {
    periodo: p,
    lineas,
    totales: {
      ingresos,
      costoDirecto,
      margen: margenTotal,
      margenPct: ingresos > 0 ? Math.round((margenTotal / ingresos) * 1000) / 10 : null,
      gastosDirectos,
      gastosGenerales: gastos.generales,
      resultadoOperativo:
        Math.round((margenTotal - gastosDirectos - gastos.generales) * 100) / 100,
    },
    reparto: {
      activo,
      criterio: cfg.criterio,
      explicacion: `Los gastos generales se reparten ${NOMBRE_CRITERIO[cfg.criterio]}. Cambiar el criterio cambia qué línea PARECE rentable y no cambia ningún margen de contribución.`,
      faltante,
    },
    sinCosto,
    comparacion: {
      anterior: await resumenComparable(db, tenantId, periodoAnterior(p)),
      anioAnterior: await resumenComparable(db, tenantId, mismoPeriodoAnioAnterior(p)),
    },
    salvedades,
  };
}

/** El mismo período del año anterior, día por día. */
export function mismoPeriodoAnioAnterior(p: Periodo): Periodo {
  const corre = (f: string) => {
    const d = new Date(f + "T00:00:00Z");
    d.setUTCFullYear(d.getUTCFullYear() - 1);
    return d.toISOString().slice(0, 10);
  };
  return { desde: corre(p.desde), hasta: corre(p.hasta) };
}

async function resumenComparable(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<ResumenComparable | null> {
  const lineas = await porLineaDeNegocio(db, tenantId, p);
  if (lineas.length === 0) return null;
  const gastos = await gastosDelPeriodo(db, tenantId, p);
  const ingresos = suma(lineas.map((l) => l.ingresos));
  const costoDirecto = suma(lineas.map((l) => l.costo));
  const margen = suma(lineas.map((l) => l.margen));
  const g = [...gastos.porLinea.values()].reduce((s, v) => s + v, 0) + gastos.generales;
  return {
    periodo: p,
    ingresos,
    costoDirecto,
    margen,
    gastos: Math.round(g * 100) / 100,
    resultadoOperativo: Math.round((margen - g) * 100) / 100,
  };
}

async function nombresDeLinea(db: PoolClient): Promise<Map<string, string>> {
  const r = await db.query<{ codigo: string; nombre: string }>(
    `SELECT codigo, nombre FROM lineas_negocio`
  );
  const m = new Map(r.rows.map((f) => [f.codigo, f.nombre]));
  m.set("sin_linea", "Sin línea asignada");
  return m;
}

function suma(xs: number[]): number {
  return Math.round(xs.reduce((s, v) => s + v, 0) * 100) / 100;
}

// =====================================================================
// EL DRILL-DOWN HASTA EL COMPROBANTE, EL MOVIMIENTO O EL GASTO (§1)
// =====================================================================

export interface FilaDetalle {
  fecha: string;
  concepto: string;
  cliente: string | null;
  cantidad: number | null;
  ingreso: number | null;
  costo: number | null;
  gasto: number | null;
  destino: string | null;
}

/**
 * Lo que compone una celda del estado de resultados. `que` dice cuál:
 * los ingresos y el costo de una línea salen de los cargos; los gastos
 * directos, de `fin_gastos`.
 */
export async function detalleDeLaLinea(
  db: PoolClient,
  tenantId: string,
  p: Periodo,
  linea: string,
  que: "ingresos" | "gastos"
): Promise<FilaDetalle[]> {
  if (que === "gastos") {
    const r = await db.query<{
      fecha: string;
      descripcion: string;
      proveedor: string | null;
      monto: string;
      id: string;
    }>(
      `SELECT g.fecha::text, g.descripcion, pv.nombre AS proveedor, g.monto::text, g.id
         FROM fin_gastos g
         LEFT JOIN inv_proveedores pv ON pv.id = g.proveedor_id
        WHERE g.tenant_id = $1 AND g.estado = 'real'
          AND g.fecha BETWEEN $2::date AND $3::date
          AND ($4 = 'generales' AND g.linea_negocio IS NULL
               OR g.linea_negocio = $4)
        ORDER BY g.fecha DESC`,
      [tenantId, p.desde, p.hasta, linea]
    );
    return r.rows.map((f) => ({
      fecha: f.fecha,
      concepto: f.descripcion,
      cliente: f.proveedor,
      cantidad: null,
      ingreso: null,
      costo: null,
      gasto: Number(f.monto),
      destino: `/finanzas?tab=gastos&gasto=${f.id}`,
    }));
  }

  const r = await db.query<{
    fecha: string;
    concepto: string;
    cliente: string | null;
    cantidad: string;
    ingreso: string;
    costo: string;
    comprobante_id: string | null;
  }>(
    `WITH ${CTE_COSTO_RECETA}, ${CTE_COMISION_POR_CARGO}
     SELECT c.creado_en::date::text AS fecha,
            COALESCE(pr.nombre, s.nombre, c.descripcion) AS concepto,
            COALESCE(cu.cliente_nombre, prop.nombre) AS cliente,
            c.cantidad::text,
            ${INGRESO_CARGO}::numeric(14,2)::text AS ingreso,
            ${COSTO_DIRECTO}::numeric(14,2)::text AS costo,
            co.comprobante_id
       ${FROM_CARGOS_CON_COSTO}
       LEFT JOIN inv_presentaciones pre ON pre.id = c.presentacion_id
       LEFT JOIN inv_productos pr ON pr.id = pre.producto_id
       LEFT JOIN inv_servicios s ON s.id = c.servicio_id
       LEFT JOIN vta_cuentas cu ON cu.id = c.cuenta_id
       LEFT JOIN propietarios prop ON prop.id = cu.propietario_id
       LEFT JOIN vta_cobros co ON co.cuenta_id = cu.id AND co.anulado_en IS NULL
       ${JOIN_LINEA_DEL_CARGO}
      WHERE ${CARGOS_DEL_PERIODO}
        -- UNA VENTA ANULADA NO ES UN INGRESO. El COALESCE del predicado
        -- deja pasar el cargo sin cuenta, que acá llega por LEFT JOIN.
        AND ${CUENTA_NO_ANULADA}
        AND ${LINEA_DEL_CARGO} = $4
      ORDER BY c.creado_en DESC`,
    [tenantId, p.desde, p.hasta, linea]
  );
  return r.rows.map((f) => ({
    fecha: f.fecha,
    concepto: f.concepto,
    cliente: f.cliente,
    cantidad: Number(f.cantidad),
    ingreso: Number(f.ingreso),
    costo: Number(f.costo),
    gasto: null,
    destino: f.comprobante_id ? `/facturacion/comprobantes/${f.comprobante_id}` : null,
  }));
}
