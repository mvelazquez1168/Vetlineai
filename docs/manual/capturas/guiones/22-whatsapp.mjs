// Capturas del capítulo «WhatsApp asistido».
//
// EL CANAL ESTÁ ENCENDIDO en la clínica de demostración de esta sesión
// —decisión de Miguel del 15 de diciembre— y la bandeja está sembrada
// con `sembrar_whatsapp_demostracion.ts`: siete pendientes, tres
// despachados con su resultado, uno omitido y uno vencido.
//
// LA FRANJA HORARIA DE LA CLINICA DEMO QUEDO EN 00:00–23:59, y es a
// proposito: con la franja normal de 08:00–20:00, pulsar «Enviar por
// WhatsApp» de madrugada NO abre nada —el sistema vuelve a comprobar
// si se puede enviar y omite el envio con el motivo «fuera de la
// franja»—, asi que estas capturas solo se podian tomar en horario de
// oficina. Con la franja abierta se toman a cualquier hora y lo que se
// ve es el mismo flujo.
//
// NADA SALE A NINGÚN TELÉFONO: la clínica de demostración tiene el
// envío frenado, los nombres son generados y los números son de la
// serie +506 6100 00xx, que no existe.
//
// POR QUÉ «WHATSAPP WEB» Y NO «LA APLICACIÓN» al elegir dónde abrir: la
// aplicación navega la MISMA pestaña a `whatsapp://`, que en el
// navegador de las capturas deja la pantalla en blanco. WhatsApp Web
// abre una pestaña aparte y la bandeja queda intacta para capturarla.

export default [
  {
    nombre: "whatsapp-bandeja",
    rol: "admin",
    ruta: "/crm?tab=whatsapp",
    alto: 1100,
    espera: 3000,
    marcas: [
      { numero: 1, selector: ':text("mensajes por despachar")' },
      { numero: 2, selector: ':text("Ver también los despachados de hoy")' },
      { numero: 3, selector: 'button:has-text("Enviar por WhatsApp")' },
      { numero: 4, selector: 'button:has-text("Editar el texto")' },
      { numero: 5, selector: 'button:has-text("No enviar")' },
    ],
  },
  {
    // LA PREGUNTA DE LA PRIMERA VEZ, una sola vez por computadora.
    nombre: "whatsapp-donde-abrir",
    rol: "admin",
    ruta: "/crm?tab=whatsapp",
    alto: 1100,
    espera: 3000,
    async antes(pagina) {
      await pagina.locator("button", { hasText: /^Enviar por WhatsApp$/ }).first().click();
      await pagina.locator("text=/Dónde abrimos WhatsApp/i").first().waitFor({ timeout: 30000 });
      await pagina.waitForTimeout(1200);
    },
  },
  {
    // EL ENVÍO EN CURSO, con «Ya lo envié». Se elige WhatsApp Web, se
    // abre uno de verdad —el servidor lo marca «abierto»— y se captura
    // la fila con sus dos botones.
    nombre: "whatsapp-ya-lo-envie",
    rol: "admin",
    ruta: "/crm?tab=whatsapp",
    alto: 1100,
    espera: 3000,
    async antes(pagina) {
      await pagina.locator("button", { hasText: /^Enviar por WhatsApp$/ }).first().click();
      await pagina.locator("text=/Dónde abrimos WhatsApp/i").first().waitFor({ timeout: 30000 });
      await pagina.locator("button", { hasText: /WhatsApp Web/i }).first().click();
      await pagina
        .locator("button", { hasText: /^Ya lo envié$/ })
        .first()
        .waitFor({ timeout: 60000 });
      await pagina.waitForTimeout(1500);
      const nodo = pagina.locator("button", { hasText: /^Ya lo envié$/ }).first();
      // SE SUBE LA FILA AL VISOR ANTES DE MEDIRLA. Sin esto el boton
      // cae debajo del pliegue, `y` queda cerca de 1100 y el recorte
      // pide un alto negativo.
      await nodo.evaluate((n) => n.scrollIntoView({ block: "center" }));
      await pagina.waitForTimeout(800);
      const caja = await nodo.boundingBox();
      const y = Math.max(0, caja.y - 300);
      return { x: 0, y, width: 1280, height: Math.min(440, 1100 - y) };
    },
  },
];
