// Prueba en NAVEGADOR del choque de pestanas anidadas (2026-12-02).
//
// Administracion > Clinica > Agenda: al tocar una sub-pestana
// (Horario, Feriados, Tipos de cita, Numeraciones) la pagina volvia a
// «Datos», porque las dos Tabs usaban el mismo `?tab=`.
import playwright from "file:///C:/Users/Miguel/AppData/Local/npm-cache/_npx/ad9a3fdbcad992c6/node_modules/playwright-core/index.js";
const { chromium } = playwright;
const BASE = "http://localhost:5174";
const CORREO = "probe-navegador@probe.test";
const CLAVE = "Navegador2026!";
const SALIDA = process.env.SALIDA ?? ".";
const EJECUTABLE =
  "C:/Users/Miguel/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe";
const log = (...a) => console.log("[pestanas]", ...a);

const navegador = await chromium.launch({ headless: true, executablePath: EJECUTABLE });
const ctx = await navegador.newContext({ viewport: { width: 1600, height: 950 } });
const pagina = await ctx.newPage();
let fallos = 0;
const assert = (ok, msg, extra) => {
  console.log(`  ${ok ? "OK   " : "FALLO"}  ${msg}`, extra ?? "");
  if (!ok) fallos++;
};

try {
  await pagina.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(2000);
  const correo = pagina
    .locator('input[type="email"], input[name="username"], input[name="email"]')
    .first();
  await correo.waitFor({ timeout: 30000 });
  await correo.fill(CORREO);
  await pagina.locator('input[type="password"]').first().fill(CLAVE);
  await pagina.locator('button[type="submit"]').first().click();
  await pagina.waitForTimeout(6000);
  log("url tras login:", pagina.url());

  await pagina.goto(`${BASE}/admin/clinica?tab=agenda`, { waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(5000);
  await pagina.screenshot({ path: `${SALIDA}/1-agenda.png` });

  // Las sub-pestanas, una por una.
  for (const nombre of ["Feriados", "Tipos de cita", "Numeraciones", "Horario"]) {
    const boton = pagina.getByRole("tab", { name: nombre }).first();
    const visible = await boton.isVisible().catch(() => false);
    if (!visible) {
      assert(false, `la sub-pestana «${nombre}» no esta visible`);
      continue;
    }
    await boton.click();
    await pagina.waitForTimeout(2500);
    const url = new URL(pagina.url());
    const tab = url.searchParams.get("tab");
    const seccion = url.searchParams.get("seccion");
    const activa = await pagina
      .locator('[role=tab][aria-selected=true]')
      .allInnerTexts()
      .catch(() => []);
    assert(
      tab === "agenda" && activa.some((x) => x.includes(nombre)),
      `«${nombre}»: la pestana de afuera sigue en Agenda y la de adentro quedo seleccionada`,
      { tab, seccion, activas: activa }
    );
    await pagina.screenshot({
      path: `${SALIDA}/2-${nombre.replace(/ /g, "-").toLowerCase()}.png`,
    });
  }

  // Y la URL con las dos pestanas puestas a mano abre las dos.
  await pagina.goto(`${BASE}/admin/clinica?tab=agenda&seccion=tipos`, {
    waitUntil: "domcontentloaded",
  });
  await pagina.waitForTimeout(5000);
  const activas = await pagina.locator("[role=tab][aria-selected=true]").allInnerTexts();
  assert(
    activas.some((x) => x.includes("Agenda")),
    "entrando por enlace directo, la pestana de afuera abre en Agenda",
    activas
  );
  await pagina.screenshot({ path: `${SALIDA}/3-enlace-directo.png` });
} catch (e) {
  console.error("[pestanas] ERROR", e.message);
  fallos++;
  await pagina.screenshot({ path: `${SALIDA}/error.png` }).catch(() => {});
} finally {
  await navegador.close();
}
console.log(fallos === 0 ? "\nTODO BIEN" : `\nHAY ${fallos} FALLOS`);
process.exit(fallos === 0 ? 0 : 1);
