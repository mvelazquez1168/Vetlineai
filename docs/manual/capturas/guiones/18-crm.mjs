// Capturas del capítulo «CRM».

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
  { nombre: "crm-hoy", rol: "recepcion", ruta: "/crm", alto: 1050 },
  {
    nombre: "crm-oportunidades",
    rol: "recepcion",
    ruta: "/crm?tab=oportunidades",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Hay 64 oportunidades abiertas|oportunidades abiertas/", 560);
    },
  },
  {
    nombre: "crm-segmentos",
    rol: "recepcion",
    ruta: "/crm?tab=segmentos",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Un segmento es una regla, no una lista/", 560);
    },
  },
  {
    nombre: "crm-campanas",
    rol: "admin",
    ruta: "/crm?tab=campanas",
    alto: 1050,
    espera: 2500,
  },
  {
    nombre: "crm-por-recuperar",
    rol: "admin",
    ruta: "/crm?tab=por-recuperar",
    alto: 1050,
    espera: 2500,
  },
];
