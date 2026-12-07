// Capturas del capítulo «Medicamentos controlados».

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
    nombre: "controlados-libro",
    rol: "farmacia",
    ruta: "/inventario/controlados",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Cada asiento encadena con el anterior/", 620);
    },
  },
  {
    nombre: "controlados-arqueos",
    rol: "farmacia",
    ruta: "/inventario/controlados?tab=arqueos",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/El arqueo está al día|Se arquea cada/", 420);
    },
  },
  {
    nombre: "controlados-sustancias",
    rol: "farmacia",
    ruta: "/inventario/controlados?tab=sustancias",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Esta lista hay que verificarla/", 480);
    },
  },
];
