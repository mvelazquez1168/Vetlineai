// Capturas del capítulo «Compras y proveedores».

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
    nombre: "compras-orden-sugerida",
    rol: "farmacia",
    ruta: "/inventario/compras",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Calculada con el consumo real/", 420);
    },
  },
  {
    nombre: "compras-ordenes",
    rol: "farmacia",
    ruta: "/inventario/compras",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/^Órdenes$/", 400);
    },
  },
];
