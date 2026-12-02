#!/usr/bin/env node
// ---------------------------------------------------------------------
// EL CLIC EN UN CASO LLEVA A DONDE LA PERSONA TRABAJA.
//
// Fix del 2026-12-02. El defecto: en el expediente, el clic en un caso
// iba SIEMPRE a `/admin/casos/:id` —la vista de auditoría— y solo si la
// persona era administradora; al médico le mostraba el caso como texto.
// Con una sesión de doble rol, la dueña que atiende terminaba en la
// pantalla de auditoría de su propio caso.
//
// Dos cosas que ningún compilador ve:
//
//   1. **La decisión es correcta.** `rutaDelCaso` es una función pura:
//      se transpila en memoria y se ejecuta de verdad, con los cuatro
//      casos que importan. No se mira si el archivo «menciona» algo.
//   2. **La decisión está en UN solo lugar.** Ninguna pantalla arma la
//      ruta de un caso a mano. Es lo que impide que la próxima que
//      enlace un caso copie la versión vieja —que es exactamente como
//      nació este defecto—.
//
// Se corre en `npm run verificar-ruta-del-caso` y dentro de `npm run build`.
// ---------------------------------------------------------------------

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const RAIZ = fileURLToPath(new URL("../src", import.meta.url));
const HELPER = join(RAIZ, "lib/rutaDelCaso.ts");

const fallos = [];
let revisiones = 0;
function exigir(cond, mensaje, detalle) {
  revisiones += 1;
  if (!cond) fallos.push(detalle ? `${mensaje} → ${detalle}` : mensaje);
}

// --- 1. La decisión, ejecutada de verdad -----------------------------
//
// Mismo truco que `verificar_aviso_sonoro.mjs`: `esbuild` ya está en el
// proyecto —lo trae vite— y el módulo es puro, así que se transpila en
// memoria y se importa como `data:`. Sin corredor de pruebas y sin
// navegador, pero ejecutando el código real.
const { outputFiles } = await build({
  entryPoints: [HELPER],
  bundle: true,
  format: "esm",
  write: false,
  platform: "neutral",
});
const modulo = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`
);
const { rutaDelCaso, tituloDelEnlaceAlCaso } = modulo;

const CASO = { id: "caso-1", agente_id: "agente-9", medico_id: "dra-luna" };

exigir(
  rutaDelCaso(CASO, { userId: "dra-luna", esMedico: true, esAdminClinica: false }) ===
    "/workspace/agentes/agente-9/casos/caso-1",
  "el médico tratante va a su área de trabajo"
);
exigir(
  rutaDelCaso(CASO, { userId: "dra-luna", esMedico: true, esAdminClinica: true }) ===
    "/workspace/agentes/agente-9/casos/caso-1",
  "y también con doble rol: sobre SU caso, el área de trabajo gana",
  rutaDelCaso(CASO, { userId: "dra-luna", esMedico: true, esAdminClinica: true })
);
exigir(
  rutaDelCaso(CASO, { userId: "otra-persona", esMedico: true, esAdminClinica: true }) ===
    "/admin/casos/caso-1",
  "otro médico que administra va a la vista de administración"
);
exigir(
  rutaDelCaso(CASO, { userId: "admin-1", esMedico: false, esAdminClinica: true }) ===
    "/admin/casos/caso-1",
  "el administrador puro no cambia de pantalla"
);
exigir(
  rutaDelCaso(CASO, { userId: "recepcion", esMedico: false, esAdminClinica: false }) === null,
  "quien no puede entrar a ninguna no recibe enlace"
);
// EL DATO QUE FALTA NO DEJA A NADIE SIN ENLACE: un caso sin agente no
// tiene ruta de área de trabajo, y el tratante que además administra
// cae a la vista de administración en vez de quedarse sin nada.
exigir(
  rutaDelCaso(
    { id: "caso-2", agente_id: null, medico_id: "dra-luna" },
    { userId: "dra-luna", esMedico: true, esAdminClinica: true }
  ) === "/admin/casos/caso-2",
  "sin agente, el tratante que administra cae a la vista de administración"
);
exigir(
  rutaDelCaso(
    { id: "caso-2", agente_id: null, medico_id: "dra-luna" },
    { userId: "dra-luna", esMedico: true, esAdminClinica: false }
  ) === null,
  "y sin agente ni administración, no hay enlace que ofrecer"
);
exigir(
  tituloDelEnlaceAlCaso(CASO, { userId: "dra-luna", esMedico: true }) ===
    "Abrir el caso en su área de trabajo",
  "el título del enlace dice a dónde va"
);

// --- 2. Nadie arma la ruta a mano ------------------------------------

function archivos(dir, salida = []) {
  for (const entrada of readdirSync(dir)) {
    const ruta = join(dir, entrada);
    if (statSync(ruta).isDirectory()) archivos(ruta, salida);
    else if (entrada.endsWith(".tsx") || entrada.endsWith(".ts")) salida.push(ruta);
  }
  return salida;
}

// LO QUE NO CUENTA, y por que:
//
//   · `*Api.ts` son los clientes HTTP: `/admin/casos/:id/cerrar` ahi es
//     la direccion de un endpoint del backend, no de una pantalla;
//   · `pages/workspace/` ES el area de trabajo. Ahi la navegacion entre
//     casos es interna y el agente ya esta en la URL: la regla del
//     helper es para quien enlaza un caso DESDE AFUERA, que es donde
//     nacio el defecto.
const NO_CUENTAN = (relativa) =>
  /Api\.ts$/.test(relativa) || relativa.startsWith("pages/workspace/");

const aMano = [];
for (const ruta of archivos(RAIZ)) {
  if (ruta === HELPER) continue;
  const fuente = readFileSync(ruta, "utf8");
  const relativa = ruta.slice(RAIZ.length + 1).split(sep).join("/");
  if (NO_CUENTAN(relativa)) continue;
  // Una plantilla que arma la URL de un caso con una variable adentro.
  for (const m of fuente.matchAll(/`\/(admin\/casos|workspace\/agentes)\/\$\{[^`]*`/g)) {
    aMano.push(`${relativa}: ${m[0].slice(0, 60)}`);
  }
}
exigir(
  aMano.length === 0,
  "ninguna pantalla arma la ruta de un caso a mano: todas usan `rutaDelCaso`",
  aMano.join(" | ")
);

// Y las cuatro que enlazan casos lo usan.
const QUE_ENLAZAN = [
  "components/expediente/PestanasExpediente.tsx",
  "pages/admin/Casos.tsx",
  "pages/admin/CasosSinActividad.tsx",
];
for (const p of QUE_ENLAZAN) {
  const fuente = readFileSync(join(RAIZ, p), "utf8");
  exigir(fuente.includes("rutaDelCaso"), `${p} decide con el helper`);
}

if (fallos.length > 0) {
  console.error("\n[FALLO] El enlace a un caso no lleva a donde debe:\n");
  for (const f of fallos) console.error(`  · ${f}`);
  console.error("");
  process.exit(1);
}
console.log(`[OK] El clic en un caso lleva a donde la persona trabaja (${revisiones} revisiones).`);
