// ---------------------------------------------------------------------
// NADA QUE SAFARI VIEJO NO PUEDA LEER — incidente del 11 de diciembre
// ---------------------------------------------------------------------
//
//   npm run build && node scripts/verificar_regex_safari.mjs
//
// Un usuario de Medicavet en un Mac vio en Inicio «Esta parte no se
// pudo mostrar — Invalid regular expression: invalid group specifier
// name» y no pudo trabajar. La causa estaba en una DEPENDENCIA
// (`mdast-util-gfm-autolink-literal`, que llega con `remark-gfm`) y
// construía:
//
//     new RegExp("(?<=^|\\s|\\p{P}|\\p{S})…", "gu")
//
// Lookbehind. Safari lo soporta desde la 16.4; antes, lanza.
//
// POR QUÉ ESTO MIRA EL PAQUETE CONSTRUIDO Y NO EL CÓDIGO FUENTE.
// Porque el defecto no estaba en nuestro código: mirar sólo `src/`
// habría dado verde el día del incidente. Lo que llega al navegador es
// el bundle, así que es el bundle lo que hay que leer. Mira los dos,
// pero el que importa es `dist/`.
//
// POR QUÉ NO BASTA CON `build.target`. El objetivo de compilación baja
// la SINTAXIS; no toca las expresiones regulares ni las funciones de
// biblioteca. Una expresión con lookbehind pasa el build sin una queja.
// Por eso esto existe aparte.
// ---------------------------------------------------------------------
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const RAIZ = process.cwd();
let fallas = 0;

/** Lo que Safari < 16.4 no sabe leer en una expresión regular. */
const PROHIBIDO_EN_REGEX = [
  { patron: /\(\?<=/g, que: "lookbehind positivo (?<=…)", desde: "Safari 16.4" },
  { patron: /\(\?<!/g, que: "lookbehind negativo (?<!…)", desde: "Safari 16.4" },
  { patron: /\(\?<[A-Za-z_$]/g, que: "grupo con nombre (?<nombre>…)", desde: "Safari 16.4" },
];

/**
 * Funciones que Safari 14 no tiene y que NINGÚN objetivo de compilación
 * agrega: no son sintaxis, son biblioteca. Se miden sólo sobre nuestro
 * código, porque en un bundle minificado `.at(` es casi siempre el
 * acceso a una propiedad de otra cosa y el ruido taparía lo real.
 */
const PROHIBIDO_EN_FUENTE = [
  { patron: /\bstructuredClone\s*\(/g, que: "structuredClone()", desde: "Safari 15.4" },
  { patron: /\.findLast(Index)?\s*\(/g, que: ".findLast()", desde: "Safari 15.4" },
  { patron: /\bObject\.hasOwn\s*\(/g, que: "Object.hasOwn()", desde: "Safari 15.4" },
  { patron: /\.toSorted\s*\(|\.toReversed\s*\(|\.toSpliced\s*\(/g, que: "arreglos inmutables", desde: "Safari 16" },
  { patron: /\bArray\.fromAsync\s*\(/g, que: "Array.fromAsync()", desde: "Safari 16.4" },
  { patron: /\bObject\.groupBy\s*\(|\bMap\.groupBy\s*\(/g, que: "groupBy()", desde: "Safari 17.4" },
  { patron: /\bAbortSignal\.timeout\s*\(/g, que: "AbortSignal.timeout()", desde: "Safari 15.4" },
];

function archivos(dir, extension, acumulado = []) {
  if (!existsSync(dir)) return acumulado;
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) archivos(ruta, extension, acumulado);
    else if (nombre.endsWith(extension)) acumulado.push(ruta);
  }
  return acumulado;
}

/** El trozo donde apareció, para no tener que buscarlo a mano. */
function alrededor(texto, indice) {
  return texto
    .slice(Math.max(0, indice - 70), indice + 70)
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * El código sin sus comentarios.
 *
 * SIN ESTO EL VERIFICADOR SE ACUSA A SÍ MISMO: `markdownGfm.ts`
 * explica el defecto citando la expresión que lo causa, y citarla no
 * es ejecutarla. Es la tercera vez que pasa en este repositorio —ya
 * pasó con el de color por grupo y con el de rutas— así que queda
 * dicho: un verificador que lee código fuente tiene que quitar los
 * comentarios primero, o prohíbe hablar del defecto que persigue.
 *
 * Se quitan los bloques y las líneas que empiezan con `//` o con `*`.
 * No es un analizador de JavaScript y no hace falta que lo sea: lo
 * peor que puede pasar es dejar de mirar un trozo de una cadena que
 * contenga `//`, y una expresión regular prohibida dentro de una
 * cadena igual aparecería en el paquete construido, que se revisa
 * aparte.
 */
function sinComentarios(texto) {
  return texto
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .split(String.fromCharCode(10))
    .filter((l) => {
      const t = l.trim();
      return !t.startsWith("//") && !t.startsWith("*");
    })
    .join(String.fromCharCode(10));
}

function revisar(rutas, reglas, etiqueta, quitarComentarios = false) {
  let encontrados = 0;
  for (const ruta of rutas) {
    const crudo = readFileSync(ruta, "utf8");
    const texto = quitarComentarios ? sinComentarios(crudo) : crudo;
    for (const regla of reglas) {
      regla.patron.lastIndex = 0;
      let m;
      while ((m = regla.patron.exec(texto)) !== null) {
        encontrados += 1;
        fallas += 1;
        console.log(`  MAL  ${ruta}`);
        console.log(`       ${regla.que} — no existe antes de ${regla.desde}`);
        console.log(`       …${alrededor(texto, m.index)}…`);
        if (encontrados >= 10) {
          console.log("       (se cortan los demás: con uno ya está roto)");
          return;
        }
      }
    }
  }
  if (encontrados === 0) console.log(`  OK   ${etiqueta}`);
}

console.log("Expresiones regulares y funciones que Safari viejo no soporta\n");

const fuentes = archivos(join(RAIZ, "src"), ".ts").concat(archivos(join(RAIZ, "src"), ".tsx"));
console.log(`Nuestro código (${fuentes.length} archivos):`);
revisar(fuentes, PROHIBIDO_EN_REGEX, "ninguna expresión regular con lookbehind ni grupos con nombre", true);
revisar(fuentes, PROHIBIDO_EN_FUENTE, "ninguna función de biblioteca demasiado nueva", true);

const dist = join(RAIZ, "dist", "assets");
if (!existsSync(dist)) {
  console.log(
    "\nMAL  no hay `dist/`: este verificador mide el paquete CONSTRUIDO, que es lo que llega\n" +
      "     al navegador. Corré `npm run build` antes."
  );
  process.exit(1);
}
const paquetes = archivos(dist, ".js");
console.log(`\nEl paquete que se despacha (${paquetes.length} archivos):`);
revisar(paquetes, PROHIBIDO_EN_REGEX, "ninguna expresión regular con lookbehind ni grupos con nombre");

if (fallas > 0) {
  console.log(`\nFALLA: ${fallas} hallazgo(s). Esto rompe la pantalla en Safari anterior a la 16.4.`);
  process.exit(1);
}
console.log("\nTODO OK — nada que Safari 14 no pueda leer.");
