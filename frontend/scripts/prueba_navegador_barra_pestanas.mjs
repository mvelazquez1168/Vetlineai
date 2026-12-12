// ---------------------------------------------------------------------
// LA BARRA DE PESTAÑAS DEL EXPEDIENTE — pasada por navegador
// ---------------------------------------------------------------------
//
//   node scripts/prueba_navegador_barra_pestanas.mjs <correo> <clave> <pacienteId> <etiqueta>
//
// Mide sobre el DOM real, no sobre el código:
//
//   1. la barra tiene fondo propio, distinto del de la página;
//   2. la pestaña activa es una píldora sólida y su texto cumple AA;
//   3. cada pestaña tiene su ícono;
//   4. al bajar 1 200 px la barra sigue en pantalla y queda PEGADA
//      debajo de la franja del paciente, sin hueco ni superposición;
//   5. a 390 px las flechas se ven y desplazan de verdad la tira;
//   6. al elegir la última pestaña, la barra la trae a la vista.
// ---------------------------------------------------------------------
import { readFileSync } from "node:fs";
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

/** Contraste WCAG entre dos `rgb(...)`, para no discutir «se lee bien». */
const CONTRASTE = `(a, b) => {
  const leer = (s) => (s.match(/[\\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
  const lum = (c) => {
    const [r, g, bl] = c.map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const la = lum(leer(a));
  const lb = lum(leer(b));
  return Math.round(((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)) * 100) / 100;
}`;

const b = await chromium.launch({ headless: true, executablePath: EJE });
const p = await (await b.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
try {
  await p.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(2500);
  await p.locator('input[type="email"]').first().fill(CORREO);
  await p.locator('input[type="password"]').first().fill(CLAVE);
  await p.locator('button[type="submit"]').first().click();
  await p.waitForTimeout(6000);
  await p.goto(`${BASE}/pacientes/${PACIENTE}`, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(5000);

  console.log(`\n[${ETIQUETA}] ${PACIENTE}`);

  // --- 1 a 3: fondo, píldora, íconos -------------------------------
  const barra = await p.evaluate(
    (fn) => {
      const contraste = eval(fn);
      const tira = document.querySelector('[role="tablist"][aria-label="Secciones del expediente"]');
      const caja = tira?.parentElement;
      const pegada = caja?.parentElement;
      const botones = [...(tira?.querySelectorAll('[role="tab"]') ?? [])];
      const activa = botones.find((x) => x.getAttribute("aria-selected") === "true");
      const ea = activa && getComputedStyle(activa);
      return {
        hay: !!tira,
        fondoBarra: caja && getComputedStyle(caja).backgroundColor,
        fondoPagina: getComputedStyle(document.body).backgroundColor,
        pestanas: botones.length,
        conIcono: botones.filter((x) => x.querySelector("svg")).length,
        etiquetaActiva: activa?.textContent.trim(),
        radioActiva: ea?.borderTopLeftRadius,
        fondoActiva: ea?.backgroundColor,
        contrasteActiva: ea ? contraste(ea.color, ea.backgroundColor) : 0,
        posicion: pegada && getComputedStyle(pegada).position,
        topCalculado: pegada && getComputedStyle(pegada).top,
      };
    },
    CONTRASTE
  );
  // CUANTAS PESTANAS DEFINE EL CODIGO, no un numero escrito aca.
  //
  // Decia 12 y el 11 de diciembre se quito «Visitas»: el verificador
  // fallo sin que nada se hubiera roto. Lo que hay que comprobar es
  // que la barra dibuje TODAS las que la aplicacion define, sea cual
  // sea el numero.
  const fuente = readFileSync("src/components/expediente/PestanasExpediente.tsx", "utf8");
  const bloque = fuente.slice(fuente.indexOf("const PESTANAS"), fuente.indexOf("const ETIQUETA_EVENTO"));
  // Se cuentan las claves, no las llaves: varias entradas estan
  // escritas en varias lineas y `{ clave:` no las encontraba.
  const definidas = (bloque.match(/clave: "/g) ?? []).length;
  afirmar(
    barra.hay && barra.pestanas === definidas,
    "la barra dibuja todas las pestañas que define el codigo",
    `${barra.pestanas} dibujadas, ${definidas} definidas`
  );
  afirmar(
    barra.conIcono === barra.pestanas,
    "todas las pestañas tienen ícono",
    `${barra.conIcono}/${barra.pestanas}`
  );
  afirmar(
    barra.fondoBarra !== barra.fondoPagina,
    "la barra tiene fondo propio",
    `barra ${barra.fondoBarra} vs página ${barra.fondoPagina}`
  );
  afirmar(
    parseFloat(barra.radioActiva) >= 12,
    "la pestaña activa es una píldora",
    `radio ${barra.radioActiva}`
  );
  afirmar(
    barra.contrasteActiva >= 4.5,
    "y su texto cumple AA sobre el relleno",
    `${barra.contrasteActiva} : 1 sobre ${barra.fondoActiva}`
  );
  afirmar(barra.posicion === "sticky", "la barra es sticky", barra.posicion);
  afirmar(
    parseFloat(barra.topCalculado) > 0,
    "y se pega a la altura real de la franja, no a cero",
    `top ${barra.topCalculado}`
  );
  await p.screenshot({ path: `${SALIDA}/barra-${ETIQUETA}-arriba.png` });

  // --- 4: al bajar, sigue ahí y pegada a la franja -----------------
  await p.evaluate(() => window.scrollTo({ top: 1200 }));
  await p.waitForTimeout(1200);
  const alBajar = await p.evaluate(() => {
    const tira = document.querySelector('[role="tablist"][aria-label="Secciones del expediente"]');
    const pegada = tira?.parentElement?.parentElement;
    const franja = document.querySelector(".franja-pegada");
    const rb = pegada?.getBoundingClientRect();
    const rf = franja?.getBoundingClientRect();
    return {
      barraArriba: rb && Math.round(rb.top),
      barraVisible: rb && rb.top >= 0 && rb.bottom <= window.innerHeight,
      franjaAbajo: rf && Math.round(rf.bottom),
      hueco: rb && rf ? Math.round(rb.top - rf.bottom) : null,
    };
  });
  afirmar(alBajar.barraVisible, "al bajar 1 200 px la barra sigue en pantalla", `top ${alBajar.barraArriba}`);
  afirmar(
    alBajar.hueco !== null && Math.abs(alBajar.hueco) <= 2,
    "y queda pegada a la franja del paciente, sin hueco ni superposición",
    `${alBajar.hueco} px entre una y otra`
  );
  await p.screenshot({ path: `${SALIDA}/barra-${ETIQUETA}-abajo.png` });

  // --- 6: elegir la última la trae a la vista ----------------------
  await p.evaluate(() => window.scrollTo({ top: 0 }));
  await p.waitForTimeout(800);
  await p.locator('[role="tab"][data-clave="consentimientos"]').click();
  await p.waitForTimeout(2000);
  const traida = await p.evaluate(() => {
    const tira = document.querySelector('[role="tablist"][aria-label="Secciones del expediente"]');
    const boton = tira?.querySelector('[data-clave="consentimientos"]');
    const rt = tira.getBoundingClientRect();
    const rb = boton.getBoundingClientRect();
    return rb.left >= rt.left - 1 && rb.right <= rt.right + 1;
  });
  afirmar(traida, "al abrir la última pestaña, la barra la trae a la vista");

  // --- 5: a 390 px, flechas visibles y que desplazan ---------------
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(2000);
  const angosta = await p.evaluate(() => {
    const tira = document.querySelector('[role="tablist"][aria-label="Secciones del expediente"]');
    const caja = tira.parentElement;
    const flechas = [...caja.querySelectorAll("button")].filter((x) => !x.hasAttribute("role"));
    return {
      flechas: flechas.length,
      visibles: flechas.filter((x) => !x.className.includes("invisible")).length,
      desplazable: tira.scrollWidth > tira.clientWidth,
      desde: Math.round(tira.scrollLeft),
    };
  });
  afirmar(angosta.desplazable, "a 390 px la tira no entra entera, así que hay que poder correrla");
  afirmar(
    angosta.flechas === 2 && angosta.visibles >= 1,
    "y las flechas de desplazamiento se ven",
    `${angosta.visibles} de ${angosta.flechas} visibles`
  );
  // Se pulsa la que esté visible y se comprueba que la tira SE MOVIÓ.
  const antes = angosta.desde;
  await p.evaluate(() => {
    const caja = document.querySelector('[role="tablist"][aria-label="Secciones del expediente"]')
      .parentElement;
    const visible = [...caja.querySelectorAll("button")].filter(
      (x) => !x.hasAttribute("role") && !x.className.includes("invisible")
    )[0];
    visible?.click();
  });
  await p.waitForTimeout(1500);
  const despues = await p.evaluate(
    () =>
      Math.round(
        document.querySelector('[role="tablist"][aria-label="Secciones del expediente"]').scrollLeft
      )
  );
  afirmar(despues !== antes, "y al pulsarlas la tira se mueve de verdad", `${antes} → ${despues}`);
  afirmar(
    await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    "a 390 px la página no se desborda a lo ancho"
  );
  await p.screenshot({ path: `${SALIDA}/barra-${ETIQUETA}-angosta.png` });

  console.log(`\n[${ETIQUETA}] ${ok} bien, ${mal} mal`);
  if (mal > 0) process.exitCode = 1;
} catch (e) {
  console.error(`[${ETIQUETA}] FALLO: ${e.message}`);
  process.exitCode = 1;
} finally {
  await b.close();
}
