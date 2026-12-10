import { readFileSync } from "fs";

// ---------------------------------------------------------------------
// EL CLIC EN UNA OPCIÓN TIENE QUE ELEGIRLA
//   node scripts/verificar_clic_en_la_lista.mjs
//
// Corre dentro de `npm run build`, con los demás verificadores.
//
// ---------------------------------------------------------------------
// EL DEFECTO, Y POR QUÉ NO SE VIO ANTES
// ---------------------------------------------------------------------
//
// Reportado por Miguel el 9 de diciembre en Caja → Presupuestos → Nuevo
// presupuesto: escribir «cir» en el servicio y hacer clic en una opción
// cerraba la lista **sin elegirla**.
//
// Reproducido en el navegador, en Kárdex con 40 resultados, y la causa
// NO era el foco:
//
//   1. el oyente de `scroll` de `ListaFlotante` va en captura, para
//      cerrar la lista cuando la página se mueve y la posición calculada
//      deja de valer;
//   2. en captura, ese oyente atrapaba también el desplazamiento **de la
//      lista misma**;
//   3. pasar el mouse por una opción movía el resaltado, el resaltado la
//      traía a la vista con `scrollIntoView`, y eso es un `scroll`.
//
// Resultado: la lista se cerraba antes de que el clic llegara. **Con un
// catálogo corto no pasa nunca** —no hay nada que desplazar—, y por eso
// sobrevivió a la demo, que tiene trece servicios, y apareció en
// Medicavet, que tiene ciento noventa y siete.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTO ES UN VERIFICADOR DE TEXTO Y HAY OTRO DE NAVEGADOR
// ---------------------------------------------------------------------
//
// La prueba de verdad es la del navegador —está en la bitácora del 9 de
// diciembre y hace clic en una opción de una lista de 40—. Lo que esto
// defiende es que las tres decisiones que la hacen posible no se
// deshagan sin que nadie se dé cuenta: son tres líneas fáciles de
// «limpiar» y su ausencia no rompe nada visible hasta que alguien con un
// catálogo largo intenta hacer clic.
// ---------------------------------------------------------------------

const RUTA = new URL("../src/components/ui/ListaFlotante.tsx", import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  "$1"
);
const fuente = readFileSync(RUTA, "utf8");

const problemas = [];
function exigir(condicion, que) {
  if (!condicion) problemas.push(que);
}

// 1. Se elige al APRETAR, no al hacer clic: el fondo cierra antes.
exigir(
  /onPointerDown=\{\(e\) => \{\s*\n\s*e\.preventDefault\(\);\s*\n\s*onElegir\(item\);/.test(fuente),
  "la opción ya no se elige con `onPointerDown` + `preventDefault`.\n" +
    "    Con `onClick` el fondo cierra la lista antes de que el clic llegue,\n" +
    "    y con `onMouseDown` el toque en un teléfono depende de que el\n" +
    "    navegador lo emule."
);

// 2. El desplazamiento de la lista no cierra la lista.
exigir(
  /listaRef\.current\.contains\(e\.target\)/.test(fuente),
  "el oyente de `scroll` volvió a cerrar la lista cuando se desplaza ELLA.\n" +
    "    Tiene que ignorar los eventos cuyo destino está dentro de la lista:\n" +
    "    si no, pasar el mouse por una opción la cierra y el clic no llega."
);

// 3. El resaltado no se mueve con el mouse (es lo que disparaba el 2).
exigir(
  !/onMouseEnter/.test(fuente),
  "volvió `onMouseEnter` a las opciones. Mover el resaltado con el mouse\n" +
    "    dispara el `scrollIntoView` del resaltado: la lista se desplaza sola\n" +
    "    debajo del cursor y la opción que alguien iba a tocar se corre."
);

if (problemas.length > 0) {
  console.error(`✗ clic-en-la-lista — ${problemas.length}:\n`);
  for (const p of problemas) console.error(`  · ${p}\n`);
  process.exit(1);
}
console.log("✓ clic-en-la-lista (3 aserciones)");
