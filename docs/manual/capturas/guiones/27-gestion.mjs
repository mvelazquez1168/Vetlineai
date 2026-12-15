// Capturas de «Resultados y rentabilidad» y de «Simulador».
//
// Son la misma pantalla —/finanzas/gestion, seis pestañas— y dos
// capítulos: las cinco primeras pestañas contestan «cómo fue», y el
// simulador contesta «qué pasaría si». Son dos actividades distintas y
// se leen en momentos distintos.

async function recorteDesde(pagina, texto, alto = 620) {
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

const base = "/finanzas/gestion";

export default [
  {
    nombre: "gestion-resultados",
    rol: "admin",
    ruta: base + "?tab=resultados",
    alto: 1050,
    espera: 3500,
    marcas: [
      { numero: 1, selector: ':text("no reemplazan los estados financieros")' },
      { numero: 2, selector: 'button:has-text("Rentabilidad")' },
      { numero: 3, selector: ':text("MARGEN DE CONTRIBUCIÓN")' },
      { numero: 4, selector: 'button:has-text("Repartiendo gastos generales")' },
    ],
  },
  {
    nombre: "gestion-rentabilidad",
    rol: "admin",
    ruta: base + "?tab=rentabilidad",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/Por qué cambió el margen/", 640);
    },
  },
  {
    nombre: "gestion-flujo",
    rol: "admin",
    ruta: base + "?tab=flujo",
    alto: 1050,
    espera: 4000,
    async antes(pagina) {
      return recorteDesde(pagina, "/Lo que hay que saber de esta proyección/", 660);
    },
  },
  {
    nombre: "gestion-presupuesto",
    rol: "admin",
    ruta: base + "?tab=presupuesto",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/Avance contra el presupuesto/", 620);
    },
  },
  {
    nombre: "gestion-iva",
    rol: "admin",
    ruta: base + "?tab=iva",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/Este resumen no es la declaración/", 620);
    },
  },
  {
    nombre: "simulador-palancas",
    rol: "admin",
    ruta: base + "?tab=simulador",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/Cómo leer un escenario/", 660);
    },
  },
  {
    nombre: "simulador-cuadrantes",
    rol: "admin",
    ruta: base + "?tab=simulador",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/Cuadrantes de volumen y margen/", 660);
    },
  },
  {
    // EL PARETO COMO TABLA. Antes era un grafico que mostraba quince de
    // cuatrocientos doce.
    nombre: "gestion-pareto",
    rol: "admin",
    ruta: base + "?tab=rentabilidad",
    alto: 1200,
    espera: 3500,
    async antes(pagina) {
      await pagina.locator("button", { hasText: /^Productos y servicios$/ }).first().click();
      await pagina.waitForTimeout(3000);
      const nodo = pagina.locator("table").first();
      await nodo.waitFor({ timeout: 30000 });
      const caja = await nodo.boundingBox();
      const y = Math.max(0, caja.y - 120);
      return { x: 0, y, width: 1280, height: Math.min(620, 1200 - y) };
    },
  },
];
