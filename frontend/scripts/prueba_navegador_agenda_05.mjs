// Prueba en NAVEGADOR del 05: vistas de la agenda y Mi calendario.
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
const ctx = await navegador.newContext({ viewport: { width: 1700, height: 1000 } });
const pagina = await ctx.newPage();
const errores = [];
pagina.on("console", (m) => {
  if (m.type() === "error") errores.push(m.text().slice(0, 160));
});
pagina.on("response", (r) => {
  if (r.status() >= 400) errores.push(`${r.status()} ${r.url().slice(0, 150)}`);
});
try {
  await pagina.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(2000);
  await pagina.locator('input[type="email"], input[name="username"]').first().fill(CORREO);
  await pagina.locator('input[type="password"]').first().fill(CLAVE);
  await pagina.locator('button[type="submit"]').first().click();
  await pagina.waitForTimeout(6000);
  console.log("[agenda05] url:", pagina.url());

  // 1. La agenda, vista por medico.
  await pagina.goto(`${BASE}/agenda`, { waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(6000);
  await pagina.screenshot({ path: `${SALIDA}/1-agenda-entrada.png` });

  const verPor = pagina.getByText("Ver por", { exact: true });
  assert(await verPor.isVisible().catch(() => false), "el selector «Ver por» esta en la pantalla");

  await pagina.getByRole("button", { name: "Médico", exact: true }).click();
  await pagina.waitForTimeout(5000);
  await pagina.screenshot({ path: `${SALIDA}/2-por-medico.png` });
  const libres = await pagina.getByText("libre", { exact: true }).count();
  assert(libres > 0, "en la vista por medico se pintan los ratos libres", { libres });

  await pagina.getByRole("button", { name: "Sala", exact: true }).click();
  await pagina.waitForTimeout(5000);
  await pagina.screenshot({ path: `${SALIDA}/3-por-sala.png` });
  const sinSala = await pagina.getByText("Sin sala", { exact: true }).count();
  assert(sinSala > 0, "la vista por sala trae la columna «Sin sala»", { sinSala });

  // 2. Las preferencias quedan guardadas: se recarga y tiene que seguir en Sala.
  await pagina.reload({ waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(7000);
  const activo = await pagina
    .locator("button", { hasText: /^Sala$/ })
    .first()
    .getAttribute("class");
  assert(
    (activo ?? "").includes("bg-accent"),
    "tras recargar, la agenda vuelve agrupada por sala: las preferencias se guardaron",
    activo?.slice(0, 60)
  );
  await pagina.screenshot({ path: `${SALIDA}/4-preferencia-guardada.png` });

  // 3. Mi calendario.
  await pagina.goto(`${BASE}/mi-perfil/calendario`, { waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(5000);
  await pagina.screenshot({ path: `${SALIDA}/5-mi-calendario.png` });
  const cuerpo = await pagina.locator("body").innerText();
  assert(cuerpo.includes("Mi calendario"), "la pantalla «Mi calendario» abre");
  assert(
    cuerpo.includes("calendario simulado"),
    "y dice con qué proveedor está corriendo, en vez de hacer creer que escribe en Google"
  );

  // 4. Conectar, con el simulado: flujo completo sin salir del sistema.
  const boton = pagina.getByRole("button", { name: "Conectar", exact: true });
  if (await boton.isVisible().catch(() => false)) {
    await boton.click();
    await pagina.waitForTimeout(8000);
    await pagina.screenshot({ path: `${SALIDA}/6-conectado.png` });
    const despues = await pagina.locator("body").innerText();
    assert(
      despues.includes("Dónde aparecen las citas") || despues.includes("Sincronizar ahora"),
      "tras autorizar con el simulado, la conexión queda hecha",
      despues.slice(0, 160)
    );
  } else {
    assert(
      cuerpo.includes("Sincronizar ahora"),
      "ya estaba conectado de una corrida anterior",
    );
  }

  // 5. El estado, para quien administra.
  await pagina.goto(`${BASE}/admin/clinica?tab=agenda&seccion=calendarios`, {
    waitUntil: "domcontentloaded",
  });
  await pagina.waitForTimeout(6000);
  await pagina.screenshot({ path: `${SALIDA}/7-estado-admin.png` });
  const admin = await pagina.locator("body").innerText();
  assert(
    admin.includes("Proveedor:") || admin.includes("Nadie conectó"),
    "la sección «Calendarios» de Administración muestra el estado",
    admin.slice(0, 200)
  );
  assert(
    admin.includes("avisos instantáneos") || admin.includes("NO hay avisos"),
    "y dice si los avisos instantáneos existen en este ambiente"
  );
} catch (e) {
  console.error("[agenda05] ERROR", e.message);
  fallos++;
  await pagina.screenshot({ path: `${SALIDA}/error.png` }).catch(() => {});
} finally {
  if (errores.length) console.log("[agenda05] errores de consola:", errores.slice(0, 6));
  await navegador.close();
}
console.log(fallos === 0 ? "\nTODO BIEN" : `\nHAY ${fallos} FALLOS`);
process.exit(fallos === 0 ? 0 : 1);
