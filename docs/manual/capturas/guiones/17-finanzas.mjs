// Capturas del capítulo «Finanzas».
//
// Las toma el CONTADOR, que es quien vive en esta pantalla. Su vista es
// de solo lectura, y el aviso de arriba lo dice: es parte de lo que el
// capítulo explica.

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
  { nombre: "finanzas-por-pagar", rol: "contador", ruta: "/finanzas", alto: 1050 },
  {
    nombre: "finanzas-gastos",
    rol: "contador",
    ruta: "/finanzas?tab=gastos",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/gastos del mes/i", 560);
    },
  },
  {
    nombre: "finanzas-por-cobrar",
    rol: "contador",
    ruta: "/finanzas?tab=por-cobrar",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/La lista es por deudor/", 560);
    },
  },
  {
    nombre: "finanzas-cierre-dia",
    rol: "contador",
    ruta: "/finanzas?tab=cierre",
    alto: 1050,
    async antes(pagina) {
      // UN DIA CON COBROS, no el de hoy: el cierre de un dia sin ventas
      // dice «todavia no se vendio nada hoy» y no muestra ni un SINPE ni
      // un lote de datafono, que es justo lo que la captura tiene que
      // explicar. El 30 de noviembre es el dia con mas cobros de la
      // clinica de demostracion de esta sesion.
      const dia = pagina.locator('input[type="date"]').first();
      if (await dia.count()) {
        await dia.fill("2026-11-30");
        await pagina.waitForTimeout(2500);
      }
      return recorteDesde(pagina, "/SINPE Móvil, uno por uno/", 420);
    },
  },
  {
    nombre: "finanzas-para-el-contador",
    rol: "contador",
    ruta: "/finanzas?tab=exportacion",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Las columnas de cada archivo son fijas/", 480);
    },
  },
];
