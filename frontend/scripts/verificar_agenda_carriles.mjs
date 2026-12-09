// LA AGENDA DIBUJA TODAS LAS CITAS, Y EN SU HORA — cola C, punto 25.
//
//   node scripts/verificar_agenda_carriles.mjs
//
// ---------------------------------------------------------------------
// POR QUÉ UNA PRUEBA DE LÓGICA Y NO UNA MIRADA
// ---------------------------------------------------------------------
//
// Los dos defectos que esto cierra **no se ven en una pantalla normal**:
// hacen falta una cita de madrugada y dos citas pisadas, y la base de un
// día cualquiera no las tiene. Un «lo vi y estaba bien» sobre un día sin
// esos casos no prueba nada.
//
// ---------------------------------------------------------------------
// CÓMO CORRE EL CÓDIGO DE VERDAD
// ---------------------------------------------------------------------
//
// Compila `src/lib/agendaCarriles.ts` con el mismo `tsc` del proyecto y
// **importa el resultado**. Mi primera versión leía el archivo como
// texto y recortaba las funciones con expresiones regulares: se rompió
// en la primera corrida —el recorte agarró las llaves del tipo del
// parámetro en vez del cuerpo— y, lo que es peor, una prueba que
// reconstruye el código a mano puede estar probando otra cosa que la que
// se ejecuta en el navegador.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const salida = mkdtempSync(join(tmpdir(), "agenda-carriles-"));
let modulo;
try {
  execFileSync(
    "npx",
    [
      "tsc",
      "src/lib/agendaCarriles.ts",
      "--outDir",
      salida,
      "--module",
      "es2022",
      "--target",
      "es2022",
      "--moduleResolution",
      "bundler",
      "--strict",
    ],
    { stdio: "inherit" }
  );
  modulo = await import(pathToFileURL(join(salida, "agendaCarriles.js")).href);
} finally {
  // El directorio temporal se limpia igual si la compilación falla.
  process.on("exit", () => rmSync(salida, { recursive: true, force: true }));
}

const { ventanaDeHoras, carrilesPorSolape } = modulo;

let ok = true;
let total = 0;
function assert(cond, msg, detalle) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle === undefined ? "" : detalle);
  if (!cond) ok = false;
}

// ---------------------------------------------------------------------
console.log("\n=== 1. Un día normal se ve como antes ===");
const v1 = ventanaDeHoras([
  { id: "a", hora_inicio: "09:00", duracion_minutos: 30 },
  { id: "b", hora_inicio: "14:30", duracion_minutos: 45 },
]);
assert(v1.desde === 7 && v1.hasta === 20, "la ventana sigue siendo 7–20", v1);

// ---------------------------------------------------------------------
console.log("\n=== 2. LA CITA DE LAS 00:36 entra en la ventana ===");
const v2 = ventanaDeHoras([
  { id: "a", hora_inicio: "00:36", duracion_minutos: 30 },
  { id: "b", hora_inicio: "09:00", duracion_minutos: 30 },
]);
assert(v2.desde === 0, "la grilla arranca a medianoche, así que la cita cae en SU hora", v2);
assert(v2.hasta === 20, "y el final no se mueve sin motivo", v2);
// La prueba de fondo: con la ventana fija el bloque se posicionaba con
// `Math.max(0, …)`, o sea EN LAS 07:00.
const PX_POR_MINUTO = 56 / 60;
const topViejo = Math.max(0, (36 - 7 * 60) * PX_POR_MINUTO);
const topNuevo = (36 - v2.desde * 60) * PX_POR_MINUTO;
assert(
  topViejo === 0 && Math.round(topNuevo) === 34,
  "antes se dibujaba pegada arriba (como las 07:00); ahora a 34 px, que son las 00:36",
  { topViejo, topNuevo: Math.round(topNuevo) }
);

console.log("\n=== 3. Una cita de la noche estira el final ===");
const v3 = ventanaDeHoras([{ id: "a", hora_inicio: "23:13", duracion_minutos: 30 }]);
assert(v3.hasta === 24, "una cita que termina 23:43 necesita que la grilla llegue a las 24", v3);

// ---------------------------------------------------------------------
console.log("\n=== 4. Dos citas que se pisan van en carriles distintos ===");
const c1 = carrilesPorSolape([
  { id: "a", hora_inicio: "09:00", duracion_minutos: 30 },
  { id: "b", hora_inicio: "09:15", duracion_minutos: 30 },
]);
assert(c1.get("a").de === 2 && c1.get("b").de === 2, "las dos saben que el grupo es de 2", [
  c1.get("a"),
  c1.get("b"),
]);
assert(
  c1.get("a").carril !== c1.get("b").carril,
  "Y VAN EN CARRILES DISTINTOS: antes una tapaba a la otra por completo",
  [c1.get("a").carril, c1.get("b").carril]
);

console.log("\n=== 5. Las que NO se pisan ocupan la columna entera ===");
const c2 = carrilesPorSolape([
  { id: "a", hora_inicio: "09:00", duracion_minutos: 30 },
  { id: "b", hora_inicio: "10:00", duracion_minutos: 30 },
]);
assert(
  c2.get("a").de === 1 && c2.get("b").de === 1,
  "el caso normal no se angosta: un carril de uno",
  [c2.get("a"), c2.get("b")]
);

console.log("\n=== 6. Pegadas no es pisadas ===");
const c3 = carrilesPorSolape([
  { id: "a", hora_inicio: "09:00", duracion_minutos: 30 },
  { id: "b", hora_inicio: "09:30", duracion_minutos: 30 },
]);
assert(
  c3.get("a").de === 1 && c3.get("b").de === 1,
  "una cita que empieza cuando la otra termina NO se considera pisada",
  [c3.get("a"), c3.get("b")]
);

console.log("\n=== 7. Tres pisadas dan tres carriles, y la siguiente vuelve a uno ===");
const c4 = carrilesPorSolape([
  { id: "a", hora_inicio: "09:00", duracion_minutos: 60 },
  { id: "b", hora_inicio: "09:10", duracion_minutos: 20 },
  { id: "c", hora_inicio: "09:20", duracion_minutos: 20 },
  { id: "d", hora_inicio: "11:00", duracion_minutos: 30 },
]);
assert(
  c4.get("a").de === 3 && c4.get("b").de === 3 && c4.get("c").de === 3,
  "las tres del bloque de las 9 comparten tres carriles",
  [c4.get("a"), c4.get("b"), c4.get("c")]
);
assert(
  c4.get("d").de === 1,
  "y la de las 11, que no se pisa con nadie, vuelve a ocupar todo",
  c4.get("d")
);

const c5 = carrilesPorSolape([
  { id: "a", hora_inicio: "09:00", duracion_minutos: 60 },
  { id: "b", hora_inicio: "09:10", duracion_minutos: 20 },
  { id: "c", hora_inicio: "09:35", duracion_minutos: 20 },
]);
assert(
  c5.get("b").carril === c5.get("c").carril && c5.get("a").de === 2,
  "el carril se reutiliza cuando el de antes ya terminó: dos carriles y no tres",
  [c5.get("a"), c5.get("b"), c5.get("c")]
);

console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones`);
process.exit(ok ? 0 : 1);
