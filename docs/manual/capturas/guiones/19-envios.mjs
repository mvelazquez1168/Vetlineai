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
];
