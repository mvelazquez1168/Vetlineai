// ---------------------------------------------------------------------
// UN COLOR POR GRUPO — pedido del 10 de diciembre
// ---------------------------------------------------------------------
//
//   docker compose exec -T frontend node scripts/verificar_color_por_grupo.mjs
//
// Qué defiende, y por qué cada cosa:
//
//  1. **Los números, medidos de los tokens reales.** No se copian del
//     comentario de `coloresDeGrupo.ts`: se vuelven a leer de
//     `index.css` y se vuelven a calcular. Un comentario con una medida
//     vieja es peor que ninguno, porque nadie la vuelve a mirar.
//  2. **AA de verdad sobre el tinte.** El texto chico de cada tarjeta es
//     `text-muted`, y sobre el tinte tiene que dar 4.5:1. Al 12 % no
//     daba; por eso el tinte es 8 %, y por eso esto se verifica en vez
//     de confiarse.
//  3. **Ningún grupo sin color.** `colorDeGrupo` tiene un color de
//     respaldo para no romper, y un respaldo silencioso es exactamente
//     la forma de que un grupo nuevo salga gris y nadie se entere.
//  4. **Las clases escritas enteras.** Tailwind lee el código como
//     texto: una clase armada con `${}` no se genera y el color
//     simplemente no se ve. No falla, no avisa: no se ve.
//  5. **Un solo mapa.** `PageHeader` tenía el suyo y ahora importa el
//     compartido. Si vuelve a aparecer un `text-modulo-` suelto ahí, son
//     otra vez dos respuestas a la misma pregunta.
// ---------------------------------------------------------------------

import { readFileSync } from "node:fs";

const CSS = readFileSync("src/index.css", "utf8");
const COLORES = readFileSync("src/lib/coloresDeGrupo.ts", "utf8");
/**
 * El archivo SIN sus comentarios.
 *
 * Hace falta porque `coloresDeGrupo.ts` explica, en un comentario, por
 * qué las clases no se arman con interpolación — y para explicarlo
 * tiene que escribir el ejemplo malo. La primera versión de este
 * verificador se acusó a sí misma de eso. Un verificador que confunde
 * un ejemplo con el defecto obliga a desactivarlo, y un verificador
 * desactivado no defiende nada.
 */
const COLORES_SIN_COMENTARIOS = COLORES.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
const CATALOGO = readFileSync("src/pages/reportes/Catalogo.tsx", "utf8");
const ENCABEZADO = readFileSync("src/components/ui/PageHeader.tsx", "utf8");

let fallas = 0;
function ok(condicion, que, detalle) {
  if (condicion) {
    console.log(`  ✓ ${que}${detalle === undefined ? "" : ` — ${detalle}`}`);
  } else {
    fallas += 1;
    console.log(`  ✗ ${que}${detalle === undefined ? "" : ` — ${detalle}`}`);
  }
}

// --- la aritmética de contraste, igual que verificar-paleta-datos.mjs ---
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
/** El color `c` dibujado con alfa sobre el fondo `f`, que es lo que hace el navegador. */
const sobre = (c, f, alfa) => c.map((v, i) => v * alfa + f[i] * (1 - alfa));

/** `--color-modulo-caja: 22 128 97;` → [22,128,97] */
function token(nombre) {
  const m = new RegExp(`--color-${nombre}:\\s*([\\d]+)\\s+([\\d]+)\\s+([\\d]+)`).exec(CSS);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

const SURFACE = token("surface") ?? [255, 255, 255];
const BLANCO = [255, 255, 255];
const MUTED = token("text-muted");
const PRIMARIO = token("text-primary");

// El alfa real que usa el código, leído del código. Si alguien lo sube a
// 0.12, este verificador lo mide con 0.12 y falla: es el punto.
const ALFA_TINTE = Number(/bg-modulo-caja\/\[([\d.]+)\]/.exec(COLORES)?.[1] ?? "0");
const MIN_TEXTO = 4.5; // WCAG 1.4.3, texto normal
const MIN_GRAFICO = 3.0; // WCAG 1.4.11, objetos gráficos

console.log("1. Los tokens existen y el alfa del tinte se pudo leer");
ok(MUTED !== null && PRIMARIO !== null, "los tokens de texto están en index.css");
ok(ALFA_TINTE > 0 && ALFA_TINTE < 1, "el alfa del tinte se leyó del código", ALFA_TINTE);

// Los tokens que el mapa declara, leídos del mapa.
const tokens = [...COLORES.matchAll(/token: "([a-z]+)"/g)].map((m) => m[1]);
ok(tokens.length >= 5, "el mapa declara sus tokens", tokens.join(", "));

console.log("\n2. Contraste de cada color de grupo");
let peorTinte = Infinity;
let peorIcono = Infinity;
let peorFranja = Infinity;
for (const t of tokens) {
  const color = token(`modulo-${t}`);
  if (!color) {
    ok(false, `el token --color-modulo-${t} existe en index.css`);
    continue;
  }
  const tinte = sobre(color, SURFACE, ALFA_TINTE);
  const cTexto = contraste(MUTED, tinte);
  const cIcono = contraste(BLANCO, color);
  const cFranja = contraste(color, SURFACE);
  peorTinte = Math.min(peorTinte, cTexto);
  peorIcono = Math.min(peorIcono, cIcono);
  peorFranja = Math.min(peorFranja, cFranja);
  ok(
    cTexto >= MIN_TEXTO,
    `${t}: la descripción en text-muted sobre el tinte cumple AA`,
    `${cTexto.toFixed(2)}:1`
  );
  ok(
    cIcono >= MIN_GRAFICO,
    `${t}: el ícono blanco sobre el círculo sólido se distingue`,
    `${cIcono.toFixed(2)}:1`
  );
  ok(
    cFranja >= MIN_GRAFICO,
    `${t}: la franja se distingue del fondo de la tarjeta`,
    `${cFranja.toFixed(2)}:1`
  );
}
console.log(
  `     peor caso — texto ${peorTinte.toFixed(2)}:1 · ícono ${peorIcono.toFixed(2)}:1 · franja ${peorFranja.toFixed(2)}:1`
);

console.log("\n3. El título del grupo NO va del color del grupo");
// Es la razón por la que esta regla existe: el naranja de Clínica sobre
// su propio tinte da 4.28:1, y eso es texto, no un ícono.
const naranja = token("modulo-pacientes");
if (naranja) {
  const c = contraste(naranja, sobre(naranja, SURFACE, ALFA_TINTE));
  ok(
    c < MIN_TEXTO,
    "el color sobre su propio tinte NO llega a AA (por eso el título va en text-primary)",
    `${c.toFixed(2)}:1`
  );
}
ok(
  !/CardTitle[\s\S]{0,400}color\.texto/.test(CATALOGO),
  "y el título no usa la clase de color del grupo"
);

console.log("\n4. Ningún grupo del catálogo se queda sin color");
const grupos = [...CATALOGO.matchAll(/grupo: "([^"]+)"/g)].map((m) => m[1]);
ok(grupos.length > 0, "se leyeron los grupos del catálogo", grupos.join(", "));
const normalizar = (s) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
// El mapa, leído del archivo: `clinica: "pacientes",`
const mapa = new Set(
  [...COLORES.matchAll(/^\s*"?([a-z áéíóúñ]+)"?:\s*"(caja|inventario|agenda|facturacion|pacientes|ia|admin)",/gim)].map(
    (m) => normalizar(m[1])
  )
);
for (const g of grupos) {
  ok(mapa.has(normalizar(g)), `«${g}» tiene su color declarado, no el de respaldo`);
}

console.log("\n5. Las clases están escritas enteras (si no, Tailwind no las genera)");
ok(
  !/bg-modulo-\$\{|text-modulo-\$\{|border-l-modulo-\$\{/.test(COLORES_SIN_COMENTARIOS),
  "ninguna clase de módulo se arma con interpolación"
);
for (const t of tokens) {
  ok(
    COLORES.includes(`bg-modulo-${t}`) && COLORES.includes(`border-l-modulo-${t}`),
    `${t}: el fondo y el borde están escritos completos`
  );
}

console.log("\n6. Un solo mapa de módulo a color");
ok(
  !/text-modulo-/.test(ENCABEZADO),
  "PageHeader ya no tiene su propia tabla de colores"
);
ok(
  /colorDeModulo/.test(ENCABEZADO),
  "y usa la compartida"
);

console.log("\n7. Lo que la pantalla ya hacía sigue estando");
// El pedido decía «no cambia ninguna función». Estas cuatro son las que
// hay, y las cuatro se rompen sin ruido si alguien toca el render.
ok(/busqueda/.test(CATALOGO) && /tambien/.test(CATALOGO), "el buscador sigue mirando «tambien»");
ok(/localStorage.setItem\(claveFavoritos/.test(CATALOGO), "los favoritos se siguen guardando");
ok(/puede\(e\.permiso\)/.test(CATALOGO), "el filtro por permiso sigue");
ok(/tieneModulo\(e\.modulo\)/.test(CATALOGO), "el filtro por módulo sigue");
ok(/basicosPermitidos/.test(CATALOGO), "y la lista de básicos del backend sigue");
ok(/EmptyState/.test(CATALOGO), "el estado vacío de la búsqueda sigue");

if (fallas > 0) {
  console.log(`\n✗ color-por-grupo: ${fallas} fallas`);
  process.exit(1);
}
console.log("\n✓ color-por-grupo: TODO OK");

// ---------------------------------------------------------------------
// APÉNDICE: la lista con revisión vuelve a preguntar al cambiar de tipo
// ---------------------------------------------------------------------
//
// No es del color, y está acá porque es el mismo archivo que corre en
// cada construcción y el defecto es de la misma familia: la pantalla
// mostraba «Desparasitaciones por vencer» con la lista de vacunas
// debajo, porque `tipo` faltaba en las dependencias del `useCallback`
// que pide los datos.
//
// Lo encontró el navegador en producción. Un `useCallback` al que le
// falta una dependencia no rompe, no avisa, y deja la pantalla
// diciendo una cosa y mostrando otra.
const REVISION = readFileSync("src/pages/pacientes/VacunasPorVencer.tsx", "utf8");
console.log("\n8. La lista con revisión vuelve a preguntar al cambiar de tipo");
const deps = /\}, \[([^\]]*)\]\);/.exec(REVISION.slice(REVISION.indexOf("const cargar = useCallback")));
ok(
  deps !== null && /\btipo\b/.test(deps[1]),
  "«tipo» está en las dependencias del useCallback que pide los datos",
  deps ? deps[1].replace(/\s+/g, " ").trim() : "no se encontró"
);

if (fallas > 0) {
  console.log(`\n✗ color-por-grupo: ${fallas} fallas`);
  process.exit(1);
}
