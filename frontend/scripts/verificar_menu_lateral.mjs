// ---------------------------------------------------------------------
// EL MENÚ LATERAL NUEVO — pedido del 10 de diciembre
// ---------------------------------------------------------------------
//
//   docker compose exec -T frontend node scripts/verificar_menu_lateral.mjs
//
// Qué defiende:
//
//  1. **Ninguna opción se perdió.** Reagrupar es mover de lugar, no
//     borrar. Una opción que desaparece del menú es una pantalla a la
//     que no se llega, y por la §12 eso es igual que borrarla.
//  2. **Ningún grupo declarado se quedó vacío de nombre.** Cada ruta de
//     la tabla cae en uno de los grupos del orden; un grupo escrito mal
//     crearía un octavo grupo fantasma al final.
//  3. **El menú no se estira.** `h-screen` y `md:sticky`, con el `nav`
//     desplazándose adentro. Sin eso, en una pantalla larga como
//     Reportes el menú crecía con la página.
//  4. **Cerrar sesión está arriba a la derecha y ya no en el lateral.**
//     Es el punto del pedido, y es el que una refactorización futura
//     puede deshacer sin que nadie lo note hasta que alguien no
//     encuentre cómo salir.
// ---------------------------------------------------------------------

import { readFileSync } from "node:fs";

const SHELL = readFileSync("src/components/AppShell.tsx", "utf8");
/**
 * El archivo SIN comentarios.
 *
 * Las comprobaciones de «esto ya no está en el lateral» tienen que
 * mirar el código, no la explicación de por qué se fue: el comentario
 * que cuenta la mudanza nombra lo que se mudó, y la primera versión de
 * este verificador se acusó a sí misma por eso. Es la segunda vez en la
 * noche.
 */
const SHELL_SIN_COMENTARIOS = SHELL.replace(/\{\/\*[\s\S]*?\*\/\}|\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
const TABLA = readFileSync("src/components/menuLateral.ts", "utf8");
const USUARIO = readFileSync("src/components/MenuDeUsuario.tsx", "utf8");

let fallas = 0;
function ok(c, que, detalle) {
  if (c) console.log(`  ✓ ${que}${detalle === undefined ? "" : ` — ${detalle}`}`);
  else {
    fallas += 1;
    console.log(`  ✗ ${que}${detalle === undefined ? "" : ` — ${detalle}`}`);
  }
}

console.log("1. Ninguna opción se perdió al reagrupar");
// Las rutas que el menú declara, y las que la tabla reubica.
const rutasDelMenu = [...SHELL.matchAll(/\bto: "([^"]+)"/g)].map((m) => m[1]);
const rutasDeLaTabla = [...TABLA.matchAll(/^\s*"?([^":\s]+)"?:\s*"[^"]*",$/gm)]
  .map((m) => m[1])
  .filter((r) => r.startsWith("/") || r.startsWith("#"));
ok(rutasDelMenu.length >= 25, "se leyeron las opciones del menú", rutasDelMenu.length);
ok(rutasDeLaTabla.length >= 25, "y las rutas de la tabla", rutasDeLaTabla.length);
const sinUbicar = rutasDelMenu.filter((r) => !rutasDeLaTabla.includes(r));
ok(
  sinUbicar.length === 0,
  "toda opción del menú tiene su grupo declarado",
  sinUbicar.join(", ") || "ninguna sin ubicar"
);
// Al revés también: una ruta en la tabla que ya no está en el menú es
// una línea muerta que el día de mañana confunde.
const sobrantes = rutasDeLaTabla.filter((r) => !rutasDelMenu.includes(r));
ok(sobrantes.length === 0, "y la tabla no nombra rutas que el menú no tiene", sobrantes.join(", "));

console.log("\n2. Los grupos son los siete declarados");
const orden = [...TABLA.matchAll(/^\s+"([^"]*)",$/gm)].map((m) => m[1]);
ok(orden.length === 8, "el orden tiene el grupo sin título más siete", orden.length);
const grupos = new Set([...TABLA.matchAll(/:\s*"([^"]+)",\s*$/gm)].map((m) => m[1]));
const fuera = [...grupos].filter((g) => !orden.includes(g));
ok(fuera.length === 0, "ningún grupo de la tabla está fuera del orden", fuera.join(", "));
for (const g of ["Clínica", "Ventas", "Clientes", "Análisis", "Vetline Ai", "Configuración", "Datos"]) {
  ok(grupos.has(g), `«${g}» tiene opciones`);
}

console.log("\n3. El menú no se estira");
ok(/h-screen/.test(SHELL), "el lateral mide la pantalla, no el contenido");
ok(/md:sticky md:top-0/.test(SHELL), "y se queda pegado arriba");
ok(
  /flex flex-1 flex-col gap-4 overflow-y-auto/.test(SHELL),
  "lo que no cabe se desplaza adentro del nav"
);
// El encabezado va FUERA del bloque que se desplaza.
const iNav = SHELL.indexOf('aria-label="Menú principal"');
const iLogo = SHELL.indexOf('alt={apariencia.nombreClinica}');
ok(iLogo > 0 && iLogo < iNav, "el logo está antes del bloque que se desplaza");

console.log("\n4. Cerrar sesión, arriba a la derecha");
ok(/Cerrar sesión/.test(USUARIO), "el menú de usuario tiene «Cerrar sesión»");
ok(/onClick=\{logout\}/.test(USUARIO), "y llama a logout");
ok(!/Cerrar sesión/.test(SHELL_SIN_COMENTARIOS), "y ya no está en el menú lateral");
ok(/<MenuDeUsuario \/>/.test(SHELL), "el menú de usuario se dibuja en la barra de arriba");
// Las dos preferencias y los dos enlaces se mudaron enteros.
for (const q of ["Al entrar, ir a", "Avisarme con un sonido", "Mi calendario", "Cambiar contraseña"]) {
  ok(USUARIO.includes(q), `«${q}» se mudó al menú de usuario`);
  ok(!SHELL_SIN_COMENTARIOS.includes(q), `  y ya no está en el lateral`);
}


console.log("\n5. TODA OPCIÓN DEL MENÚ LLEVA A UNA RUTA QUE EXISTE");
//
// LA ASERCIÓN QUE FALTABA — 18/12. «Consultas por completar» se agregó al
// menú apuntando a `/consultas-por-completar`, y su `<Route>` había
// quedado colgando de `/admin`. El menú se dibujaba, el clic llevaba a
// Inicio, y ningún verificador dijo nada: el build pasó, el despliegue
// pasó, y se vio en la pasada visual contra producción.
//
// Una opción de menú que lleva a Inicio es peor que una opción que no
// está: promete una pantalla y devuelve otra.
//
// CÓMO SE MIRA: se arman las rutas declaradas en `App.tsx` juntando cada
// `<Route path="...">` con el prefijo de su padre. No es un intérprete de
// React Router --no sigue `index`, ni comodines, ni redirecciones-- así
// que ante la duda NO acusa: solo marca la opción cuya ruta no aparece
// por ningún lado.
const APP = readFileSync("src/App.tsx", "utf8");
const rutasDeclaradas = new Set();
{
  // Los padres: `<Route path="/admin"` … y todo lo que cuelgue va con su
  // prefijo hasta el `</Route>` que lo cierra.
  const lineas = APP.split(/\r?\n/);
  const pila = [];
  for (const linea of lineas) {
    const abre = /path="(\/[^"]*)"/.exec(linea);
    const rel = /path="([^/"][^"]*)"/.exec(linea);
    if (abre) {
      rutasDeclaradas.add(abre[1]);
      pila.push(abre[1]);
    } else if (rel && pila.length > 0) {
      rutasDeclaradas.add(`${pila[pila.length - 1]}/${rel[1]}`.replace("//", "/"));
    } else if (rel) {
      rutasDeclaradas.add(`/${rel[1]}`);
    }
  }
}
const sinPantalla = [];
for (const m of SHELL.matchAll(/to:\s*"(\/[^"]*)"/g)) {
  const ruta = m[1];
  const existe =
    rutasDeclaradas.has(ruta) ||
    [...rutasDeclaradas].some((r) => r.includes(":") && r.split("/").length === ruta.split("/").length);
  if (!existe) sinPantalla.push(ruta);
}
ok(
  sinPantalla.length === 0,
  `las ${[...SHELL.matchAll(/to:\s*"(\/[^"]*)"/g)].length} opciones del menú llevan a una ruta declarada en App.tsx` +
    (sinPantalla.length ? ` — sin pantalla: ${sinPantalla.join(", ")}` : "")
);

if (fallas > 0) {
  console.log(`\n✗ menu-lateral: ${fallas} fallas`);
  process.exit(1);
}
console.log("\n✓ menu-lateral: TODO OK");
