// ---------------------------------------------------------------------
// LA COMPROBACION DEL ARCHIVO TERMINADO
//
// El generador ya comprueba los enlaces contra las anclas que CREE que
// escribio. Esto es distinto: abre el HTML de verdad en un navegador y
// comprueba lo que pasa al tocarlo.
//
//   1. ENLACES — cada `href="#..."` del archivo tiene su elemento.
//      Se hace en el DOM, que es donde el enlace se rompe de verdad.
//   2. NAVEGACION — un capitulo se abre y el que estaba se esconde.
//   3. BUSCADOR — se escribe una palabra, salen resultados, y al
//      elegir uno la palabra queda RESALTADA, que es lo que el prompt
//      pide. Se cuenta el <mark>.
//   4. IMPRESION — el archivo se mira con la hoja de impresion puesta.
//   5. CELULAR — 390 px de ancho, que es un telefono comun, y se
//      comprueba que NO haya desplazamiento horizontal.
//
// Deja las capturas en docs/manual/comprobacion/ para que la revision
// se pueda mirar, no solo leer.
//
//   node fuente/comprobar-html.mjs
// ---------------------------------------------------------------------
import { chromium } from "playwright-core";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..");
const ARCHIVO = join(RAIZ, "manual-de-usuario-vetline-clinic.html");
const SALIDA = join(RAIZ, "comprobacion");

function ejecutableChromium() {
  const base = join(process.env.LOCALAPPDATA ?? "", "ms-playwright");
  if (!existsSync(base)) return undefined;
  const candidatos = readdirSync(base)
    .filter((d) => d.startsWith("chromium"))
    .map((d) => ({ d, v: Number(d.split("-").pop()) }))
    .sort((a, b) => b.v - a.v);
  for (const c of candidatos) {
    for (const rel of [
      "chrome-headless-shell-win64/chrome-headless-shell.exe",
      "chrome-win/chrome.exe",
    ]) {
      const p = join(base, c.d, rel);
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

if (!existsSync(SALIDA)) mkdirSync(SALIDA, { recursive: true });

const problemas = [];
const nota = (s) => console.log("  " + s);
const fallar = (s) => {
  problemas.push(s);
  console.log("  FALLA: " + s);
};

const navegador = await chromium.launch({ headless: true, executablePath: ejecutableChromium() });
const contexto = await navegador.newContext({
  viewport: { width: 1280, height: 1000 },
  locale: "es-CR",
  reducedMotion: "reduce",
});
const pagina = await contexto.newPage();
const errores = [];
pagina.on("pageerror", (e) => errores.push(String(e)));
pagina.on("console", (m) => {
  if (m.type() === "error") errores.push(m.text().slice(0, 200));
});

await pagina.goto(pathToFileURL(ARCHIVO).href, { waitUntil: "load", timeout: 120000 });
await pagina.waitForTimeout(1500);

// --- 1. Enlaces -------------------------------------------------------
console.log("\n1. Enlaces");
const rotos = await pagina.evaluate(() => {
  const malos = [];
  const vistos = new Set();
  for (const a of document.querySelectorAll('a[href^="#"]')) {
    const href = a.getAttribute("href");
    if (href === "#" || vistos.has(href)) continue;
    vistos.add(href);
    const id = decodeURIComponent(href.slice(1));
    // Las anclas del manual son «capitulo.ancla»: el destino real es
    // la parte de la derecha, y el capitulo es el contenedor.
    const partes = id.split(".");
    const objetivo = partes.length > 1 ? partes.slice(1).join(".") : id;
    if (!document.getElementById(objetivo) && !document.getElementById(id)) malos.push(href);
  }
  return malos;
});
const totalEnlaces = await pagina.locator('a[href^="#"]').count();
if (rotos.length) rotos.forEach((r) => fallar("enlace sin destino: " + r));
else nota(totalEnlaces + " enlaces internos, todos con destino en el DOM");

// --- 2. Navegacion ----------------------------------------------------
console.log("\n2. Navegación entre capítulos");
await pagina.click('#indice a[data-capitulo="caja"]');
await pagina.waitForTimeout(700);
const visible = await pagina.evaluate(() => {
  const vis = [...document.querySelectorAll("section.capitulo")].filter(
    (s) => s.offsetParent !== null
  );
  return vis.map((s) => s.id);
});
if (visible.length === 1 && visible[0] === "caja") nota("se abre «caja» y se esconde lo demás");
else fallar("al abrir «caja» quedaron visibles: " + (visible.join(", ") || "ninguno"));

// --- 3. Buscador ------------------------------------------------------
console.log("\n3. Buscador");
await pagina.fill("#busqueda", "arqueo");
await pagina.waitForTimeout(900);
const nResultados = await pagina.locator("#resultados a, #resultados li").count();
if (nResultados > 0) nota(nResultados + " resultados para «arqueo»");
else fallar("el buscador no devolvió resultados para «arqueo»");

const conMarca = await pagina.locator("#resultados mark").count();
nota(conMarca + " resultados muestran la palabra resaltada en su vista previa");

await pagina.locator("#resultados a").first().click();
await pagina.waitForTimeout(1200);
const marcas = await pagina.locator("mark.hallazgo").count();
if (marcas > 0) nota(marcas + " coincidencias resaltadas en el capítulo, al llegar desde el buscador");
else fallar("al elegir un resultado, la palabra no quedó resaltada");
const cuenta = await pagina.locator("#cuenta-coincidencias").innerText();
nota("la barra de coincidencias dice «" + cuenta.trim() + "»");
await pagina.screenshot({ path: join(SALIDA, "buscador.png") });

// --- 4. Impresión -----------------------------------------------------
console.log("\n4. Impresión");
await pagina.emulateMedia({ media: "print" });
await pagina.waitForTimeout(600);
const enImpresion = await pagina.evaluate(() => {
  const oculto = (sel) => {
    const e = document.querySelector(sel);
    if (!e) return "no existe";
    return getComputedStyle(e).display === "none" ? "oculto" : "visible";
  };
  return {
    indice: oculto("#indice"),
    barra: oculto("header.barra"),
    portada: oculto(".portada-impresion"),
    capitulos: [...document.querySelectorAll("section.capitulo")].filter(
      (s) => getComputedStyle(s).display !== "none"
    ).length,
  };
});
nota("índice " + enImpresion.indice + ", barra " + enImpresion.barra + ", portada de impresión " + enImpresion.portada);
if (enImpresion.capitulos < 50)
  fallar("al imprimir solo saldrían " + enImpresion.capitulos + " capítulos: deberían salir todos");
else nota(enImpresion.capitulos + " capítulos visibles al imprimir (sale el manual entero)");
await pagina.screenshot({ path: join(SALIDA, "impresion.png"), fullPage: false });
await pagina.emulateMedia({ media: "screen" });

// --- 5. Celular -------------------------------------------------------
console.log("\n5. Celular");
const movil = await contexto.newPage();
await movil.setViewportSize({ width: 390, height: 844 });
await movil.goto(pathToFileURL(ARCHIVO).href, { waitUntil: "load", timeout: 120000 });
await movil.waitForTimeout(1500);
const desborde = await movil.evaluate(() => ({
  ancho: document.documentElement.scrollWidth,
  visor: document.documentElement.clientWidth,
  indice: getComputedStyle(document.getElementById("indice")).display,
  boton: getComputedStyle(document.getElementById("boton-menu")).display,
}));
if (desborde.ancho > desborde.visor + 1)
  fallar("la página se desplaza en horizontal: " + desborde.ancho + " px en un visor de " + desborde.visor);
else nota("sin desplazamiento horizontal a 390 px");
nota("el botón del menú está «" + desborde.boton + "» y el índice, «" + desborde.indice + "»");
await movil.screenshot({ path: join(SALIDA, "celular.png") });

// Una tabla ancha: tiene que desplazarse ella, no la página.
await movil.click('#boton-menu');
await movil.waitForTimeout(500);
await movil.click('#indice a[data-capitulo="personal"]');
await movil.waitForTimeout(1200);
const tablas = await movil.evaluate(() => {
  const malas = [];
  for (const t of document.querySelectorAll("section.capitulo:not([hidden]) table")) {
    const caja = t.parentElement;
    if (t.scrollWidth > caja.clientWidth + 1 && getComputedStyle(caja).overflowX !== "auto") {
      malas.push(t.scrollWidth + " px en " + caja.clientWidth);
    }
  }
  return malas;
});
if (tablas.length) tablas.forEach((t) => fallar("tabla que desborda sin poder desplazarse: " + t));
else nota("las tablas anchas se desplazan dentro de su caja");
await movil.screenshot({ path: join(SALIDA, "celular-tabla.png") });

if (errores.length) {
  console.log("\nErrores de consola:");
  for (const e of errores.slice(0, 8)) console.log("  " + e);
}

await navegador.close();

console.log(
  "\n" +
    (problemas.length === 0
      ? "Todo en verde. Capturas en docs/manual/comprobacion/."
      : problemas.length + " problema(s).")
);
process.exit(problemas.length ? 1 : 0);
