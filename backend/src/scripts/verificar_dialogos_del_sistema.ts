// ---------------------------------------------------------------------
// NINGUNA PREGUNTA SE HACE CON LA VENTANA DEL NAVEGADOR
// Verificador del pedido de Miguel del 15 de diciembre.
// ---------------------------------------------------------------------
//
// Es un verificador de CÓDIGO y no de comportamiento, a propósito: lo que
// hay que impedir es que alguien vuelva a escribir `window.confirm()`
// porque es más corto que montar un modal. Eso no se detecta probando la
// aplicación —el `confirm()` funciona—: se detecta leyendo el código.
//
// Por qué importa: el navegador dibuja «app.vetlineai.com dice» con su
// tipografía y sus botones encima de un sistema que tiene los suyos.
// Parece un error del navegador y no una pregunta de la clínica. Y en
// móvil bloquea la página entera.
//
// LA EXCEPCIÓN ESTÁ DECLARADA Y ES UNA SOLA: `eventoDiferido.prompt()` en
// `PwaPrompts.tsx` NO es un diálogo, es la API del navegador para ofrecer
// instalar la aplicación (`BeforeInstallPromptEvent`). Se llama `prompt`
// y no tiene nada que ver. Dejarla fuera por nombre sería tapar el
// chequeo entero; se la excluye por ARCHIVO y con su motivo escrito.
// ---------------------------------------------------------------------

import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

const RAIZ = "/app/frontend-src";

/** El único lugar donde `prompt` no es un diálogo. Ver el encabezado. */
const EXCEPCIONES = new Set(["components/PwaPrompts.tsx"]);

let ok = 0;
let fallos = 0;

function assert(cond: boolean, msg: string, detalle?: unknown) {
  if (cond) {
    ok += 1;
    console.log(`[OK] ${msg}`, detalle === undefined ? "" : detalle);
  } else {
    fallos += 1;
    console.error(`[FALLA] ${msg}`, detalle === undefined ? "" : detalle);
  }
}

function archivos(dir: string, acum: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const ruta = join(dir, n);
    if (statSync(ruta).isDirectory()) archivos(ruta, acum);
    else if (/\.tsx?$/.test(n)) acum.push(ruta);
  }
  return acum;
}

function main() {
  const todos = archivos(RAIZ);
  console.log(`\n=== 1. Diálogos nativos en el frontend (${todos.length} archivos) ===`);

  // Se busca la LLAMADA, no la palabra: `window.confirm(` y también
  // `confirm(` a secas, que es la misma función.
  const PATRON = /(?:^|[^.\w])(?:window\.)?(confirm|alert|prompt)\s*\(/;
  const culpables: Array<{ archivo: string; linea: number; texto: string }> = [];

  for (const ruta of todos) {
    const relativo = ruta.slice(RAIZ.length + 1).replace(/\\/g, "/");
    if (EXCEPCIONES.has(relativo)) continue;

    // SE PARTE CON LA EXPRESIÓN, NO CON EL SALTO DE LÍNEA A SECAS, y no
    // es un detalle de estilo.
    //
    // En un checkout de Windows los archivos vienen con CRLF, así que
    // partir solo por el salto deja un RETORNO DE CARRO al final de cada
    // línea. Y en JavaScript el punto NO coincide con el retorno de
    // carro: la clase que abrevia «cualquier carácter» excluye los
    // cuatro terminadores de línea. De modo que el recorte del
    // comentario no llega al final, el ancla de fin no calza, y NO
    // RECORTA NADA.
    //
    // Lo descubrió este mismo verificador delatándose: dio 11/11 recién
    // escrito el archivo con LF, y 10/11 después de que un `git stash` lo
    // devolviera con CRLF, señalando como defecto un comentario de otro
    // archivo que menciona la función. Un falso positivo se ve; al revés
    // habría sido un falso NEGATIVO, y eso no se ve nunca.
    const lineas = readFileSync(ruta, "utf8").split(/\r?\n/);

    lineas.forEach((l, i) => {
      // Los COMENTARIOS no cuentan: este archivo y los dos del diálogo
      // explican qué se reemplazó, y nombrar el defecto no es cometerlo.
      const sinComentario = l.replace(/\/\/.*$/, "").replace(/\/\*.*?\*\//g, "");
      if (PATRON.test(sinComentario)) {
        culpables.push({ archivo: relativo, linea: i + 1, texto: l.trim().slice(0, 90) });
      }
    });
  }

  assert(
    culpables.length === 0,
    "ninguna pantalla pregunta con la ventana del navegador",
    culpables.length > 0 ? culpables : ""
  );

  // Y LA EXCEPCIÓN SIGUE SIENDO LA QUE ES. Si `PwaPrompts.tsx` dejara de
  // usar la API de instalación, la exclusión quedaría tapando cualquier
  // cosa que alguien escriba ahí.
  const pwa = readFileSync(join(RAIZ, "components/PwaPrompts.tsx"), "utf8");
  assert(
    /eventoDiferido\.prompt\(\)/.test(pwa),
    "la única excepción sigue siendo la API de instalación del navegador, no un diálogo"
  );

  console.log("\n=== 2. El diálogo del sistema existe y hace lo que dice ===");
  const hook = readFileSync(join(RAIZ, "hooks/useDialogos.tsx"), "utf8");
  assert(/export function useDialogos\(/.test(hook), "`useDialogos` existe");
  assert(
    /Promise<boolean>/.test(hook) && /Promise<string \| null>/.test(hook),
    "y devuelve promesas: `confirmar` booleana y `pedirTexto` texto o null, como el nativo"
  );
  assert(
    /tipo="formulario"/.test(hook),
    "no se cierra con el clic afuera: una confirmación no se contesta por accidente"
  );
  assert(
    /variant="secondary"[\s\S]{0,400}variant=\{pendiente\?\.o\.peligro/.test(hook),
    "«Cancelar» a la izquierda y la acción a la derecha, como el resto del sistema"
  );
  assert(
    /obligatorio/.test(hook) && /disabled=\{!puedeConfirmar\}/.test(hook),
    "un campo obligatorio no deja confirmar vacío (el nativo aceptaba la cadena vacía)"
  );

  console.log("\n=== 3. La columna de acciones no se pierde al desplazar ===");
  const tabla = readFileSync(join(RAIZ, "components/ui/Table.tsx"), "utf8");
  assert(/fija\?: "derecha"/.test(tabla), "la tabla acepta una columna fija a la derecha");
  assert(
    /sticky right-0/.test(tabla),
    "y la pega de verdad: `sticky right-0`, escrito entero y no interpolado"
  );
  assert(
    /bg-inherit/.test(tabla) && /bg-surface last:border-0/.test(tabla),
    "la celda hereda el fondo de la fila, así que una fila teñida no deja costura"
  );
  const caja = readFileSync(join(RAIZ, "pages/ventas/CajaDelDia.tsx"), "utf8");
  assert(
    /key: "cobrar",[\s\S]{0,300}fija: "derecha"/.test(caja),
    "y la lista de cuentas la usa para «Cobrar», que es el defecto que se reportó"
  );

  console.log(`\n${ok}/${ok + fallos} aserciones.`);
  if (fallos > 0) process.exit(1);
}

main();
