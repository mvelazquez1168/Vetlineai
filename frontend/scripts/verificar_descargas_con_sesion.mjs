import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

// ---------------------------------------------------------------------
// NINGUNA DESCARGA DEPENDE DE UN ENLACE DIRECTO A LA API
//   node scripts/verificar_descargas_con_sesion.mjs
//
// Corre dentro de `npm run build`, con los demás verificadores.
//
// ---------------------------------------------------------------------
// QUÉ DEFECTO IMPIDE
// ---------------------------------------------------------------------
//
// Medido en producción el 8 de diciembre: Inventario → Toma física →
// «Descargar la planilla» era un `<a href="/api/…/planilla.xlsx">`. Un
// enlace **no manda la cabecera Authorization**, así que el navegador
// abría la API en una pestaña y mostraba `{"error":"No autenticado.
// Falta el token."}`.
//
// Es un defecto que no se nota al escribirlo —el enlace es la forma más
// corta de poner un botón de descarga— y solo aparece cuando alguien lo
// aprieta. Por eso hace falta un verificador y no un comentario: el
// próximo que escriba un `<a href>` a la API lo va a hacer de buena fe.
//
// ---------------------------------------------------------------------
// QUÉ SE PERMITE
// ---------------------------------------------------------------------
//
//   · `descargarConSesion(...)` y `apiFetchFile(...)`, que mandan el
//     token y guardan el blob.
//   · `window.open` de una **URL de objeto** (`URL.createObjectURL`) o
//     de una URL externa: ahí no hay token que mandar.
//   · La app del cliente (`src/cliente/`), que tiene su propio camino
//     autenticado y pasa rutas de API a sus ayudantes, no a un `href`.
// ---------------------------------------------------------------------

const RAIZ = new URL("../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

/** La app del cliente tiene sus propios ayudantes autenticados. */
const EXENTOS = [join("src", "cliente")];

function archivos(dir) {
  const salida = [];
  for (const nombre of readdirSync(dir)) {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) salida.push(...archivos(ruta));
    else if (/\.tsx?$/.test(nombre)) salida.push(ruta);
  }
  return salida;
}

const problemas = [];

for (const ruta of archivos(RAIZ)) {
  if (EXENTOS.some((e) => ruta.includes(e))) continue;
  const texto = readFileSync(ruta, "utf8");
  const lineas = texto.split("\n");

  lineas.forEach((linea, i) => {
    const n = i + 1;
    // Un comentario que MENCIONA una ruta de API no es una descarga.
    const limpia = linea.replace(/^\s*(\/\/|\*|\/\*).*/, "");
    if (limpia.trim() === "") return;

    // 1. href hacia /api/, escrito como texto o armado por un ayudante
    //    que devuelve una ruta (`rutaDeLaPlanilla`, `urlDe…`).
    if (/href=\{?["'`]?[^"'`}]*\/api\//.test(limpia)) {
      problemas.push({ ruta, n, linea: linea.trim(), que: "href hacia /api/" });
    }
    if (/href=\{[^}]*\b(ruta|url|enlace)[A-Z][A-Za-z]*\(/.test(limpia)) {
      problemas.push({
        ruta,
        n,
        linea: linea.trim(),
        que: "href armado por un ayudante de ruta — use descargarConSesion",
      });
    }

    // 2. window.open hacia /api/
    if (/window\.open\(\s*[`"'][^`"']*\/api\//.test(limpia)) {
      problemas.push({ ruta, n, linea: linea.trim(), que: "window.open hacia /api/" });
    }
    if (/window\.open\(\s*`[^`]*\$\{[^}]*\}[^`]*`/.test(limpia) && /\/api\//.test(limpia)) {
      problemas.push({ ruta, n, linea: linea.trim(), que: "window.open hacia /api/ interpolada" });
    }
  });
}

if (problemas.length > 0) {
  console.error("\nDESCARGAS QUE ABREN LA API SIN SESIÓN:\n");
  for (const p of problemas) {
    console.error(`   ${p.ruta.replace(RAIZ, "src")}:${p.n}`);
    console.error(`      ${p.que}`);
    console.error(`      ${p.linea.slice(0, 110)}`);
  }
  console.error(
    "\nUn enlace directo no manda el token: el navegador abre la API y muestra\n" +
      "«No autenticado». Use `descargarConSesion(ruta, nombreSiFalta)` de\n" +
      "`lib/descargas.ts`, que pide el archivo con la sesión y lo guarda.\n"
  );
  process.exit(1);
}

console.log("descargas con sesión: ningún enlace directo a /api/");
