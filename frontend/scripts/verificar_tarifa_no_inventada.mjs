// NINGUNA PANTALLA INVENTA LA TARIFA DE IMPUESTO
//
//   node scripts/verificar_tarifa_no_inventada.mjs
//
// Entra en `npm run build`.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// El 2026-12-27 Medicavet Pruebas cobró «GROOMING COMPLETO» —estética,
// 13 %— con IVA al **4 %**: ₡12 608,85 en vez de ₡13 700,00. El código
// de la caja estaba bien: lee la tarifa del catálogo y nada más. Lo que
// estaba mal era el catálogo, y lo que lo llenó mal fue **la pantalla**.
//
//   · `Servicios.tsx` nacía con `codigoTarifaIva: "04"` y, al abrir un
//     servicio sin tarifa, mostraba «4 %» igual. Nadie la elegía: la
//     pantalla la ponía y el guardado la grababa.
//   · `ProductoEditor.tsx` hacía lo mismo con `"08"`.
//
// Dos pantallas hermanas inventando tarifas **distintas** para el mismo
// campo fiscal. La tarifa la determina el CABYS del bien o servicio, o
// la persona que la elige. Un formulario, nunca.
//
// Una tarifa inventada no se ve: el campo aparece lleno y con un valor
// plausible. Solo se descubre cuando un cliente paga de menos —o la
// clínica le declara de menos a Hacienda, que es peor—.
//
// ---------------------------------------------------------------------
// QUÉ SE PROHÍBE, Y QUÉ NO
// ---------------------------------------------------------------------
//
// **Prohibido**: escribir por omisión una tarifa que NO sea la general
// —`04`, `02`, `03`, `07`, `09`, `10`…—. Son regímenes especiales:
// tarifa reducida de servicios de salud, canasta básica, exenciones.
// Asumir uno de ellos es cobrarle de menos al cliente **y declararle de
// menos a Hacienda**, que es lo que no se ve y se paga.
//
// **Permitido, y a propósito**: `"08"`, la general, fuera del catálogo.
// Es el mismo piso que el backend ya documenta en
// `TARIFA_IVA_POR_OMISION` (`backend/src/ventas/cuentas.ts`) y por las
// mismas tres razones: es lo que el comprobante declara, una línea sin
// impuesto hace que Hacienda rechace el documento, y cobrar de más es
// visible y se corrige. Las pantallas de emisión y de captura manual lo
// usan así.
//
// En el **catálogo** —productos y servicios, que es de donde la caja
// toma la tarifa— no se admite ningún piso: el campo queda vacío,
// porque ahí «falta» es un dato que alguien tiene que completar, no un
// supuesto que se arrastra a cada venta futura.
//
// NO se prohíbe el `value=` de una opción de un `<Select>` —esa es la
// lista de tarifas, que tiene que existir— ni la tarifa que sugiere el
// buscador de CABYS, que es justamente la fuente correcta.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const RAIZ = "src";

/** La general. El único piso admitido, y solo fuera del catálogo. */
const GENERAL = "08";

/** De acá sale la tarifa de cada venta: un piso se arrastraría a todas. */
const ES_CATALOGO = /(Servicios|ProductoEditor)\.tsx$/;

function archivos(dir) {
  const salida = [];
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) salida.push(...archivos(ruta));
    else if (/\.tsx?$/.test(nombre)) salida.push(ruta);
  }
  return salida;
}

/** El archivo sin comentarios: una explicación no asigna nada. */
function soloCodigo(fuente) {
  return fuente
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
}

// `codigoTarifaIva: "08"`, `codigo_tarifa_iva ?? "04"`,
// `String(x.codigo_tarifa_iva ?? "08")`, `= "04"` sobre ese campo.
const ASIGNA = /codigo_?[Tt]arifa_?[Ii]va\s*(?::|\?\?|=|\|\|)\s*"(\d{2})"/g;

let ok = true;
const hallazgos = [];

for (const ruta of archivos(RAIZ)) {
  const codigo = soloCodigo(readFileSync(ruta, "utf8"));
  const enCatalogo = ES_CATALOGO.test(ruta);
  ASIGNA.lastIndex = 0;
  for (const m of codigo.matchAll(ASIGNA)) {
    const esGeneral = m[1] === GENERAL;
    // Fuera del catálogo, la general es el piso documentado: pasa.
    if (esGeneral && !enCatalogo) continue;
    hallazgos.push({
      ruta,
      linea: codigo.slice(0, m.index).split("\n").length,
      texto: m[0].trim(),
      motivo: enCatalogo
        ? "es el catálogo: de acá sale la tarifa de cada venta, y un piso se arrastra a todas"
        : `la tarifa ${m[1]} es un régimen especial, no la general: asumirla declara de menos`,
    });
    ok = false;
  }
}

console.log("Ninguna pantalla inventa la tarifa de impuesto\n");
if (hallazgos.length === 0) {
  console.log("  OK   el catálogo no pone tarifa por omisión, y nadie asume un régimen especial");
} else {
  for (const h of hallazgos) {
    console.log(`  FALLO ${h.ruta}:${h.linea}`);
    console.log(`        ${h.texto}  ← ${h.motivo}`);
  }
  console.log("");
  console.log("  Qué hacer: en el catálogo, dejar el campo VACÍO — la tarifa la sugiere el");
  console.log("  buscador de CABYS al elegir el código, o la elige la persona, y vacío");
  console.log("  significa «falta». Fuera del catálogo, si hace falta un piso, el único");
  console.log("  admitido es la general «08», el mismo que documenta");
  console.log("  TARIFA_IVA_POR_OMISION en backend/src/ventas/cuentas.ts.");
}

console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${hallazgos.length} hallazgo(s)`);
process.exit(ok ? 0 : 1);
