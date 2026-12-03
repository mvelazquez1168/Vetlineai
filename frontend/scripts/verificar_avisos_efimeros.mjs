// Verificador: LOS AVISOS NO SE QUEDAN PEGADOS — ajustes de caja, §4.
//
//   docker compose exec frontend node scripts/verificar_avisos_efimeros.mjs
//
// ---------------------------------------------------------------------
// POR QUÉ ESTÁTICO Y NO EJECUTANDO EL COMPONENTE
// ---------------------------------------------------------------------
//
// `avisosQueSuenan` se puede ejecutar porque es una función pura. Esto
// es un componente de React con temporizadores y portales: montarlo
// pide un DOM y un corredor de pruebas que el proyecto no tiene, y
// montarlo a medias probaría el andamio y no el aviso.
//
// Lo que sí se puede comprobar sin montar nada son las REGLAS, que es
// lo que el prompt pide y lo que se rompe al tocar el archivo:
//
//   · los informativos duran 8 segundos;
//   · un aviso con acción dura 20 y se cierra al usarla;
//   · el reloj se cancela antes de reprogramarse (el aviso repetido
//     vuelve a empezar, que es lo que estaba roto);
//   · el cursor encima lo pausa;
//   · todos tienen X;
//   · y NINGUNA pantalla se fabrica su propio aviso flotante.
//
// La última es la que más vale: la regla del prompt es «corrígelo en el
// componente común, no pantalla por pantalla», y eso solo se sostiene
// si nadie arma el suyo.
// ---------------------------------------------------------------------

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const TOAST = "src/components/ui/Toast.tsx";

let fallas = 0;
let total = 0;
function assert(cond, msg, detalle) {
  total++;
  console.log(`  ${cond ? "OK   " : "FALLA"}  ${msg}`, detalle === undefined ? "" : detalle);
  if (!cond) fallas++;
}

const fuente = readFileSync(TOAST, "utf8");

console.log("1. Las duraciones que pide el prompt");
const duraciones = fuente.match(/const DURACION_MS[\s\S]*?\};/);
assert(!!duraciones, "existe la tabla de duraciones");
const tabla = duraciones ? duraciones[0] : "";
for (const variante of ["exito", "info", "aviso"]) {
  assert(
    new RegExp(`${variante}:\\s*8000`).test(tabla),
    `· «${variante}» dura 8 segundos`,
    tabla.match(new RegExp(`${variante}:\\s*(\\d+|null)`))?.[1]
  );
}
assert(
  /error:\s*15000/.test(tabla),
  "· el error dura 15 segundos, más que los informativos",
  tabla.match(/error:\s*(\d+|null)/)?.[1]
);
assert(
  !/:\s*null/.test(tabla),
  "ningún aviso dura para siempre: todos se cierran solos",
  tabla.match(/\w+:\s*null/g)
);
assert(
  /const DURACION_CON_ACCION_MS = 20000/.test(fuente),
  "un aviso con acción dura 20 segundos"
);

console.log("\n2. El reloj se puede cancelar y reiniciar");
// ESTA ES LA REGLA QUE ESTABA ROTA: el aviso repetido devolvía el id
// que ya estaba y programaba OTRO `setTimeout` sin cancelar el viejo,
// así que se cerraba en el horario del primero.
assert(/clearTimeout/.test(fuente), "se cancela el temporizador anterior");
assert(
  /relojes|temporizadores/.test(fuente) && /useRef\(new Map/.test(fuente),
  "los temporizadores se guardan para poder cancelarlos"
);
assert(
  /programar\(id,/.test(fuente),
  "hay una sola función que arranca y reinicia la cuenta regresiva"
);

console.log("\n3. Con el cursor encima, se detiene");
assert(/onMouseEnter=\{\(\) => programar\(t\.id, null\)\}/.test(fuente), "el cursor pausa el reloj");
assert(/onMouseLeave=/.test(fuente), "y al salir vuelve a arrancar");
assert(
  /onFocusCapture=/.test(fuente) && /onBlurCapture=/.test(fuente),
  "también con el foco del teclado, y capturado (el foco cae en los botones de adentro)"
);

console.log("\n4. La X y la acción");
assert(/aria-label="Cerrar aviso"/.test(fuente), "todos tienen X");
assert(/AccionDeAviso/.test(fuente), "un aviso puede llevar una acción");
assert(
  /cerrar\(t\.id\);\s*\n\s*t\.accion!\.alUsar\(\);/.test(fuente),
  "y al usarla el aviso se cierra"
);

console.log("\n5. Nadie se fabrica su propio aviso flotante");
// Un `fixed` abajo a la derecha con un `setTimeout` para esconderse es
// exactamente lo que este componente evita. Se busca el patrón, no el
// nombre: quien lo copie no va a llamarlo «Toast».
function archivos(dir, acc = []) {
  for (const e of readdirSync(dir)) {
    const ruta = join(dir, e);
    if (statSync(ruta).isDirectory()) archivos(ruta, acc);
    else if (e.endsWith(".tsx")) acc.push(ruta);
  }
  return acc;
}
const propios = [];
for (const ruta of archivos("src")) {
  if (ruta.replace(/\\/g, "/") === TOAST) continue;
  const texto = readFileSync(ruta, "utf8");
  if (/fixed[^"'`]*bottom-\d[^"'`]*right-\d/.test(texto) && /setTimeout/.test(texto)) {
    propios.push(ruta);
  }
}
assert(propios.length === 0, "ninguna pantalla arma su propio aviso efímero", propios);

// Y EL PROVEEDOR ES ÚNICO: dos `ToastProvider` montados darían dos
// colas de avisos y el `useToast` de cada rama vería la suya.
const conProvider = archivos("src")
  // El propio componente lo nombra en el mensaje de error de `useToast`
  // («debe usarse dentro de <ToastProvider>»), que no es un montaje.
  .filter((r) => r.split("\\").join("/") !== TOAST)
  .filter((r) => /<ToastProvider[\s>]/.test(readFileSync(r, "utf8")));
assert(
  conProvider.length === 1,
  "hay un solo <ToastProvider> montado",
  conProvider.map((r) => r.replace(/\\/g, "/"))
);

console.log(fallas === 0 ? `\nTODO OK — ${total} aserciones.` : `\n${fallas} FALLA(S)`);
process.exit(fallas === 0 ? 0 : 1);
