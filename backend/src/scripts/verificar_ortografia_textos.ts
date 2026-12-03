// Verificador: LOS TEXTOS QUE VE EL USUARIO VAN CON TILDES Y EÑES.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_ortografia_textos.ts
//
// Corre dentro de `npm run antes-del-despliegue`.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE (2026-12-02, reportado por Miguel)
// ---------------------------------------------------------------------
//
// La explicación de «Salud del negocio» que el asesor le muestra al
// usuario decía: «La lectura de fondo de la clinica, ano por ano».
//
// **«Ano» no es «año».** No es un descuido de estilo: en un producto
// que una clínica le muestra a su personal, cambia el significado de la
// frase. El patrón estaba repartido por explicaciones, mensajes de
// error, etiquetas de pantalla y páginas de ayuda.
//
// NO LO VEÍA NADIE porque no rompe nada: compila, pasa los tipos, y el
// que lo escribió lo lee sin notarlo. La única forma de que no vuelva es
// un chequeo.
//
// ---------------------------------------------------------------------
// QUÉ MIRA Y QUÉ NO
// ---------------------------------------------------------------------
//
// Mira las cadenas con espacios y el texto suelto de JSX —ver
// `trozosDeTexto`—, que es lo que ve una persona. NO mira identificadores,
// claves, rutas, SQL ni nombres de clase: una cadena de una sola palabra
// es casi siempre una clave, y «corregirla» rompería comparaciones en
// silencio.
//
// Tampoco mira las palabras ambiguas (`esta`/`está`, `si`/`sí`): las dos
// formas existen y cuál va depende de la frase. Están listadas en
// `ortografia.ts` con el motivo.
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { Hallazgo, hallazgosEn, trozosDeTexto } from "./ortografia";

const BACK = join(__dirname, "..");
const FRONT = "/app/frontend-src";
const AYUDA = "/app/docs-ayuda";

/**
 * Lo que no se revisa, con su motivo.
 *
 * `ortografia.ts` y este archivo contienen las palabras MAL escritas a
 * propósito —son la lista—, así que revisarlos sería pedirles que se
 * corrijan a sí mismos.
 */
const SALTAR = [
  // LOS SCRIPTS NO LOS VE NADIE MÁS QUE NOSOTROS, y sus cadenas son, en
  // buena parte, VALORES ESPERADOS de una aserción o datos sembrados a
  // propósito. «Corregirles» la ortografía cambiaría lo que un
  // verificador compara y lo rompería en silencio, que es exactamente lo
  // contrario de lo que este chequeo viene a hacer.
  "/src/scripts/",
  "node_modules",
  "/dist/",
  ".test.ts",
  "/migrations/",
];

function archivos(dir: string, exts: string[], salida: string[] = []): string[] {
  let entradas: string[];
  try {
    entradas = readdirSync(dir);
  } catch {
    return salida;
  }
  for (const entrada of entradas) {
    const ruta = join(dir, entrada);
    if (statSync(ruta).isDirectory()) archivos(ruta, exts, salida);
    else if (exts.some((e) => entrada.endsWith(e))) salida.push(ruta);
  }
  return salida;
}

interface Falla {
  archivo: string;
  linea: number;
  hallazgo: Hallazgo;
}

function revisar(ruta: string): Falla[] {
  const fuente = readFileSync(ruta, "utf8");
  const fallas: Falla[] = [];
  for (const trozo of trozosDeTexto(fuente, ruta.endsWith('.tsx'))) {
    for (const h of hallazgosEn(trozo.texto)) {
      const linea = fuente.slice(0, trozo.desde).split("\n").length;
      fallas.push({ archivo: ruta, linea, hallazgo: h });
    }
  }
  return fallas;
}

function main(): void {
  const lista = [
    ...archivos(BACK, [".ts"]),
    ...archivos(FRONT, [".ts", ".tsx"]),
    ...archivos(AYUDA, [".md"]),
  ].filter((r) => !SALTAR.some((s) => r.replace(/\\/g, "/").includes(s)));

  const fallas: Falla[] = [];
  for (const ruta of lista) fallas.push(...revisar(ruta));

  console.log(`Archivos revisados: ${lista.length}`);

  if (fallas.length === 0) {
    console.log("\n[OK] Todos los textos visibles tienen sus tildes y sus eñes.");
    return;
  }

  // Agrupado por palabra: es lo que dice qué corregir primero.
  const porPalabra = new Map<string, number>();
  for (const f of fallas) {
    const clave = f.hallazgo.palabra.toLowerCase();
    porPalabra.set(clave, (porPalabra.get(clave) ?? 0) + 1);
  }

  console.log(`\n[FALLO] ${fallas.length} texto(s) visible(s) sin tilde o sin eñe.\n`);
  console.log("Las palabras, por cantidad:");
  for (const [palabra, n] of [...porPalabra.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) {
    console.log(`  ${String(n).padStart(5)}  ${palabra}`);
  }
  console.log("\nLos primeros 25 casos:");
  for (const f of fallas.slice(0, 25)) {
    const corto = f.archivo.replace(/\\/g, "/").replace(/^.*\/(src|docs-ayuda)\//, "$1/");
    console.log(`  ${corto}:${f.linea}  «${f.hallazgo.palabra}» → «${f.hallazgo.correcta}»`);
    console.log(`       ${f.hallazgo.contexto}`);
  }
  process.exit(1);
}

main();
