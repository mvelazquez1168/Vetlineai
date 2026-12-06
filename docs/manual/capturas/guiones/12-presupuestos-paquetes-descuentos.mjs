// Capturas de «Presupuestos y encargos», «Paquetes prepagados» y
// «Descuentos».

async function recorteDesde(pagina, texto, alto = 560) {
  const nodo = pagina.locator(`text=${texto}`).first();
  await nodo.waitFor({ timeout: 20000 });
  await nodo.evaluate((n) => n.scrollIntoView({ block: "start" }));
  await pagina.waitForTimeout(800);
  const caja = await nodo.boundingBox();
  if (!caja) return undefined;
  const visor = pagina.viewportSize();
  const y = Math.max(0, caja.y - 40);
  return { x: 0, y, width: 1280, height: Math.min(alto, visor.height - y) };
}

export default [
  { nombre: "presupuestos-lista", rol: "caja", ruta: "/ventas/presupuestos", alto: 1050 },
  { nombre: "presupuesto-nuevo", rol: "caja", ruta: "/ventas/presupuestos/nuevo", alto: 1050 },
  {
    nombre: "encargos-lista",
    rol: "caja",
    ruta: "/ventas/encargos",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Al marcarlo recibido se reserva el stock/", 560);
    },
  },
  {
    nombre: "paquetes-catalogo",
    rol: "admin",
    ruta: "/admin/fidelizacion?tab=paquetes",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Un paquete es un servicio que el cliente paga antes/", 620);
    },
  },
  {
    nombre: "descuentos-topes",
    rol: "admin",
    ruta: "/ventas/configuracion",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Hasta cuánto puede descontar cada rol/", 520);
    },
  },
  {
    nombre: "descuentos-motivos",
    rol: "admin",
    ruta: "/ventas/configuracion",
    alto: 1050,
    async antes(pagina) {
      return recorteDesde(pagina, "/Por qué se da un descuento/", 620);
    },
  },
];
