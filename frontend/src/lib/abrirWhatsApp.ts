// ---------------------------------------------------------------------
// ABRIR WHATSAPP SIN LOS DOS PASOS DE MÁS — pedido de Miguel del 14/12
// ---------------------------------------------------------------------
//
// «Enviar por WhatsApp» abría `wa.me`, que **redirige** a
// `api.whatsapp.com/send`: la página intermedia de WhatsApp («Continuar
// al chat») y encima el diálogo del navegador «¿Abrir WhatsApp?». Dos
// clics de más **por cada mensaje**, y recepción despacha decenas por
// mañana.
//
// ---------------------------------------------------------------------
// POR QUÉ LA DECISIÓN ES DEL DISPOSITIVO Y NO DE LA CLÍNICA
// ---------------------------------------------------------------------
//
// La misma persona usa la computadora del mostrador --donde tiene
// WhatsApp Web abierto en una pestaña-- y a veces su teléfono --donde
// tiene la aplicación--. No es una preferencia de la clínica ni del
// usuario en la base: es de **este navegador**. Por eso vive en
// `localStorage` y no en `personas`.
//
// Y SE PREGUNTA LA PRIMERA VEZ en vez de adivinar: detectar «¿esto es un
// teléfono?» por el `userAgent` acierta casi siempre y falla justo en los
// casos raros --una tableta en el mostrador-- sin que nadie pueda
// corregirlo.
//
// ---------------------------------------------------------------------
// LAS DOS FORMAS, Y QUÉ TIENE CADA UNA
// ---------------------------------------------------------------------
//
// · **Aplicación** — `whatsapp://send?phone=…&text=…`. Es el esquema
//   propio: el sistema operativo abre la aplicación directo, sin página
//   intermedia. Si no está instalada no pasa nada visible, y por eso la
//   pantalla avisa que se puede cambiar la opción.
// · **WhatsApp Web** — `https://web.whatsapp.com/send?phone=…&text=…`.
//   Entra directo al chat sin la página de «Continuar».
//
// `wa.me` NO se usa más. Era el único que necesitaba el rodeo.
//
// ---------------------------------------------------------------------
// LA MISMA PESTAÑA, SIEMPRE
// ---------------------------------------------------------------------
//
// Con `target="_blank"` cada envío abría **una pestaña nueva**: treinta
// mensajes, treinta pestañas de WhatsApp Web, cada una cargando la
// aplicación entera. Con un nombre fijo (`vetline-whatsapp`) el navegador
// reutiliza la misma, que además es donde la sesión ya está iniciada.
//
// `noopener` se cae a propósito cuando hay nombre: con `noopener` el
// navegador IGNORA el nombre y vuelve a abrir una pestaña nueva cada vez
// --son incompatibles por definición--. Se acepta porque el destino es
// WhatsApp, no una página de terceros, y porque lo que se evita es peor.
// ---------------------------------------------------------------------

export type ComoAbrirWhatsApp = "aplicacion" | "web";

/** La clave en el navegador. Lleva el prefijo del sistema, como las otras. */
const CLAVE = "vetline:whatsapp:abrir-en";

/** El nombre fijo de la pestaña de WhatsApp Web. Ver arriba. */
export const PESTANA_DE_WHATSAPP = "vetline-whatsapp";

/**
 * Cómo abrir WhatsApp en ESTE navegador, o `null` si todavía no se eligió.
 *
 * Devolver `null` y no un valor por omisión es lo que permite preguntar la
 * primera vez: con un valor por omisión no hay forma de distinguir «eligió
 * la aplicación» de «nunca eligió».
 */
export function comoAbrirWhatsApp(): ComoAbrirWhatsApp | null {
  try {
    const v = localStorage.getItem(CLAVE);
    return v === "aplicacion" || v === "web" ? v : null;
  } catch {
    // Un navegador con el almacenamiento bloqueado no es un error: se
    // pregunta cada vez, que es molesto pero funciona.
    return null;
  }
}

export function guardarComoAbrirWhatsApp(como: ComoAbrirWhatsApp): void {
  try {
    localStorage.setItem(CLAVE, como);
  } catch {
    // ni modo: ver arriba
  }
}

/**
 * El teléfono como lo quiere WhatsApp: solo dígitos, con código de país.
 *
 * El backend ya lo guarda en E.164 sin el «+» (`telefonoE164`), pero esto
 * limpia igual: un «+», un espacio o un guion que se cuele hace que
 * WhatsApp abra el chat vacío, y eso se ve como «el botón no funciona».
 */
export function soloDigitos(telefono: string): string {
  return telefono.replace(/\D/g, "");
}

/**
 * La dirección para abrir el chat con el texto escrito.
 *
 * EL TEXTO SE CODIFICA CON `encodeURIComponent`, que es lo que respeta
 * tildes, la «ñ», los signos de apertura («¿», «¡») y los saltos de
 * línea. Armarlo con `+` o con `escape` --dos formas que circulan-- rompe
 * los acentos y convierte los saltos de línea en espacios, y un resumen de
 * preventivos de tres mascotas sale como un párrafo ilegible.
 */
export function enlaceDeWhatsApp(
  como: ComoAbrirWhatsApp,
  telefono: string,
  texto: string
): string {
  const numero = soloDigitos(telefono);
  const t = encodeURIComponent(texto);
  return como === "aplicacion"
    ? `whatsapp://send?phone=${numero}&text=${t}`
    : `https://web.whatsapp.com/send?phone=${numero}&text=${t}`;
}

/**
 * Abre WhatsApp con el mensaje, por donde este navegador eligió.
 *
 * La aplicación se abre en la MISMA pestaña (`location.href`): un esquema
 * propio no dibuja nada, así que abrir una pestaña para él deja una
 * pestaña en blanco colgando. WhatsApp Web va a su pestaña con nombre.
 */
export function abrirWhatsApp(
  como: ComoAbrirWhatsApp,
  telefono: string,
  texto: string
): void {
  const url = enlaceDeWhatsApp(como, telefono, texto);
  if (como === "aplicacion") {
    window.location.href = url;
    return;
  }
  window.open(url, PESTANA_DE_WHATSAPP);
}
