// Capturas del capítulo «Plan y suscripción».
//
// Cuatro pantallas: el plan con su consumo, el catálogo de planes, la
// recarga y la autorecarga. La pestaña de facturación de la suscripción
// no se captura: en este ambiente el historial está lleno de cobros
// «FALLIDO» porque no hay pasarela de pagos conectada, y una captura de
// eso enseñaría un problema del ambiente y no la pantalla.
//
// Los módulos habilitados se capturan de «Estado de Vetline Clinic»,
// que es donde se ven de verdad: la pantalla del plan dice cuántos
// agentes y médicos entran, no qué módulos.

async function recorteDesde(pagina, texto, alto = 640) {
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
    nombre: "plan-y-consumo",
    rol: "admin",
    ruta: "/admin/plan",
    alto: 1050,
    espera: 3000,
    marcas: [
      { numero: 1, selector: ':text("PLAN ACTUAL")' },
      { numero: 2, selector: ':text("AGENTES")' },
      { numero: 3, selector: ':text("CRÉDITO DEL PERÍODO")' },
      { numero: 4, selector: ':text("Saldo de IA")' },
      { numero: 5, selector: ':text("Consumo de este período")' },
    ],
  },
  {
    nombre: "plan-modulos",
    rol: "admin",
    ruta: "/clinic",
    alto: 1050,
    espera: 3000,
  },
  {
    nombre: "plan-cambiar",
    rol: "admin",
    ruta: "/admin/plan-consumo/cambiar-plan",
    alto: 1050,
    espera: 3000,
  },
  {
    nombre: "plan-recargar",
    rol: "admin",
    ruta: "/admin/plan-consumo/recargar",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      // El rotulo esta en versalitas por CSS: el nodo de texto dice
      // «Saldo actual» y la busqueda tiene que ser sin distinguir
      // mayusculas. Es el mismo tropiezo que ya paso con «Avisos a tus
      // clientes» en el capitulo de configuracion.
      return recorteDesde(pagina, "/Saldo actual/i", 680);
    },
  },
  {
    nombre: "plan-autorecarga",
    rol: "admin",
    ruta: "/admin/plan-consumo/autorecarga",
    alto: 1050,
    espera: 3000,
  },
];
