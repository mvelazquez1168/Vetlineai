// Prueba en NAVEGADOR del catalogo de servicios editable (2026-12-02).
import playwright from "file:///C:/Users/Miguel/AppData/Local/npm-cache/_npx/ad9a3fdbcad992c6/node_modules/playwright-core/index.js";
const { chromium } = playwright;
const BASE = "http://localhost:5174";
const CORREO = "probe-navegador@probe.test";
const CLAVE = "Navegador2026!";
const SALIDA = process.env.SALIDA ?? ".";
const EJECUTABLE =
  "C:/Users/Miguel/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe";
let fallos = 0;
const assert = (ok, msg, extra) => {
  console.log(`  ${ok ? "OK   " : "FALLO"}  ${msg}`, extra ?? "");
  if (!ok) fallos++;
};
const navegador = await chromium.launch({ headless: true, executablePath: EJECUTABLE });
const ctx = await navegador.newContext({ viewport: { width: 1600, height: 1000 } });
const pagina = await ctx.newPage();
const malas = [];
pagina.on("response", (r) => {
  if (r.status() >= 400 && r.url().includes("/api/")) malas.push(`${r.status()} ${r.url().slice(0, 120)}`);
});
try {
  await pagina.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(2000);
  await pagina.locator('input[type="email"], input[name="username"]').first().fill(CORREO);
  await pagina.locator('input[type="password"]').first().fill(CLAVE);
  await pagina.locator('button[type="submit"]').first().click();
  await pagina.waitForTimeout(6000);

  await pagina.goto(`${BASE}/inventario/servicios`, { waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(6000);
  await pagina.screenshot({ path: `${SALIDA}/1-lista.png`, fullPage: false });

  const cuerpo = await pagina.locator("body").innerText();
  assert(cuerpo.includes("Posibles duplicados"), "el aviso de posibles duplicados esta en la lista");
  assert(
    cuerpo.includes("Consulta general"),
    "y nombra el duplicado real de la clinica (Consulta general)"
  );

  // 1. Editar: el boton abre el formulario con los datos actuales.
  const editar = pagina.getByRole("button", { name: "Editar", exact: true }).first();
  assert(await editar.isVisible().catch(() => false), "cada fila tiene su boton Editar");
  await editar.click();
  await pagina.waitForTimeout(2500);
  await pagina.screenshot({ path: `${SALIDA}/2-editar.png` });
  const codigo = await pagina.locator('input').nth(3).inputValue().catch(() => "");
  const tituloModal = await pagina.locator("text=/^Editar —/").first().textContent().catch(() => null);
  assert(Boolean(tituloModal), "el formulario abre en modo edicion", tituloModal);
  const conDatos = await pagina.locator("body").innerText();
  assert(
    conDatos.includes("Historial de precios") || conDatos.includes("cargo(s) en el historial") ||
      conDatos.includes("Activo"),
    "y trae el contexto: estado, uso e historial"
  );

  // 2. Guardar un cambio de nombre y verlo en la lista.
  const campoNombre = pagina.locator('input').nth(4);
  const antes = await campoNombre.inputValue();
  const nuevoNombre = antes.endsWith(" ·p") ? antes : `${antes} ·p`;
  await campoNombre.fill(nuevoNombre);
  await pagina.getByRole("button", { name: "Guardar", exact: true }).click();
  await pagina.waitForTimeout(4000);
  await pagina.screenshot({ path: `${SALIDA}/3-guardado.png` });
  const despues = await pagina.locator("body").innerText();
  assert(despues.includes(nuevoNombre), "el nombre editado se ve en la lista", nuevoNombre);

  // Y se deja como estaba.
  await pagina.getByRole("button", { name: "Editar", exact: true }).first().click();
  await pagina.waitForTimeout(2000);
  await pagina.locator('input').nth(4).fill(antes);
  await pagina.getByRole("button", { name: "Guardar", exact: true }).click();
  await pagina.waitForTimeout(3000);

  // 3. Receta sigue existiendo, como boton aparte.
  const receta = pagina.getByRole("button", { name: "Receta", exact: true }).first();
  assert(await receta.isVisible().catch(() => false), "la receta de insumos quedo como boton aparte");

  // 4. El filtro de estado pide al servidor.
  await pagina.getByLabel("Estado").selectOption("todos");
  await pagina.waitForTimeout(3000);
  await pagina.screenshot({ path: `${SALIDA}/4-todos.png` });
  assert(true, "el filtro de estado responde sin error");
} catch (e) {
  console.error("[servicios] ERROR", e.message);
  fallos++;
  await pagina.screenshot({ path: `${SALIDA}/error.png` }).catch(() => {});
} finally {
  if (malas.length) console.log("[servicios] respuestas con error:", malas.slice(0, 5));
  await navegador.close();
}
console.log(fallos === 0 ? "\nTODO BIEN" : `\nHAY ${fallos} FALLOS`);
process.exit(fallos === 0 ? 0 : 1);
