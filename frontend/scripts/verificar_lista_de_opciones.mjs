import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { buildSync } from "esbuild";

// ---------------------------------------------------------------------
// LA FORMA DE LA LISTA DE OPCIONES
//   node scripts/verificar_lista_de_opciones.mjs
//
// Corre dentro de `npm run build`, con los demás verificadores.
//
// ---------------------------------------------------------------------
// QUÉ DEFECTO IMPIDE
// ---------------------------------------------------------------------
//
// El selector con buscador se rediseñó el 9 de diciembre porque, visto
// en Inventario → Kárdex, la lista se dibujaba DENTRO del formulario:
// cuarenta resultados empujaban «Hasta» y el botón de buscar fuera de la
// vista, y el formulario cambiaba de alto con cada letra tecleada.
//
// Lo que esto defiende son las decisiones de ese rediseño, que son
// invisibles mientras funcionan y silenciosas cuando se rompen:
//
//   1. la lista FLOTA —`ListaFlotante`, portal al `body`— y el selector
//      no vuelve a dibujar una lista propia dentro del formulario;
//   2. las MEDIDAS: ocho filas visibles y al menos 420 px de ancho;
//   3. el RESALTADO con tildes, que es la parte que no se puede revisar
//      leyendo;
//   4. el ORDEN: primero lo que empieza con lo escrito.
//
// ---------------------------------------------------------------------
// POR QUÉ CORRE LA BÚSQUEDA EN VEZ DE LEERLA
// ---------------------------------------------------------------------
//
// Buscar cadenas de texto en un archivo verifica que algo está escrito,
// no que hace lo que dice. Y acá lo que importa es justo lo segundo: el
// resaltado tiene que cortar el texto ORIGINAL a partir de una posición
// hallada en el texto SIN TILDES, y `normalize("NFD")` cambia el largo
// —la «í» se parte en dos—. Un mapeo corrido en uno resalta la letra de
// al lado, se ve perfectamente razonable en el código y está mal.
//
// Por eso `buscarOpciones.ts` no tiene JSX: esbuild —que ya está, es de
// Vite— lo transpila a un `.mjs` temporal y esto lo importa y lo llama.
// ---------------------------------------------------------------------

const SRC = new URL("../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

const problemas = [];
let aserciones = 0;

function assert(condicion, que) {
  aserciones++;
  if (!condicion) problemas.push(que);
}

function leer(ruta) {
  return readFileSync(join(SRC, ruta), "utf8");
}

// ---------------------------------------------------------------------
// 1. La lista flota, y el selector no dibuja otra
// ---------------------------------------------------------------------
const selector = leer("components/ui/SelectorBuscable.tsx");
assert(
  /<ListaFlotante/.test(selector),
  "SelectorBuscable.tsx ya no usa <ListaFlotante>: la lista volvió a vivir dentro del formulario."
);
assert(
  !/<ul[\s>]/.test(selector),
  "SelectorBuscable.tsx dibuja un <ul> propio. La lista tiene que flotar; si no, empuja el formulario (Kárdex, 9 de diciembre)."
);
// La ayuda es el texto del campo. Un párrafo fijo debajo vuelve a ocupar
// lugar siempre, incluso con algo ya elegido.
assert(
  /placeholder=\{enBlanco\}/.test(selector),
  "SelectorBuscable.tsx ya no pone la ayuda en el placeholder del campo."
);

const select = leer("components/ui/Select.tsx");
assert(
  /<ListaFlotante/.test(select),
  "Select.tsx ya no usa <ListaFlotante>: su combo volvería a recortarse dentro de una celda con overflow."
);
// Los dos dibujan la MISMA lista: si uno resalta y el otro no, son dos
// componentes distintos con el mismo nombre.
for (const [archivo, texto] of [
  ["SelectorBuscable.tsx", selector],
  ["Select.tsx", select],
]) {
  assert(
    /<Coincidencia/.test(texto),
    `${archivo} no resalta la parte que coincide. Use <Coincidencia>, que es la misma en los dos.`
  );
}

// ---------------------------------------------------------------------
// 2. Las medidas
// ---------------------------------------------------------------------
const flotante = leer("components/ui/ListaFlotante.tsx");
const filas = Number(/const FILAS_VISIBLES = (\d+)/.exec(flotante)?.[1]);
const ancho = Number(/const ANCHO_MINIMO = (\d+)/.exec(flotante)?.[1]);
assert(filas === 8, `ListaFlotante: FILAS_VISIBLES es ${filas}, y Miguel pidió 8 opciones visibles.`);
assert(
  ancho >= 420,
  `ListaFlotante: ANCHO_MINIMO es ${ancho} y tiene que ser al menos 420 px, para que el nombre entre en una línea.`
);
// EL ALTO SE CALCULA, NO SE ESCRIBE DOS VECES. Antes había un 320 para
// decidir si abrir hacia arriba y otro 320 al dibujar: dos números que
// tenían que ser el mismo y nadie obligaba a que lo fueran.
assert(
  /maxHeight: ALTO_MAXIMO/.test(flotante),
  "ListaFlotante: el alto al dibujar volvió a ser un número suelto en vez de ALTO_MAXIMO."
);
// Escape cierra la lista y NO el modal de atrás. El oyente de captura es
// lo que lo logra: en burbuja llega después del modal.
assert(
  /keydown", alTeclear, true\)/.test(flotante),
  "ListaFlotante: el teclado dejó de escucharse en captura, así que Escape vuelve a cerrar el modal entero."
);
assert(
  /e\.stopPropagation\(\);\s*\n\s*onCerrar\(\)/.test(flotante),
  "ListaFlotante: Escape ya no detiene la propagación; cierra la lista y también el panel de atrás."
);

// ---------------------------------------------------------------------
// 3. La segunda línea, según qué se esté eligiendo
// ---------------------------------------------------------------------
//
// No es lo mismo elegir un producto, un cliente o un proveedor, y el
// dato que ayuda a elegir lo conoce la pantalla, no el componente.
const producto = leer("components/inventario/ElegirProducto.tsx");
assert(
  /function detalleDelProducto/.test(producto),
  "ElegirProducto.tsx: la segunda línea del producto dejó de armarse en un solo lugar."
);
for (const [parte, donde] of [
  ["p.codigo", "el código"],
  ["p.existencia", "la existencia"],
  ["colones(", "el precio"],
]) {
  const cuerpo = /function detalleDelProducto[\s\S]*?\n}/.exec(producto)?.[0] ?? "";
  assert(
    cuerpo.includes(parte),
    `ElegirProducto.tsx: la segunda línea del producto ya no muestra ${donde}. Miguel pidió código · existencia · precio.`
  );
}
const cliente = leer("hooks/useBuscarClientes.ts");
const cuerpoCliente = /function detalleDelCliente[\s\S]*?\n}/.exec(cliente)?.[0] ?? "";
assert(
  cuerpoCliente.indexOf("c.telefono") < cuerpoCliente.indexOf("c.paciente_coincide"),
  "useBuscarClientes.ts: el teléfono dejó de ir primero en la segunda línea del cliente."
);

// ---------------------------------------------------------------------
// 4. La búsqueda, CORRIDA de verdad
// ---------------------------------------------------------------------
const salida = join(mkdtempSync(join(tmpdir(), "vetline-buscar-")), "buscarOpciones.mjs");
buildSync({
  entryPoints: [join(SRC, "components/ui/buscarOpciones.ts")],
  outfile: salida,
  format: "esm",
  bundle: true,
  platform: "neutral",
});
const { filtrarOpciones, tramosDeCoincidencia, normalizarBusqueda } = await import(
  `file://${salida.replace(/\\/g, "/")}`
);

// --- lo que coincide, resaltado, con tildes en medio ------------------
const resaltado = (nombre, busqueda) =>
  tramosDeCoincidencia(nombre, busqueda)
    .filter((t) => t.coincide)
    .map((t) => t.texto)
    .join("|");

assert(
  resaltado("AMOXICILINA 250 mg", "amo") === "AMO",
  `el resaltado de «amo» en «AMOXICILINA 250 mg» dio «${resaltado("AMOXICILINA 250 mg", "amo")}».`
);
// LA PRUEBA QUE IMPORTA: la tilde está ANTES del tramo buscado, así que
// un mapeo corrido resalta una letra de más o de menos.
assert(
  resaltado("Dermatología canina", "canina") === "canina",
  `con una tilde antes del hallazgo, el resaltado dio «${resaltado("Dermatología canina", "canina")}» en vez de «canina».`
);
assert(
  resaltado("Dermatología", "dermatologia") === "Dermatología",
  `buscar sin tildes tiene que resaltar la palabra entera con sus tildes; dio «${resaltado("Dermatología", "dermatologia")}».`
);
assert(
  resaltado("RADIOGRAFÍA DE TÓRAX", "rx torax") === "TÓRAX",
  `«rx torax» no encuentra «rx» en el nombre pero sí «TÓRAX»; dio «${resaltado("RADIOGRAFÍA DE TÓRAX", "rx torax")}».`
);
assert(
  resaltado("Vacuna triple felina", "") === "",
  "sin nada escrito no se resalta nada."
);
// El texto no se pierde ni se duplica al partirlo en tramos.
const entero = "Ecografía abdominal · control";
assert(
  tramosDeCoincidencia(entero, "cografia").map((t) => t.texto).join("") === entero,
  "los tramos del resaltado no reconstruyen el nombre original."
);

// --- el orden: primero lo que empieza con lo escrito -----------------
const catalogo = [
  { id: "1", nombre: "CONSULTA+RX+PROCEDIMIENTO" },
  { id: "2", nombre: "RX GERIOVET", claves: ["RX-01"] },
  { id: "3", nombre: "Baño medicado" },
];
const porRx = filtrarOpciones(catalogo, "rx").map((o) => o.id);
assert(
  porRx[0] === "2",
  `«rx» tiene que traer «RX GERIOVET» primero; trajo ${JSON.stringify(porRx)}.`
);
assert(!porRx.includes("3"), "«rx» no debería traer «Baño medicado».");
// Sin nada escrito, los más usados arriba.
const porUso = filtrarOpciones(
  [
    { id: "poco", nombre: "Zzz", usos: 1 },
    { id: "mucho", nombre: "Aaa", usos: 50 },
  ],
  ""
).map((o) => o.id);
assert(porUso[0] === "mucho", `sin búsqueda manda el uso; dio ${JSON.stringify(porUso)}.`);
assert(normalizarBusqueda("ÑOÑO Ácido") === "nono acido", "la normalización cambió de regla.");

// ---------------------------------------------------------------------
if (problemas.length > 0) {
  console.error(`✗ lista-de-opciones — ${problemas.length} de ${aserciones} fallaron:\n`);
  for (const p of problemas) console.error(`  · ${p}`);
  process.exit(1);
}
console.log(`✓ lista-de-opciones (${aserciones} aserciones)`);
