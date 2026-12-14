// ---------------------------------------------------------------------
// NINGUNA FECHA PUEDE TUMBAR UNA PANTALLA — defecto del 14/12 en Safari
// ---------------------------------------------------------------------
//
// Reporte de producción, Medicavet, Safari en Mac: al cargar resultados
// sobre un estudio de laboratorio importado, la pestaña quedaba en «Esta
// parte no se pudo mostrar» con
//
//     date value is not finite in DateTimeFormat format()
//
// Dos defectos encadenados:
//
//  1. El valor guardado era «2026-12-14 18:51:50.615836+00» —espacio en
//     vez de «T» y desfase SIN minutos—. Ninguna de las dos cosas es ISO
//     válido: Safari lo rechaza. Chrome lo acepta, y por eso nadie lo
//     había visto.
//  2. `Intl.DateTimeFormat.format()` LANZA con un Date inválido. No
//     devuelve «Invalid Date»: tira un RangeError. Y como corre dentro
//     del render, React desmonta el subárbol entero.
//
// Esto EJECUTA el módulo real --transpilado con esbuild-- en vez de leer
// el código: lo que hay que comprobar es que una fecha mala no reviente,
// y eso solo se sabe llamándola.
//
//   docker compose exec -T frontend node \
//     scripts/verificar_fechas_no_tumban_la_pantalla.mjs
// ---------------------------------------------------------------------

import { build } from "esbuild";

let fallas = 0;
function ok(condicion, que, detalle) {
  console.log(`  ${condicion ? "✓" : "✗"} ${que}${detalle === undefined ? "" : ` — ${detalle}`}`);
  if (!condicion) fallas += 1;
}

const paquete = await build({
  entryPoints: ["src/lib/formatFecha.ts"],
  bundle: true,
  format: "esm",
  write: false,
  platform: "neutral",
});
const { aFechaValida, formatearFecha, formatearFechaCorta, formatearFechaRelativa } =
  await import(
    `data:text/javascript;base64,${Buffer.from(paquete.outputFiles[0].text).toString("base64")}`
  );

const ZONA = "America/Costa_Rica";

console.log("\nNinguna fecha puede tumbar una pantalla\n");

// --- 1. EL VALOR EXACTO DE PRODUCCIÓN ---------------------------------
//
// Este es el que estaba en `exp_estudios_lab.fecha_resultado` del estudio
// de Koral, tal como la API lo devolvía. No un ejemplo parecido: el que
// rompió.
console.log("  El valor que rompió en producción:");
{
  const real = "2026-12-14 18:51:50.615836+00";
  const d = aFechaValida(real);
  ok(d !== null, "    «2026-12-14 18:51:50.615836+00» se lee", d?.toISOString());
  ok(
    formatearFechaCorta(real, ZONA) === "14 dic 2026",
    "    y se formatea en la zona de la clínica",
    formatearFechaCorta(real, ZONA)
  );
}

// --- 2. LOS FORMATOS QUE LLEGAN DE VERDAD -----------------------------
console.log("");
console.log("  Los formatos que la API devuelve:");
for (const [valor, esperado] of [
  ["2024-01-24 18:00:00+00", "24 ene 2024"],
  ["2026-12-14T18:51:50.615Z", "14 dic 2026"],
  ["2022-02-08", "08 feb 2022"],
  ["2026-12-14 10:30", "14 dic 2026"],
]) {
  ok(
    formatearFechaCorta(valor, ZONA) === esperado,
    `    ${valor}`,
    formatearFechaCorta(valor, ZONA)
  );
}

// LA FECHA DE CALENDARIO NO SE CORRE UN DÍA. Es el defecto viejo que el
// módulo ya resolvía, y la normalización nueva podría haberlo reintroducido:
// el patrón del desfase corto se comía el «-08» de «2022-02-08».
ok(
  formatearFechaCorta("2022-02-08", ZONA) === "08 feb 2022",
  "    y una fecha sin hora sigue sin correrse un día",
  "el patrón del desfase no debe morder el día"
);

// --- 3. LO ILEGIBLE NO REVIENTA ---------------------------------------
console.log("");
console.log("  Lo que no se puede leer:");
for (const malo of [
  "no es una fecha",
  "",
  "0000-00-00",
  "2026-13-45 99:99:99",
  null,
  undefined,
]) {
  let resultado;
  let lanzo = false;
  try {
    resultado = formatearFechaCorta(malo, ZONA);
  } catch {
    lanzo = true;
  }
  ok(
    !lanzo && resultado === "sin fecha",
    `    ${JSON.stringify(malo)} → «sin fecha», sin lanzar`,
    lanzo ? "LANZÓ" : resultado
  );
}

// --- 4. LAS TRES FUNCIONES PÚBLICAS, no solo una ----------------------
//
// `formatearFechaRelativa` llama a `format()` DOS veces por su cuenta --el
// día y la hora-- y las dos lanzaban. Un arreglo solo en `formatearFecha`
// habría dejado esa mitad rota.
console.log("");
console.log("  Las tres funciones, no solo la primera:");
for (const [nombre, fn] of [
  ["formatearFecha", (v) => formatearFecha(v, ZONA, { day: "2-digit" })],
  ["formatearFechaCorta", (v) => formatearFechaCorta(v, ZONA)],
  ["formatearFechaRelativa", (v) => formatearFechaRelativa(v, ZONA)],
]) {
  let lanzo = false;
  let r;
  try {
    r = fn("fecha rota");
  } catch {
    lanzo = true;
  }
  ok(!lanzo && r === "sin fecha", `    ${nombre} devuelve «sin fecha»`, lanzo ? "LANZÓ" : r);
}

console.log("");
if (fallas > 0) {
  console.log(`HAY ${fallas} FALLA(S).`);
  process.exit(1);
}
console.log("TODO OK.");
