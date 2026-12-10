import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

// ---------------------------------------------------------------------
// NINGÚN ENLACE A UNA RUTA QUE NO EXISTE
//   node scripts/verificar_enlaces_a_fichas.mjs
//
// Corre dentro de `npm run build`, con los demás verificadores.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE: CUATRO VECES EL MISMO DEFECTO
// ---------------------------------------------------------------------
//
// Miguel los fue encontrando uno por uno, y los cuatro se ven igual —un
// botón que lleva a otra parte— y fallan por razones distintas:
//
//   1. el dueño en la ficha del paciente;
//   2. el «Ver →» de las listas de Reportes, que llevaba a
//      `/pacientes?atencion=<id>`: la LISTA de pacientes, no la ficha;
//   3. Ctrl+K al elegir un cliente, que llevaba a
//      `/admin/propietarios?q=<nombre>`, o sea a buscarlo de nuevo;
//   4. «Abrir la ficha» de Calidad de datos, que apuntaba a
//      **`/propietarios/<id>`: una ruta que no existe**. React Router no
//      la encuentra, cae en el comodín y manda al Inicio.
//
// El cuarto es el que este verificador puede atrapar solo, y es el peor
// de los cuatro: **un enlace a una ruta inexistente no falla**. No hay
// error en la consola, no hay 404, no hay nada. Solo navega a otra
// parte, y quien lo usa cree que el sistema no tiene esa pantalla.
//
// ---------------------------------------------------------------------
// QUÉ COMPARA, Y POR QUÉ ASÍ
// ---------------------------------------------------------------------
//
// Lee las rutas declaradas en `App.tsx` —incluidas las anidadas, que es
// la parte que importa: `kardex` vive dentro de `/inventario`— y después
// recorre cada `<Link to=…>` y cada `navigate(…)` del código. Si el
// destino no encaja con ninguna ruta declarada, falla.
//
// LO QUE NO MIRA, Y HAY QUE DECIRLO:
//
//   · los destinos que se arman en el BACKEND (`metricas/listas.ts`
//     devuelve rutas como texto). Esos se revisan a mano y tienen su
//     propia aserción en el verificador de listas;
//   · si la pantalla de destino LEE el parámetro. `?cita=<id>` era una
//     ruta válida que nadie leía, y eso no se puede ver desde acá: hace
//     falta abrir la pantalla. Es la diferencia entre «el enlace existe»
//     y «el enlace sirve», y este verificador cubre la primera.
// ---------------------------------------------------------------------

const SRC = new URL("../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

/**
 * Las rutas declaradas, con sus padres resueltos.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ NO ALCANZA UNA EXPRESIÓN REGULAR POR LÍNEA
 * ---------------------------------------------------------------------
 *
 * La primera versión buscaba `<Route path="…"` línea por línea y dio
 * **87 falsos positivos**: acusó a `/admin/iniciativas`, que existe. La
 * causa es que el padre se declara en varias líneas —
 *
 *     <Route
 *       path="/admin"
 *       element={<ProtectedRoute …><AppShell /></ProtectedRoute>}
 *     >
 *
 * — así que la hija `iniciativas` nunca recibía su prefijo. Y no se
 * puede cerrar la etiqueta buscando el primer `/>`, porque
 * `element={<AppShell />}` trae uno adentro.
 *
 * Así que se recorre el texto: de cada `<Route` se busca su `>` real
 * contando las llaves de los atributos, y se mantiene una pila de
 * padres. Un `<Route element={…}>` sin `path` no agrega segmento, que
 * es exactamente lo que hace React Router.
 */
function rutasDeclaradas() {
  const f = readFileSync(join(SRC, "App.tsx"), "utf8");
  const rutas = new Set();
  const pila = [];
  let i = 0;
  while (i < f.length) {
    const abre = f.indexOf("<Route", i);
    const cierra = f.indexOf("</Route>", i);
    if (abre === -1 && cierra === -1) break;
    if (cierra !== -1 && (abre === -1 || cierra < abre)) {
      if (pila.length) pila.pop();
      i = cierra + 8;
      continue;
    }
    // El `>` de ESTA etiqueta: se salta lo que esté entre llaves, que es
    // donde viven los `element={<X />}`.
    let j = abre + 6;
    let llaves = 0;
    while (j < f.length) {
      const c = f[j];
      if (c === "{") llaves++;
      else if (c === "}") llaves--;
      else if (c === ">" && llaves === 0) break;
      j++;
    }
    const etiqueta = f.slice(abre, j + 1);
    const soloSeCierra = /\/\s*>$/.test(etiqueta);
    const m = /path="([^"]+)"/.exec(etiqueta);
    const padre = pila.length ? pila[pila.length - 1] : "";
    if (m) {
      const p = m[1];
      const completa = p.startsWith("/") ? p : `${padre.replace(/\/$/, "")}/${p}`;
      rutas.add(completa);
      if (!soloSeCierra) pila.push(completa);
    } else if (!soloSeCierra) {
      // Agrupación sin `path`: hereda el prefijo del padre.
      pila.push(padre);
    }
    i = j + 1;
  }
  return rutas;
}

/** ¿El destino encaja con alguna ruta declarada? */
function encaja(destino, rutas) {
  // Se le quita la cola y el ancla: `?id=…` y `#algo` no son la ruta.
  const limpio = destino.split("?")[0].split("#")[0].replace(/\/$/, "") || "/";
  // LA RAÍZ, APARTE. `"/"` partido por `/` da dos tramos vacíos y la
  // ruta declarada `"/"` da uno: se comparaban como distintas y el
  // verificador acusaba al enlace de «Volver al inicio» de Legal.
  if (limpio === "/") return rutas.has("/");
  // Los tramos interpolados `${x}` son un parámetro: valen por `:algo`.
  const partes = limpio.split("/").map((t) => (/\$\{/.test(t) ? ":param" : t));
  for (const ruta of rutas) {
    const esperadas = ruta.replace(/\/$/, "").split("/");
    if (esperadas.length !== partes.length) continue;
    const coincide = esperadas.every(
      (e, i) => e === partes[i] || e.startsWith(":") || partes[i] === ":param"
    );
    if (coincide) return true;
  }
  return false;
}

function archivos(dir) {
  const salida = [];
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) salida.push(...archivos(ruta));
    else if (/\.tsx?$/.test(nombre)) salida.push(ruta);
  }
  return salida;
}

const rutas = rutasDeclaradas();
if (rutas.size < 30) {
  console.error(
    `✗ enlaces-a-fichas — solo encontré ${rutas.size} rutas en App.tsx y hay muchas más.\n` +
      "  El lector de rutas se rompió: si sigue así, este verificador aprobaría cualquier cosa."
  );
  process.exit(1);
}

const problemas = [];
let revisados = 0;

// Lo que NO es una ruta de la aplicación y aparece en un `to=`.
const AFUERA = /^(https?:|mailto:|tel:|#|\.|\$\{)/;

for (const ruta of archivos(SRC)) {
  if (ruta.endsWith("App.tsx")) continue;
  const lineas = readFileSync(ruta, "utf8").split("\n");
  const corto = ruta.slice(SRC.length + 1).replace(/\\/g, "/");
  // LA APP DEL CLIENTE TIENE SU PROPIO ROUTER. Sus rutas no están en
  // `App.tsx`, así que compararlas contra él daría falsos positivos.
  if (corto.startsWith("cliente/")) continue;

  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i];
    if (linea.trim().startsWith("//") || linea.trim().startsWith("*")) continue;
    const hallazgos = [
      ...linea.matchAll(/\bto=["'`]([^"'`]+)["'`]/g),
      ...linea.matchAll(/\bto=\{`([^`]+)`\}/g),
      ...linea.matchAll(/navigate\(\s*["'`]([^"'`]+)["'`]/g),
      ...linea.matchAll(/navigate\(\s*`([^`]+)`/g),
    ];
    for (const h of hallazgos) {
      const destino = h[1];
      if (!destino.startsWith("/") || AFUERA.test(destino)) continue;
      revisados++;
      if (!encaja(destino, rutas)) {
        problemas.push(
          `${corto}:${i + 1} · «${destino}» no encaja con ninguna ruta declarada.\n` +
            "    Un enlace a una ruta inexistente NO falla: cae en el comodín y manda al Inicio."
        );
      }
    }
  }
}

if (problemas.length > 0) {
  console.error(`✗ enlaces-a-fichas — ${problemas.length} enlace(s) a ninguna parte:\n`);
  for (const p of problemas) console.error(`  · ${p}\n`);
  process.exit(1);
}
console.log(`✓ enlaces-a-fichas (${revisados} enlaces contra ${rutas.size} rutas)`);
