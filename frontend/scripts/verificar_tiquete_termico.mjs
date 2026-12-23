// EL TIQUETE TIENE QUE SALIR ENTERO Y NEGRO DE LA TÉRMICA
//
//   node scripts/verificar_tiquete_termico.mjs
//
// Entra en `npm run build`.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// Medicavet imprimió el tiquete en su térmica de 80 mm el 2026-12-23 y
// salió **cortado por la izquierda** —se perdían las primeras letras de
// «Caja», «Cajero», «Fecha»—, con las líneas separadoras **partidas en
// dos renglones** y el texto **tenue**.
//
// Las tres causas eran de medida y de peso, no de contenido:
//
//   * el tiquete se dibujaba a 80 mm y el cabezal solo alcanza 72;
//   * los separadores eran 42 guiones ESCRITOS, y cuando no caben el
//     navegador los parte;
//   * la letra iba de 9 a 11 px con Courier New, que es de trazo fino.
//
// Nada de eso se ve en la pantalla: en un monitor el tiquete se veía
// perfecto. Por eso hace falta un verificador y no una mirada — el
// defecto solo aparece en el papel, y para cuando aparece ya está
// impreso.
//
// LO QUE SE FIJA ES LA PROPIEDAD, NO EL VALOR: no se comprueba «dice
// 72mm» por decirlo, sino que el ancho del contenido sea MENOR que el
// del papel, que no haya separadores escritos, y que ningún tamaño de
// letra baje del mínimo legible.
import { readFileSync } from "node:fs";

const ARCHIVO = "src/pages/ventas/TiqueteTermico.tsx";
const fuente = readFileSync(ARCHIVO, "utf8");

/** El tamaño de letra más chico que una térmica de 203 ppp resuelve. */
const MINIMO_PX = 12;

/**
 * El cuerpo de una regla CSS, leído a mano y no con una expresión
 * regular.
 *
 * NO SE PUEDE USAR `[^}]*`: dentro del bloque de `#tiquete` hay una
 * interpolación `${ANCHO_UTIL_MM}` cuya llave de cierre corta la
 * búsqueda a la mitad, y las propiedades que vienen después --el peso y
 * el corte de palabra-- quedaban fuera. El verificador decía FALLO con
 * el código correcto delante, que es la peor clase de falso negativo:
 * el que hace desconfiar del verificador en vez del código.
 */
function bloque(selector) {
  const i = fuente.indexOf(selector + " {");
  if (i < 0) return "";
  const fin = fuente.indexOf("\n}", i);
  return fin < 0 ? fuente.slice(i) : fuente.slice(i, fin);
}

let ok = true;
let total = 0;
function assert(cond, msg, detalle) {
  total += 1;
  console.log(`  ${cond ? "OK  " : "FALLO"} ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

console.log("El tiquete térmico: que salga entero, legible y negro\n");

// --- 1. El ancho -----------------------------------------------------
const anchoUtil = fuente.match(/ANCHO_UTIL_MM\s*=\s*(\d+)/);
assert(anchoUtil !== null, "declara el ancho útil del papel en una constante");
if (anchoUtil) {
  const util = Number(anchoUtil[1]);
  assert(
    util < 80,
    `el contenido se dibuja más angosto que el papel (${util} mm de 80)`,
    `${util}mm`
  );
  assert(
    util >= 64,
    "y no tan angosto como para desperdiciar media línea",
    `${util}mm`
  );
  assert(
    fuente.includes(`width: \${ANCHO_UTIL_MM}mm`),
    "el ancho del tiquete sale de esa constante, no de un número suelto"
  );
}
assert(
  /@page\s*\{\s*size:\s*80mm\s+auto;\s*margin:\s*0;?\s*\}/.test(fuente),
  "la página declara 80mm auto sin márgenes: es lo que la térmica espera"
);
assert(
  /@media print[\s\S]*#tiquete\s*\{[\s\S]*margin:\s*0\s+4mm/.test(fuente),
  "y al imprimir el contenido va centrado, con el borde ciego del cabezal a cada lado"
);

// --- 2. Los separadores ----------------------------------------------
assert(
  !/["'`]-["'`]\s*\.repeat\(/.test(fuente) && !/-{8,}/.test(fuente.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "")),
  "NINGÚN separador escrito con guiones: se parten en dos renglones cuando no caben"
);
assert(
  /\.tk-sep\s*\{[^}]*border-top:/.test(fuente),
  "el separador es un borde de CSS, que mide el ancho que hay y no se puede partir"
);

// --- 3. El peso y el color -------------------------------------------
const tamanos = [...fuente.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));
assert(tamanos.length > 0, "declara tamaños de letra en píxeles");
assert(
  tamanos.every((t) => t >= MINIMO_PX),
  `ningún tamaño baja de ${MINIMO_PX}px, que es lo que la térmica resuelve`,
  tamanos.join(", ")
);
const arbitrariosTailwind = [...fuente.matchAll(/text-\[(\d+)px\]/g)].map((m) => Number(m[1]));
assert(
  arbitrariosTailwind.every((t) => t >= MINIMO_PX),
  "tampoco en las clases de Tailwind del tiquete",
  arbitrariosTailwind.join(", ") || "(ninguna)"
);
assert(
  /font-weight:\s*[6-9]00/.test(bloque("#tiquete")),
  "el peso base es 600 o más: un trazo fino sale gris aunque el color sea negro"
);
assert(
  /\.tk-monto\s*\{[^}]*font-weight:\s*700/.test(fuente),
  "las cifras van en negrita"
);
assert(
  /color:\s*#000\s*!important/.test(fuente),
  "todo el texto es negro puro, sin grises"
);
assert(
  /print-color-adjust:\s*exact/.test(fuente) &&
    /-webkit-print-color-adjust:\s*exact/.test(fuente),
  "y se le prohíbe al navegador aclararlo al imprimir"
);

// --- 4. Las palabras no se parten a la mitad -------------------------
assert(
  /overflow-wrap:\s*break-word/.test(bloque("#tiquete")) &&
    /word-break:\s*normal/.test(bloque("#tiquete")),
  "los nombres largos se parten por palabras completas, no a la mitad"
);
assert(
  /\.tk-clave\s*\{[^}]*word-break:\s*break-all/.test(fuente),
  "salvo la clave del comprobante: son 50 dígitos sin espacios donde cortar"
);

// --- 5. Ninguna etiqueta sin dato ------------------------------------
assert(
  /\{c\.emisor_identificacion\s*&&\s*<p>Céd\./.test(fuente),
  "sin cédula no se imprime la etiqueta «Céd.»: una etiqueta vacía no informa"
);

// --- 6. Lo que se ve es lo que se imprime ----------------------------
assert(
  !/#tiquete"\s*\n?\s*className="[^"]*font-mono/.test(fuente) &&
    !/id="tiquete"[\s\S]{0,200}text-\[11px\]/.test(fuente),
  "la vista previa no se dibuja con otras reglas que el papel"
);

console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} comprobaciones`);
process.exit(ok ? 0 : 1);
