import { PoolClient } from "pg";
import { hoyEnLaClinica} from "../fecha";
import { Periodo } from "../metricas/diccionario";

// ---------------------------------------------------------------------
// LA CONTABILIDAD DE LOS PAQUETES — prompt 15b, §A7.
//
// ---------------------------------------------------------------------
// LO COBRADO Y NO CONSUMIDO ES UN PASIVO
// ---------------------------------------------------------------------
//
// Cuando un cliente paga ₡40 000 por cinco baños, la clínica no ganó
// ₡40 000: le DEBE cinco baños. El ingreso se reconoce al entregar cada
// uno, por su valor de referencia.
//
// ESTO CHOCA CON LA MÉTRICA «INGRESOS» DEL 12, y es a propósito: el
// diccionario cuenta los comprobantes por su fecha de emisión —que es lo
// que el contador usa y lo que cuadra con Hacienda—, así que con
// facturación «al vender» ese ingreso aparece completo el día de la
// venta. Las dos cifras son correctas para preguntas distintas, y por eso
// esta pantalla existe aparte y lo dice.
//
// `pasivo` NO se guarda en ninguna tabla: se deriva de los saldos. Un
// pasivo guardado es un pasivo que se desincroniza del saldo que lo
// origina, y entonces hay dos cifras de lo que la clínica debe.
// ---------------------------------------------------------------------

export interface PasivoDePaquetes {
  aFecha: string;
  /** Lo cobrado por paquetes todavía vigentes o congelados. */
  cobrado: number;
  /** Lo ya reconocido como ingreso por consumo. */
  reconocido: number;
  /** La deuda: valor de referencia de lo que no se usó. */
  pasivo: number;
  paquetes: number;
  porPlantilla: Array<{
    plantilla: string;
    paquetes: number;
    cobrado: number;
    pasivo: number;
  }>;
  salvedades: string[];
}

export async function pasivo(
  db: PoolClient,
  tenantId: string,
  aFechaPedida?: string
): Promise<PasivoDePaquetes> {
  // EL DÍA DE LA CLÍNICA, no el del servidor (D-010). Era un valor
  // por omisión en la firma, que es donde no se puede esperar a una
  // consulta: por eso se resuelve adentro.
  const aFecha = aFechaPedida ?? (await hoyEnLaClinica(db, tenantId));
  const r = await db.query<{
    plantilla: string;
    paquetes: number;
    cobrado: string;
    pasivo: string;
  }>(
    `SELECT pl.nombre AS plantilla,
            count(DISTINCT q.id)::int AS paquetes,
            sum(DISTINCT q.precio_cobrado)::numeric(14,2)::text AS cobrado,
            COALESCE(sum((s.total - s.usado) * s.valor_referencia), 0)::numeric(14,2)::text AS pasivo
       FROM fid_paquetes q
       JOIN fid_paquete_plantillas pl ON pl.id = q.plantilla_id
       LEFT JOIN fid_paquete_saldos s ON s.paquete_id = q.id
      WHERE q.tenant_id = $1
        AND q.comprado_en <= $2::date
        AND q.estado IN ('vigente', 'congelado')
      GROUP BY pl.nombre
      ORDER BY 4 DESC`,
    [tenantId, aFecha]
  );

  const reconocido = await db.query<{ total: string }>(
    `SELECT COALESCE(sum(valor_reconocido), 0)::numeric(14,2)::text AS total
       FROM fid_paquete_consumos
      WHERE tenant_id = $1 AND creado_en::date <= $2::date`,
    [tenantId, aFecha]
  );

  const porPlantilla = r.rows.map((f) => ({
    plantilla: f.plantilla,
    paquetes: f.paquetes,
    cobrado: Number(f.cobrado),
    pasivo: Number(f.pasivo),
  }));

  return {
    aFecha,
    cobrado: red(porPlantilla.reduce((a, x) => a + x.cobrado, 0)),
    reconocido: Number(reconocido.rows[0].total),
    pasivo: red(porPlantilla.reduce((a, x) => a + x.pasivo, 0)),
    paquetes: porPlantilla.reduce((a, x) => a + x.paquetes, 0),
    porPlantilla,
    salvedades: [
      "El pasivo es el valor de referencia de las sesiones que el cliente pagó y todavía no usó. " +
        "No es el precio del paquete: lo ya usado se usó.",
      "Solo cuenta los paquetes vigentes y congelados. Los vencidos y los cancelados ya se " +
        "resolvieron según su política.",
      "La métrica «ingresos» del diccionario del 12 cuenta los comprobantes por su fecha de " +
        "emisión, así que con facturación «al vender» ese ingreso ya está contado ahí. Las dos " +
        "cifras son correctas para preguntas distintas.",
    ],
  };
}

export interface IngresoDePaquetes {
  periodo: Periodo;
  /** Ingreso reconocido por sesiones consumidas. */
  porConsumo: number;
  /** Ingreso reconocido porque el paquete venció sin usarse. */
  porVencimiento: number;
  /** Lo que se convirtió en crédito a favor en vez de ingreso. */
  aCredito: number;
  consumos: number;
  lectura: string;
}

export async function ingresoReconocido(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<IngresoDePaquetes> {
  const consumo = await db.query<{ total: string; n: number }>(
    `SELECT COALESCE(sum(valor_reconocido), 0)::numeric(14,2)::text AS total, count(*)::int AS n
       FROM fid_paquete_consumos
      WHERE tenant_id = $1 AND creado_en::date BETWEEN $2::date AND $3::date`,
    [tenantId, p.desde, p.hasta]
  );

  // LO VENCIDO SE LEE DE LAS OPERACIONES, que guardan cuánto no se había
  // consumido y con qué política venció. Es el único lugar donde eso
  // quedó escrito: el saldo del paquete sigue mostrando lo no usado,
  // pero no dice si se perdió o se convirtió en crédito.
  const vencido = await db.query<{ politica: string; total: string }>(
    `SELECT COALESCE(o.datos ->> 'politica', 'se_pierde') AS politica,
            COALESCE(sum((o.datos ->> 'noConsumido')::numeric), 0)::numeric(14,2)::text AS total
       FROM fid_paquete_operaciones o
      WHERE o.tenant_id = $1 AND o.tipo = 'vencer'
        AND o.creado_en::date BETWEEN $2::date AND $3::date
      GROUP BY 1`,
    [tenantId, p.desde, p.hasta]
  );
  const porVencimiento = vencido.rows
    .filter((f) => f.politica !== "credito")
    .reduce((a, f) => a + Number(f.total), 0);
  const aCredito = vencido.rows
    .filter((f) => f.politica === "credito")
    .reduce((a, f) => a + Number(f.total), 0);

  const porConsumo = Number(consumo.rows[0].total);
  return {
    periodo: p,
    porConsumo,
    porVencimiento: red(porVencimiento),
    aCredito: red(aCredito),
    consumos: consumo.rows[0].n,
    lectura:
      porConsumo === 0 && porVencimiento === 0
        ? "No se consumió ni venció ningún paquete en el período."
        : `Se reconocieron ₡${Math.round(porConsumo).toLocaleString("es-CR")} por ` +
          `${consumo.rows[0].n} sesión(es) consumida(s)` +
          (porVencimiento > 0
            ? ` y ₡${Math.round(porVencimiento).toLocaleString("es-CR")} por paquetes vencidos sin usar`
            : "") +
          (aCredito > 0
            ? `. Otros ₡${Math.round(aCredito).toLocaleString("es-CR")} se convirtieron en crédito a favor, que no es ingreso`
            : "") +
          ".",
  };
}

export interface RentabilidadDePlantilla {
  plantillaId: string;
  plantilla: string;
  version: number;
  vendidos: number;
  cobrado: number;
  /** Costo real de lo que se consumió, con la definición del 10b. */
  costoConsumido: number;
  /** Lo que todavía puede costar: las sesiones sin usar. */
  costoComprometido: number;
  margen: number;
  margenPct: number | null;
  /** Qué parte de lo vendido se usó. */
  tasaConsumoPct: number | null;
  /** Paquetes que vencieron sin usarse del todo. */
  vencidosSinUsar: number;
  salvedad: string;
}

/**
 * Rentabilidad por plantilla: lo cobrado contra el costo real de lo
 * consumido.
 *
 * LA TASA DE CONSUMO ES LA CIFRA QUE DECIDE. Un paquete con el 50 % de
 * consumo es rentabilísimo y es una mala noticia: el cliente pagó y no
 * volvió, y eso no se repite. Por eso va al lado del margen.
 *
 * EL COSTO COMPROMETIDO es lo que falta por entregar: el margen de hoy
 * baja cuando esas sesiones se usen. Un paquete que «deja 80 %» con
 * medio paquete sin usar no deja 80 %.
 */
export async function rentabilidadPorPlantilla(
  db: PoolClient,
  tenantId: string,
  p: Periodo
): Promise<RentabilidadDePlantilla[]> {
  const r = await db.query<{
    plantilla_id: string;
    plantilla: string;
    version: number;
    vendidos: number;
    cobrado: string;
    usado: string;
    total: string;
    vencidos_sin_usar: number;
  }>(
    `SELECT pl.id AS plantilla_id, pl.nombre AS plantilla, pl.version,
            count(DISTINCT q.id)::int AS vendidos,
            COALESCE(sum(DISTINCT q.precio_cobrado), 0)::numeric(14,2)::text AS cobrado,
            COALESCE(sum(s.usado), 0)::text AS usado,
            COALESCE(sum(s.total), 0)::text AS total,
            count(DISTINCT q.id) FILTER (
              WHERE q.estado = 'vencido'
                AND EXISTS (SELECT 1 FROM fid_paquete_saldos s2
                             WHERE s2.paquete_id = q.id AND s2.usado < s2.total)
            )::int AS vencidos_sin_usar
       FROM fid_paquete_plantillas pl
       JOIN fid_paquetes q ON q.plantilla_id = pl.id
       LEFT JOIN fid_paquete_saldos s ON s.paquete_id = q.id
      WHERE pl.tenant_id = $1
        AND q.comprado_en BETWEEN $2::date AND $3::date
      GROUP BY pl.id, pl.nombre, pl.version
      ORDER BY 5 DESC`,
    [tenantId, p.desde, p.hasta]
  );
  if (r.rowCount === 0) return [];

  // EL COSTO DE LO CONSUMIDO sale de los movimientos de inventario que
  // el consumo generó y de la receta de los servicios consumidos: es la
  // misma definición de costo del 10b, no una propia.
  const costos = await db.query<{ plantilla_id: string; costo: string; comprometido: string }>(
    `WITH costo_receta AS (
       SELECT si.servicio_id,
              sum(si.cantidad * pre.factor * COALESCE(cu.costo, 0)) AS costo
         FROM inv_servicio_insumos si
         JOIN inv_presentaciones pre ON pre.id = si.presentacion_id
         LEFT JOIN LATERAL (
           SELECT m.costo_unitario AS costo FROM inv_movimientos m
            WHERE m.tenant_id = $1 AND m.producto_id = pre.producto_id
              AND m.costo_unitario IS NOT NULL AND m.costo_unitario > 0
            ORDER BY m.creado_en DESC LIMIT 1
         ) cu ON true
        WHERE si.tenant_id = $1
        GROUP BY 1
     ),
     costo_presentacion AS (
       SELECT pre.id AS presentacion_id, (pre.factor * COALESCE(cu.costo, 0)) AS costo
         FROM inv_presentaciones pre
         LEFT JOIN LATERAL (
           SELECT m.costo_unitario AS costo FROM inv_movimientos m
            WHERE m.tenant_id = $1 AND m.producto_id = pre.producto_id
              AND m.costo_unitario IS NOT NULL AND m.costo_unitario > 0
            ORDER BY m.creado_en DESC LIMIT 1
         ) cu ON true
        WHERE pre.tenant_id = $1
     ),
     consumido AS (
       SELECT q.plantilla_id,
              sum(co.cantidad * COALESCE(cr.costo, cp.costo, 0)) AS costo
         FROM fid_paquete_consumos co
         JOIN fid_paquetes q ON q.id = co.paquete_id
         LEFT JOIN costo_receta cr ON cr.servicio_id = co.servicio_id
         LEFT JOIN costo_presentacion cp ON cp.presentacion_id = co.presentacion_id
        WHERE co.tenant_id = $1
        GROUP BY 1
     ),
     pendiente AS (
       SELECT q.plantilla_id,
              sum((s.total - s.usado) * COALESCE(cr.costo, cp.costo, 0)) AS costo
         FROM fid_paquete_saldos s
         JOIN fid_paquetes q ON q.id = s.paquete_id
         JOIN fid_paquete_componentes c ON c.id = s.componente_id
         LEFT JOIN costo_receta cr ON cr.servicio_id = c.servicio_id
         LEFT JOIN costo_presentacion cp ON cp.presentacion_id = c.presentacion_id
        WHERE s.tenant_id = $1 AND q.estado IN ('vigente', 'congelado')
        GROUP BY 1
     )
     SELECT pl.id AS plantilla_id,
            COALESCE(co.costo, 0)::numeric(14,2)::text AS costo,
            COALESCE(pe.costo, 0)::numeric(14,2)::text AS comprometido
       FROM fid_paquete_plantillas pl
       LEFT JOIN consumido co ON co.plantilla_id = pl.id
       LEFT JOIN pendiente pe ON pe.plantilla_id = pl.id
      WHERE pl.tenant_id = $1`,
    [tenantId]
  );
  const porId = new Map(costos.rows.map((f) => [f.plantilla_id, f]));

  return r.rows.map((f) => {
    const cobrado = Number(f.cobrado);
    const costo = Number(porId.get(f.plantilla_id)?.costo ?? 0);
    const comprometido = Number(porId.get(f.plantilla_id)?.comprometido ?? 0);
    const margen = red(cobrado - costo);
    const total = Number(f.total);
    const usado = Number(f.usado);
    return {
      plantillaId: f.plantilla_id,
      plantilla: f.plantilla,
      version: f.version,
      vendidos: f.vendidos,
      cobrado,
      costoConsumido: costo,
      costoComprometido: comprometido,
      margen,
      margenPct: cobrado > 0 ? Math.round((margen / cobrado) * 1000) / 10 : null,
      tasaConsumoPct: total > 0 ? Math.round((usado / total) * 1000) / 10 : null,
      vencidosSinUsar: f.vencidos_sin_usar,
      salvedad:
        comprometido > 0
          ? `Faltan ₡${Math.round(comprometido).toLocaleString("es-CR")} de costo por entregar: ` +
            `cuando esas sesiones se usen, el margen baja.`
          : "No quedan sesiones por entregar de los paquetes vigentes.",
    };
  });
}

function red(n: number): number {
  return Math.round(n * 100) / 100;
}
