// Capturas del capítulo «App del cliente».
//
// Son de la pantalla que ve LA CLÍNICA. Lo que ve el dueño en su
// teléfono se describe desde acá: la clínica controla qué sale, y es lo
// que el capítulo tiene que dejar claro.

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
  { nombre: "app-cliente-general", rol: "admin", ruta: "/crm/app-cliente", alto: 1050 },
  {
    nombre: "app-cliente-reservas",
    rol: "admin",
    ruta: "/crm/app-cliente",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Qué pueden pedir sus clientes desde la app/", 560);
    },
  },
  {
    nombre: "app-cliente-promociones",
    rol: "admin",
    ruta: "/crm/app-cliente",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Lo que sus clientes ven en el carrusel/", 560);
    },
  },
  {
    // LOS PATROCINIOS: quien aporta, una marca o un proveedor.
    nombre: "app-cliente-patrocinios",
    rol: "admin",
    ruta: "/crm/app-cliente",
    alto: 1200,
    espera: 3000,
    async antes(pagina) {
      return recorteDesde(pagina, "/Patrocinios/i", 560);
    },
  },
];
