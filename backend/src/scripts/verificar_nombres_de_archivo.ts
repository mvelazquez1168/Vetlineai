import { nombreEnUtf8 } from "../almacenamiento/nombreSubido";
import { readdirSync, readFileSync } from "fs";
import { join } from "path";

// ---------------------------------------------------------------------
// EL NOMBRE DEL ARCHIVO SUBIDO SE LEE EN UTF-8
//   npx ts-node src/scripts/verificar_nombres_de_archivo.ts
// ---------------------------------------------------------------------

let ok = 0;
let mal = 0;
function afirmar(que: string, condicion: boolean, detalle = ""): void {
  if (condicion) { ok++; console.log(`   OK   ${que}`); }
  else { mal++; console.log(`   MAL  ${que}${detalle ? " — " + detalle : ""}`); }
}

console.log("1. Lo que el navegador manda, leído como latin-1, se deshace");
const casos: Array<[string, string]> = [
  ["MÃ©ndez_Duke_0109261772 (1).pdf", "Méndez_Duke_0109261772 (1).pdf"],
  ["Reporte de Duke MÃ©ndez. Odontovet.01.09.2026.pdf", "Reporte de Duke Méndez. Odontovet.01.09.2026.pdf"],
  ["MuÃ±oz.jpg", "Muñoz.jpg"],
  // La \u00ab\u00ed\u00bb rota son DOS bytes: \u00c3 y el guion suave U+00AD.
  ["An\u00c3\u00a1lisis_cl\u00c3\u00adnico.pdf", "An\u00e1lisis_cl\u00ednico.pdf"],
];
for (const [roto, sano] of casos) {
  afirmar(`«${roto}» → «${sano}»`, nombreEnUtf8(roto) === sano, `dio «${nombreEnUtf8(roto)}»`);
}

console.log("\n2. Un nombre sano NO se toca");
for (const sano of ["Méndez.pdf", "hemograma.pdf", "Ultrasonido Mikka.jpg", "año 2026.xlsx", ""]) {
  afirmar(`«${sano}» queda igual`, nombreEnUtf8(sano) === sano, `dio «${nombreEnUtf8(sano)}»`);
}

console.log("\n2b. Un byte suelto que no es UTF-8 valido se deja como esta");
// Una \u00c3 sola --sin su segundo byte-- no es mojibake de nada.
// Deshacerla daria el caracter de reemplazo y perderia el nombre: no se toca.
afirmar(
  "un \u00c3 suelto queda igual",
  nombreEnUtf8("\u00c3 suelto.pdf") === "\u00c3 suelto.pdf"
);

console.log("\n3. Aplicarlo dos veces da lo mismo que una (es reparable sin miedo)");
for (const [roto] of casos) {
  const una = nombreEnUtf8(roto);
  afirmar(`«${roto}» es estable`, nombreEnUtf8(una) === una);
}

console.log("\n4. Ninguna ruta arma su propio multer: todas usan la fábrica");
const dir = join(__dirname, "..", "routes");
const culpables: string[] = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts"))) {
  const texto = readFileSync(join(dir, f), "utf8");
  if (/\bmulter\(\{/.test(texto)) culpables.push(f);
}
afirmar(
  "cero `multer({...})` en los routers",
  culpables.length === 0,
  culpables.join(", ") + " — usar subidaEnMemoria() de almacenamiento/nombreSubido"
);

console.log(`\n${ok} de ${ok + mal}`);
process.exit(mal === 0 ? 0 : 1);
