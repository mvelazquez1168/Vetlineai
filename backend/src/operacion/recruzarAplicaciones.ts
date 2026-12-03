import { conAlcanceTenant } from "../alcanceTenant";
import { pool } from "../db";
import { ETIQUETA_REGLA, REGLAS_EN_ORDEN, recruzar } from "../migracion/recruzarAplicaciones";

// ---------------------------------------------------------------------
// VOLVER A CRUZAR LAS APLICACIONES IMPORTADAS
//
//   docker compose run --rm --no-deps backend \
//     node dist/operacion/recruzarAplicaciones.js \
//       --tenant <uuid> [--meses 18] [--aplicar]
//
// Sin `--aplicar` es el ensayo en vacío: cuenta y no escribe nada.
//
// NO BORRA NADA y no toca ninguna venta: lo único que puede crear son
// preventivos que faltaban, con la misma clave de origen de la carga.
// Correrlo dos veces no duplica.
// ---------------------------------------------------------------------

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

async function main(): Promise<void> {
  const tenantId = argumento("tenant");
  const meses = Number(argumento("meses") ?? 18);
  const aplicar = process.argv.includes("--aplicar");
  if (!tenantId) {
    console.error(
      "Falta --tenant <uuid>.\n" +
        "  node dist/operacion/recruzarAplicaciones.js --tenant <uuid> [--meses 18] [--aplicar]"
    );
    process.exit(2);
  }

  const t = await pool.query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  if (t.rowCount === 0) {
    console.error(`No existe la clínica ${tenantId}.`);
    process.exit(2);
  }

  console.log(`Clínica: ${t.rows[0].nombre}`);
  console.log(`Ventana: los últimos ${meses} meses`);
  console.log(aplicar ? "Modo: APLICAR (escribe)" : "Modo: ENSAYO EN VACÍO (no escribe nada)");
  console.log("");

  const r = await conAlcanceTenant(tenantId, (db) =>
    recruzar(db, tenantId, { meses, aplicar })
  );

  console.log(`Desde el ${r.desde}:`);
  console.log(`  aplicaciones en las ventas importadas ....... ${r.total}`);
  console.log(`  ya estaban asignadas a una mascota .......... ${r.yaAsignadas}`);
  console.log(`  de clientes SIN ninguna mascota cargada ..... ${r.deClientesSinMascota}` +
    ` (${r.clientesSinMascota} cliente(s))`);
  console.log(`  por asignar, con mascotas donde elegir ...... ${r.porAsignarConMascotas}`);
  console.log("");
  console.log("Qué resolvió cada regla, en el orden en que se probaron:");
  let resueltas = 0;
  for (const regla of REGLAS_EN_ORDEN) {
    const n = r.porRegla[regla];
    resueltas += n;
    console.log(`  ${String(n).padStart(6)}  ${ETIQUETA_REGLA[regla]}`);
  }
  console.log(`  ${String(r.sinResolver).padStart(6)}  siguen sin resolverse: quedan en la cola`);
  console.log("");
  console.log(
    aplicar
      ? `Listo: ${resueltas} aplicación(es) quedaron asignadas, con su evento en la línea de tiempo.`
      : `Nada se escribió. Con --aplicar se asignarían ${resueltas}.`
  );

  await pool.end();
}

void main();
