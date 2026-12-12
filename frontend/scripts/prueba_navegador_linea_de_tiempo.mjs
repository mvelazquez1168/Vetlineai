// ---------------------------------------------------------------------
// LA LÍNEA DE TIEMPO EN LISTA Y DETALLE — pasada por navegador
// ---------------------------------------------------------------------
//
//   node scripts/prueba_navegador_linea_de_tiempo.mjs <correo> <clave> <pacienteId> <etiqueta>
//
// Comprueba contra el DOM real, no contra el código:
//
//   1. hay dos columnas y la izquierda mide ~40 % del ancho;
//   2. hay separadores por año;
//   3. al entrar ya hay una consulta elegida y el panel de la derecha
//      la muestra COMPLETA (con el examen, que es lo que distingue la
//      vista completa del resumen);
//   4. cada evento trae ícono y color propios;
//   5. al elegir otra consulta, el panel cambia;
//   6. el buscador encuentra en el texto completo;
//   7. a 390 px de ancho el detalle queda DEBAJO de la lista, no al lado.
// ---------------------------------------------------------------------
import playwright from "file:///C:/Users/Miguel/AppData/Local/npm-cache/_npx/ad9a3fdbcad992c6/node_modules/playwright-core/index.js";
const { chromium } = playwright;
const EJE =
  "C:/Users/Miguel/AppData/Local/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-win64/chrome-headless-shell.exe";
const BASE = "http://localhost:5174";
const SALIDA = process.env.SALIDA ?? ".";
const [CORREO, CLAVE, PACIENTE, ETIQUETA] = process.argv.slice(2);

let ok = 0;
let mal = 0;
const afirmar = (condicion, texto, extra = "") => {
  if (condicion) {
    ok += 1;
    console.log(`  OK   ${texto}${extra ? "  — " + extra : ""}`);
  } else {
    mal += 1;
    console.log(`  MAL  ${texto}${extra ? "  — " + extra : ""}`);
  }
};

const b = await chromium.launch({ headless: true, executablePath: EJE });
const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } });
const p = await ctx.newPage();
try {
  await p.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(2500);
  await p.locator('input[type="email"]').first().fill(CORREO);
  await p.locator('input[type="password"]').first().fill(CLAVE);
  await p.locator('button[type="submit"]').first().click();
  await p.waitForTimeout(6000);

  await p.goto(`${BASE}/pacientes/${PACIENTE}`, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(4000);
  const pestana = p.locator('main >> text="Línea de tiempo"').first();
  await pestana.click();
  await p.waitForTimeout(5000);
  await p.screenshot({ path: `${SALIDA}/linea-${ETIQUETA}-ancha.png`, fullPage: false });

  console.log(`\n[${ETIQUETA}] ${PACIENTE}`);

  // --- 1. dos columnas, y la izquierda cerca del 40 % --------------
  const grilla = p.locator("main div.grid.lg\\:grid-cols-\\[minmax\\(0\\,2fr\\)_minmax\\(0\\,3fr\\)\\]").first();
  afirmar(await grilla.count().then((n) => n > 0), "hay una grilla de dos columnas");
  const cajas = await grilla.evaluate((g) =>
    [...g.children].map((c) => Math.round(c.getBoundingClientRect().width))
  );
  const total = cajas.reduce((a, c) => a + c, 0);
  const proporcion = total > 0 ? Math.round((cajas[0] / total) * 100) : 0;
  afirmar(cajas.length === 2, "la grilla tiene exactamente dos columnas", `anchos ${cajas.join(" / ")}`);
  afirmar(proporcion >= 36 && proporcion <= 44, "la lista ocupa cerca del 40 %", `${proporcion} %`);

  // --- 2. separadores por año --------------------------------------
  const lista = grilla.locator("> div").first().count ? grilla.locator("> *").first() : grilla;
  const anios = await p.evaluate(() => {
    const t = [...document.querySelectorAll("main ol li > p")]
      .map((x) => x.textContent.trim())
      .filter((x) => /^(19|20)\d\d$/.test(x));
    return t;
  });
  afirmar(anios.length >= 2, "hay separadores por año", anios.join(", ") || "ninguno");

  // --- 3. hay una consulta elegida y está COMPLETA ------------------
  const elegidos = await p.locator('main ol li [aria-current="true"]').count();
  afirmar(elegidos === 1, "exactamente un evento elegido al entrar", `elegidos: ${elegidos}`);
  const textoDerecha = await grilla.locator("> *").nth(1).innerText();
  afirmar(/La consulta/i.test(textoDerecha), "el panel de la derecha es la consulta");
  afirmar(
    /Ver el resumen/i.test(textoDerecha),
    "arranca en la atención COMPLETA (el botón ofrece volver al resumen)"
  );

  // --- 4. ícono y color por tipo -----------------------------------
  const pintas = await p.evaluate(() => {
    const filas = [...document.querySelectorAll("main ol li[data-tipo]")];
    const porTipo = {};
    let sinIcono = 0;
    let sinColor = 0;
    for (const fila of filas) {
      // EL CÍRCULO DEL ÍCONO, NO CUALQUIER REDONDEADO. La primera
      // versión preguntaba por `rounded-full` a secas y contaba también
      // las insignias («Digital Vet», «histórico»), que también son
      // redondas: daba 57 de 59 sobre 57 eventos. El círculo del tipo
      // es el que mide 7 por 7.
      const circulo = fila.querySelector("span.h-7.w-7");
      if (!circulo || !circulo.querySelector("svg")) sinIcono += 1;
      const color = circulo && (circulo.className.match(/bg-modulo-[a-z]+/) || [null])[0];
      if (!color) sinColor += 1;
      (porTipo[fila.dataset.tipo] ??= new Set()).add(color);
    }
    return {
      filas: filas.length,
      sinIcono,
      sinColor,
      mapa: Object.fromEntries(Object.entries(porTipo).map(([t, c]) => [t, [...c]])),
    };
  });
  afirmar(
    pintas.filas > 0 && pintas.sinIcono === 0,
    "todos los eventos tienen ícono",
    `${pintas.filas - pintas.sinIcono}/${pintas.filas}`
  );
  // SE MIDE LA PROPIEDAD, NO UN NÚMERO FIJO.
  //
  // «al menos dos colores» falla con un paciente que solo tiene
  // consultas, y ahí un solo color es lo correcto. Y «un color por
  // tipo» también está mal: hay siete tokens para diez tipos y tres se
  // reparten a propósito. Lo que de verdad tiene que cumplirse es que
  // ningún evento quede sin color y que un mismo tipo se vea siempre
  // del mismo color.
  const tiposConDosColores = Object.entries(pintas.mapa).filter(([, c]) => c.length !== 1);
  afirmar(pintas.sinColor === 0, "ningún evento se queda sin color");
  afirmar(
    tiposConDosColores.length === 0,
    "cada tipo se ve siempre del mismo color",
    Object.entries(pintas.mapa)
      .map(([t, c]) => `${t}=${c.join("|")}`)
      .join(" ")
  );

  // --- 5. elegir otra consulta cambia el panel ----------------------
  const consultas = p.locator("main ol li button");
  const cuantas = await consultas.count();
  let cambio = "no se pudo probar";
  if (cuantas > 1) {
    const antes = textoDerecha.slice(0, 400);
    for (let i = 1; i < Math.min(cuantas, 8); i += 1) {
      const esElegido = await consultas.nth(i).getAttribute("aria-current");
      if (esElegido === "true") continue;
      await consultas.nth(i).click();
      await p.waitForTimeout(3000);
      const despues = (await grilla.locator("> *").nth(1).innerText()).slice(0, 400);
      cambio = despues !== antes ? "cambió" : "no cambió";
      break;
    }
  }
  afirmar(cambio === "cambió", "al elegir otro evento el panel de la derecha cambia", cambio);
  await p.screenshot({ path: `${SALIDA}/linea-${ETIQUETA}-elegida.png` });

  // --- 6. el buscador ----------------------------------------------
  // LA PALABRA SE SACA DEL PACIENTE, no se fija a mano. «control»
  // existe en el expediente de Cleo y no en el de Mia, y un verificador
  // que depende de eso mide el dato y no el buscador. Se toma una
  // palabra larga del motivo de la consulta elegida, que por
  // construcción está en el texto de esa consulta.
  // SE PRUEBAN VARIAS PALABRAS, NO UNA.
  //
  // La primera version tomaba la primera palabra larga del panel
  // derecho, y desde que ahi aparecen titulos de seccion —«Prescripción»
  // cuando la consulta tiene receta— la palabra elegida podia ser una
  // etiqueta de la pantalla y no texto clinico. El buscador mira el
  // texto de la consulta, asi que una etiqueta da cero y el verificador
  // acusaba al buscador de algo que no hizo.
  const candidatas = (await grilla.locator("> *").nth(1).innerText())
    .split(/\s+/)
    .map((x) => x.replace(/[^\p{L}]/gu, ""))
    .filter((x) => x.length >= 6)
    .slice(0, 6);
  const buscador = p.locator('main input[name="linea-busqueda"]').first();
  let encontrada = null;
  for (const palabra of candidatas) {
    await buscador.fill("");
    await p.waitForTimeout(400);
    await buscador.fill(palabra);
    await p.waitForTimeout(3000);
    if ((await p.locator("main >> text=/coincidencias? de/").count()) > 0) {
      encontrada = palabra;
      break;
    }
  }
  afirmar(
    encontrada !== null,
    "el buscador contesta con coincidencias",
    encontrada
      ? `palabra: ${encontrada}`
      : `ninguna de ${candidatas.length} palabras dio resultado: ${candidatas.join(", ")}`
  );
  await p.screenshot({ path: `${SALIDA}/linea-${ETIQUETA}-busqueda.png` });
  await buscador.fill("");
  await p.waitForTimeout(1500);

  // --- 7. en angosto, el detalle va DEBAJO -------------------------
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(2500);
  const posiciones = await grilla.evaluate((g) =>
    [...g.children].map((c) => {
      const r = c.getBoundingClientRect();
      return { arriba: Math.round(r.top), izquierda: Math.round(r.left) };
    })
  );
  afirmar(
    posiciones.length === 2 && posiciones[1].arriba > posiciones[0].arriba,
    "a 390 px el detalle queda debajo de la lista",
    JSON.stringify(posiciones)
  );
  afirmar(
    await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    "a 390 px la página no se desborda a lo ancho"
  );
  await p.screenshot({ path: `${SALIDA}/linea-${ETIQUETA}-angosta.png`, fullPage: false });

  console.log(`\n[${ETIQUETA}] ${ok} bien, ${mal} mal`);
  if (mal > 0) process.exitCode = 1;
} catch (e) {
  console.error(`[${ETIQUETA}] FALLO: ${e.message}`);
  process.exitCode = 1;
} finally {
  await b.close();
}
