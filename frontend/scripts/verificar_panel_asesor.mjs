#!/usr/bin/env node
// ---------------------------------------------------------------------
// EL PANEL DEL ASESOR NO PERDIÓ NADA, Y TODA EXPLICACIÓN TIENE SU ÍCONO.
//
// Prompt 16b, §7: una regla que ningún compilador puede ver.
//
// La OTRA mitad del §3 —que toda seccion explicada tenga su icono y que
// ningun icono apunte a una clave inexistente— la chequea
// `verificar_asesor_contextual.ts` en el backend, porque ahi se ven las
// dos mitades: el backend tiene montadas las fuentes del frontend y
// aca no estan las del backend. Un chequeo que no puede leer una de
// las dos mitades no chequea nada.
//
//   **§7.** «Nada de lo que hoy existe se pierde»: el rediseño tenía
//      que conservar cada función del panel viejo. La tabla de
//      equivalencias está en la bitácora del 1/12; acá está su versión
//      ejecutable, porque una tabla en un documento no detecta que
//      alguien borró las favoritas en el próximo cambio.
//
// Se corre en `npm run verificar-panel-asesor` y dentro de `npm run build`.
// ---------------------------------------------------------------------

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, sep } from "node:path";
// `fileURLToPath` y no `.pathname`: en Windows `.pathname` devuelve
// `/C:/...` y `readFileSync` lo resuelve como `C:\C:\...`.
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("../src", import.meta.url));
const PANEL = join(RAIZ, "components/PanelAsesor.tsx");

const fallos = [];
let revisiones = 0;
function exigir(cond, mensaje, detalle) {
  revisiones += 1;
  if (!cond) fallos.push(detalle ? `${mensaje} → ${detalle}` : mensaje);
}

function archivos(dir, salida = []) {
  for (const entrada of readdirSync(dir)) {
    const ruta = join(dir, entrada);
    if (statSync(ruta).isDirectory()) archivos(ruta, salida);
    else if (entrada.endsWith(".tsx") || entrada.endsWith(".ts")) salida.push(ruta);
  }
  return salida;
}

// --- 2. El panel conserva cada función relevada ----------------------

const panel = readFileSync(PANEL, "utf8");

/**
 * La tabla de equivalencias, ejecutable.
 *
 * Cada fila es «esto estaba antes» → «esto lo prueba ahora». Las marcas
 * son texto que la persona ve o atributos que definen la conducta: no
 * son nombres de variables, que se renombran sin que nadie se entere.
 */
const EQUIVALENCIAS = [
  ["la caja de texto, ahora de varias líneas", /<textarea/],
  ["Enter envía y Shift+Enter hace salto de línea", /e\.key === "Enter" && !e\.shiftKey/],
  ["autocompletar con el catálogo al escribir", /Del catálogo:/],
  ["las preguntas de esta pantalla", /De esta pantalla/],
  ["«Ver más preguntas»", /Ver más preguntas/],
  ["las categorías, desplegables", /categoriaAbierta/],
  ["Favoritas, y la estrella que ahora sí marca", /asesorApi\.favorita/],
  ["Recientes", /Recientes/],
  ["el modo amplio y que el ancho se recuerde", /casi-completo/, /localStorage\.setItem\(CLAVE_ANCHO/],
  ["las sugerencias se colapsan al conversar", /Preguntas sugeridas/],
  ["«Nueva conversación»", /Nueva conversación/],
  ["el contexto de pantalla, visible y quitable", /Sobre: \{rotulo\}/, /setContexto\(null\)/],
  ["la nota de las cifras, como línea con información", /Las cifras las calcula el sistema/],
  ["el hallazgo, separado de la lectura de la IA", /Lectura de la IA/],
  ["la explicación escrita, rotulada aparte", /explicacion\.comoSeLee/],
  ["las cifras no verificadas, marcadas", /cifrasNoVerificadas/],
  ["los supuestos, a la vista", /respuesta\.supuestos\.map/],
  ["«Ver de dónde sale»", /Ver de dónde sale/],
  ["«Sirvió» y «No sirvió»", /Sirvió/, /No sirvió/],
  ["la medición y las acciones con su estado", /Ejecutada ✓/, /Creando…/],
  ["«Crear otra de todos modos»", /Crear otra de todos modos/],
  ["las preguntas de seguimiento", /respuesta\.siguientes\.map/],
  ["lo que entendió, antes de ejecutar", /Entendí:/],
  ["sin cobertura: las tres parecidas, no un error", /Todavía no tengo esa pregunta/],
  ["el ícono abre la explicación ya pedida", /explicacionInicial/],
  // Las cuatro del urgente del 2026-12-01.
  ["«¿Qué estoy viendo aquí?» como primera tarjeta", /¿Qué estoy viendo aquí\?/],
  ["el recorrido de la pantalla, sección por sección", /respuesta\.recorrido/],
  ["el aviso de «no pude responder con IA»", /No pude responder con IA/],
  ["y las secciones como tarjetas cuando no hay IA", /t\.secciones/],
];

for (const [que, ...marcas] of EQUIVALENCIAS) {
  for (const marca of marcas) {
    exigir(marca.test(panel), `el panel conserva: ${que}`, String(marca));
  }
}

// --- 2 bis. El panel dibuja TODOS los tipos que el backend devuelve --

// NUNCA UNA RESPUESTA VACIA, y esto es la mitad que lo cuida desde el
// frontend. El defecto del 2026-12-01: el backend devolvio un cuerpo sin
// el campo `tipo` —servia una version anterior— y el panel evaluo sus
// tres ramas, todas falsas, y no dibujo NADA: ni respuesta, ni error, ni
// aviso.
//
// Dos exigencias, las dos necesarias: que haya una rama por cada tipo
// que `interpretar` puede devolver, y que exista un fondo de embudo que
// muestre algo cuando el tipo no es ninguno de los conocidos.
const TIPOS = ["pregunta", "explicacion", "pantalla", "concepto", "sin_ia", "ninguna"];
for (const tipo of TIPOS) {
  exigir(
    panel.includes(`r.tipo === "${tipo}"`),
    `el panel tiene una rama para el tipo «${tipo}»`
  );
}
exigir(
  /NUNCA UNA RESPUESTA VAC/.test(panel),
  "y un fondo de embudo documentado para lo que no encaja en ninguna rama"
);

// --- 3. Lo que el rediseño SÍ tenía que sacar ------------------------

exigir(
  !/Buscar una pregunta/.test(panel),
  "las dos cajas se fusionaron: ya no está «Buscar una pregunta»"
);
exigir(
  !/O escriba su pregunta/.test(panel),
  "ni «O escriba su pregunta…» al pie"
);
// EL ERROR ROJO DEL §5, que es el defecto que abrió el prompt.
exigir(
  !/todavía no está entre las preguntas/.test(panel),
  "ni el mensaje de error rojo de «eso no está entre las preguntas»"
);
exigir(
  !/ancho="medio"/.test(panel),
  "y el panel ya no usa el ancho de 32 rem"
);

// --- 4. El contexto de pantalla lo publica alguien -------------------

// LAS PANTALLAS DE GESTION PUBLICAN SU CONTEXTO, con pestana y nombre
// legible (punto 1 del urgente del 2026-12-01). Son las seis que el
// asesor explica: si una deja de publicarlo, el aviso del panel se queda
// sin nombre y el asesor sin saber en que pestana esta la persona.
const pantallasConContexto = archivos(RAIZ)
  .filter((r) => r.includes(`${sep}pages${sep}`))
  .filter((r) => /useContextoDe(Tabs|Pantalla)\(/.test(readFileSync(r, "utf8")));
exigir(
  pantallasConContexto.length >= 6,
  "las pantallas de gestion publican su contexto, y el panel lo lee",
  `${pantallasConContexto.length} pantalla(s)`
);
exigir(
  panel.includes("contextoDePantalla()"),
  "el panel lee el contexto publicado"
);
exigir(
  /pantalla: contextoParaEnviar\(\)/.test(panel),
  "y lo manda en cada pregunta"
);

// ---------------------------------------------------------------------

if (fallos.length > 0) {
  console.error("\n[FALLO] El panel del asesor perdió algo o una clave no coincide:\n");
  for (const f of fallos) console.error(`  · ${f}`);
  console.error(
    "\nLas dos reglas son del prompt 16b: «nada de lo que hoy existe se pierde» (§7) y\n" +
      "«un ícono ¿Qué significa? en cada tarjeta, gráfico y tabla» (§3).\n"
  );
  process.exit(1);
}
console.log(
  `[OK] El panel del asesor conserva sus ${EQUIVALENCIAS.length} funciones ` +
    `(${revisiones} revisiones).`
);
