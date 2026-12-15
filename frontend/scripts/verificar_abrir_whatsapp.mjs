// ---------------------------------------------------------------------
// ABRIR WHATSAPP DIRECTO — pedido de Miguel del 14 de diciembre
// ---------------------------------------------------------------------
//
//   docker compose exec -T frontend node scripts/verificar_abrir_whatsapp.mjs
//
// ---------------------------------------------------------------------
// EL DEFECTO
// ---------------------------------------------------------------------
//
// «Enviar por WhatsApp» abría `wa.me`, que **redirige** a
// `api.whatsapp.com/send`: la página intermedia de WhatsApp y encima el
// diálogo «¿Abrir WhatsApp?» del navegador. Dos clics de más por cada
// mensaje, y recepción despacha decenas por mañana.
//
// ---------------------------------------------------------------------
// POR QUÉ EJECUTA EL MÓDULO Y NO LEE EL CÓDIGO
// ---------------------------------------------------------------------
//
// Lo que hay que comprobar es **la dirección que sale**, carácter por
// carácter: una tilde mal codificada o un salto de línea convertido en
// espacio no se ven mirando el código, se ven en el mensaje que le llega
// al cliente. Se transpila con esbuild y se llama a la función real, que
// es la misma técnica del verificador de fechas.
// ---------------------------------------------------------------------

import { build } from "esbuild";

let fallas = 0;
function ok(condicion, que, detalle) {
  console.log(`  ${condicion ? "✓" : "✗"} ${que}${detalle === undefined ? "" : ` — ${detalle}`}`);
  if (!condicion) fallas += 1;
}

const paquete = await build({
  entryPoints: ["src/lib/abrirWhatsApp.ts"],
  bundle: true,
  format: "esm",
  write: false,
  platform: "neutral",
});
const { enlaceDeWhatsApp, soloDigitos, PESTANA_DE_WHATSAPP } = await import(
  `data:text/javascript;base64,${Buffer.from(paquete.outputFiles[0].text).toString("base64")}`
);

console.log("\nAbrir WhatsApp sin la página intermedia\n");

// --- 1. LAS DOS FORMAS, Y NINGUNA ES wa.me ----------------------------
console.log("  Las dos formas:");
{
  const app = enlaceDeWhatsApp("aplicacion", "50683486021", "Hola");
  const web = enlaceDeWhatsApp("web", "50683486021", "Hola");
  ok(app.startsWith("whatsapp://send?phone=50683486021&"), "la aplicación usa el esquema propio", app);
  ok(
    web.startsWith("https://web.whatsapp.com/send?phone=50683486021&"),
    "WhatsApp Web entra directo al chat",
    web
  );
  // LO QUE SE QUITÓ. Es la aserción que da sentido a todo lo demás: si
  // mañana alguien vuelve a `wa.me`, vuelven los dos clics.
  for (const [nombre, url] of [["aplicación", app], ["web", web]]) {
    ok(!url.includes("wa.me"), `la ${nombre} NO pasa por wa.me`);
    ok(!url.includes("api.whatsapp.com"), `la ${nombre} NO pasa por api.whatsapp.com`);
  }
}

// --- 2. EL TELÉFONO, LIMPIO -------------------------------------------
//
// Un «+», un espacio o un guion que se cuele hace que WhatsApp abra el
// chat VACÍO, y eso se ve como «el botón no funciona».
console.log("");
console.log("  El teléfono:");
for (const [crudo, esperado] of [
  ["50683486021", "50683486021"],
  ["+50683486021", "50683486021"],
  ["+506 8348 6021", "50683486021"],
  ["8348-6021", "83486021"],
]) {
  ok(soloDigitos(crudo) === esperado, `«${crudo}» → ${esperado}`, soloDigitos(crudo));
}

// --- 3. EL TEXTO: TILDES, «¿» Y SALTOS DE LÍNEA -----------------------
//
// EL MENSAJE LARGO DE VARIAS MASCOTAS, que es lo que pidió Miguel probar.
// Es el texto real de un resumen de preventivos con tres mascotas: lleva
// tildes, la «ñ», signos de apertura, dos puntos, comas y saltos de línea.
console.log("");
console.log("  El mensaje largo de tres mascotas:");
{
  const LARGO = [
    "Hola María, en Medicavet le recordamos lo que viene:",
    "",
    "• Lola: la vacuna múltiple, recomendada para el 18 de diciembre; y la desparasitación interna, pendiente desde el 20 de noviembre.",
    "• Ñandú: la vacuna contra la rabia, recomendada para el 22 de diciembre.",
    "• Bigotón: la vacuna anual (múltiple+tos+rabia), pendiente desde el 3 de octubre.",
    "",
    "¿Le agendamos? Conteste por acá y lo coordinamos. — Medicavet",
  ].join("\n");

  const web = enlaceDeWhatsApp("web", "+506 8348 6021", LARGO);
  const app = enlaceDeWhatsApp("aplicacion", "+506 8348 6021", LARGO);

  // LA PRUEBA DE VERDAD: se decodifica lo que viaja y tiene que volver a
  // ser el texto original, exacto. Comparar contra una cadena codificada
  // escrita a mano probaría que yo sé codificar, no que el módulo lo hace.
  for (const [nombre, url] of [["Web", web], ["aplicación", app]]) {
    const texto = decodeURIComponent(new URL(url).searchParams.get("text") ?? "");
    ok(texto === LARGO, `en ${nombre}, el texto vuelve idéntico al original`);
  }

  // Y las piezas que más se rompen, una por una.
  const codificado = web.split("&text=")[1];
  ok(codificado.includes("%C3%BA"), "la «ú» de «Ñandú» viaja codificada");
  ok(codificado.includes("%C3%91"), "la «Ñ» mayúscula viaja codificada");
  ok(codificado.includes("%C2%BF"), "el «¿» de apertura viaja codificado");
  ok(codificado.includes("%0A"), "los saltos de línea viajan como %0A");
  ok(!codificado.includes("+"), "los espacios NO se codifican como «+» (WhatsApp los dejaría así)");
  ok(
    !/[áéíóúñÁÉÍÓÚÑ¿¡]/.test(codificado),
    "no queda ni un carácter acentuado sin codificar en la URL"
  );

  // EL «+» DEL TELÉFONO tampoco puede quedar: va en la parte del número,
  // no en el texto, y ahí no existe la codificación por porcentaje.
  ok(
    new URL(web).searchParams.get("phone") === "50683486021",
    "el teléfono llega sin «+» ni espacios",
    new URL(web).searchParams.get("phone")
  );
}

// --- 4. UNA SOLA PESTAÑA ----------------------------------------------
//
// Con `_blank` cada envío abría una pestaña nueva: treinta mensajes,
// treinta pestañas de WhatsApp Web cargando la aplicación entera.
console.log("");
console.log("  La pestaña:");
ok(
  PESTANA_DE_WHATSAPP === "vetline-whatsapp",
  "WhatsApp Web tiene un nombre de pestaña fijo",
  PESTANA_DE_WHATSAPP
);
ok(
  PESTANA_DE_WHATSAPP !== "_blank" && PESTANA_DE_WHATSAPP !== "",
  "y no es «_blank», que es lo que abría una por envío"
);

// --- 5. EL TEXTO VACÍO NO ROMPE ---------------------------------------
console.log("");
console.log("  Los bordes:");
{
  const sinTexto = enlaceDeWhatsApp("web", "50683486021", "");
  ok(sinTexto.endsWith("&text="), "sin texto, la dirección sigue siendo válida", sinTexto);
  const sinNumero = enlaceDeWhatsApp("web", "", "Hola");
  ok(sinNumero.includes("phone=&"), "sin teléfono no se inventa un número", sinNumero);
}

console.log("");
if (fallas > 0) {
  console.log(`HAY ${fallas} FALLA(S).`);
  process.exit(1);
}
console.log("TODO OK.");
