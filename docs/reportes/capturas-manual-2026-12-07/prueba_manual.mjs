// Pasada en navegador del manual de usuario (2026-12-07):
// Ctrl+K, el cartel de «?» y «Ver en el manual» de la ayuda.
import { execSync } from "node:child_process";
import playwright from "file:///C:/Users/Miguel/AppData/Local/npm-cache/_npx/ad9a3fdbcad992c6/node_modules/playwright-core/index.js";
const { chromium } = playwright;
const BASE = "http://localhost:5174";
const API = "http://localhost:4000";
const EJ = "C:/Users/Miguel/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe";
const SALIDA = process.env.SALIDA ?? ".";
let fallos = 0;
const assert = (ok, msg, extra) => {
  console.log(`  ${ok ? "OK   " : "FALLO"}  ${msg}`, extra ?? "");
  if (!ok) fallos++;
};

// --- Una clinica desechable, por el camino de verdad ------------------
const sufijo = Date.now();
const email = `prueba.manual.${sufijo}@vetlineai-test.com`;
const CLAVE = "ClaveTest123!";
const sql = (q) =>
  JSON.parse(
    execSync(
      `docker compose exec -T backend node -e "const{Pool}=require('pg');const p=new Pool({connectionString:process.env.DATABASE_URL});p.query(\\"${q}\\").then(r=>{console.log(JSON.stringify(r.rows));return p.end()})"`,
      { cwd: "C:/ai-vet/vetplatform_1/vetplatform", encoding: "utf8" }
    ).trim().split("\n").filter((l) => l.startsWith("[")).pop()
  );
const tipoId = sql("select id from tipos_identificacion where pais_codigo='CR' and aplica_persona_fisica=true limit 1")[0].id;
const agenteId = sql("select id from agentes where nombre='Medicina General / Triage'")[0].id;
const reg = await fetch(`${API}/api/registro-publico`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    paisCodigo: "CR",
    nombreComercial: `Clinica Prueba Manual ${sufijo}`,
    tipoPersona: "fisica",
    tipoIdentificacionId: tipoId,
    numeroIdentificacion: `1-${sufijo}-5050`,
    nombreFiscal: `Clinica Prueba Manual ${sufijo}`,
    nombreTitular: "Dra. Prueba Manual",
    email,
    telefono: "88885050",
    password: CLAVE,
    esMedico: true,
    colegiatura: `COL-PM-${sufijo}`,
    agenteId,
  }),
});
assert(reg.status === 201, "clinica desechable creada", reg.status);

const navegador = await chromium.launch({ headless: true, executablePath: EJ });
const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 } });
const pagina = await ctx.newPage();
try {
  await pagina.goto(`${BASE}/login`, { waitUntil: "commit", timeout: 60000 });
  await pagina.waitForSelector('input[type="email"]', { timeout: 60000 });
  await pagina.locator('input[type="email"]').pressSequentially(email, { delay: 15 });
  await pagina.locator('input[type="password"]').pressSequentially(CLAVE, { delay: 15 });
  await pagina.getByRole("button", { name: /Iniciar Sesi.n/i }).click();
  await pagina.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 60000 });
  await pagina.waitForTimeout(4000);
  assert(true, "entro al sistema", pagina.url());

  // --- 1. Ctrl+K trae «Manual de usuario» ----------------------------
  await pagina.keyboard.press("Control+k");
  await pagina.waitForTimeout(1200);
  await pagina.keyboard.type("manual", { delay: 40 });
  await pagina.waitForTimeout(1200);
  const enLaPaleta = await pagina.getByText("Manual de usuario", { exact: true }).count();
  assert(enLaPaleta > 0, "«Manual de usuario» aparece en Ctrl+K", enLaPaleta);
  await pagina.screenshot({ path: `${SALIDA}/1-paleta.png` });

  // Abrirlo: tiene que salir una pestaña nueva con el manual.
  const [pestana] = await Promise.all([
    ctx.waitForEvent("page", { timeout: 60000 }),
    pagina.keyboard.press("Enter"),
  ]);
  await pestana.waitForLoadState("domcontentloaded", { timeout: 90000 });
  await pestana.waitForTimeout(3000);
  const titulo = await pestana.title();
  assert(/Manual de usuario/i.test(titulo), "la pestaña nueva trae el manual", titulo);
  // El registro desechable es de una medica, asi que entra a
  // /workspace: el capitulo que corresponde es «caso-ia». Se compara
  // contra lo que el backend dice para ESA ruta, no contra un valor
  // escrito a mano que cambiaria con la pantalla de entrada.
  const hash = new URL(pestana.url()).hash;
  const esperado = await pagina.evaluate(async () => {
    const t = localStorage.getItem("vetplatform_token");
    const r = await fetch(
      `http://localhost:4000/api/manual/capitulo?ruta=${encodeURIComponent(window.location.pathname)}`,
      { headers: { Authorization: `Bearer ${t}` } }
    );
    return (await r.json()).capitulo;
  });
  assert(
    hash === `#${esperado}`,
    "y abierto en el capitulo de la pantalla donde estaba",
    `${hash || "(sin ancla)"} vs #${esperado}`
  );
  await pestana.screenshot({ path: `${SALIDA}/2-manual.png` });
  await pestana.close();

  // --- 2. El cartel de «?» ofrece el manual --------------------------
  await pagina.keyboard.press("Escape");
  await pagina.waitForTimeout(600);
  await pagina.keyboard.press("?");
  await pagina.waitForTimeout(1200);
  const cuerpo = await pagina.locator("body").innerText();
  assert(/Atajos de teclado/i.test(cuerpo), "el cartel de atajos abre");
  assert(/Manual de usuario/i.test(cuerpo), "y ofrece el manual de usuario");
  await pagina.screenshot({ path: `${SALIDA}/3-cartel.png` });
  await pagina.keyboard.press("Escape");
  await pagina.waitForTimeout(600);

  // --- 3. «Ver en el manual» en la respuesta de la ayuda -------------
  await pagina.goto(`${BASE}/inventario/compras`, { waitUntil: "commit", timeout: 60000 });
  await pagina.waitForTimeout(5000);
  await pagina.keyboard.press("Control+k");
  await pagina.waitForTimeout(1000);
  await pagina.keyboard.type("preguntar", { delay: 40 });
  await pagina.waitForTimeout(1000);
  await pagina.keyboard.press("Enter");
  await pagina.waitForTimeout(1500);
  const campo = pagina.locator('input[placeholder="¿Cómo…?"]');
  assert(await campo.isVisible().catch(() => false), "el panel de ayuda abre");
  assert(
    (await pagina.getByRole("button", { name: /Manual de usuario/i }).count()) > 0,
    "y ofrece el manual completo antes de preguntar nada"
  );
  await campo.pressSequentially("¿Cómo registro una compra?", { delay: 15 });
  await pagina.getByRole("button", { name: /^Preguntar$/ }).click();
  await pagina.waitForTimeout(25000);
  const verEnElManual = pagina.getByRole("button", { name: /Ver en el manual/i });
  assert(await verEnElManual.isVisible().catch(() => false), "la respuesta termina con «Ver en el manual»");
  await pagina.screenshot({ path: `${SALIDA}/4-ayuda.png`, fullPage: true });
  if (await verEnElManual.isVisible().catch(() => false)) {
    const [otra] = await Promise.all([
      ctx.waitForEvent("page", { timeout: 60000 }),
      verEnElManual.click(),
    ]);
    await otra.waitForLoadState("domcontentloaded", { timeout: 90000 });
    await otra.waitForTimeout(2500);
    const h = new URL(otra.url()).hash;
    assert(h === "#compras", "y abre el capitulo de COMPRAS", h || "(sin ancla)");
    await otra.screenshot({ path: `${SALIDA}/5-capitulo.png` });
    await otra.close();
  }
} catch (e) {
  console.log("  EXCEPCION", e.message);
  await pagina.screenshot({ path: `${SALIDA}/error.png`, fullPage: true }).catch(() => {});
  fallos++;
} finally {
  await navegador.close();
  // La limpieza no puede tumbar la prueba: la clinica desechable tiene
  // sesiones y bitacora, y borrarla choca con las claves foraneas que
  // la purga difiere a proposito. Se avisa y se sigue.
  try {
    execSync(
      `docker compose exec -T backend node -e "const{Pool}=require('pg');const p=new Pool({connectionString:process.env.DATABASE_URL});p.query(\\"delete from tenants where nombre='Clinica Prueba Manual ${sufijo}'\\").then(()=>p.end())"`,
      { cwd: "C:/ai-vet/vetplatform_1/vetplatform", stdio: "pipe" }
    );
  } catch {
    console.log(`  (quedo la clinica desechable «Clinica Prueba Manual ${sufijo}»: borrela con la purga)`);
  }
}
console.log(fallos === 0 ? "\nTODO BIEN" : `\n${fallos} FALLO(S)`);
process.exit(fallos === 0 ? 0 : 1);
