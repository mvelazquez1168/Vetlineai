// Verificador de las tarjetas de indicadores — node puro, sin dependencias.
//
//   docker compose exec frontend node scripts/verificar_tarjetas_con_color.mjs
//
// POR QUÉ EXISTE. El 2026-11-28 Miguel reportó que las tarjetas de la
// ficha del propietario estaban en blanco y negro, y la causa no fue que
// el componente común no supiera teñirse: fue que esa pantalla NO USABA
// el componente común. Tenía su propio `Dato` de catorce líneas. En
// Finanzas pasaba la otra mitad del problema: usaba `KpiCard` en sus
// catorce tarjetas y no le pasaba ningún color, así que las catorce
// salían con el primario del tema.
//
// Las dos cosas son invisibles leyendo el componente común, y las dos
// vuelven en la próxima pantalla que alguien escriba. Así que se
// comprueban:
//
//   1. NADIE SE FABRICA SU PROPIA TARJETA. Se busca el patrón —una
//      etiqueta chica en mayúsculas seguida de un número grande en
//      negrita— fuera del componente común.
//   2. TODA `KpiCard` DECLARA DE DÓNDE SALE SU COLOR: `metrica`,
//      `modulo` o `estado`. Sin ninguno de los tres la tarjeta queda
//      gris, que es exactamente el defecto reportado.
//
// Las dos reglas tienen escape, y el escape es explícito y con motivo:
// las listas de abajo. Una excepción sin motivo escrito no entra.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const RAIZ = "src";

// Archivos donde el patrón de «etiqueta chica + número grande» es
// legítimo y no es una tarjeta de indicador.
// La clave es la ruta, o «ruta:línea» cuando lo que no es una tarjeta
// es un bloque puntual y el resto del archivo sí hay que revisarlo.
const SIN_REVISAR_PROPIAS = new Map([
  ["src/components/ui/KpiCard.tsx", "es el componente común"],
  [
    "src/pages/admin/PlanConsumo.tsx:95",
    "es la cabecera del plan —etiqueta y NOMBRE del plan—, no un indicador",
  ],
  ["src/pages/dev/Muestrario.tsx", "el muestrario dibuja ejemplos a propósito"],
  [
    "src/pages/VerificarCertificado.tsx",
    "página pública sin sesión: son los datos del certificado, no indicadores",
  ],
  [
    "src/pages/admin/RolesPermisos.tsx",
    "es el encabezado de una tabla de permisos, no una tarjeta",
  ],
  [
    "src/pages/publico/ReferidoPublico.tsx",
    "página pública sin sesión: el número grande es el CÓDIGO de referido " +
      "que hay que mencionar en la clínica, no un indicador medido; y una " +
      "KpiCard allí tomaría colores del tema, que en una página sin sesión " +
      "no está cargado",
  ],
]);

// Tarjetas que a propósito no declaran color.
const SIN_COLOR_A_PROPOSITO = new Map([
  ["src/pages/dev/Muestrario.tsx", "muestra justamente la variante sin color"],
]);

let fallas = 0;
const falla = (msg) => {
  console.log(`  FALLA  ${msg}`);
  fallas++;
};

function archivos(dir) {
  const salida = [];
  for (const entrada of readdirSync(dir)) {
    const ruta = join(dir, entrada).replace(/\\/g, "/");
    if (statSync(ruta).isDirectory()) salida.push(...archivos(ruta));
    else if (/\.tsx$/.test(ruta)) salida.push(ruta);
  }
  return salida;
}

const todos = archivos(RAIZ);

// ---------------------------------------------------------------------
console.log("1. Nadie se fabrica su propia tarjeta de indicador");
// ---------------------------------------------------------------------
// El patrón: una etiqueta en mayúsculas con `text-text-muted` y, dentro
// de las cinco líneas siguientes, un número grande en negrita. Es la
// firma de una tarjeta de indicador hecha a mano.
const ETIQUETA = /uppercase[^"'`]*text-text-muted|text-text-muted[^"'`]*uppercase/;
const NUMERO_GRANDE = /text-(lg|xl|2xl|3xl)\s+font-bold|font-bold[^"'`]*text-(lg|xl|2xl|3xl)/;
// Y la tercera condición, la que separa una TARJETA de un simple
// encabezado seguido de un número: que haya un contenedor de tarjeta
// abierto justo arriba. Sin esto el verificador marcaba el título de la
// página pública de la firma y una sección del panel del caso, que no
// son tarjetas de indicador.
const CONTENEDOR = /<Card|rounded-(lg|xl|2xl|3xl)/;

for (const ruta of todos) {
  if (SIN_REVISAR_PROPIAS.has(ruta)) continue;
  const lineas = readFileSync(ruta, "utf8").split("\n");
  for (let i = 0; i < lineas.length; i++) {
    if (!ETIQUETA.test(lineas[i])) continue;
    if (SIN_REVISAR_PROPIAS.has(ruta + ":" + (i + 1))) continue;
    const ventana = lineas.slice(i + 1, i + 6).join("\n");
    const arriba = lineas.slice(Math.max(0, i - 3), i).join("\n");
    if (NUMERO_GRANDE.test(ventana) && CONTENEDOR.test(arriba)) {
      falla(
        `${ruta}:${i + 1} parece una tarjeta de indicador hecha a mano. ` +
          `Use <KpiCard> (components/ui/KpiCard.tsx) o declare la excepción con su motivo.`
      );
    }
  }
}
if (fallas === 0) console.log("  OK     ninguna pantalla reimplementa la tarjeta");

// ---------------------------------------------------------------------
console.log("\n2. Toda KpiCard declara de dónde sale su color");
// ---------------------------------------------------------------------
let tarjetas = 0;
let conColor = 0;
const fallasAntes = fallas;

for (const ruta of todos) {
  const texto = readFileSync(ruta, "utf8");
  if (!texto.includes("<KpiCard")) continue;
  // Cada uso, desde `<KpiCard` hasta su cierre. Sirven las dos formas:
  // `<KpiCard ... />` y `<KpiCard>...</KpiCard>` (hoy no se usa, pero
  // el verificador no tiene por qué saberlo).
  // El separador lleva el límite de palabra: sin él, `KpiCardProps[...]`
  // dentro del propio componente se contaba como un uso.
  const usos = texto.split(/<KpiCard(?![A-Za-z])/).slice(1);
  for (const uso of usos) {
    const cierre = uso.indexOf("/>");
    const cuerpo = cierre >= 0 ? uso.slice(0, cierre) : uso.slice(0, 600);
    tarjetas++;
    const declara = /\b(metrica|modulo|estado)=/.test(cuerpo);
    if (declara) {
      conColor++;
    } else if (!SIN_COLOR_A_PROPOSITO.has(ruta)) {
      const titulo = cuerpo.match(/titulo=\{?"([^"]*)"/);
      falla(
        `${ruta}: la tarjeta «${titulo?.[1] ?? "sin título"}» no declara ` +
          `metrica, modulo ni estado, así que queda gris.`
      );
    }
  }
}
console.log(`  ${conColor} de ${tarjetas} tarjetas declaran su color`);
if (fallas === fallasAntes) console.log("  OK     todas las tarjetas tienen de dónde tomar color");

console.log(fallas === 0 ? "\nTODO OK" : `\n${fallas} FALLA(S)`);
process.exit(fallas === 0 ? 0 : 1);
