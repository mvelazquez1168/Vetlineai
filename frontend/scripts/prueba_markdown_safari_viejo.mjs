// ---------------------------------------------------------------------
// EL MARKDOWN, EN UN MOTOR QUE RECHAZA LOOKBEHIND
// ---------------------------------------------------------------------
//
//   node scripts/prueba_markdown_safari_viejo.mjs
//
// El verificador estático lee el paquete y dice si la expresión está
// ahí. Esto es lo otro: **ejecuta** el renderizador de Markdown con un
// `RegExp` que se comporta como el de Safari anterior a la 16.4 —lanza
// al construir una expresión con lookbehind o con grupos con nombre— y
// comprueba que el texto se dibuja igual.
//
// POR QUÉ NO SE PRUEBA CON UN SAFARI DE VERDAD: el WebKit que se puede
// instalar hoy es WebKit actual, y el actual sí soporta lookbehind. Un
// navegador que no reproduce el defecto no prueba el arreglo. Lo que
// sí se puede reproducir con exactitud es la condición que falla, y es
// lo que se hace acá.
//
// QUÉ CUBRE Y QUÉ NO. Cubre las expresiones CONSTRUIDAS —`new
// RegExp(…)`—, que es el caso del incidente. Una expresión escrita como
// literal en el código moriría antes, al cargar el archivo, y de esa se
// ocupa `verificar_regex_safari.mjs` leyendo el paquete.
// ---------------------------------------------------------------------
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const RegExpReal = globalThis.RegExp;
let intentos = 0;

/** El RegExp de un Safari viejo: no sabe leer `(?<`. */
function RegExpViejo(patron, banderas) {
  const texto = String(patron);
  intentos += 1;
  if (/\(\?</.test(texto)) {
    throw new SyntaxError("Invalid regular expression: invalid group specifier name");
  }
  return new RegExpReal(patron, banderas);
}
RegExpViejo.prototype = RegExpReal.prototype;
globalThis.RegExp = RegExpViejo;

const MUESTRA = [
  "# Resumen del asesor",
  "",
  "Escribile a ana.perez@medicavet.cr o entrá en https://app.vetlineai.com.",
  "",
  "| Mes | Ingresos |",
  "| --- | --- |",
  "| Noviembre | 1 200 |",
  "",
  "- [x] revisar vacunas",
  "- [ ] llamar al cliente",
  "",
  "~~tachado~~ y **negrita**.",
].join(String.fromCharCode(10));

let salida = 1;
try {
  const { default: ReactMarkdown } = await import("react-markdown");
  const { remarkGfmSinAutoenlaces } = await import("../src/lib/markdownGfm.ts");

  const html = renderToStaticMarkup(
    React.createElement(ReactMarkdown, { remarkPlugins: [remarkGfmSinAutoenlaces] }, MUESTRA)
  );

  const comprueba = (condicion, texto) => {
    console.log(`  ${condicion ? "OK  " : "MAL "} ${texto}`);
    if (!condicion) salida = 2;
  };

  console.log(`Se construyeron ${intentos} expresiones regulares, ninguna rechazada.\n`);
  comprueba(html.includes("<h1>"), "los títulos se dibujan");
  comprueba(html.includes("<table>"), "las tablas de GFM siguen funcionando");
  comprueba(html.includes("<del>"), "el tachado de GFM sigue funcionando");
  comprueba(html.includes('type="checkbox"'), "las listas de tareas de GFM siguen funcionando");
  comprueba(html.includes("<strong>"), "la negrita se dibuja");
  comprueba(
    html.includes("ana.perez@medicavet.cr") && !html.includes('href="mailto:'),
    "el correo suelto se ve como texto (es lo único que se pierde, a propósito)"
  );
  if (salida === 2) {
    console.log("\nFALLA: el renderizado perdió algo que no debía perder.");
  } else {
    salida = 0;
    console.log("\nTODO OK — el Markdown se dibuja entero en un motor sin lookbehind.");
  }
} catch (e) {
  console.log(`\nFALLA: el renderizado lanzó — ${e.message}`);
  console.log("Es exactamente lo que ve el usuario en el Mac.");
  salida = 1;
}
globalThis.RegExp = RegExpReal;
process.exit(salida);
