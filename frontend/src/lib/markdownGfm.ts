import type { Processor } from "unified";
import { gfmFootnote } from "micromark-extension-gfm-footnote";
import { gfmStrikethrough } from "micromark-extension-gfm-strikethrough";
import { gfmTable } from "micromark-extension-gfm-table";
import { gfmTaskListItem } from "micromark-extension-gfm-task-list-item";
import { gfmFootnoteFromMarkdown } from "mdast-util-gfm-footnote";
import { gfmStrikethroughFromMarkdown } from "mdast-util-gfm-strikethrough";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTaskListItemFromMarkdown } from "mdast-util-gfm-task-list-item";

// ---------------------------------------------------------------------
// GFM SIN AUTOENLACES — incidente del 11 de diciembre
// ---------------------------------------------------------------------
//
// UN USUARIO DE MEDICAVET EN UN MAC NO PODÍA TRABAJAR. En Inicio le
// salía «Esta parte no se pudo mostrar — Invalid regular expression:
// invalid group specifier name». No era su pantalla: era el
// renderizador de Markdown, que el panel del asesor usa en Inicio.
//
// LA CAUSA, EXACTA. `remark-gfm` arrastra
// `mdast-util-gfm-autolink-literal`, que para reconocer un correo
// suelto en el texto construye:
//
//     new RegExp("(?<=^|\\s|\\p{P}|\\p{S})([-.\\w+]+)@([-\\w]+...)", "gu")
//
// Eso es un **lookbehind**. Safari lo soporta recién desde la 16.4;
// antes, construir esa expresión lanza. Y lanza al DIBUJAR, no al
// cargar, así que lo que el usuario ve es una tarjeta rota en medio de
// una pantalla que por lo demás funciona.
//
// No se puede «arreglar» esa expresión: está dentro de una dependencia
// y la escribe ella. Lo que sí se puede es **no cargar esa pieza**.
//
// QUÉ SE PIERDE Y QUÉ NO. `remark-gfm` son cinco cosas: tablas,
// tachado, listas de tareas, notas al pie y **autoenlaces literales**.
// Las cuatro primeras se mantienen, una por una, con las mismas
// extensiones que usa `remark-gfm` por dentro. Lo único que se pierde
// es que un `http://…` o un correo escrito suelto se vuelva enlace
// solo; un enlace escrito como Markdown —`[texto](url)`— sigue
// funcionando igual, porque eso es Markdown normal y no GFM.
//
// Para lo que esto renderiza —respuestas del asesor y documentos de la
// base de conocimiento— es un cambio que nadie nota. Que un médico en
// un Mac no pueda abrir Inicio, sí.
//
// LA REGLA QUE QUEDA, con su verificador
// (`scripts/verificar_regex_safari.mjs`): **ninguna expresión regular
// del paquete que se despacha puede tener lookbehind ni grupos con
// nombre**, vengan de nuestro código o de una dependencia. Se mide
// sobre el bundle construido, que es lo que de verdad llega al
// navegador.
// ---------------------------------------------------------------------

/**
 * Las cuatro extensiones de GFM que sí usamos, sin la de autoenlaces.
 *
 * Es el mismo cableado de `remark-gfm` —empujar extensiones a
 * `micromarkExtensions` y a `fromMarkdownExtensions`— con una pieza
 * menos. No se registra `toMarkdownExtensions` porque acá solo se lee
 * Markdown: nunca se vuelve a serializar.
 */
export function remarkGfmSinAutoenlaces(this: unknown): void {
  const self = this as unknown as Processor;
  const datos = self.data() as {
    micromarkExtensions?: unknown[];
    fromMarkdownExtensions?: unknown[];
  };
  const micromark = (datos.micromarkExtensions ??= []);
  const desdeMarkdown = (datos.fromMarkdownExtensions ??= []);

  micromark.push(gfmTable(), gfmStrikethrough(), gfmTaskListItem(), gfmFootnote());
  desdeMarkdown.push(
    gfmTableFromMarkdown(),
    gfmStrikethroughFromMarkdown(),
    gfmTaskListItemFromMarkdown(),
    gfmFootnoteFromMarkdown()
  );
}
