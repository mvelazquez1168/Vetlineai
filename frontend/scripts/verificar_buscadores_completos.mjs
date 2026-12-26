// NINGÚN BUSCADOR FILTRA EN MEMORIA UNA LISTA RECORTADA
//
//   node scripts/verificar_buscadores_completos.mjs
//
// Entra en `npm run build`.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// El 2026-12-24 Fiorela no podía cobrar «CANIS FULL 11-25KG». El
// producto existía, estaba activo y tenía 1 004 de existencia: la
// pantalla de cobro se traía los **primeros 100 productos** al entrar y
// después filtraba esas cien filas en memoria. Medicavet tiene **1 409**,
// y ese producto es el 202 por orden alfabético.
//
// De 1 409 productos, la caja podía cobrar 100. Los otros 1 309 no
// existían para el buscador **y no había ningún aviso**: el cajero
// escribía el nombre correcto y la lista salía vacía.
//
// El patrón es fácil de escribir sin darse cuenta —«traigo la lista y
// filtro»— y es invisible mientras el catálogo de pruebas sea chico.
// Solo aparece en la clínica que tiene mil productos, que es justamente
// la que paga.
//
// ---------------------------------------------------------------------
// LAS DOS FORMAS QUE SE PROHÍBEN
// ---------------------------------------------------------------------
//
//   1. pedir con un tope (`porPagina`, `limite`) y después filtrar esa
//      misma lista por texto;
//   2. alimentar las `options` de un selector con esa misma lista: lo
//      que no entró en el tope no se puede elegir nunca.
//
// NO se prohíbe el tope en sí: una tabla paginada lo necesita, y un
// buscador que manda su término al servidor puede recortar la respuesta
// mientras diga cuántos hay. Lo que se prohíbe es **recortar el universo
// y después buscar sobre lo recortado**.
//
// SE SIGUE LA VARIABLE, NO EL ARCHIVO. Casi todas estas pantallas tienen
// además un selector de bodega o de motivo —listas cortas y completas—,
// así que mirar «hay un tope y hay un Select» marcaba pantallas sanas.
// Lo que se mira es si la lista que alimenta el buscador o el selector
// es LA RECORTADA, siguiendo el `setX(...)` que guarda esa respuesta.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const RAIZ = "src";

function archivos(dir) {
  const salida = [];
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) salida.push(...archivos(ruta));
    else if (/\.tsx?$/.test(nombre)) salida.push(ruta);
  }
  return salida;
}

/** El archivo sin comentarios: una explicación no es código. */
function soloCodigo(fuente) {
  return fuente
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
}

/** Los estados que reciben una respuesta traída CON TOPE y sin término. */
function estadosRecortados(codigo) {
  const nombres = new Set();
  const topes = /\{[^{}]*\b(?:porPagina|limite|limit)\s*:\s*\d+[^{}]*\}/g;
  for (const m of codigo.matchAll(topes)) {
    // Con `q` en la misma llamada el tope es el de una RESPUESTA, no el
    // de un universo: eso es un buscador bien hecho.
    if (/\bq\b\s*[:,]/.test(m[0])) continue;
    // LA VENTANA TERMINA DONDE EMPIEZA LA LLAMADA SIGUIENTE.
    //
    // Sin esto, el `setBodegas` de la consulta de al lado quedaba
    // atribuido al tope de la anterior y el verificador marcaba una
    // pantalla sana: las bodegas se traen enteras. Un verificador que
    // grita donde no hay nada enseña a ignorarlo.
    let fin = codigo.length;
    const siguiente = /[A-Za-z]Api\s*\r?\n?\s*\./g;
    siguiente.lastIndex = m.index + m[0].length;
    const s = siguiente.exec(codigo);
    if (s) fin = s.index;
    const despues = codigo.slice(m.index, Math.min(fin, m.index + 600));
    for (const set of despues.matchAll(/set([A-Z][\w$]*)\s*\(/g)) {
      nombres.add(set[1][0].toLowerCase() + set[1].slice(1));
    }
  }
  return nombres;
}

let ok = true;
const hallazgos = [];

for (const ruta of archivos(RAIZ)) {
  const codigo = soloCodigo(readFileSync(ruta, "utf8"));
  for (const nombre of estadosRecortados(codigo)) {
    const n = nombre.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const filtraPorTexto =
      new RegExp(`\\b${n}\\s*\\r?\\n?\\s*\\.filter\\(`).test(codigo) &&
      /\.toLowerCase\(\)\.includes\(/.test(codigo);
    const alimentaSelector = new RegExp(
      `options=\\{\\s*${n}\\s*\\r?\\n?\\s*\\.map\\(`
    ).test(codigo);
    if (filtraPorTexto || alimentaSelector) {
      hallazgos.push({
        ruta,
        motivo: filtraPorTexto
          ? `«${nombre}» se trae con tope y después se filtra por texto`
          : `«${nombre}» se trae con tope y alimenta las options de un selector`,
      });
      ok = false;
    }
  }
}

console.log("Ningún buscador filtra en memoria una lista recortada\n");
if (hallazgos.length === 0) {
  console.log("  OK   ninguna pantalla recorta el universo y después busca sobre lo recortado");
} else {
  for (const h of hallazgos) {
    console.log(`  FALLO ${h.ruta}`);
    console.log(`        ${h.motivo}`);
  }
  console.log("");
  console.log("  Qué hacer: que el buscador mande el término al SERVIDOR y éste devuelva");
  console.log("  lo que coincide, diciendo cuántos hay en total si recorta la respuesta.");
  console.log("  Los dos patrones ya resueltos: `ventasApi.buscarCatalogo` para la caja y");
  console.log("  `components/inventario/ElegirProducto` para elegir un producto.");
}

console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${hallazgos.length} hallazgo(s)`);
process.exit(ok ? 0 : 1);
