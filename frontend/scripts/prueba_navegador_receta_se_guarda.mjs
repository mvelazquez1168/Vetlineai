// ---------------------------------------------------------------------
// ¿EL MEDICAMENTO LLEGA AL SERVIDOR? — reproduccion del 11 de diciembre
// ---------------------------------------------------------------------
//
//   node scripts/prueba_navegador_receta_se_guarda.mjs <correo> <clave> <pacienteId>
//
// En la prueba de Miguel el medicamento no quedo en ningun lado: la
// atencion tenia un solo item (la vacuna) y el paciente no tenia NI UNA
// fila en `recetas`, ni en borrador. Leyendo la base no se puede saber
// si el guardado no se disparo o si fallo: hay que mirar la RED.
//
// Esto abre la atencion, abre el panel de receta, elige un producto del
// catalogo y aprieta «Agregar a la receta», anotando cada peticion que
// sale y cada error de consola. Lo que se busca contestar es una sola
// pregunta: **si se aprieta el boton, ¿sale el POST?**
// ---------------------------------------------------------------------
import playwright from "file:///C:/Users/Miguel/AppData/Local/npm-cache/_npx/ad9a3fdbcad992c6/node_modules/playwright-core/index.js";
const { chromium } = playwright;
const EJE =
  "C:/Users/Miguel/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe";
const BASE = "http://localhost:5174";
const SALIDA = process.env.SALIDA ?? ".";
const [CORREO, CLAVE, PACIENTE] = process.argv.slice(2);

const peticiones = [];
const errores = [];

const b = await chromium.launch({ headless: true, executablePath: EJE });
const p = await (await b.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
p.on("console", (m) => {
  if (m.type() === "error") errores.push(m.text().slice(0, 200));
});
p.on("requestfinished", async (r) => {
  const u = r.url();
  if (!u.includes("/api/")) return;
  if (r.method() === "GET") return;
  let estado = "?";
  try {
    estado = String((await r.response())?.status());
  } catch {
    /* una peticion cancelada no tiene respuesta */
  }
  peticiones.push(`${r.method()} ${u.replace(/^.*\/api/, "")} -> ${estado}`);
});
p.on("requestfailed", (r) => {
  if (r.url().includes("/api/")) peticiones.push(`FALLO ${r.method()} ${r.url()}`);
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
  await p.locator('[role="tab"][data-clave="atencion"]').click();
  await p.waitForTimeout(5000);
  await p.screenshot({ path: `${SALIDA}/receta-1-atencion.png` });

  // --- abrir el panel de receta -----------------------------------
  const abrir = p.locator('main >> text=/Receta \\(Alt\\+R\\)|Receta$/').first();
  if (await abrir.count()) {
    await abrir.click();
  } else {
    await p.keyboard.press("Alt+r");
  }
  await p.waitForTimeout(3500);
  await p.screenshot({ path: `${SALIDA}/receta-2-panel.png` });

  const hayPanel = await p.locator("text=Agregar a la receta").count();
  console.log(`panel de receta abierto: ${hayPanel > 0 ? "si" : "NO"}`);

  if (hayPanel > 0) {
    /** Elige un medicamento del catalogo y le pone una dosis. */
    const cargarUnMedicamento = async () => {
      const buscador = p.locator('input[placeholder*="Nombre, c"]').first();
      await buscador.click();
      await buscador.fill("carprofeno");
      await p.waitForTimeout(2500);
      const opcion = p.locator("text=/Carprofeno .*tableta/").first();
      if (await opcion.count()) await opcion.click();
      else console.log("   (no aparecio el medicamento en el buscador)");
      await p.waitForTimeout(1500);
      try {
        await p.locator('input[inputmode="decimal"], input[type="number"]').first().fill("2");
      } catch {
        /* la dosis no es obligatoria para que el boton se habilite */
      }
      await p.waitForTimeout(800);
    };

    // ESCENARIO 1: el medico aprieta «Listo», el boton grande de la
    // esquina, y no «Agregar a la receta», que queda fuera de la vista.
    console.log("");
    console.log("ESCENARIO 1 — elegir el medicamento y apretar «Listo»");
    await cargarUnMedicamento();
    await p.screenshot({ path: `${SALIDA}/receta-3-elegido.png` });
    const antes1 = peticiones.length;
    // EL BOTON DEL PIE, SE LLAME COMO SE LLAME. Antes decia «Listo» y
    // ahora dice «Agregar y cerrar» cuando hay algo cargado: fijar el
    // texto haria que este verificador dejara de probar nada el dia que
    // la etiqueta cambie. Lo que se prueba es la propiedad: el boton
    // principal del pie no puede cerrar perdiendo el medicamento.
    const listo = p.locator('[role="dialog"] button').last();
    console.log(`   el boton del pie dice: «${(await listo.textContent())?.trim()}»`);
    if (await listo.count()) {
      await listo.click();
      await p.waitForTimeout(3500);
      const nuevas1 = peticiones.slice(antes1);
      console.log(`   peticiones de escritura al apretarlo: ${nuevas1.length}`);
      for (const x of nuevas1) console.log(`      ${x}`);
      console.log(
        nuevas1.some((x) => x.includes("receta"))
          ? "   -> el medicamento SE GUARDO"
          : "   -> EL MEDICAMENTO SE PERDIO: el modal se cerro sin mandar nada"
      );
    } else {
      console.log("   no encontre el boton «Listo»");
    }
    await p.screenshot({ path: `${SALIDA}/receta-4-tras-listo.png` });

    // ESCENARIO 2: el camino correcto.
    console.log("");
    console.log("ESCENARIO 2 — elegir el medicamento y apretar «Agregar a la receta»");
    const reabrir = p.locator('main >> text=/Receta/').first();
    if (await reabrir.count()) await reabrir.click();
    else await p.keyboard.press("Alt+r");
    await p.waitForTimeout(3000);
    await cargarUnMedicamento();
    const boton = p.locator("button", { hasText: "Agregar a la receta" }).first();
    await boton.scrollIntoViewIfNeeded();
    const deshabilitado = await boton.isDisabled();
    console.log(`   boton «Agregar a la receta» deshabilitado: ${deshabilitado}`);
    const antes2 = peticiones.length;
    if (!deshabilitado) {
      await boton.click();
      await p.waitForTimeout(4000);
    }
    const nuevas2 = peticiones.slice(antes2);
    console.log(`   peticiones de escritura: ${nuevas2.length}`);
    for (const x of nuevas2) console.log(`      ${x}`);
    await p.screenshot({ path: `${SALIDA}/receta-5-agregado.png` });
  }

  console.log(`\nTODAS las peticiones de escritura (${peticiones.length}):`);
  for (const x of peticiones) console.log(`   ${x}`);
  if (errores.length > 0) {
    console.log(`\nerrores de consola (${errores.length}):`);
    for (const e of errores.slice(0, 6)) console.log(`   ${e}`);
  }
} catch (e) {
  console.error("FALLO:", e.message);
  process.exitCode = 1;
} finally {
  await b.close();
}
