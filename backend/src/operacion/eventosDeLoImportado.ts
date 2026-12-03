import { conAlcanceTenant } from "../alcanceTenant";
import { pool } from "../db";
import {
  contarEventosFaltantes,
  registrarEventosDeLoImportado,
} from "../migracion/eventosDeLoImportado";

// ---------------------------------------------------------------------
// LOS EVENTOS DE LO IMPORTADO, PARA UNA CLÍNICA
//
//   docker compose run --rm --no-deps backend \
//     node dist/operacion/eventosDeLoImportado.js --tenant <uuid> [--aplicar]
//
// Sin `--aplicar` cuenta y no escribe nada.
//
// Vive en `src/operacion` y no en `src/scripts` porque corre en
// producción: `tsconfig.build.json` excluye los scripts del build.
//
// NO MANDA NINGÚN CORREO NI NINGÚN AVISO. Registrar un evento en la
// línea de tiempo es escribir una fila; los avisos a los clientes los
// manda el job de notificaciones, que mira `cuidados_preventivos` —ya
// cargados desde la migración— y respeta `tenants.migracion_en_curso`.
// ---------------------------------------------------------------------

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

async function main(): Promise<void> {
  const tenantId = argumento("tenant");
  const aplicar = process.argv.includes("--aplicar");
  if (!tenantId) {
    console.error(
      "Falta --tenant <uuid>.\n" +
        "  node dist/operacion/eventosDeLoImportado.js --tenant <uuid> [--aplicar]"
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
  console.log(aplicar ? "Modo: APLICAR (escribe)" : "Modo: ENSAYO EN VACÍO (no escribe nada)");
  console.log("");

  const r = await conAlcanceTenant(tenantId, (db) =>
    aplicar ? registrarEventosDeLoImportado(db, tenantId) : contarEventosFaltantes(db, tenantId)
  );

  const ancho = Math.max(...r.porTipo.map((x) => x.tipo.length), 20);
  console.log(
    `${"tipo".padEnd(ancho)}  ${"importadas".padStart(10)}  ${"ya tenían".padStart(10)}  ` +
      `${(aplicar ? "creados" : "faltan").padStart(10)}`
  );
  for (const x of r.porTipo) {
    console.log(
      `${x.tipo.padEnd(ancho)}  ${String(x.filas).padStart(10)}  ` +
        `${String(x.yaEstaban).padStart(10)}  ${String(x.creados).padStart(10)}`
    );
  }
  if (r.sinPaciente > 0) {
    console.log("");
    console.log(`${r.sinPaciente} fila(s) sin paciente: no hay línea de tiempo donde ponerlas.`);
  }
  console.log("");
  console.log(
    aplicar
      ? "Listo. Volver a correrlo no duplica nada: el evento tiene su clave de origen."
      : "Nada se escribió. Para aplicarlo: agregar --aplicar."
  );

  await pool.end();
}

void main();
