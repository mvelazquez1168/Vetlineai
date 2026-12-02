// Prueba en navegador del fix del enlace de casos.
import playwright from "file:///C:/Users/Miguel/AppData/Local/npm-cache/_npx/ad9a3fdbcad992c6/node_modules/playwright-core/index.js";
const { chromium } = playwright;
const EJE = "C:/Users/Miguel/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe";
const BASE = "http://localhost:5174";
const SALIDA = process.env.SALIDA ?? ".";
const [CORREO, CLAVE, PACIENTE, ETIQUETA] = process.argv.slice(2);

const b = await chromium.launch({ headless: true, executablePath: EJE });
const p = await (await b.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
try {
  await p.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(2500);
  await p.locator('input[type="email"]').first().fill(CORREO);
  await p.locator('input[type="password"]').first().fill(CLAVE);
  await p.locator('button[type="submit"]').first().click();
  await p.waitForTimeout(6000);
  console.log(`[${ETIQUETA}] tras login:`, p.url());

  await p.goto(`${BASE}/pacientes/${PACIENTE}`, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(5000);
  // La pestaña de casos
  const tab = p.locator('main >> text="Casos de Vetline Ai"').first();
  if (await tab.count()) { await tab.click(); await p.waitForTimeout(4000); }
  else console.log(`[${ETIQUETA}] no encontre la pestaña`);
  await p.screenshot({ path: `${SALIDA}/caso-${ETIQUETA}-pestana.png` });

  const enlaces = p.locator('main a[href*="/casos/"]');
  const n = await enlaces.count();
  console.log(`[${ETIQUETA}] enlaces a casos:`, n);
  for (let i = 0; i < Math.min(n, 4); i++) {
    console.log(`   href=${await enlaces.nth(i).getAttribute("href")}  title=${await enlaces.nth(i).getAttribute("title")}`);
  }
  if (n > 0) {
    await enlaces.first().click();
    await p.waitForTimeout(6000);
    console.log(`[${ETIQUETA}] tras el clic:`, p.url());
    await p.screenshot({ path: `${SALIDA}/caso-${ETIQUETA}-destino.png` });
  }
} catch (e) {
  console.error(`[${ETIQUETA}] FALLO:`, e.message);
  process.exitCode = 1;
} finally {
  await b.close();
}
