// CUÁNTO SE COBRÓ CON LA TARIFA DE IVA EQUIVOCADA — SOLO LECTURA
// 27 de diciembre de 2026
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/medir_tarifas_incoherentes.ts [YYYY-MM-DD]
//
// NO CAMBIA NADA: abre la transacción en solo lectura y termina con
// ROLLBACK. Es para contestar «cuántas cuentas y cobros quedaron con la
// tarifa equivocada» sin tocar ninguno.
//
// ---------------------------------------------------------------------
// QUÉ MIDE, Y CONTRA QUÉ
// ---------------------------------------------------------------------
//
// Contra el **CABYS**, que es la única referencia que no es una
// opinión: el catálogo de Hacienda trae la tarifa que corresponde a
// cada bien o servicio, y está cargado (20 506 códigos).
//
//   1. **Lo vendido**: los cargos desde una fecha —por omisión, el 23
//      de diciembre— cuya tarifa contradice la de su propio CABYS, con
//      la diferencia en plata entre lo que se cobró y lo que debía
//      cobrarse.
//   2. **Cuántas cuentas y cobros** quedaron tocados.
//   3. **El catálogo**: cuántos ítems están así, se hayan vendido o no.
//   4. **Los que no se pueden comparar**: sin CABYS no hay con qué, y
//      callarlos daría una falsa tranquilidad.
//
// Se compara el cargo contra **su propio** CABYS y no contra el
// catálogo de hoy: el cargo congela los dos datos al venderse, que es
// lo que de verdad se cobró. Si alguien ya corrigió el catálogo, el
// cargo viejo sigue mostrando lo que pasó.
import { pool } from "../db";

const DESDE = process.argv[2] ?? "2026-12-23";

interface Fila {
  clinica: string;
  tipo: string;
  nombre: string;
  tiene: string | null;
  segun_cabys: string;
  tarifa_tiene: string | null;
  tarifa_cabys: string;
  cargos: string;
  cuentas: string;
  base: string;
  cobrado_con_la_de_hoy: string;
  deberia_ser: string;
}

async function main(): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET TRANSACTION READ ONLY");

    console.log(`Tarifas que contradicen su CABYS, en lo vendido desde ${DESDE}\n`);

    const r = await c.query<Fila>(
      `SELECT t.nombre AS clinica,
              CASE WHEN g.servicio_id IS NOT NULL THEN 'servicio'
                   WHEN g.presentacion_id IS NOT NULL THEN 'producto'
                   ELSE 'manual' END AS tipo,
              g.descripcion AS nombre,
              g.codigo_tarifa_iva AS tiene,
              cb.codigo_tarifa_iva_sugerido AS segun_cabys,
              th.tarifa::text AS tarifa_tiene,
              tc.tarifa::text AS tarifa_cabys,
              count(*)::text AS cargos,
              count(DISTINCT g.cuenta_id)::text AS cuentas,
              sum(g.cantidad * g.precio_unitario - g.descuento)::numeric(14,2)::text AS base,
              (sum(g.cantidad * g.precio_unitario - g.descuento)
                 * (1 + COALESCE(th.tarifa, 0) / 100))::numeric(14,2)::text
                AS cobrado_con_la_de_hoy,
              (sum(g.cantidad * g.precio_unitario - g.descuento)
                 * (1 + tc.tarifa / 100))::numeric(14,2)::text AS deberia_ser
         FROM vta_cargos g
         JOIN fact_cat_cabys cb ON cb.codigo = g.codigo_cabys
         JOIN tenants t ON t.id = g.tenant_id
         JOIN fact_cat_tarifa_iva tc ON tc.codigo = cb.codigo_tarifa_iva_sugerido
         LEFT JOIN fact_cat_tarifa_iva th ON th.codigo = g.codigo_tarifa_iva
        WHERE g.anulado_en IS NULL
          AND g.creado_en >= $1::date
          AND g.codigo_tarifa_iva IS DISTINCT FROM cb.codigo_tarifa_iva_sugerido
        -- SE AGRUPA POR LAS COLUMNAS, NO POR POSICIÓN: lo agrupado sería
        -- \`th.tarifa::text\` y abajo se usa \`th.tarifa\` dentro del cálculo,
        -- que para Postgres es otra expresión y no la da por agrupada.
        GROUP BY t.nombre, g.servicio_id, g.presentacion_id, g.descripcion,
                 g.codigo_tarifa_iva, cb.codigo_tarifa_iva_sugerido,
                 th.tarifa, tc.tarifa
        ORDER BY 1, sum(g.cantidad * g.precio_unitario - g.descuento) DESC`,
      [DESDE]
    );

    if (r.rows.length === 0) {
      console.log("  Ningún cargo desde esa fecha tiene una tarifa que contradiga su CABYS.");
    } else {
      for (const f of r.rows) {
        const dif = Number(f.deberia_ser) - Number(f.cobrado_con_la_de_hoy);
        console.log(
          `  ${f.clinica} · ${f.tipo} «${f.nombre}»\n` +
            `      tarifa ${f.tiene ?? "(ninguna)"} (${f.tarifa_tiene ?? "0"} %)` +
            ` · el CABYS dice ${f.segun_cabys} (${f.tarifa_cabys} %)\n` +
            `      ${f.cargos} línea(s) en ${f.cuentas} cuenta(s)\n` +
            `      se cobró ₡${f.cobrado_con_la_de_hoy} · debía ser ₡${f.deberia_ser}` +
            ` · diferencia ₡${dif.toFixed(2)}`
        );
      }
    }

    // CUENTAS Y COBROS, EN SU PROPIA CONSULTA. Juntarlos arriba
    // multiplicaría las filas —una cuenta puede tener varios cobros— y
    // la plata se contaría de más.
    const totales = await c.query<{ clinica: string; cuentas: string; cobros: string }>(
      `WITH afectadas AS (
         SELECT DISTINCT g.tenant_id, g.cuenta_id
           FROM vta_cargos g
           JOIN fact_cat_cabys cb ON cb.codigo = g.codigo_cabys
          WHERE g.anulado_en IS NULL
            AND g.creado_en >= $1::date
            AND g.codigo_tarifa_iva IS DISTINCT FROM cb.codigo_tarifa_iva_sugerido
       )
       SELECT t.nombre AS clinica,
              count(DISTINCT a.cuenta_id)::text AS cuentas,
              count(DISTINCT co.id)::text AS cobros
         FROM afectadas a
         JOIN tenants t ON t.id = a.tenant_id
         LEFT JOIN vta_cobros co
                ON co.cuenta_id = a.cuenta_id AND co.estado = 'aplicado'
        GROUP BY 1
        ORDER BY 1`,
      [DESDE]
    );
    console.log("\nCuentas y cobros afectados, por clínica:");
    if (totales.rows.length === 0) console.log("  ninguno");
    for (const f of totales.rows)
      console.log(`  ${f.clinica}: ${f.cuentas} cuenta(s), ${f.cobros} cobro(s) aplicado(s)`);

    // El catálogo entero, se haya vendido o no: lo que hay que revisar
    // antes de que se venda.
    const cat = await c.query<{ clinica: string; tipo: string; n: string }>(
      `SELECT t.nombre AS clinica, x.tipo, count(*)::text AS n
         FROM (
           SELECT s.tenant_id, 'servicios' AS tipo
             FROM inv_servicios s
             JOIN fact_cat_cabys cb ON cb.codigo = s.codigo_cabys
            WHERE s.activo
              AND s.codigo_tarifa_iva IS DISTINCT FROM cb.codigo_tarifa_iva_sugerido
           UNION ALL
           SELECT p.tenant_id, 'productos'
             FROM inv_productos p
             JOIN fact_cat_cabys cb ON cb.codigo = p.codigo_cabys
            WHERE p.activo
              AND p.codigo_tarifa_iva IS DISTINCT FROM cb.codigo_tarifa_iva_sugerido
         ) x
         JOIN tenants t ON t.id = x.tenant_id
        GROUP BY 1, 2
        ORDER BY 1, 2`
    );
    console.log("\nEn el catálogo, vendidos o no:");
    if (cat.rows.length === 0) console.log("  ninguno");
    for (const f of cat.rows) console.log(`  ${f.clinica}: ${f.n} ${f.tipo}`);

    // Y los que NO se pueden comparar, que también hay que decirlos.
    const sinCabys = await c.query<{ clinica: string; servicios: string; productos: string }>(
      `SELECT t.nombre AS clinica,
              count(*) FILTER (WHERE x.tipo = 'servicio')::text AS servicios,
              count(*) FILTER (WHERE x.tipo = 'producto')::text AS productos
         FROM (
           SELECT tenant_id, 'servicio' AS tipo FROM inv_servicios
            WHERE activo AND (codigo_cabys IS NULL OR codigo_cabys = '')
           UNION ALL
           SELECT tenant_id, 'producto' FROM inv_productos
            WHERE activo AND (codigo_cabys IS NULL OR codigo_cabys = '')
         ) x
         JOIN tenants t ON t.id = x.tenant_id
        GROUP BY 1
        ORDER BY 1`
    );
    console.log("\nSin CABYS, así que no hay con qué compararlos:");
    if (sinCabys.rows.length === 0) console.log("  ninguno");
    for (const f of sinCabys.rows)
      console.log(`  ${f.clinica}: ${f.servicios} servicio(s), ${f.productos} producto(s)`);

    await c.query("ROLLBACK");
  } finally {
    c.release();
    await pool.end();
  }
}

main().catch(async (e) => {
  console.error(e);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
