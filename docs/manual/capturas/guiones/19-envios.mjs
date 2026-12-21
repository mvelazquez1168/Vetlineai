// Capturas del capítulo «Recordatorios y envíos».

async function recorteDesde(pagina, texto, alto = 560) {
  const nodo = pagina.locator(`text=${texto}`).first();
  await nodo.waitFor({ timeout: 30000 });
  await nodo.evaluate((n) => n.scrollIntoView({ block: "start" }));
  await pagina.waitForTimeout(800);
  const caja = await nodo.boundingBox();
  if (!caja) return undefined;
  const visor = pagina.viewportSize();
  const y = Math.max(0, caja.y - 40);
  return { x: 0, y, width: 1280, height: Math.min(alto, visor.height - y) };
}

export default [
  { nombre: "envios-registro", rol: "admin", ruta: "/admin/envios", alto: 1050 },
  {
    nombre: "envios-filtros",
    rol: "admin",
    ruta: "/admin/envios",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Por omisión se ve el último mes/", 420);
    },
  },
  {
    nombre: "avisos-configuracion",
    rol: "admin",
    ruta: "/admin/clinica?tab=notificaciones",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/avisos a tus clientes/i", 620);
    },
  },
  {
    // LA PANTALLA NUEVA DEL 11 DE DICIEMBRE. Es la que la clinica abre
    // ANTES de encender los recordatorios, para aprobar la lista.
    nombre: "envios-lo-que-se-enviaria",
    rol: "admin",
    ruta: "/admin/lo-que-se-enviaria",
    alto: 1050,
    espera: 3000,
    marcas: [
      { numero: 1, selector: ':text("MENSAJES A ENVIAR")' },
      { numero: 2, selector: ':text("SE POSPONEN")' },
      { numero: 3, selector: ':text("CLIENTES POR DÍA")' },
      { numero: 4, selector: ':text("Qué está encendido")' },
      { numero: 5, selector: 'button:has-text("Exportar a Excel")' },
    ],
  },
  {
    // EL SELECTOR HOY / PROXIMO ENVIO (punto 1 de los doce, 16/12). El
    // recorte arranca en el selector y toma el aviso de si el envio de
    // hoy ya salio, que es el dato por el que existe la pantalla.
    nombre: "envios-selector-tanda",
    rol: "admin",
    ruta: "/admin/lo-que-se-enviaria",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      const nodo = pagina.locator("button", { hasText: /^Próximo envío$/ }).first();
      await nodo.waitFor({ timeout: 30000 });
      await nodo.evaluate((n) => n.scrollIntoView({ block: "center" }));
      await pagina.waitForTimeout(800);
      const caja = await nodo.boundingBox();
      if (!caja) return undefined;
      const y = Math.max(0, caja.y - 40);
      return { x: 0, y, width: 1280, height: Math.min(330, 1050 - y) };
    },
  },
  {
    // LA COPIA OCULTA, abajo de Notificaciones.
    nombre: "avisos-copia-oculta",
    rol: "admin",
    ruta: "/admin/clinica?tab=notificaciones",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      const nodo = pagina.locator("text=/Copia oculta de los avisos/").first();
      await nodo.waitFor({ timeout: 30000 });
      await nodo.evaluate((n) => n.scrollIntoView({ block: "start" }));
      await pagina.waitForTimeout(900);
      const caja = await nodo.boundingBox();
      if (!caja) return undefined;
      const y = Math.max(0, caja.y - 48);
      return { x: 0, y, width: 1280, height: Math.min(420, 1050 - y) };
    },
  },
];
