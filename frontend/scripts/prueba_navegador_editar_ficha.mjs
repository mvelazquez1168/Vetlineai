// ---------------------------------------------------------------------
// ¿POR QUE NO SE PUEDE GUARDAR LA FICHA? — 11 de diciembre
// ---------------------------------------------------------------------
//
//   node scripts/prueba_navegador_editar_ficha.mjs <correo> <clave> <pacienteId>
//
// En la demo, Amber (expediente 3238) tiene la especie guardada como
// «canino» en minuscula. Al corregirla a «Canino» y guardar, la
// pantalla dice «Error al actualizar la ficha del paciente» y nada mas:
// ese texto es el 500 generico del servidor, asi que el motivo real
// esta en el log y no en la pantalla.
//
// Esto abre la ficha, cambia la especie, guarda, y **imprime el cuerpo
// de la respuesta**: con eso se sabe si es 400 (y cual campo) o 500 (y
// hay que mirar el log del backend).
// ---------------------------------------------------------------------
import playwright from "file:///C:/Users/Miguel/AppData/Local/npm-cache/_npx/ad9a3fdbcad992c6/node_modules/playwright-core/index.js";
const { chromium } = playwright;
const EJE =
  "C:/Users/Miguel/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe";
const BASE = "http://localhost:5174";
const SALIDA = process.env.SALIDA ?? ".";
const [CORREO, CLAVE, PACIENTE] = process.argv.slice(2);

const b = await chromium.launch({ headless: true, executablePath: EJE });
const p = await (await b.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();

p.on("response", async (r) => {
  const u = r.url();
  if (!u.includes("/api/pacientes/")) return;
  if (r.request().method() === "GET") return;
  let cuerpo = "";
  try {
    cuerpo = (await r.text()).slice(0, 400);
  } catch {
    cuerpo = "(sin cuerpo)";
  }
  console.log(`\n${r.request().method()} ${u.replace(/^.*\/api/, "")} -> ${r.status()}`);
  console.log(`   ${cuerpo}`);
  console.log(`   enviado: ${(r.request().postData() ?? "").slice(0, 400)}`);
});

try {
  await p.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(2500);
  await p.locator('input[type="email"]').first().fill(CORREO);
  await p.locator('input[type="password"]').first().fill(CLAVE);
  await p.locator('button[type="submit"]').first().click();
  await p.waitForTimeout(6000);

  await p.goto(`${BASE}/pacientes/${PACIENTE}`, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(4500);

  await p.locator("button", { hasText: /^Editar ficha$/ }).first().click();
  await p.waitForTimeout(3000);
  await p.screenshot({ path: `${SALIDA}/ficha-1-abierta.png` });

  // La especie: el selector del formulario.
  const especie = p.locator('select[name="especie"]').first();
  if (await especie.count()) {
    const valores = await especie.evaluate((el) =>
      [...el.options].map((o) => `${o.value}|${o.textContent.trim()}`)
    );
    const elegido = await especie.inputValue();
    console.log(`\nselector de especie — elegido: «${elegido}»`);
    console.log(`opciones: ${valores.join(" , ")}`);
    await especie.selectOption("Canino").catch(() => console.log("no pude elegir «Canino»"));
    await p.waitForTimeout(800);
  } else {
    console.log("\nno encontre el selector de especie");
  }

  const guardar = p.locator("button", { hasText: /Guardar cambios/ }).first();
  await guardar.click();
  await p.waitForTimeout(5000);
  await p.screenshot({ path: `${SALIDA}/ficha-2-tras-guardar.png` });

  const aviso = await p
    .locator("text=/Error al actualizar|no corresponde|Falta/")
    .first()
    .textContent()
    .catch(() => null);
  console.log(`\nlo que dice la pantalla: ${aviso ?? "(ningun error a la vista)"}`);
} catch (e) {
  console.error("FALLO:", e.message);
  process.exitCode = 1;
} finally {
  await b.close();
}
