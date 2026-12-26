// QUIEN PIDE `confirmar` TIENE QUE DIBUJAR `dialogos`
//
//   node scripts/verificar_dialogos_dibujados.mjs
//
// Entra en `npm run build`.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// El 2026-12-26, en Medicavet Pruebas, el botón «Anular» de las cuentas
// en ₡0 **no hacía nada**: ni confirmación, ni error, ni cambio. Click y
// silencio.
//
// `useDialogos` devuelve tres cosas: `confirmar`, `pedirTexto` y
// `dialogos`. Las dos primeras no preguntan nada por sí solas —guardan
// una promesa y la resuelve el modal—, así que una pantalla que toma
// `confirmar` y se olvida de dibujar `dialogos` deja el `await`
// **colgado para siempre**.
//
// Y ese es el punto: no tira error, no escribe en la consola, no rompe
// el dibujado. El botón simplemente no hace nada, y eso solo se ve
// apretándolo. `CajaDelDia.tsx` se desplegó así.
//
// ---------------------------------------------------------------------
// QUÉ SE EXIGE
// ---------------------------------------------------------------------
//
// Si un archivo llama a `useDialogos(` y se queda con `confirmar` o con
// `pedirTexto`, en ese mismo archivo tiene que aparecer `dialogos`
// usado como nodo —`{dialogos}`— o pasado a otro componente.
//
// NO se exige al que solo quiere el tipo o reexporta el hook: el propio
// `useDialogos.tsx` queda afuera por nombre.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const RAIZ = "src";
const DEFINICION = "useDialogos.tsx";

function archivos(dir) {
  const salida = [];
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) salida.push(...archivos(ruta));
    else if (/\.tsx?$/.test(nombre)) salida.push(ruta);
  }
  return salida;
}

/** El archivo sin comentarios: una explicación no dibuja nada. */
function soloCodigo(fuente) {
  return fuente
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
}

let ok = true;
const hallazgos = [];

for (const ruta of archivos(RAIZ)) {
  if (ruta.endsWith(DEFINICION)) continue;
  const codigo = soloCodigo(readFileSync(ruta, "utf8"));
  if (!/\buseDialogos\s*\(/.test(codigo)) continue;

  // ¿Se queda con algo que necesita el modal para contestar?
  const pide = /\b(confirmar|pedirTexto)\b/.test(codigo);
  if (!pide) continue;

  // ¿Lo dibuja? `{dialogos}` en el JSX, o se lo pasa a otro componente
  // (`dialogos={dialogos}`), que también lo deja en pantalla.
  const dibuja =
    /\{\s*dialogos\s*\}/.test(codigo) || /\bdialogos\s*=\s*\{\s*dialogos\s*\}/.test(codigo);
  if (!dibuja) {
    hallazgos.push(ruta);
    ok = false;
  }
}

console.log("Quien pide una confirmación tiene que dibujar el diálogo\n");
if (hallazgos.length === 0) {
  console.log("  OK   toda pantalla que usa `confirmar` o `pedirTexto` dibuja `dialogos`");
} else {
  for (const h of hallazgos) {
    console.log(`  FALLO ${h}`);
    console.log("        usa `confirmar`/`pedirTexto` y nunca dibuja `dialogos`:");
    console.log("        el `await` se queda colgado y el botón no hace NADA, sin error.");
  }
  console.log("");
  console.log("  Qué hacer: `const { confirmar, dialogos } = useDialogos();` y, al final");
  console.log("  del árbol de la pantalla, `{dialogos}`.");
}

console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${hallazgos.length} hallazgo(s)`);
process.exit(ok ? 0 : 1);
