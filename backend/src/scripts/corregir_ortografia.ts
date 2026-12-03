// Corrector: PONE LAS TILDES Y LAS EÑES en los textos que ve el usuario.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/corregir_ortografia.ts [--aplicar]
//
// Sin `--aplicar` solo dice qué cambiaría. Es una pasada mecánica sobre
// cientos de archivos: mirar primero no es una formalidad.
//
// USA LA MISMA LISTA Y EL MISMO RECORRIDO QUE EL VERIFICADOR
// (`ortografia.ts`). Si fueran dos, el corrector arreglaría un conjunto
// y el verificador exigiría otro.
//
// NO TOCA: identificadores, claves, rutas, SQL, nombres de clase,
// interpolaciones, marcadores `{{…}}`, los contratos JSON de los prompts
// ni los scripts (ver el motivo en el verificador).
import { readdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { join } from "path";
import { corregirTrozo, trozosDeTexto } from "./ortografia";

const APLICAR = process.argv.includes("--aplicar");
const BACK = join(__dirname, "..");
const FRONT = "/app/frontend-src";
const AYUDA = "/app/docs-ayuda";
const SALTAR = ["/src/scripts/", "node_modules", "/dist/", ".test.ts", "/migrations/"];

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

/**
 * Reemplaza de atrás para adelante.
 *
 * Los desplazamientos de `trozosDeTexto` son del texto ORIGINAL: si se
 * reemplazara de adelante hacia atrás, el primer cambio de largo
 * correría todos los demás y el segundo reemplazo caería en el lugar
 * equivocado. Es el defecto clásico de editar por posición.
 */
function corregirArchivo(ruta: string): { cambios: number; nuevo: string } {
  const original = readFileSync(ruta, "utf8");
  const trozos = trozosDeTexto(original, ruta.endsWith('.tsx')).sort((a, b) => b.desde - a.desde);
  let texto = original;
  let cambios = 0;
  for (const t of trozos) {
    const crudo = original.slice(t.desde, t.hasta);
    const corregido = corregirTrozo(crudo);
    if (corregido === crudo) continue;
    cambios += 1;
    texto = texto.slice(0, t.desde) + corregido + texto.slice(t.hasta);
  }
  return { cambios, nuevo: texto };
}

function main(): void {
  const lista = [
    ...archivos(BACK, [".ts"]),
    ...archivos(FRONT, [".ts", ".tsx"]),
    ...archivos(AYUDA, [".md"]),
  ].filter((r) => !SALTAR.some((s) => r.replace(/\\/g, "/").includes(s)));

  let archivosTocados = 0;
  let totalCambios = 0;
  const porArea = new Map<string, number>();

  for (const ruta of lista) {
    const { cambios, nuevo } = corregirArchivo(ruta);
    if (cambios === 0) continue;
    archivosTocados += 1;
    totalCambios += cambios;
    const area = ruta.includes("frontend-src")
      ? "frontend"
      : ruta.includes("docs-ayuda")
        ? "docs/ayuda"
        : "backend";
    porArea.set(area, (porArea.get(area) ?? 0) + cambios);
    if (APLICAR) writeFileSync(ruta, nuevo, "utf8");
  }

  console.log(`${APLICAR ? "CORREGIDOS" : "SE CORREGIRÍAN"}: ${totalCambios} texto(s) en ${archivosTocados} archivo(s).`);
  for (const [area, n] of [...porArea.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(n).padStart(5)}  ${area}`);
  }
  if (!APLICAR) console.log("\nNada se escribió. Para aplicarlo: --aplicar");
}

main();
