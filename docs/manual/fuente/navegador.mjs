// ---------------------------------------------------------------------
// EL NAVEGADOR DEL MANUAL
//
// Un solo lugar donde se abre el navegador, se entra al sistema con un
// rol y se guarda una captura. Lo usan "capturar.mjs" (las imagenes del
// manual) e "inventario.mjs" (el recorrido que lista menu, pestanas y
// pantallas reales).
//
// Corre contra el ambiente de ESTA sesion —frontend 5191, backend 4300,
// base vetplatform_manual— y entra como una de las ocho personas de
// Clinica Demo Vetline. Ver docs/manual/ambiente/README.md.
// ---------------------------------------------------------------------
import { chromium } from "playwright-core";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
export const RAIZ_MANUAL = join(AQUI, "..");
export const DIR_CAPTURAS = join(RAIZ_MANUAL, "capturas");

export const BASE = process.env.MANUAL_BASE ?? "http://localhost:5191";
export const CLAVE = process.env.MANUAL_CLAVE ?? "ManualDemo2026!";

/** El ancho que pide el prompt. El alto es el del visor, no el del recorte. */
export const ANCHO = 1280;

export const PERSONAS = {
  admin: { correo: "manual.admin@demo.vetlineai.com", nombre: "Marcela Soto Quesada", rol: "Administrador" },
  medico: { correo: "manual.medico@demo.vetlineai.com", nombre: "Dra. Lucia Ramirez Mora", rol: "Médico" },
  recepcion: { correo: "manual.recepcion@demo.vetlineai.com", nombre: "Karla Jimenez Alfaro", rol: "Recepción" },
  caja: { correo: "manual.caja@demo.vetlineai.com", nombre: "Esteban Vargas Leon", rol: "Caja" },
  farmacia: { correo: "manual.farmacia@demo.vetlineai.com", nombre: "Natalia Brenes Umana", rol: "Farmacia" },
  asistente: { correo: "manual.asistente@demo.vetlineai.com", nombre: "Diego Chaves Rojas", rol: "Asistente técnico" },
  estetica: { correo: "manual.estetica@demo.vetlineai.com", nombre: "Paola Mendez Solis", rol: "Estética" },
  contador: { correo: "manual.contador@demo.vetlineai.com", nombre: "Rodolfo Arias Castro", rol: "Contador" },
};

/**
 * EL CHROMIUM QUE YA ESTA EN LA MAQUINA, buscado y no escrito a mano.
 *
 * Los guiones de prueba del repositorio traen la ruta con el numero de
 * version adentro (chromium_headless_shell-1248). Eso se rompe en
 * silencio la proxima vez que Playwright actualice el navegador, asi que
 * aca se elige la carpeta de version mas alta que exista.
 */
function ejecutableChromium() {
  if (process.env.MANUAL_CHROMIUM) return process.env.MANUAL_CHROMIUM;
  const base = join(process.env.LOCALAPPDATA ?? "", "ms-playwright");
  if (!existsSync(base)) return undefined; // que Playwright busque el suyo
  const candidatos = readdirSync(base)
    .filter((d) => d.startsWith("chromium_headless_shell-") || d.startsWith("chromium-"))
    .map((d) => ({ d, v: Number(d.split("-").pop()) }))
    .sort((a, b) => b.v - a.v);
  for (const c of candidatos) {
    for (const rel of ["chrome-headless-shell-win64/chrome-headless-shell.exe", "chrome-win/chrome.exe"]) {
      const p = join(base, c.d, rel);
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

/**
 * Abre el navegador y entra al sistema con una de las personas del
 * equipo del manual. Devuelve tambien "errores", que acumula los
 * mensajes de consola y las respuestas 4xx/5xx: una captura tomada
 * sobre una pantalla que fallo no sirve, y conviene que se vea.
 */
export async function abrirSesion(clave, opciones = {}) {
  const alto = opciones.alto ?? 900;
  const persona = PERSONAS[clave];
  if (!persona) throw new Error("no conozco a " + clave + "; son: " + Object.keys(PERSONAS).join(", "));

  const navegador = await chromium.launch({ headless: true, executablePath: ejecutableChromium() });
  const contexto = await navegador.newContext({
    viewport: { width: ANCHO, height: alto },
    locale: "es-CR",
    timezoneId: "America/Costa_Rica",
    // Sin esto, cada captura sale con animaciones a medias.
    reducedMotion: "reduce",
  });
  const pagina = await contexto.newPage();
  const errores = [];
  pagina.on("console", (m) => {
    if (m.type() === "error") errores.push("consola: " + m.text().slice(0, 200));
  });
  pagina.on("response", (r) => {
    if (r.status() >= 400) errores.push("HTTP " + r.status() + " " + r.url().slice(0, 160));
  });

  // HASTA TRES INTENTOS, y no por prolijidad: la peticion del navegador
  // al Keycloak que esta detras del reenvio del 8091 se queda colgada de
  // vez en cuando —el mismo pedido con `curl` contesta en dos segundos—
  // y, cuando pasa, el boton se queda en «Ingresando…» para siempre. Un
  // recorrido de sesenta pantallas no se puede caer por eso.
  let entro = false;
  let ultimoError = null;
  // CINCO INTENTOS Y UNA PAUSA ENTRE ELLOS. El servidor de desarrollo
  // de Vite, sobre un montaje de Windows, deja caer la conexion
  // (ERR_CONNECTION_RESET) cuando se le encima trabajo, y vuelve solo
  // unos segundos despues. Reintentar en seguida lo empeora.
  for (let intento = 1; intento <= 5 && !entro; intento++) {
    if (intento > 1) await new Promise((r) => setTimeout(r, 8000));
    try {
      await pagina.goto(BASE + "/login", { waitUntil: "domcontentloaded", timeout: 180000 });
      const campoCorreo = pagina.locator('input[type="email"], input[name="username"]').first();
      await campoCorreo.waitFor({ timeout: 60000 });
      await campoCorreo.fill(persona.correo);
      await pagina.locator('input[type="password"]').first().fill(CLAVE);
      await pagina.locator('button[type="submit"]').first().click();
      // La entrada termina cuando el navegador deja /login.
      // 120 s y no 45: con el servidor de desarrollo frio, una sola ruta
      // tarda mas de treinta segundos en compilar sus modulos, y el
      // cambio de pantalla despues de entrar es otra carga mas. Con 45
      // el primer intento fallaba siempre y los tres reintentos no
      // alcanzaban.
      await pagina.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 120000 });
      entro = true;
    } catch (e) {
      ultimoError = e;
      console.log("  (intento " + intento + " de entrar como " + clave + ": no respondio, se reintenta)");
    }
  }
  if (!entro) {
    await navegador.close().catch(() => {});
    throw ultimoError ?? new Error("no se pudo entrar como " + clave);
  }
  await reposo(pagina);

  return { navegador, contexto, pagina, persona, errores };
}

/**
 * Abre el navegador SIN entrar al sistema, para las pantallas que se
 * ven sin sesion: la de ingreso, la de restablecer la contrasena, la de
 * aceptar una invitacion y las publicas de un solo uso (firmar un
 * consentimiento, verificar un certificado, darse de baja de los
 * avisos).
 */
export async function abrirSesionAnonima(opciones = {}) {
  const alto = opciones.alto ?? 900;
  const navegador = await chromium.launch({ headless: true, executablePath: ejecutableChromium() });
  const contexto = await navegador.newContext({
    viewport: { width: ANCHO, height: alto },
    locale: "es-CR",
    timezoneId: "America/Costa_Rica",
    reducedMotion: "reduce",
  });
  const pagina = await contexto.newPage();
  const errores = [];
  pagina.on("console", (m) => {
    if (m.type() === "error") errores.push("consola: " + m.text().slice(0, 200));
  });
  pagina.on("response", (r) => {
    if (r.status() >= 400) errores.push("HTTP " + r.status() + " " + r.url().slice(0, 160));
  });
  return { navegador, contexto, pagina, persona: { rol: "sin sesión" }, errores };
}

/**
 * ESPERA A QUE LA PANTALLA ESTE QUIETA, en vez de dormir un rato fijo.
 *
 * Primero la red (el sistema carga casi todo con fetch), despues los
 * carteles de "cargando" del sistema de diseno, y por ultimo un respiro
 * corto para que terminen las transiciones de CSS.
 */
export async function reposo(pagina, opciones = {}) {
  const ms = opciones.ms ?? 400;
  await pagina.waitForLoadState("domcontentloaded").catch(() => {});
  await pagina.waitForLoadState("networkidle", { timeout: 60000 }).catch(() => {});
  await pagina
    .locator('[role="progressbar"], .animate-pulse, [data-cargando="true"]')
    .first()
    .waitFor({ state: "hidden", timeout: 15000 })
    .catch(() => {});
  await pagina.waitForTimeout(ms);
}

/** Va a una ruta del sistema y espera a que quede quieta. */
export async function ir(pagina, ruta, opciones = {}) {
  await pagina.goto(BASE + ruta, { waitUntil: "domcontentloaded", timeout: 180000 });
  await reposo(pagina, opciones);
}

/**
 * Guarda una captura en docs/manual/capturas/<nombre>.webp.
 *
 * WebP de calidad media, como pide el prompt: una pantalla de 1280 px
 * pesa decenas de kB en vez de cientos, y el archivo final tiene que
 * caber en 40 MB con capturas de todo el sistema.
 *
 * Playwright no escribe WebP, asi que la captura sale PNG y la convierte
 * el propio navegador con un canvas: no hace falta una biblioteca de
 * imagenes y el codificador es el de Chromium.
 */
export async function capturar(pagina, nombre, opciones = {}) {
  const calidad = opciones.calidad ?? 0.82;
  if (!existsSync(DIR_CAPTURAS)) mkdirSync(DIR_CAPTURAS, { recursive: true });
  const png = await pagina.screenshot({ fullPage: opciones.completa ?? false, clip: opciones.recorte });
  const webp = await pagina.evaluate(async (args) => {
    const imagen = new Image();
    imagen.src = "data:image/png;base64," + args.datos;
    await imagen.decode();
    const lienzo = document.createElement("canvas");
    lienzo.width = imagen.naturalWidth;
    lienzo.height = imagen.naturalHeight;
    lienzo.getContext("2d").drawImage(imagen, 0, 0);
    const url = lienzo.toDataURL("image/webp", args.calidad);
    return { base64: url.split(",")[1], ancho: imagen.naturalWidth, alto: imagen.naturalHeight };
  }, { datos: png.toString("base64"), calidad });

  const bytes = Buffer.from(webp.base64, "base64");
  writeFileSync(join(DIR_CAPTURAS, nombre + ".webp"), bytes);
  // El tamano real queda escrito al lado: el generador lo necesita para
  // poner width/height en el <img> y no saltar el texto al cargar.
  writeFileSync(
    join(DIR_CAPTURAS, nombre + ".json"),
    JSON.stringify({ nombre, ancho: webp.ancho, alto: webp.alto, pesoKb: Math.round(bytes.length / 1024) }, null, 1)
  );
  console.log("  captura " + nombre + " — " + webp.ancho + "x" + webp.alto + ", " + Math.round(bytes.length / 1024) + " kB");
  return { ancho: webp.ancho, alto: webp.alto };
}

/** Cierra todo. Siempre en un finally. */
export async function cerrar(sesion) {
  if (!sesion) return;
  await sesion.contexto?.close().catch(() => {});
  await sesion.navegador?.close().catch(() => {});
}
