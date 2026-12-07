// =====================================================================
// ARMAR EL CATÁLOGO DE PRODUCTOS DE UNA CLÍNICA — punto 27 de la cola.
//
//   docker compose exec backend npx ts-node src/scripts/catalogo_productos.ts \
//     --clinica "Medicavet" --csv /ruta/al/inventario.csv
//
//   …y con --aplicar para que escriba.
//
// SIN --aplicar NO ESCRIBE NADA: cuenta, explica y deshace. Es el modo
// por omisión a propósito, porque esto corre sobre los datos reales de
// una clínica.
//
// La lógica vive en `migracion/catalogoProductos.ts` y no acá: la imagen
// de producción NO trae `src/scripts` —`tsconfig.build.json` la excluye—
// y este catálogo hay que poder armarlo en producción. Es la misma
// lección de `cargarAyuda.ts`: un comando que no se puede correr donde
// hace falta es un comando que no existe.
// =====================================================================
import { readFileSync } from "fs";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { armarCatalogo, filasDelReporte } from "../migracion/catalogoProductos";

function valorDe(nombre: string): string | null {
  const i = process.argv.indexOf(nombre);
  return i >= 0 ? process.argv[i + 1] ?? null : null;
}

async function main(): Promise<void> {
  const clinica = valorDe("--clinica");
  const csv = valorDe("--csv");
  const aplicar = process.argv.includes("--aplicar");
  if (!clinica) {
    throw new Error(
      'Falta --clinica. Uso: --clinica "Medicavet" [--csv ruta/al/inventario.csv] [--aplicar]'
    );
  }

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE nombre ILIKE '%' || $1 || '%'`,
    [clinica]
  );
  if (t.rows.length !== 1) {
    throw new Error(
      `"${clinica}" coincide con ${t.rows.length} clínica(s): ${t.rows
        .map((x) => x.nombre)
        .join(" | ")}. Tiene que ser exactamente una.`
    );
  }
  const { id: tenantId, nombre } = t.rows[0];
  console.log(`Clínica: ${nombre} (${tenantId})`);
  console.log(aplicar ? "MODO: APLICAR — esto escribe." : "MODO: ensayo en vacío. No escribe nada.");

  const reporte = csv ? filasDelReporte(readFileSync(csv, "utf8")) : [];
  console.log(
    csv
      ? `Reporte de inventario: ${reporte.length} producto(s) leídos de ${csv}`
      : "Sin --csv: el catálogo se arma SOLO con lo que se vendió."
  );

  const r = await conAlcanceTenant(tenantId, async (db) => {
    await db.query("BEGIN");
    try {
      const resumen = await armarCatalogo(db, tenantId, reporte, { escribir: aplicar });
      // EL ENSAYO DESHACE. Y cuando aplica, también se cuenta dentro de
      // la misma transacción: o entra el catálogo entero o no entra
      // nada, porque un catálogo a medias es peor que ninguno.
      await db.query(aplicar ? "COMMIT" : "ROLLBACK");
      return resumen;
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    }
  });

  const linea = (etiqueta: string, valor: number): void =>
    console.log(`  ${etiqueta.padEnd(42, ".")} ${String(valor).padStart(7)}`);

  console.log("\n" + "-".repeat(52));
  linea("Productos en el reporte", r.productosDelReporte);
  linea("  creados", r.productosCreados);
  linea("  ya existían (no se tocan)", r.productosYaExistian);
  linea("Proveedores creados", r.proveedoresCreados);
  linea("Productos creados desde las ventas", r.productosDesdeVentas);
  console.log("-".repeat(52));
  linea("Líneas de venta ligadas a un producto", r.lineasLigadasAProducto);
  linea("Líneas ligadas a un servicio", r.lineasLigadasAServicio);
  linea("Líneas de los productos nuevos", r.lineasDeProductoNuevo);
  linea("Líneas que siguen sin ligar", r.lineasQueSiguenSinLigar);
  console.log("-".repeat(52));
  linea("Quedan POR REVISAR en Calidad de datos", r.porRevisar);
  console.log("-".repeat(52));
  console.log(
    aplicar
      ? "Aplicado. El inventario queda en CERO: las existencias las fija la toma física."
      : "Nada de esto se escribió. Repita con --aplicar cuando los números cuadren."
  );
  await pool.end();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
