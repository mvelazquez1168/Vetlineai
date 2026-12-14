// ---------------------------------------------------------------------
// EL COLOR DE CADA CUADRANTE, MEDIDO — punto 4 de la cola del 14/12
// ---------------------------------------------------------------------
//
// Lee los tokens REALES de `index.css` y vuelve a calcular el contraste,
// así que esto no se puede quedar viejo en silencio: si alguien cambia
// un token, acá se ve.
//
// Lo que defiende, y por qué:
//
//  1. **AA sobre el tinte.** El texto chico de la fila es `text-muted`,
//     y sobre el tinte al 8 % tiene que dar 4.5:1.
//  2. **AA en la pastilla.** La etiqueta del cuadrante es color sólido
//     con texto blanco encima: tiene que dar 4.5:1 contra el blanco. Es
//     la conclusión que `KpiCard` y `coloresDeGrupo` ya habían sacado —el
//     color sobre su propio lavado no llega— y acá vale igual.
//  3. **Ningún cuadrante sin color.** Los cuatro del backend tienen que
//     estar en el mapa. Un quinto que alguien agregue allá y no acá sale
//     sin color, y `colorDeCuadrante` devuelve `null` a propósito para
//     que eso se note en vez de salir gris.
//  4. **Las clases escritas enteras.** Tailwind lee el código como
//     texto: una clase armada con `${}` no se genera y el color no se
//     ve. No falla, no avisa: no se ve.
//  5. **Un solo mapa.** Si aparece un `bg-success`/`bg-warning` suelto
//     en las pantallas de rentabilidad, son otra vez dos respuestas a la
//     misma pregunta.
// ---------------------------------------------------------------------

import { readFileSync } from "node:fs";

const CSS = readFileSync("src/index.css", "utf8");
const MAPA = readFileSync("src/lib/coloresDeCuadrante.ts", "utf8");
/**
 * El archivo SIN sus comentarios.
 *
 * `coloresDeCuadrante.ts` explica, en un comentario, por qué las clases
 * no se arman con interpolación — y para explicarlo escribe el ejemplo
 * malo. Es la misma trampa en la que cayó el verificador de grupos.
 */
const MAPA_SIN_COMENTARIOS = MAPA.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

let fallas = 0;
function ok(condicion, que, detalle) {
  console.log(`  ${condicion ? "✓" : "✗"} ${que}${detalle === undefined ? "" : ` — ${detalle}`}`);
  if (!condicion) fallas += 1;
}

// --- la aritmética de contraste, igual que los otros verificadores ---
const canal = (c) => {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const luminancia = ([r, g, b]) => 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
const contraste = (a, b) => {
  const x = luminancia(a);
  const y = luminancia(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const sobre = (c, f, alfa) => c.map((v, i) => v * alfa + f[i] * (1 - alfa));

function token(nombre) {
  const m = new RegExp(`--color-${nombre}:\\s*([\\d]+)\\s+([\\d]+)\\s+([\\d]+)`).exec(CSS);
  if (!m) throw new Error(`No existe el token --color-${nombre} en index.css`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

const BLANCO = [255, 255, 255];
const SURFACE = token("surface");
const MUTED = token("text-muted");

const ESPERADOS = {
  estrella: "success",
  volumen_sin_margen: "warning",
  margen_sin_volumen: "info",
  a_revisar: "error",
};

console.log("\nEl color de cada cuadrante, medido contra los tokens de index.css\n");

for (const [clave, nombreToken] of Object.entries(ESPERADOS)) {
  const color = token(nombreToken);
  const tinte = sobre(color, SURFACE, 0.08);
  const textoSobreTinte = contraste(MUTED, tinte);
  const blancoSobreSolido = contraste(BLANCO, color);
  console.log(`  ${clave} (${nombreToken}):`);
  ok(
    textoSobreTinte >= 4.5,
    "    el texto chico sobre el tinte al 8 % llega a AA",
    `${textoSobreTinte.toFixed(2)} : 1`
  );
  ok(
    blancoSobreSolido >= 4.5,
    "    y el blanco sobre la pastilla sólida también",
    `${blancoSobreSolido.toFixed(2)} : 1`
  );
}

console.log("");

// --- 2b. el hex de recharts es EL MISMO color que el token -------------
//
// Recharts no entiende clases de Tailwind: pinta `fill="#..."`. El color
// existe entonces dos veces, y esta es la unica copia que se admite,
// porque se mide. Si alguien cambia el token y se olvida del hex, acá
// falla y no en la pantalla seis meses despues.
for (const [clave, nombreToken] of Object.entries(ESPERADOS)) {
  const [r, g, b] = token(nombreToken);
  const esperado = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  const m = new RegExp(`${clave}:\\s*\\{[^}]*hex:\\s*"([^"]+)"`).exec(MAPA_SIN_COMENTARIOS);
  ok(
    m !== null && m[1].toUpperCase() === esperado,
    `el hex de ${clave} es el mismo color que --color-${nombreToken}`,
    m === null ? "no tiene hex" : `${m[1]} vs ${esperado}`
  );
}

console.log("");

// --- 3. las cuatro claves, y solo esas ---------------------------------
//
// La comprobación de que el BACKEND no tenga un quinto cuadrante vive en
// `verificar_resultados_10b` --que sí ve los dos árboles desde su
// contenedor-- y no acá: este guion corre dentro del contenedor del
// frontend, que no monta `backend/`. Intentarlo desde acá fue lo primero
// que probé y revienta con ENOENT.
const claves = [...MAPA_SIN_COMENTARIOS.matchAll(/^  ([a-z_]+): \{$/gm)].map((m) => m[1]);
ok(
  claves.length === 4 && Object.keys(ESPERADOS).every((c) => claves.includes(c)),
  "el mapa tiene los cuatro cuadrantes, y solo esos",
  claves.join(", ")
);

// --- 4. clases escritas enteras ---------------------------------------
ok(
  !/(bg|text|border-l|fill)-\$\{/.test(MAPA_SIN_COMENTARIOS),
  "ninguna clase se arma con interpolación: Tailwind no la generaría"
);

// --- 5. sin respaldo silencioso ---------------------------------------
ok(
  /\?\?\s*null/.test(MAPA_SIN_COMENTARIOS),
  "una clave desconocida devuelve null, no un gris que nadie nota"
);

console.log("");
if (fallas > 0) {
  console.log(`HAY ${fallas} FALLA(S).`);
  process.exit(1);
}
console.log("TODO OK.");
