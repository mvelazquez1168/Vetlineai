import { conAlcanceTenant } from "../alcanceTenant";
import { pool } from "../db";
import { correrEtapa1, informeEtapa1 } from "../migracion/etapa1";

// ---------------------------------------------------------------------
// EL GUION DE LA MIGRACIÓN (prompt 21 §9).
//
//   docker compose run --rm --no-deps backend \
//     node dist/operacion/migracionDigitalVet.js \
//       --carpeta /datos/migracion --tenant <uuid> --dry-run
//
// Vive en `src/operacion` y no en `src/scripts` porque **corre en
// producción**: `tsconfig.build.json` excluye los scripts del build.
//
// ---------------------------------------------------------------------
// LAS TRES GUARDAS, Y POR QUÉ CADA UNA
// ---------------------------------------------------------------------
//
// 1. **Se niega a correr sobre una clínica de demostración o de QA.**
//    Es lo que pide el prompt y tiene una razón concreta: los nombres
//    de esas clínicas son parecidos y el id es un UUID que nadie lee.
//    Cargar tres mil clientes reales en la clínica de pruebas sería
//    descubrirlo tarde.
// 2. **Pone la marca de migración ANTES de escribir la primera fila.**
//    No después: entre la primera fila y la última pueden pasar
//    minutos, y el job de notificaciones corre cada noche.
// 3. **`--dry-run` es el modo por omisión.** Para escribir hay que
//    pedirlo con `--aplicar`. Un guion que escribe por omisión es un
//    guion que alguien va a correr «para ver qué pasa».
// ---------------------------------------------------------------------

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

const NOMBRES_PROHIBIDOS = /(demo|prueba|probe|test|qa|ejemplo|sandbox)/i;

async function main(): Promise<void> {
  const carpeta = argumento("carpeta");
  const tenantId = argumento("tenant");
  const aplicar = process.argv.includes("--aplicar");

  if (!carpeta || !tenantId) {
    console.error(
      "Faltan argumentos. Uso:\n" +
        "  node dist/operacion/migracionDigitalVet.js --carpeta <ruta> --tenant <uuid> [--aplicar]\n\n" +
        "Sin --aplicar hace el ensayo en vacío: calcula todo y no escribe nada."
    );
    process.exit(2);
  }

  const t = await pool.query<{ nombre: string; migracion_en_curso: boolean }>(
    `SELECT nombre, migracion_en_curso FROM tenants WHERE id = $1`,
    [tenantId]
  );
  const clinica = t.rows[0];
  if (!clinica) {
    console.error(`No existe la clínica ${tenantId}.`);
    process.exit(2);
  }
  if (NOMBRES_PROHIBIDOS.test(clinica.nombre)) {
    console.error(
      `La clínica se llama «${clinica.nombre}», que parece de demostración o de pruebas.\n` +
        `Este guion carga datos reales de clientes y se niega a correr sobre ella.`
    );
    process.exit(2);
  }

  console.log(`Clínica: ${clinica.nombre} (${tenantId})`);
  console.log(`Carpeta: ${carpeta}`);
  console.log(aplicar ? "Modo: APLICAR (escribe)" : "Modo: ENSAYO EN VACÍO (no escribe nada)");
  console.log("");

  if (aplicar && !clinica.migracion_en_curso) {
    // ANTES DE LA PRIMERA FILA. Ver la guarda 2 del encabezado.
    await pool.query(
      `UPDATE tenants SET migracion_en_curso = true, migracion_activada_en = now() WHERE id = $1`,
      [tenantId]
    );
    console.log("Marca de migración PUESTA: ningún mensaje sale de esta clínica.");
    console.log("");
  }

  const { loteId, resumen } = await conAlcanceTenant(tenantId, (db) =>
    correrEtapa1(db, { carpeta, tenantId, modo: aplicar ? "aplicado" : "ensayo" })
  );

  console.log(informeEtapa1(resumen, aplicar ? "aplicado" : "ensayo"));
  console.log("");
  console.log(`Lote: ${loteId}`);

  if (aplicar) {
    console.log("");
    console.log("LOS ENVÍOS SIGUEN APAGADOS. Para encenderlos hace falta ir a Administración");
    console.log("y confirmarlo a mano, con el aviso de a cuántos clientes se les podría escribir.");
  } else {
    console.log("");
    console.log("Nada se escribió. Para aplicarlo: agregar --aplicar.");
  }

  await pool.end();
}

void main();
