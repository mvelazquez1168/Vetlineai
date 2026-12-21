// Capturas del capítulo «Caja y cobros».
//
// Las toma CAJA, que es quien vive en esta pantalla.

async function recorteDesde(pagina, texto, alto = 560) {
  const nodo = pagina.locator(`text=${texto}`).first();
  await nodo.waitFor({ timeout: 20000 });
  // AL TOPE DEL VISOR, no «lo justo para que se vea»:
  // scrollIntoViewIfNeeded deja el elemento pegado al borde de abajo y
  // el recorte queda de cien pixeles. Con block:"start" queda arriba y
  // entra todo el bloque.
  await nodo.evaluate((n) => n.scrollIntoView({ block: "start" }));
  await pagina.waitForTimeout(800);
  const caja = await nodo.boundingBox();
  if (!caja) return undefined;
  const visor = pagina.viewportSize();
  const y = Math.max(0, caja.y - 40);
  return { x: 0, y, width: 1280, height: Math.min(alto, visor.height - y) };
}

export default [
  {
    nombre: "caja-del-dia",
    rol: "caja",
    ruta: "/ventas",
    alto: 1050,
    marcas: [
      { numero: 1, selector: 'text=/Caja principal/ >> xpath=ancestor::div[2]' },
      { numero: 2, selector: 'button:has-text("Movimiento de efectivo")' },
      { numero: 3, selector: 'button:has-text("Cerrar con arqueo")' },
      { numero: 4, selector: 'button:has-text("Cobrar") >> nth=0' },
      { numero: 5, selector: 'text=/cobrado hoy/i >> xpath=ancestor::div[2]' },
    ],
  },
  {
    nombre: "caja-lo-que-deberia-haber",
    rol: "caja",
    ruta: "/ventas",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Lo que debería haber/", 480);
    },
  },
  {
    nombre: "caja-cuentas-abiertas",
    rol: "caja",
    ruta: "/ventas",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Una cuenta puede quedar abierta varios días/", 520);
    },
  },
  {
    nombre: "caja-cobro",
    rol: "caja",
    ruta: "/ventas",
    alto: 1050,
    // POR LA PUERTA CORRECTA: desde «Cobrar» de la caja del día, que es
    // la que lleva la sesión en la dirección. Entrar a /ventas/cobro
    // directo deja la pantalla sin sesión (ver V-015).
    async antes(pagina) {
      await pagina.getByRole("button", { name: /^Cobrar$/ }).first().click();
      await pagina.waitForTimeout(3500);
    },
  },
  {
    // EL TIQUETE CON DOCUMENTO INTERNO (pantallas de caja, 2/3).
    //
    // POR QUE UN COBRO FIJO Y NO UNO CUALQUIERA: para que el tiquete diga
    // «DOCUMENTO INTERNO» la venta tiene que haberse cobrado con el envio
    // a Hacienda APAGADO. Este cobro se hizo asi a proposito el 20 de
    // diciembre en la Clinica Demo —se apago el interruptor, se cobro una
    // consulta de ₡26 000 con ₡30 000 en efectivo, y se volvio a
    // encender—. El tiquete conserva su documento interno para siempre,
    // asi que la captura se vuelve a tomar sin tocar nada.
    //
    // Y DE PASO MUESTRA EL VUELTO: ₡30 000 entregados, ₡4 000 de vuelto y
    // ₡26 000 cobrados, que es lo que ahora suman las tarjetas de la caja.
    nombre: "caja-documento-interno",
    rol: "caja",
    ruta: "/ventas/tiquete/272d60d5-69a0-4677-bdf6-56695a15f012",
    alto: 1050,
    async antes(pagina) {
      const nodo = pagina.locator("text=/DOCUMENTO INTERNO/").first();
      await nodo.waitFor({ timeout: 30000 });
      await nodo.evaluate((n) => n.scrollIntoView({ block: "center" }));
      await pagina.waitForTimeout(700);
      const caja = await nodo.boundingBox();
      if (!caja) return undefined;
      const y = Math.max(0, caja.y - 300);
      return { x: 0, y, width: 1280, height: Math.min(560, 1050 - y) };
    },
  },
  {
    // LA DEVOLUCION, desde la fila del cobro (pantallas de caja, 3/3).
    nombre: "caja-devolucion",
    rol: "caja",
    ruta: "/caja",
    alto: 1050,
    async antes(pagina) {
      const boton = pagina.locator("button", { hasText: /^Devolución$/ }).first();
      await boton.waitFor({ timeout: 30000 });
      await boton.evaluate((n) => n.scrollIntoView({ block: "center" }));
      await boton.click();
      await pagina.waitForTimeout(2500);
    },
  },
  {
    nombre: "caja-aprobaciones",
    rol: "caja",
    ruta: "/ventas/aprobaciones",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Quien pide no puede aprobar/", 460);
    },
  },
  // LA CAPTURA DEL V-015 SE FUE, y es la mejor razon posible: el
  // defecto se corrigio. Entrar a /ventas/cobro sin el parametro de la
  // sesion ya no muestra ningun aviso —la pantalla toma la sesion
  // abierta de la clinica—, asi que la captura mostraba un recorte de
  // 220 px de una pantalla normal.
  {
    // LA CUENTA CORRIENTE DE UN CLIENTE.
    //
    // EL RECORTE SE QUEDA ARRIBA A PROPOSITO: abajo esta la lista de
    // facturas a credito, con sus consecutivos de Hacienda de la
    // importacion. El capitulo no necesita verlos y el manual no lleva
    // numeros de comprobante de nadie.
    nombre: "caja-cuenta-corriente",
    rol: "caja",
    ruta: "/ventas/cuenta-corriente",
    alto: 1200,
    espera: 2500,
    async antes(pagina) {
      const campo = pagina.locator("input").first();
      await campo.fill("Rebeca");
      await pagina.waitForTimeout(2500);
      await pagina.locator("li, [role=option]", { hasText: /Rebeca/ }).first().click();
      await pagina.waitForTimeout(4000);
      const nodo = pagina.locator("text=/Cuenta corriente del cliente/").first();
      const caja = await nodo.boundingBox();
      const y = Math.max(0, caja.y - 30);
      return { x: 0, y, width: 1280, height: Math.min(600, 1200 - y) };
    },
  },
  {
    // LAS DENOMINACIONES DEL ARQUEO, en la configuracion de la caja.
    nombre: "caja-denominaciones",
    rol: "caja",
    ruta: "/ventas/configuracion",
    alto: 1200,
    espera: 2500,
    async antes(pagina) {
      const nodo = pagina.locator("text=/Billetes y monedas del arqueo/").first();
      await nodo.waitFor({ timeout: 30000 });
      await nodo.evaluate((n) => n.scrollIntoView({ block: "start" }));
      await pagina.waitForTimeout(900);
      const caja = await nodo.boundingBox();
      const y = Math.max(0, caja.y - 40);
      return { x: 0, y, width: 1280, height: Math.min(560, 1200 - y) };
    },
  },
];
