// Capturas del capítulo «Fidelización y referidos».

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
  { nombre: "fidelizacion-programas", rol: "admin", ruta: "/admin/fidelizacion", alto: 1050 },
  {
    nombre: "fidelizacion-tablero",
    rol: "admin",
    ruta: "/admin/fidelizacion?tab=tablero",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Qué significa cada número/", 560);
    },
  },
  {
    nombre: "fidelizacion-voz",
    rol: "admin",
    ruta: "/admin/fidelizacion?tab=voz",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Temas recurrentes/", 520);
    },
  },
  {
    nombre: "fidelizacion-referidos",
    rol: "admin",
    ruta: "/admin/fidelizacion?tab=referidos",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/El interruptor/", 520);
    },
  },
];
