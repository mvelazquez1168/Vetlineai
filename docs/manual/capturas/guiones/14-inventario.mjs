// Capturas del capítulo «Inventario».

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
  {
    nombre: "inventario-catalogo",
    rol: "farmacia",
    ruta: "/inventario",
    alto: 1050,
    marcas: [
      { numero: 1, selector: "nav >> nth=1" },
      { numero: 2, selector: 'button:has-text("Nuevo producto")' },
      { numero: 3, selector: 'text=/valor del inventario/i >> xpath=ancestor::div[2]' },
      { numero: 4, selector: 'text=/Todas las líneas/ >> xpath=ancestor::div[1]' },
      { numero: 5, selector: "thead" },
    ],
  },
  {
    nombre: "inventario-movimientos",
    rol: "farmacia",
    ruta: "/inventario/movimientos",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/¿Qué necesita registrar/", 620);
    },
  },
  {
    nombre: "inventario-kardex",
    rol: "farmacia",
    ruta: "/inventario/kardex",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Todos los movimientos de inventario/", 520);
    },
  },
  {
    nombre: "inventario-toma-fisica",
    rol: "farmacia",
    ruta: "/inventario/conteos",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Al abrirlo se congela la existencia/", 620);
    },
  },
  {
    nombre: "inventario-alertas",
    rol: "farmacia",
    ruta: "/inventario/alertas",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/cosas para atender hoy/", 620);
    },
  },
  {
    nombre: "inventario-sin-clasificar",
    rol: "farmacia",
    ruta: "/inventario/sin-clasificar",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/El tipo clínico decide en qué acción/", 620);
    },
  },
  {
    nombre: "inventario-precios",
    rol: "farmacia",
    ruta: "/inventario/precios",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/El precio base vive en el producto/", 520);
    },
  },
  {
    // LA RECETA DE INSUMOS DE UN SERVICIO, con su costo y su margen.
    nombre: "inventario-receta-insumos",
    rol: "farmacia",
    ruta: "/inventario/servicios",
    alto: 1200,
    espera: 3000,
    async antes(pagina) {
      // «Castracion de gata» es el unico servicio de la clinica demo con
      // receta cargada --su costo de insumos no es cero-- y por eso es el
      // que sirve para mostrar el costo y el margen.
      const fila = pagina.locator("tr", { hasText: /Castración de gata/ }).first();
      await fila.locator("button", { hasText: /^Receta$/ }).first().click();
      await pagina.waitForTimeout(2500);
      const nodo = pagina.locator("text=/Costo de la receta/i").first();
      await nodo.waitFor({ timeout: 30000 });
      await nodo.evaluate((n) => n.scrollIntoView({ block: "center" }));
      await pagina.waitForTimeout(800);
      const caja = await nodo.boundingBox();
      const y = Math.max(0, caja.y - 320);
      return { x: 0, y, width: 1280, height: Math.min(560, 1200 - y) };
    },
  },
  {
    // EXISTENCIAS POR PRODUCTO: cuanto queda, en que lote y donde.
    nombre: "inventario-existencias-por-producto",
    rol: "farmacia",
    ruta: "/inventario/existencias",
    alto: 1050,
    espera: 3000,
  },
];
