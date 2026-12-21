#!/usr/bin/env node
// ---------------------------------------------------------------------
// EL PRIMER CAMPO QUE SE ESCRIBE NO SE BORRA — D-022
// ---------------------------------------------------------------------
//
// LO QUE PASÓ. `useFormularioSucio` guardaba «hay algo escrito» en un
// `useState`. La PRIMERA tecla lo pasaba de `false` a `true`, eso
// disparaba un re-render, y en Finanzas ese re-render remontaba el
// formulario y se llevaba lo tecleado. De la segunda tecla en adelante
// el booleano ya estaba en `true`, no había cambio de estado, no había
// re-render, y no se perdía nada: **por eso se borraba solo el primer
// campo**.
//
// Se arregló el 8 de diciembre de 2026 moviendo el valor a un `ref`.
// Nadie lo pinta: lo único que lo lee es `useCambiosSinGuardar`, y lo
// lee cuando alguien intenta salir.
//
// ESTE VERIFICADOR DEFIENDE LA PROPIEDAD, NO EL TEXTO. Lo que no puede
// volver a pasar es que ese valor viva en el estado de React, y eso es
// exactamente lo que se comprueba acá. Sin esto, el día que alguien
// «simplifique» el hook a un `useState` el defecto vuelve, y vuelve
// callado: la segunda tecla y las siguientes siguen funcionando, así que
// no se nota hasta que una persona pierde lo que escribió.
//
// Se corre con `npm run verificar-formulario-sucio` y dentro de
// `npm run build`.
// ---------------------------------------------------------------------

import { readFileSync } from "node:fs";

// Las rutas se leen relativas al directorio del frontend, igual que
// `verificar_menu_lateral.mjs`: con `import.meta.url` en Windows queda
// un «C:\C:\...» y el archivo no se encuentra.

let fallos = 0;
let total = 0;
function exigir(cond, que, detalle) {
  total += 1;
  if (cond) {
    console.log(`  OK   ${que}`);
  } else {
    fallos += 1;
    console.log(`  FALLA ${que}`);
    if (detalle) console.log(`        ${detalle}`);
  }
}

/**
 * El archivo SIN sus comentarios.
 *
 * Hace falta porque el propio hook EXPLICA el defecto en prosa --«era
 * useState, y pasar de false a true en la primera tecla disparaba un
 * re-render»--, y buscar «useState» sobre el archivo entero encontraba
 * esa explicacion. Un verificador que falla por el comentario que
 * documenta el arreglo es un verificador que ensena a borrar
 * comentarios.
 */
function soloCodigo(texto) {
  return texto.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const hook = soloCodigo(readFileSync("src/hooks/useFormularioSucio.ts", "utf8"));
const consumidor = soloCodigo(readFileSync("src/hooks/useCambiosSinGuardar.tsx", "utf8"));

console.log("El primer campo que se escribe no se borra (D-022)\n");

// ---------------------------------------------------------------------
// 1. El valor NO vive en el estado de React.
// ---------------------------------------------------------------------
exigir(
  !/useState/.test(hook),
  "`useFormularioSucio` no usa `useState`: el valor vive en un ref",
  "Un `useState` acá vuelve a remontar el formulario en la primera tecla. " +
    "Si de verdad hace falta estado para algo nuevo, ese algo no puede ser la marca de «sucio»."
);
exigir(
  /useRef\(false\)/.test(hook),
  "y la marca arranca en un `useRef(false)`"
);

// ---------------------------------------------------------------------
// 2. Lo que devuelve es una FUNCIÓN, no un booleano.
// ---------------------------------------------------------------------
//
// Si volviera a ser un booleano, cada cambio obligaría a re-renderizar a
// quien lo recibe, que es el mismo camino por el que se perdía el campo.
exigir(
  /hayCambios:\s*\(\)\s*=>\s*boolean/.test(hook),
  "`hayCambios` se declara como función (`() => boolean`), no como booleano"
);
exigir(
  /hayCambios:\s*boolean\s*\|\s*\(\(\)\s*=>\s*boolean\)/.test(consumidor),
  "`useCambiosSinGuardar` acepta booleano **o** función",
  "Las pantallas que calculan «hay cambios» de su propio estado pasan un booleano; " +
    "las 32 que usan el hook pasan la función. Si deja de aceptar las dos, hay que tocar 32 archivos."
);

// ---------------------------------------------------------------------
// 3. El oyente se engancha en `document`, no en el nodo.
// ---------------------------------------------------------------------
//
// Con `ref.current` se perdía cada vez que el formulario aparecía
// DESPUÉS del montaje —un panel que se abre, una pestaña que se elige—,
// porque el efecto corre una vez y ahí `ref.current` todavía es null:
// el oyente no se enganchaba nunca y el aviso de «se va a perder lo
// escrito» no salía.
exigir(
  /document\.addEventListener\(\s*"input"/.test(hook) &&
    /document\.addEventListener\(\s*"change"/.test(hook),
  "el oyente se engancha en `document`, para los formularios que aparecen después del montaje"
);
exigir(
  /ref\.current\.contains\(destino\)/.test(hook),
  "y filtra por `contains`, para que siga contando solo lo que está dentro del formulario"
);

// ---------------------------------------------------------------------
// 4. Y sigue distinguiendo un filtro de un dato.
// ---------------------------------------------------------------------
exigir(
  /data-sin-guardar="no"/.test(hook),
  "los filtros y buscadores marcados `data-sin-guardar=\"no\"` no cuentan como cambio"
);

console.log(
  `\n${fallos === 0 ? "TODO OK" : `HAY ${fallos} FALLA(S)`} — ${total} comprobaciones.`
);
process.exit(fallos === 0 ? 0 : 1);
