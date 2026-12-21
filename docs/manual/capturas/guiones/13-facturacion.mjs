// Capturas del capítulo «Facturación electrónica».

export default [
  {
    nombre: "facturacion-lista",
    rol: "caja",
    ruta: "/facturacion",
    alto: 1050,
    marcas: [
      { numero: 1, selector: 'text=/pendiente de transmitir a Hacienda/ >> xpath=ancestor::div[1]' },
      { numero: 2, selector: 'a:has-text("Emitir"), button:has-text("Emitir")' },
      { numero: 3, selector: 'a:has-text("Recibidos"), button:has-text("Recibidos")' },
      { numero: 4, selector: 'a:has-text("Emisor"), button:has-text("Emisor")' },
      { numero: 5, selector: "thead" },
    ],
  },
  {
    // EL INTERRUPTOR DE ENVIO A HACIENDA (pantallas de caja, 1/3). El
    // recorte arranca en el interruptor mismo y llega hasta la lista de
    // verificacion, que es lo que se mira junto: «¿mando ya?» y «¿que me
    // falta para poder?».
    //
    // ADMIN Y NO CAJA: el emisor y las credenciales son los dos unicos
    // puntos de facturacion que el backend restringe a administracion.
    nombre: "facturacion-interruptor",
    rol: "admin",
    ruta: "/facturacion/emisor",
    alto: 1050,
    async antes(pagina) {
      const nodo = pagina.locator("text=/Enviar comprobantes a Hacienda/").first();
      await nodo.waitFor({ timeout: 30000 });
      await nodo.evaluate((n) => n.scrollIntoView({ block: "start" }));
      await pagina.waitForTimeout(700);
      const caja = await nodo.boundingBox();
      if (!caja) return undefined;
      const visor = pagina.viewportSize();
      const y = Math.max(0, caja.y - 40);
      return { x: 0, y, width: 1280, height: Math.min(640, visor.height - y) };
    },
  },
  { nombre: "facturacion-emitir", rol: "caja", ruta: "/facturacion/emitir", alto: 1050 },
  { nombre: "facturacion-recibidos", rol: "caja", ruta: "/facturacion/recibidos", alto: 700 },
  { nombre: "facturacion-perfiles", rol: "caja", ruta: "/facturacion/perfiles", alto: 1050 },
];
