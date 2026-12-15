// Capturas del capítulo «Reportes».
//
// EL DASHBOARD ES LARGO —ocho tarjetas, seis gráficos, el top diez, la
// bandeja del día y el inventario crítico—, así que va en cuatro
// recortes en vez de en una captura de tres mil píxeles que no se lee.
//
// LA LISTA QUE COMPONE UN NÚMERO se abre haciendo clic en la tarjeta,
// no escribiendo la dirección: así la captura comprueba, de paso, que
// el camino existe.

async function recorteDesde(pagina, texto, alto = 560) {
  const nodo = pagina.locator(`text=${texto}`).first();
  await nodo.waitFor({ timeout: 30000 });
  await nodo.evaluate((n) => n.scrollIntoView({ block: "start" }));
  await pagina.waitForTimeout(900);
  const caja = await nodo.boundingBox();
  if (!caja) return undefined;
  const visor = pagina.viewportSize();
  const y = Math.max(0, caja.y - 48);
  return { x: 0, y, width: 1280, height: Math.min(alto, visor.height - y) };
}

export default [
  {
    nombre: "reportes-encabezado",
    rol: "admin",
    ruta: "/reportes",
    alto: 1050,
    espera: 3000,
    marcas: [
      { numero: 1, selector: 'button:has-text("Médicos")' },
      { numero: 2, selector: 'button:has-text("Trimestre")' },
      { numero: 3, selector: ':text("Comparar con el período anterior")' },
      { numero: 4, selector: 'button:has-text("Exportar")' },
      { numero: 5, selector: ':text("CUENTAS POR COBRAR") >> xpath=ancestor::div[1]' },
      { numero: 6, selector: ':text("Reporte de atenciones")' },
    ],
  },
  {
    nombre: "reportes-graficos",
    rol: "admin",
    ruta: "/reportes",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      return recorteDesde(pagina, "/INGRESOS POR LÍNEA DE NEGOCIO/i", 620);
    },
  },
  {
    nombre: "reportes-bandeja",
    rol: "admin",
    ruta: "/reportes",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      return recorteDesde(pagina, "/BANDEJA DEL DÍA/i", 600);
    },
  },
  {
    // DE UN NÚMERO A LA LISTA QUE LO EXPLICA. Se llega clickeando la
    // tarjeta de cuentas por cobrar, que es la que más se mira.
    nombre: "reportes-lista",
    rol: "admin",
    ruta: "/reportes",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      await pagina
        .locator('text=/CUENTAS POR COBRAR/i')
        .first()
        .click();
      await pagina.waitForURL(/\/reportes\/lista\//, { timeout: 30000 });
      await pagina.waitForTimeout(3000);
    },
  },
  {
    // EL CATALOGO DE REPORTES, pestana nueva: busca por lo que el
    // reporte contesta, no solo por su nombre.
    nombre: "reportes-catalogo",
    rol: "admin",
    ruta: "/reportes?tab=catalogo",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      const b = pagina.locator("button", { hasText: /^Catálogo$/ }).first();
      if (await b.count()) {
        await b.click();
        await pagina.waitForTimeout(2500);
      }
    },
  },
  {
    nombre: "reporte-grooming",
    rol: "admin",
    ruta: "/admin/reporte-grooming",
    alto: 1050,
    espera: 3000,
  },
];
