#!/usr/bin/env node
// ---------------------------------------------------------------------
// LOS TEXTOS DE LA INTERFAZ VAN DE USTED — pedido del 2026-11-27.
//
// El sistema mezclaba voseo, tuteo y usted: «Podés ver el equipo»,
// «(vos)», «Completá tu alta», «Sumate como médico veterinario». En una
// clínica de Costa Rica el trato es de usted, y mezclarlo en la misma
// pantalla se nota.
//
// QUÉ BUSCA, y la restricción es la lección del barrido:
//
//   · los imperativos de vos en «-á», que son inequívocos — el pretérito
//     de un verbo -ar termina en «é» y el futuro en «-rá», que se
//     descarta aparte;
//   · las conjugaciones y pronombres de vos, que son una lista cerrada.
//
// POR QUÉ NO BUSCA «-é» NI «-í»: son ambiguos y no se resuelven mirando
// la palabra. «Desactivé una sala por error» es primera persona del
// pretérito —un título de preguntas frecuentes del manual— y tiene la
// misma forma que un imperativo de vos de un verbo -er. El primer
// barrido los cambió y arruinó nueve títulos del manual («Acepté la
// invitación» → «Acepta la invitación»). Los pocos imperativos reales en
// «-é» y «-í» se corrigieron uno por uno; lo que esta prueba evita es
// que vuelva a entrar la familia que SÍ se reconoce sin ambigüedad.
//
// Se corre en `npm run verificar-usted` y dentro de `npm run build`.
// ---------------------------------------------------------------------

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const RAIZ = new URL("../src", import.meta.url).pathname;

/**
 * El alfabeto español, para los límites de palabra.
 *
 * NO SE USA `\b`, y es importante: en JavaScript `\b` se define sobre
 * [A-Za-z0-9_], así que una letra acentuada no es carácter de palabra y
 * `á\b` encuentra un límite EN MEDIO de «Bitácora». Con la misma lógica,
 * `includes("sos")` encontraba «casos», «recursos» y «pasos» en cada
 * archivo del proyecto. Las dos cosas pasaron en el primer intento.
 */
const LETRA = "A-Za-zÁÉÍÓÚÜáéíóúüñÑ";
const IMPERATIVO = new RegExp(`(?<![${LETRA}])[${LETRA}]{3,}á(?![${LETRA}])`, "g");
const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, (c) => `\\${c}`);

/**
 * Terminan en «-á» y no son imperativos de vos.
 *
 * `allá` y `ojalá` se agregaron el 2026-12-02: la regla los marcaba
 * como imperativos de un verbo que no existe. Son adverbios, igual que
 * `quizá`, que ya estaba acá por el mismo motivo. `acá` no hace falta:
 * la regla pide tres letras antes de la «á» y `acá` tiene dos.
 */
const NO_SON_VERBOS = new Set([
  "está",
  "Está",
  "quizá",
  "Quizá",
  "aquél",
  "allá",
  "Allá",
  "ojalá",
  "Ojalá",
]);

/** Conjugaciones y pronombres de vos: lista cerrada. */
const DE_VOS = [
  "podés",
  "Podés",
  "tenés",
  "Tenés",
  "querés",
  "Querés",
  "sabés",
  "Sabés",
  "sos",
  "Sos",
  "(vos)",
  "a vos",
  "de vos",
  "vos mismo",
  "Sumate",
  "sumate",
];

const archivos = [];
(function recorrer(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) recorrer(p);
    else if (/\.(ts|tsx)$/.test(e)) archivos.push(p);
  }
})(RAIZ);

const fallos = [];
let revisados = 0;

for (const ruta of archivos) {
  const rel = relative(RAIZ, ruta).replace(/\\/g, "/");
  revisados += 1;
  const lineas = readFileSync(ruta, "utf8").split("\n");

  for (let i = 0; i < lineas.length; i += 1) {
    const linea = lineas[i];
    const sin = linea.trimStart();
    // Los comentarios del código no los lee ningún usuario.
    if (sin.startsWith("//") || sin.startsWith("*") || sin.startsWith("/*")) continue;

    for (const palabra of linea.match(IMPERATIVO) ?? []) {
      if (NO_SON_VERBOS.has(palabra)) continue;
      // Futuro y condicional: infinitivo + á.
      if (palabra.slice(0, -1).endsWith("r")) continue;
      fallos.push(
        `${rel}:${i + 1} — «${palabra}» es imperativo de vos. Los textos de la interfaz van de usted.`
      );
    }

    for (const forma of DE_VOS) {
      const re = new RegExp(`(?<![${LETRA}])${escapar(forma)}(?![${LETRA}])`);
      if (re.test(linea)) {
        fallos.push(`${rel}:${i + 1} — «${forma}» es trato de vos. Los textos van de usted.`);
      }
    }
  }
}

console.log(`Archivos revisados: ${revisados}`);
if (fallos.length > 0) {
  console.error(`\nFALLOS (${fallos.length}):`);
  for (const f of fallos.slice(0, 40)) console.error(` - ${f}`);
  if (fallos.length > 40) console.error(` … y ${fallos.length - 40} más.`);
  process.exit(1);
}
console.log("OK: los textos de la interfaz tratan de usted.");
