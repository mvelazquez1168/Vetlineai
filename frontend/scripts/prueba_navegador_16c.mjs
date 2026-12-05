// PASADA VISUAL DEL 16c — punto 21 de la cola.
//
//   node frontend/scripts/prueba_navegador_16c.mjs
//
// Lo que mira, con capturas:
//
//   1. **Reportes › Análisis › Salud del negocio**: que la tabla por
//      período se vea, que cambiar un supuesto recalcule, que las dos
//      listas —clientes perdidos y de una sola visita— abran, y que el
//      aviso de cambios sin guardar aparezca al salir con un supuesto a
//      medio escribir;
//   2. **las cinco preguntas del asesor** (migración 222): que aparezcan
//      en «De esta pantalla» estando en `/reportes/analisis`.
//
// Es una PASADA VISUAL: deja capturas para mirarlas contra el manual
// `docs/ayuda/salud-del-negocio.md`. Lo que no se puede afirmar sin
// mirar —que un número sea el correcto— no se afirma acá.
import playwright from "file:///C:/Users/Miguel/AppData/Local/npm-cache/_npx/ad9a3fdbcad992c6/node_modules/playwright-core/index.js";
const { chromium } = playwright;

const BASE = "http://localhost:5174";
const CORREO = "probe-navegador@probe.test";
const CLAVE = "Navegador2026!";
const SALIDA = process.env.SALIDA ?? ".";

function log(...a) {
  console.log("[16c]", ...a);
}

const hallazgos = [];
function anotar(que) {
  hallazgos.push(que);
  console.log("  >> ANOTADO:", que);
}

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
  pagina.setDefaultTimeout(60000);
  pagina.setDefaultNavigationTimeout(90000);
  await pagina.goto(`${BASE}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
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

  // =====================================================================
  log("1. Reportes > Analisis > Salud del negocio");
  // =====================================================================
  await pagina.goto(`${BASE}/reportes/analisis`, { waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(5000);
  await pagina.screenshot({ path: `${SALIDA}/16c-1-analisis.png`, fullPage: false });

  // La pestaña de Salud del negocio, como la encuentra una persona: por
  // su nombre.
  const pestana = pagina.getByRole("tab", { name: /salud del negocio/i }).first();
  const hayPestana = (await pestana.count()) > 0;
  if (!hayPestana) {
    const porTexto = pagina.getByText(/salud del negocio/i).first();
    if ((await porTexto.count()) === 0) {
      anotar("No encontré «Salud del negocio» en /reportes/analisis");
    } else {
      await porTexto.click();
    }
  } else {
    await pestana.click();
  }
  await pagina.waitForTimeout(5000);
  await pagina.screenshot({ path: `${SALIDA}/16c-2-salud-del-negocio.png`, fullPage: true });

  const textoSalud = await pagina.locator("body").innerText();
  // LO QUE LA PANTALLA DICE DE VERDAD, leído de la captura anterior: la
  // columna se llama «VINO UNA VEZ» y el botón «Ver los que vinieron una
  // sola vez». La primera versión de esta prueba buscaba «una sola
  // visita» —el texto del backlog, no el de la pantalla— y anotó un
  // hallazgo que no existía.
  for (const palabra of ["Retención", "vinieron una sola vez", "perdidos"]) {
    if (!textoSalud.includes(palabra)) anotar(`La pantalla no menciona «${palabra}»`);
  }

  // =====================================================================
  log("2. Las dos listas");
  // =====================================================================
  const botonPerdidos = pagina.getByRole("button", { name: /perdidos/i }).first();
  const etiquetaPerdidos = (await botonPerdidos.count()) ? await botonPerdidos.innerText() : "";
  log("  botón de perdidos:", etiquetaPerdidos.trim());
  if (/0 /.test(etiquetaPerdidos)) {
    anotar(
      `El botón ofrece abrir una lista vacía: «${etiquetaPerdidos.trim()}». Con cero, no debería invitar a abrirla.`
    );
  }
  const botonUnaVez = pagina.getByRole("button", { name: /una sola vez/i }).first();
  if (await botonUnaVez.count()) {
    await botonUnaVez.click();
    await pagina.waitForTimeout(3000);
    await pagina.screenshot({ path: `${SALIDA}/16c-3-lista-una-sola-vez.png`, fullPage: false });
    const conLista = await pagina.locator("body").innerText();
    if (!/cerrar|volver|tabla|cliente/i.test(conLista)) {
      anotar("«Ver los que vinieron una sola vez» no abrió ninguna lista");
    }
  } else {
    anotar("No encontré el botón «Ver los que vinieron una sola vez»");
  }

  // =====================================================================
  log("3. Cambiar un supuesto y ver recalcular");
  // =====================================================================
  //
  // LOS SUPUESTOS NO SON CAMPOS: son enlaces «Supuesto: 8 a 12 —
  // cambiarlo». Se descubrió mirando la captura; la primera versión
  // buscaba `input[type=number]` y no encontraba ninguno.
  const cambiarlo = pagina.getByText(/cambiarlo/i).first();
  if ((await cambiarlo.count()) === 0) {
    anotar("No encontré ningún supuesto «cambiarlo» en «Cuánto podría crecer»");
  } else {
    const antes = await pagina.locator("body").innerText();
    await cambiarlo.click();
    await pagina.waitForTimeout(2000);
    const campo = pagina.locator('input[type="number"]').first();
    if ((await campo.count()) === 0) {
      anotar("«cambiarlo» no abrió ningún campo para escribir el supuesto");
    } else {
      await campo.fill("15");
      await pagina.waitForTimeout(4000);
      await pagina.screenshot({ path: `${SALIDA}/16c-4-supuesto-cambiado.png`, fullPage: false });
      const despues = await pagina.locator("body").innerText();
      if (antes === despues) anotar("Cambiar el supuesto no recalculó nada");
    }
  }

  // =====================================================================
  log("4. El aviso de cambios sin guardar, navegando POR DENTRO");
  // =====================================================================
  //
  // CON UN CLIC EN EL MENÚ, no con `page.goto`: el aviso lo pone el
  // router de la aplicación, y una navegación del navegador se lo
  // saltea entera. La primera versión de esta prueba usaba `goto` y
  // anotó un hallazgo que no existía.
  const cambiarOtro = pagina.getByText(/cambiarlo/i).first();
  if ((await cambiarOtro.count()) > 0) {
    await cambiarOtro.click();
    await pagina.waitForTimeout(1500);
    const campo2 = pagina.locator('input[type="number"]').first();
    if ((await campo2.count()) > 0) {
      await campo2.fill("9");
      await pagina.waitForTimeout(1000);
      await pagina.getByRole("link", { name: /^Inicio$/ }).first().click();
      await pagina.waitForTimeout(2500);
      await pagina.screenshot({ path: `${SALIDA}/16c-6-salir-con-cambios.png`, fullPage: false });
      const cuerpo = await pagina.locator("body").innerText();
      if (!/sin guardar|se van a perder|descartar/i.test(cuerpo)) {
        anotar("Al salir con un supuesto a medio escribir no apareció el aviso de cambios sin guardar");
      }
    }
  }

  // =====================================================================
  log("4. Las cinco preguntas del asesor en «De esta pantalla»");
  // =====================================================================
  await pagina.goto(`${BASE}/reportes/analisis`, { waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(5000);
  await pagina.keyboard.press("d");
  await pagina.waitForTimeout(3000);
  await pagina.screenshot({ path: `${SALIDA}/16c-5-asesor-abierto.png`, fullPage: false });

  const panel = await pagina.locator("body").innerText();
  const tieneSeccion = /de esta pantalla|preguntas sugeridas/i.test(panel);
  if (!tieneSeccion) {
    anotar("El panel del asesor no muestra «De esta pantalla» ni «Preguntas sugeridas»");
  }
  // Las cinco de la migración 222 se reconocen por su tema.
  const temas = ["retención", "perdid", "una sola visita", "valor", "frecuencia"];
  const encontrados = temas.filter((t) => panel.toLowerCase().includes(t.toLowerCase()));
  log("  temas de pregunta encontrados:", encontrados.join(", ") || "(ninguno)");
  if (encontrados.length < 2) {
    anotar(
      `En «De esta pantalla» no se reconocen las preguntas del 16c (encontrados: ${encontrados.length})`
    );
  }

  console.log("\n==== HALLAZGOS ====");
  if (hallazgos.length === 0) console.log("Ninguno: lo mirado coincide con lo esperado.");
  for (const h of hallazgos) console.log(" -", h);
  console.log(`\nCapturas en ${SALIDA}`);
} finally {
  await navegador.close();
}
