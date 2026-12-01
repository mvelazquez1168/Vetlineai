// Verificador del AVISO SONORO del chat (prompt 18, pedido del
// 2026-11-30).
//
//   docker compose exec frontend node scripts/verificar_aviso_sonoro.mjs
//
// CORRE LA LÓGICA DE VERDAD, no la busca con una expresión regular. Los
// otros verificadores de esta carpeta son análisis estático —«toda
// tarjeta declara su color», «ninguna pantalla trata de tú»— porque lo
// que miran está repartido en cien archivos. Acá hay una función con
// reglas y tres preguntas concretas que contestar, así que se la llama.
//
// Cómo: el proyecto no tiene corredor de pruebas, y `node` no carga
// TypeScript. `esbuild` —que ya está, porque vite lo usa— convierte el
// módulo puro a JavaScript en memoria y se importa como data URL. Sin
// archivos temporales y sin dependencias nuevas.
//
// SE PRUEBA `avisosQueSuenan.ts` Y NO EL HOOK a propósito: el hook es un
// temporizador y un oscilador, y eso no tiene reglas. Las reglas están
// todas en la función pura, que es justo por lo que está separada.

import { readFile } from "node:fs/promises";
import { build } from "esbuild";

const FUENTE = "src/lib/avisosQueSuenan.ts";

let ok = true;
let total = 0;
function assert(cond, msg, detalle) {
  total++;
  console.log(`  ${cond ? "OK   " : "FALLO"}  ${msg}`, detalle === undefined ? "" : detalle);
  if (!cond) ok = false;
}

async function cargar() {
  const r = await build({
    entryPoints: [FUENTE],
    bundle: false,
    format: "esm",
    platform: "neutral",
    write: false,
  });
  const js = r.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

/** Una conversación con lo mínimo; lo demás, en cero. */
function conv(id, noLeidos, extra = {}) {
  return {
    conversacionId: id,
    noLeidos,
    mencion: false,
    aviso: false,
    silenciada: false,
    ...extra,
  };
}

const TODOS = { preferencia: "todos", conversacionAbierta: null };

async function main() {
  const { avisoQueCorresponde } = await cargar();
  console.log("\nAVISO SONORO DEL CHAT\n" + "-".repeat(72));

  // =================================================================
  console.log("\n1. No suena la conversación que está abierta en la pantalla");

  const antes = [conv("A", 1)];
  const despues = [conv("A", 2)];
  assert(
    avisoQueCorresponde(antes, despues, TODOS) === "mensaje",
    "con el chat cerrado, un mensaje nuevo suena",
    avisoQueCorresponde(antes, despues, TODOS)
  );
  assert(
    avisoQueCorresponde(antes, despues, {
      preferencia: "todos",
      conversacionAbierta: "A",
    }) === null,
    "con ESA conversación abierta, el mismo mensaje NO suena"
  );
  assert(
    avisoQueCorresponde(antes, [conv("A", 2), conv("B", 1)], {
      preferencia: "todos",
      conversacionAbierta: "A",
    }) === "mensaje",
    "pero un mensaje en OTRA conversación sí suena, aunque A esté abierta"
  );
  assert(
    avisoQueCorresponde([conv("A", 1)], [conv("A", 2, { mencion: true })], {
      preferencia: "todos",
      conversacionAbierta: "A",
    }) === null,
    "ni una mención suena en la conversación abierta: la está leyendo"
  );

  // =================================================================
  console.log("\n2. No suena una conversación silenciada");

  assert(
    avisoQueCorresponde([conv("A", 1)], [conv("A", 3, { silenciada: true })], TODOS) === null,
    "tres mensajes nuevos en una silenciada no suenan"
  );
  assert(
    avisoQueCorresponde(
      [conv("A", 1, { silenciada: true })],
      [conv("A", 2, { silenciada: true, mencion: true })],
      TODOS
    ) === "mencion",
    "pero una MENCIÓN atraviesa el silencio, igual que en el contador",
    "es la regla que ya tenía noLeidosDe"
  );
  assert(
    avisoQueCorresponde(
      [conv("A", 1, { silenciada: true })],
      [conv("A", 1, { silenciada: true, aviso: true })],
      TODOS
    ) === "mencion",
    "y un «Avisar al médico» también, incluso sin que suba el conteo"
  );

  // =================================================================
  console.log("\n3. Respeta la preferencia de la persona");

  assert(
    avisoQueCorresponde(antes, despues, { preferencia: "ninguno", conversacionAbierta: null }) ===
      null,
    "con «ninguno» no suena un mensaje"
  );
  assert(
    avisoQueCorresponde([conv("A", 1)], [conv("A", 2, { mencion: true })], {
      preferencia: "ninguno",
      conversacionAbierta: null,
    }) === null,
    "con «ninguno» no suena NI UNA MENCIÓN: apagado es apagado"
  );
  assert(
    avisoQueCorresponde(antes, despues, {
      preferencia: "menciones",
      conversacionAbierta: null,
    }) === null,
    "con «menciones» un mensaje común no suena"
  );
  assert(
    avisoQueCorresponde([conv("A", 1)], [conv("A", 2, { mencion: true })], {
      preferencia: "menciones",
      conversacionAbierta: null,
    }) === "mencion",
    "con «menciones» la mención sí suena"
  );

  // =================================================================
  console.log("\n4. Solo suena lo que subió, y la mención manda");

  assert(
    avisoQueCorresponde(null, [conv("A", 6)], TODOS) === null,
    "EL PRIMER SONDEO NO SUENA: seis mensajes de ayer no acaban de llegar"
  );
  assert(
    avisoQueCorresponde([conv("A", 3)], [conv("A", 1)], TODOS) === null,
    "bajar el conteo —leer, salir, que otro conteste— no suena"
  );
  assert(
    avisoQueCorresponde([conv("A", 2)], [conv("A", 2)], TODOS) === null,
    "el conteo igual tampoco: el sondeo corre cada veinte segundos"
  );
  assert(
    avisoQueCorresponde([], [conv("A", 1)], TODOS) === "mensaje",
    "una conversación que antes no estaba en la lista cuenta como nueva"
  );
  assert(
    avisoQueCorresponde(
      [conv("A", 1), conv("B", 1)],
      [conv("A", 2), conv("B", 2, { mencion: true })],
      TODOS
    ) === "mencion",
    "UN SOLO AVISO POR SONDEO, y si hay una mención entre varios, se oye esa"
  );

  // =================================================================
  console.log("\n5. La fuente dice por qué, no solo qué");

  // Esta sección es análisis estático a propósito: la regla «lo
  // silenciado no llega hasta acá» es una suposición sobre OTRO módulo,
  // y si alguien la borra del comentario, la próxima persona no tiene
  // cómo saber que `noLeidosDe` ya filtra.
  const fuente = await readFile(FUENTE, "utf8");
  assert(
    fuente.includes("noLeidosDe"),
    "la función dice de dónde viene el filtro de lo silenciado"
  );

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
