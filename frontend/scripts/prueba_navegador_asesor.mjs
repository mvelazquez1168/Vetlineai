// Prueba en NAVEGADOR del urgente del asesor contextual (2026-12-01).
//
//   node prueba_navegador.mjs
//
// Lo que verifica, con capturas:
//   1. en Reportes > Ventas > Tendencia, la pregunta que no devolvia
//      nada ahora devuelve el recorrido de la pestaña;
//   2. el aviso de contexto dice el nombre legible, no la ruta;
//   3. el panel a un tercio NO tapa el contenido;
//   4. el modo expandido;
//   5. el eje Y del grafico de Tendencia, con el formato corto;
//   6. el tema oscuro.
import playwright from "file:///C:/Users/Miguel/AppData/Local/npm-cache/_npx/ad9a3fdbcad992c6/node_modules/playwright-core/index.js";
const { chromium } = playwright;

const BASE = "http://localhost:5174";
const CORREO = "probe-navegador@probe.test";
const CLAVE = "Navegador2026!";
const SALIDA = process.env.SALIDA ?? ".";

const PREGUNTA = "explicame en lenguaje sencillo no tecnico la informacion de la pantalla";

function log(...a) {
  console.log("[navegador]", ...a);
}

// El chromium que SI esta instalado: playwright-core 1.63 busca el
// 1208 y en esta maquina hay el 1248.
const EJECUTABLE =
  "C:/Users/Miguel/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe";
const navegador = await chromium.launch({ headless: true, executablePath: EJECUTABLE });
const ctx = await navegador.newContext({ viewport: { width: 1600, height: 950 } });
const pagina = await ctx.newPage();
pagina.on("console", (m) => {
  if (m.type() === "error") console.log("  [consola]", m.text().slice(0, 200));
});

try {
  log("login");
  await pagina.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(2000);
  // Keycloak o formulario propio: se llena lo que haya.
  const correo = pagina.locator('input[type="email"], input[name="username"], input[name="email"]').first();
  await correo.waitFor({ timeout: 30000 });
  await correo.fill(CORREO);
  await pagina.locator('input[type="password"]').first().fill(CLAVE);
  await pagina.locator('button[type="submit"]').first().click();
  await pagina.waitForTimeout(6000);
  log("url tras login:", pagina.url());

  log("a Reportes > Ventas > Tendencia");
  await pagina.goto(`${BASE}/reportes/ventas-estacionalidad?tab=tendencia`, {
    waitUntil: "domcontentloaded",
  });
  await pagina.waitForTimeout(6000);
  await pagina.screenshot({ path: `${SALIDA}/1-tendencia-sin-panel.png`, fullPage: false });

  log("abrir el asesor con la tecla d");
  await pagina.keyboard.press("d");
  await pagina.waitForTimeout(3000);
  await pagina.screenshot({ path: `${SALIDA}/2-panel-abierto.png`, fullPage: false });

  const ficha = await pagina.locator("text=/Sobre:/").first().textContent().catch(() => null);
  log("ficha de contexto:", ficha);

  log("escribir la pregunta del defecto");
  const caja = pagina.locator('textarea[aria-label="Escriba su pregunta"]');
  await caja.waitFor({ timeout: 15000 });
  await caja.fill(PREGUNTA);
  await caja.press("Enter");
  await pagina.waitForTimeout(8000);
  await pagina.screenshot({ path: `${SALIDA}/3-respuesta.png`, fullPage: false });

  const cuerpo = await pagina.locator("aside[role=dialog]").first().innerText();
  log("--- texto del panel ---");
  log(cuerpo.slice(0, 1200));
  log("--- fin ---");

  log("expandir");
  await pagina.locator('button[aria-label="Expandir el panel"]').click();
  await pagina.waitForTimeout(2000);
  await pagina.screenshot({ path: `${SALIDA}/4-expandido.png`, fullPage: false });
  await pagina.locator('button[aria-label="Volver al tamaño normal"]').click();
  await pagina.waitForTimeout(1500);

  log("tema oscuro");
  await pagina.emulateMedia({ colorScheme: "dark" });
  await pagina.evaluate(() => {
    document.documentElement.setAttribute("data-tema", "oscuro");
    document.documentElement.classList.add("dark");
  });
  await pagina.waitForTimeout(1500);
  await pagina.screenshot({ path: `${SALIDA}/5-oscuro.png`, fullPage: false });

  log("LISTO");
} catch (e) {
  console.error("FALLO:", e.message);
  await pagina.screenshot({ path: `${SALIDA}/error.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await navegador.close();
}
