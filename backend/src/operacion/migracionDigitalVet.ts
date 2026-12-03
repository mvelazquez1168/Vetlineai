import fs from "fs";
import path from "path";
import { conAlcanceTenant } from "../alcanceTenant";
import { pool } from "../db";
import { correrEtapa1, informeEtapa1 } from "../migracion/etapa1";
import { correrEtapa2, informeEtapa2 } from "../migracion/etapa2Guion";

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
        "  node dist/operacion/migracionDigitalVet.js --carpeta <ruta> --tenant <uuid> [--aplicar] [--informe <archivo>]\n\n" +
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
  // LA GUARDA SE LEVANTA A MANO Y SE DICE POR QUÉ.
  //
  // Negarse a cargar sobre una clínica que se llama «Demo» es correcto
  // mientras lo que se carga sean datos reales. Pero el 21c hace
  // exactamente lo contrario: carga datos ANONIMIZADOS en una clínica
  // de demostración, que es su único destino posible.
  //
  // Se exige la bandera en vez de mirar el nombre de la carpeta o
  // adivinar: quien la escribe está afirmando que esos archivos
  // pasaron por `anonimizarDigitalVet.js`, y esa afirmación queda en el
  // comando que alguien puede leer después.
  const anonimizados = process.argv.includes("--datos-anonimizados");
  if (NOMBRES_PROHIBIDOS.test(clinica.nombre) && !anonimizados) {
    console.error(
      `La clínica se llama «${clinica.nombre}», que parece de demostración o de pruebas.\n` +
        `Este guion carga datos reales de clientes y se niega a correr sobre ella.\n\n` +
        `Si los archivos YA están anonimizados —salieron de anonimizarDigitalVet.js—,\n` +
        `agregue --datos-anonimizados.`
    );
    process.exit(2);
  }
  if (anonimizados) {
    console.log("Modo DATOS ANONIMIZADOS: la guarda del nombre de la clínica queda levantada.");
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

  // LA ETAPA SE ELIGE, no se adivina. La 1 carga clientes, pacientes y
  // servicios; la 2, el historial — y la 2 NECESITA que la 1 ya haya
  // corrido, porque cruza contra los pacientes y los clientes que esa
  // dejó. Correrlas juntas por omisión escondería esa dependencia el
  // día que la 2 haya que repetirla sola.
  const etapa = argumento("etapa") === "2" ? 2 : 1;
  console.log(`Etapa: ${etapa}${etapa === 1 ? " (clientes, pacientes y servicios)" : " (historial)"}`);
  console.log("");

  const modo = aplicar ? ("aplicado" as const) : ("ensayo" as const);
  const corrida =
    etapa === 2
      ? await conAlcanceTenant(tenantId, (db) =>
          correrEtapa2(db, { carpeta, tenantId, modo })
        ).then((r) => ({ loteId: r.loteId, informe: informeEtapa2(r.resumen, modo) }))
      : await conAlcanceTenant(tenantId, (db) =>
          correrEtapa1(db, { carpeta, tenantId, modo })
        ).then((r) => ({ loteId: r.loteId, informe: informeEtapa1(r.resumen, modo) }));

  const { loteId, informe } = corrida;
  console.log(informe);
  console.log("");
  console.log(`Lote: ${loteId}`);

  // EL INFORME TAMBIÉN A UN ARCHIVO, porque el de la terminal se pierde.
  // Este guion corre una vez, por SSH, sobre datos que no se pueden
  // volver a cargar; el informe es lo único que queda para contrastar
  // contra el origen, y perderlo porque alguien cerró la ventana sería
  // caro. No lleva datos personales —eso lo garantiza `informeEtapa1`,
  // y el verificador lo comprueba—, así que se puede copiar al repo.
  const destino = argumento("informe") || path.join(carpeta, `digital-vet-etapa${etapa}-informe.md`);
  try {
    fs.writeFileSync(destino, informe + "\n", "utf8");
    console.log(`Informe escrito en ${destino}`);
  } catch (err) {
    console.log(`No se pudo escribir el informe en ${destino}: ${(err as Error).message}`);
    console.log("No importa para la carga: el informe completo está arriba, en esta misma salida.");
  }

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
