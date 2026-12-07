// Pasada VISUAL de la app del cliente a 390 px (2026-12-07):
// Inicio, ficha de la mascota, carné, cuenta y citas.
import { execSync } from "node:child_process";
import playwright from "file:///C:/Users/Miguel/AppData/Local/npm-cache/_npx/ad9a3fdbcad992c6/node_modules/playwright-core/index.js";
const { chromium } = playwright;
const BASE = "http://localhost:5174";
const SLUG = process.env.SLUG ?? "clinica-all-pets";
const EMAIL = process.env.EMAIL ?? "demo0@ejemplo.test";
const CODIGO = process.env.CODIGO ?? "123456";
const SALIDA = process.env.SALIDA ?? ".";
const EJECUTABLE =
  "C:/Users/Miguel/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe";
let fallos = 0;
const assert = (ok, msg, extra) => {
  console.log(`  ${ok ? "OK   " : "FALLO"}  ${msg}`, extra ?? "");
  if (!ok) fallos++;
};

const navegador = await chromium.launch({ headless: true, executablePath: EJECUTABLE });
// 390 px: el ancho de un iPhone 14/15 y el que pidió el diseño.
const ctx = await navegador.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const pagina = await ctx.newPage();
const malas = [];
pagina.on("console", (m) => { if (m.type() === "error") console.log("  CONSOLA", m.text().slice(0, 300)); });
pagina.on("pageerror", (e) => console.log("  ERROR DE PAGINA", String(e).slice(0, 300)));
pagina.on("response", (r) => {
  // La foto de una mascota sin foto contesta 404 A PROPOSITO: el
  // componente cae al circulo con la huella. No es una llamada fallida.
  if (r.status() >= 400 && r.url().includes("/api/") && !r.url().endsWith("/foto"))
    malas.push(`${r.status()} ${r.url()}`);
});

/** El color de fondo del cuerpo, para comprobar que es de la marca. */
const fondo = () => pagina.evaluate(() => getComputedStyle(document.body).backgroundColor);
/** El alto de la franja de color de la pantalla de adentro. */
const barraPegadaAbajo = () =>
  pagina.evaluate(() => {
    const n = document.querySelector('nav[aria-label="Navegación"]');
    if (!n) return null;
    const b = n.getBoundingClientRect();
    return { bottom: Math.round(b.bottom), ventana: window.innerHeight };
  });
/** El alto de la franja de color de la pantalla de adentro. */
const altoCabecera = () =>
  pagina.evaluate(() => {
    const c = document.querySelector(".cabecera-marca");
    return c ? Math.round(c.getBoundingClientRect().height) : 0;
  });

try {
  // LA SESION SE SIEMBRA, NO SE TECLEA. El camino de la pantalla pide un
  // codigo por correo, y sus tres defensas —hash, «el mas reciente gana»
  // y quince minutos entre pedidos— hacen que una prueba repetible no
  // pueda pasar por ahi. El script escribe la MISMA fila de sesion que
  // escribiria `verificarCodigo`.
  const salida = execSync(
    "docker compose exec -T backend npx ts-node src/scripts/sesion_app_cliente.ts" +
      ` --slug ${SLUG} --email ${EMAIL}`,
    { cwd: "C:/ai-vet/vetplatform_1/vetplatform", encoding: "utf8" }
  );
  const sem = JSON.parse(salida.slice(salida.indexOf('{"clave"')));
  console.log(`  (sesion de ${sem.cliente})`);
  await pagina.addInitScript(
    ([clave, token]) => localStorage.setItem(clave, token),
    [sem.clave, sem.token]
  );

  await pagina.goto(`${BASE}/c/${SLUG}/inicio`, { waitUntil: "commit", timeout: 60000 });
  // Vite transforma los modulos a pedido: despues de tocar codigo la
  // primera carga puede tardar. Se espera a que REACT HAYA PINTADO, no
  // un tiempo fijo.
  await pagina.waitForSelector('nav[aria-label="Navegación"]', { timeout: 90000 });
  await pagina.waitForTimeout(3000);
  const cuerpoInicio = await pagina.locator("body").innerText();
  assert(
    !/Entre con su correo|Revise su correo/i.test(cuerpoInicio),
    "entro a la app",
    cuerpoInicio.slice(0, 70)
  );

  // --- 1. INICIO ---------------------------------------------------
  await pagina.screenshot({ path: `${SALIDA}/1-inicio.png`, fullPage: false });
  const colorFondo = await fondo();
  assert(
    colorFondo !== "rgb(244, 247, 246)" && colorFondo !== "rgba(0, 0, 0, 0)",
    "el fondo es un tono de la marca, no el gris casi blanco de antes",
    colorFondo
  );
  assert(
    (await pagina.locator('nav[aria-label="Navegación"]').count()) === 1,
    "la barra inferior está en Inicio"
  );
  // VISIBLE QUIERE DECIR PEGADA ABAJO, no «existe en el documento». El
  // contenedor usaba `min-h-[100dvh]`, asi que crecia con el contenido
  // y la barra terminaba fuera de la pantalla.
  for (const donde of ["Inicio", "Citas", "Cuenta"]) {
    if (donde !== "Inicio") {
      await pagina.goto(`${BASE}/c/${SLUG}/${donde.toLowerCase()}`, { waitUntil: "commit" });
      await pagina.waitForSelector('nav[aria-label="Navegación"]', { timeout: 90000 });
      await pagina.waitForTimeout(1200);
    }
    const b = await barraPegadaAbajo();
    assert(
      b !== null && b.bottom === b.ventana,
      `y en ${donde} termina justo en el borde de abajo`,
      JSON.stringify(b)
    );
  }
  await pagina.goto(`${BASE}/c/${SLUG}/inicio`, { waitUntil: "commit" });
  await pagina.waitForSelector('nav[aria-label="Navegación"]', { timeout: 90000 });
  await pagina.waitForTimeout(1200);

  // --- 2. LA FICHA DE LA MASCOTA -----------------------------------
  //
  // Se abre la PRIMERA QUE TENGA CARNE: el enlace «Ver carne» solo sale
  // con vacunas registradas, y la captura del carne es parte del pedido.
  const enlaces = await pagina.locator('a[href*="/mascotas/"]').evaluateAll((as) =>
    as.map((a) => a.getAttribute("href"))
  );
  assert(enlaces.length > 0, "hay mascotas para abrir", `${enlaces.length}`);
  let conCarne = null;
  for (const href of enlaces) {
    await pagina.goto(`${BASE}${href}`, { waitUntil: "commit", timeout: 60000 });
    await pagina.waitForTimeout(4000);
    if ((await pagina.locator('a[href*="/carne"]').count()) > 0) {
      conCarne = href;
      break;
    }
  }
  if (!conCarne) {
    await pagina.goto(`${BASE}${enlaces[0]}`, { waitUntil: "commit", timeout: 60000 });
    await pagina.waitForTimeout(4000);
  }
  await pagina.screenshot({ path: `${SALIDA}/2-mascota.png`, fullPage: false });
  const alto = await altoCabecera();
  assert(alto >= 120 && alto <= 170, "la franja de color mide entre 120 y 160 px", `${alto} px`);
  assert(
    (await pagina.locator("nav[aria-label='Navegación']").count()) === 1,
    "y la barra inferior TAMBIÉN está en la pantalla interna"
  );
  const montada = await pagina.evaluate(() => {
    const f = document.querySelector(".foto-montada");
    const c = document.querySelector(".cabecera-marca");
    if (!f || !c) return null;
    const rf = f.getBoundingClientRect();
    const rc = c.getBoundingClientRect();
    // La foto cruza el borde de abajo de la franja: empieza antes y
    // termina después.
    return { cruza: rf.top < rc.bottom && rf.bottom > rc.bottom };
  });
  assert(montada?.cruza === true, "la foto está montada sobre el borde de la franja", JSON.stringify(montada));

  // --- 3. EL CARNÉ -------------------------------------------------
  assert(conCarne !== null, "alguna mascota tiene carné de vacunas");
  if (conCarne) {
    await pagina.locator('a[href*="/carne"]').first().click();
    await pagina.waitForTimeout(4000);
    await pagina.screenshot({ path: `${SALIDA}/3-carne.png`, fullPage: false });
    // EL CARNE NO LLEVA LA FRANJA, Y ES A PROPOSITO: es la unica
    // pantalla con su propia paleta (`--color-carne-*`) porque imita un
    // carne de papel, y la marca de la clinica ya esta adentro de la
    // tarjeta. Lo que si tiene que estar es su encabezado con volver.
    const t = await pagina.locator("body").innerText();
    assert(/Carn. de vacunas/i.test(t), "el carne abre con su titulo");
    assert(
      (await pagina.locator('a[aria-label="Volver"]').count()) === 1,
      "y con su boton de volver"
    );
  }

  // --- 4. CITAS ----------------------------------------------------
  await pagina.goto(`${BASE}/c/${SLUG}/citas`, { waitUntil: "commit", timeout: 60000 });
  await pagina.waitForTimeout(4500);
  await pagina.screenshot({ path: `${SALIDA}/4-citas.png`, fullPage: false });
  assert((await altoCabecera()) >= 120, "Citas tiene su franja de color", `${await altoCabecera()} px`);
  // Y LO PRIMERO DE LA PANTALLA NO QUEDA DEBAJO DEL COLOR. El rotulo
  // «Proximas» estaba tapado: el contenido subia 36 px dentro de la
  // franja en TODAS, no solo donde habia algo pensado para montarse.
  const sinTapar = await pagina.evaluate(() => {
    const c = document.querySelector(".cabecera-marca");
    const primero = document.querySelector("main")?.firstElementChild;
    if (!c || !primero) return null;
    return {
      banda: Math.round(c.getBoundingClientRect().bottom),
      contenido: Math.round(primero.getBoundingClientRect().top),
    };
  });
  assert(
    sinTapar !== null && sinTapar.contenido >= sinTapar.banda,
    "y lo primero de Citas empieza DEBAJO de la franja, no tapado",
    JSON.stringify(sinTapar)
  );

  // --- 5. CUENTA ---------------------------------------------------
  await pagina.goto(`${BASE}/c/${SLUG}/cuenta`, { waitUntil: "commit", timeout: 60000 });
  await pagina.waitForTimeout(4500);
  await pagina.screenshot({ path: `${SALIDA}/5-cuenta.png`, fullPage: true });
  const cuerpoCuenta = await pagina.locator("body").innerText();
  assert(/Versi.n instalada/i.test(cuerpoCuenta), "Cuenta muestra la versión instalada");
  assert((await altoCabecera()) >= 120, "y también tiene su franja de color");

  assert(malas.length === 0, "ninguna llamada a la API fallo", malas.join(" | "));
} catch (e) {
  console.log("  EXCEPCION", e.message);
  await pagina.screenshot({ path: `${SALIDA}/error.png`, fullPage: true }).catch(() => {});
  fallos++;
} finally {
  await navegador.close();
}
console.log(fallos === 0 ? "\nTODO BIEN" : `\n${fallos} FALLO(S)`);
process.exit(fallos === 0 ? 0 : 1);
