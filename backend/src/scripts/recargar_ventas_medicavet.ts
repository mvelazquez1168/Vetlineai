// =====================================================================
// RECARGAR LAS VENTAS IMPORTADAS CON LA CLAVE CORRECTA Y CON LOS
// DESCUENTOS — parte C del punto 29.
//
//   node dist/scripts/recargar_ventas_medicavet.ts <carpeta>            → simula
//   node dist/scripts/recargar_ventas_medicavet.ts <carpeta> --aplicar  → escribe
//
// LA CARPETA tiene el archivo consolidado de ventas («ventas*.xlsx»),
// el MISMO que se importó el 3 de diciembre. Se confirma por su conteo
// de líneas antes de tocar nada.
//
// ---------------------------------------------------------------------
// QUÉ ARREGLA
// ---------------------------------------------------------------------
//
// 1. LA CLAVE. La importación identificó cada documento por su número
//    solo. En Medicavet hay 1 024 números que existen con más de un
//    tipo o más de un año —tiquetes y facturas arrancan las dos en 1
//    cada año—, así que 1 024 cuentas quedaron con dos o tres
//    documentos adentro: 344 con dos días distintos y 680 con tres.
//    Ahora la clave es tipo + año + número.
//
// 2. LOS DESCUENTOS. El consolidado trae «Descuento unitario» y
//    «Descuento línea» y la importación no los leyó: los 48 851 cargos
//    de producción tienen `descuento` en CERO. Son 3 610 líneas y
//    ₡6 601 501 que la clínica regaló y que hoy figuran como venta.
//
// ---------------------------------------------------------------------
// POR QUÉ BORRA Y VUELVE A CARGAR
// ---------------------------------------------------------------------
//
// Porque se midió que se puede: de las cuentas y los cargos importados
// **no cuelga nada más**. Se recorrieron todas las claves foráneas que
// apuntan a `vta_cuentas` y a `vta_cargos` y la única con filas es
// `vta_cargos.cuenta_id`. Ni un cobro, ni un presupuesto, ni una
// interacción de CRM, ni una acción del expediente.
//
// Y lo que NO se toca: `cuidados_preventivos` y `atenciones`. Las
// vacunas y desparasitaciones salieron de estas mismas líneas pero
// viven aparte, con su propio `origen_id` y su vínculo al paciente;
// recargarlas las duplicaría. Este guion solo borra cuentas y cargos.
// =====================================================================
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { resolverDocumentosDeLaCola } from "../migracion/documentoDeLaCola";
import {
  cargarVentas,
  claveDelDocumento,
  leerLineasDeVenta,
  normalizarLinea,
} from "../migracion/etapa2Ventas";
import { recalcularTodoDe } from "../jobs/estacionalidad.job";

const carpeta = process.argv[2];
const APLICAR = process.argv.includes("--aplicar");

if (!carpeta) {
  console.error("Falta la carpeta con el consolidado de ventas.");
  process.exit(1);
}

function moneda(n: number): string {
  return Math.round(n).toLocaleString("es-CR");
}

async function main(): Promise<void> {
  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE nombre ILIKE '%medicavet%'`
  );
  if (t.rows.length !== 1) {
    console.error(`Se esperaba una sola clínica Medicavet y hay ${t.rows.length}.`);
    process.exit(1);
  }
  const tenantId = t.rows[0].id;
  console.log(`Clínica: ${t.rows[0].nombre}`);

  // --- 1. El archivo -------------------------------------------------
  const crudas = leerLineasDeVenta(carpeta);
  const lineas = crudas.map(normalizarLinea).filter((l) => l !== null);
  console.log(`Archivo: ${crudas.length} filas, ${lineas.length} líneas con fecha e ítem.`);

  const claves = new Set<string>();
  let conDescuento = 0;
  let sumaDescuento = 0;
  for (const l of lineas) {
    if (l.descuento) {
      conDescuento += 1;
      sumaDescuento += l.descuento;
    }
  }
  for (const l of lineas) claves.add(claveDelDocumento(l));
  console.log(
    `Documentos con la clave nueva: ${claves.size} · líneas con descuento: ${conDescuento} ` +
      `(₡${moneda(sumaDescuento)})`
  );

  // --- 2. Lo que hay hoy ---------------------------------------------
  const antes = await pool.query<{
    cuentas: string;
    cargos: string;
    bruto: string;
    con_descuento: string;
  }>(
    `SELECT (SELECT count(*)::text FROM vta_cuentas
              WHERE tenant_id = $1 AND origen_sistema = 'digital_vet') AS cuentas,
            (SELECT count(*)::text FROM vta_cargos g JOIN vta_cuentas c ON c.id = g.cuenta_id
              WHERE c.tenant_id = $1 AND c.origen_sistema = 'digital_vet') AS cargos,
            (SELECT round(sum(g.precio_unitario * g.cantidad)::numeric, 0)::text
               FROM vta_cargos g JOIN vta_cuentas c ON c.id = g.cuenta_id
              WHERE c.tenant_id = $1 AND c.origen_sistema = 'digital_vet') AS bruto,
            (SELECT count(*)::text FROM vta_cargos g JOIN vta_cuentas c ON c.id = g.cuenta_id
              WHERE c.tenant_id = $1 AND c.origen_sistema = 'digital_vet'
                AND g.descuento IS NOT NULL AND g.descuento <> 0) AS con_descuento`,
    [tenantId]
  );
  const a = antes.rows[0];
  console.log(
    `\nHOY en producción: ${a.cuentas} cuentas · ${a.cargos} cargos · ` +
      `₡${moneda(Number(a.bruto))} sin IVA · ${a.con_descuento} cargos con descuento`
  );

  // LO QUE NO SE TOCA, contado antes y después para probarlo.
  const preventivosAntes = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM cuidados_preventivos
      WHERE tenant_id = $1 AND origen_sistema = 'digital_vet'`,
    [tenantId]
  );
  console.log(`Preventivos importados (NO se tocan): ${preventivosAntes.rows[0].n}`);

  // --- 3. La guarda ---------------------------------------------------
  const ajenas = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM vta_cuentas
      WHERE tenant_id = $1 AND (origen_sistema IS DISTINCT FROM 'digital_vet')`,
    [tenantId]
  );
  console.log(`Cuentas hechas en Vetline (NO se tocan): ${ajenas.rows[0].n}`);

  if (!APLICAR) {
    console.log(
      `\nSIMULACIÓN. Con --aplicar: se borran las ${a.cuentas} cuentas importadas y se ` +
        `vuelven a crear ${claves.size} con sus descuentos, en una sola transacción.`
    );
    await pool.end();
    return;
  }

  // --- 4. La recarga, en una transacción ------------------------------
  const resumen = {
    ventas: {
      documentos: 0,
      creadas: 0,
      yaEstaban: 0,
      sinCliente: 0,
      lineasLeidas: lineas.length,
      itemsSinCatalogo: 0,
      porMes: {} as Record<string, number>,
    },
  };

  await conAlcanceTenant(tenantId, async (db) => {
    // LA RECARGA ES UNA IMPORTACIÓN, y queda anotada como tal. No es
    // adorno: los «ítems sin catálogo» se escriben con el id del lote y
    // sin lote la carga reventaría a mitad de camino —hay 1 487 ítems
    // así—. Además la clínica tiene derecho a ver que sus ventas se
    // volvieron a cargar y cuándo.
    const lote = await db.query<{ id: string }>(
      `INSERT INTO mig_lotes (tenant_id, origen_sistema, etapa, modo, archivos)
       VALUES ($1, 'digital_vet', 'etapa2', 'aplicado', $2::jsonb) RETURNING id`,
      [tenantId, JSON.stringify(["recarga de ventas con tipo+año+número y descuentos"])]
    );

    const borradas = await db.query(
      `DELETE FROM vta_cuentas WHERE tenant_id = $1 AND origen_sistema = 'digital_vet'`,
      [tenantId]
    );
    console.log(`\nBorradas ${borradas.rowCount} cuentas importadas (sus cargos, en cascada).`);

    await cargarVentas(
      db,
      { tenantId, loteId: lote.rows[0].id, carpeta, modo: "aplicado" },
      lineas,
      resumen as never
    );
    console.log(`Creadas ${resumen.ventas.creadas} cuentas.`);

    // LA COLA VUELVE A APUNTAR A SU DOCUMENTO. **Esta falta es la que
    // causó D-023**: borrar y volver a crear las cuentas con otra clave
    // dejó 2 456 filas de «Estudios por asignar» apuntando a una clave
    // que ya no existía, y la pantalla mostró 0 durante tres días.
    //
    // Va DENTRO de la misma transacción que la recarga, a propósito: si
    // la recarga entra y esto no, vuelve a quedar el mismo hueco.
    const doc = await resolverDocumentosDeLaCola(db, tenantId);
    console.log(
      `Colas con documento: ${doc.resueltos} atadas a su venta, ` +
        `${doc.ambiguos} con número ambiguo, ${doc.sinDocumento} sin documento, ` +
        `${doc.sinCliente} de una venta sin cliente.`
    );

    await db.query(
      `UPDATE mig_lotes SET resumen = $2::jsonb, terminado_en = now() WHERE id = $1`,
      [lote.rows[0].id, JSON.stringify(resumen)]
    );
  });

  // --- 5. Lo derivado --------------------------------------------------
  console.log("\nRecalculando la serie y la estacionalidad…");
  const r = await conAlcanceTenant(tenantId, (db) =>
    recalcularTodoDe(db, tenantId, t.rows[0].nombre)
  );
  console.log(`  ${r.meses} meses, ${r.series} series, ${r.pronosticos} pronósticos.`);

  // --- 6. La comprobación ----------------------------------------------
  const despues = await pool.query<{ anio: string; cuentas: string; bruto: string; neto: string }>(
    `SELECT extract(year from c.abierta_en)::text AS anio,
            count(DISTINCT c.id)::text AS cuentas,
            round(sum(g.precio_unitario * g.cantidad)::numeric, 0)::text AS bruto,
            round(sum(g.precio_unitario * g.cantidad - COALESCE(g.descuento, 0))::numeric, 0)::text AS neto
       FROM vta_cuentas c JOIN vta_cargos g ON g.cuenta_id = c.id
      WHERE c.tenant_id = $1 AND c.origen_sistema = 'digital_vet'
      GROUP BY 1 ORDER BY 1`,
    [tenantId]
  );
  console.log("\nDESPUÉS, por año:");
  for (const f of despues.rows) {
    console.log(
      `  ${f.anio}: ${f.cuentas} cuentas · bruto ₡${moneda(Number(f.bruto))} · ` +
        `neto ₡${moneda(Number(f.neto))}`
    );
  }

  const preventivosDespues = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM cuidados_preventivos
      WHERE tenant_id = $1 AND origen_sistema = 'digital_vet'`,
    [tenantId]
  );
  const igual = preventivosDespues.rows[0].n === preventivosAntes.rows[0].n;
  console.log(
    `\nPreventivos: ${preventivosAntes.rows[0].n} antes → ${preventivosDespues.rows[0].n} después ` +
      `${igual ? "(sin cambios, como tiene que ser)" : "¡CAMBIARON! revisar"}`
  );

  const fusionadas = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM (
       SELECT c.id FROM vta_cuentas c JOIN vta_cargos g ON g.cuenta_id = c.id
        WHERE c.tenant_id = $1 AND c.origen_sistema = 'digital_vet'
        GROUP BY c.id HAVING count(DISTINCT g.creado_en::date) > 1) x`,
    [tenantId]
  );
  console.log(`Cuentas con cargos de más de un día: ${fusionadas.rows[0].n} (antes eran 1 024)`);

  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
