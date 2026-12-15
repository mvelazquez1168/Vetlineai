// Capturas del capítulo «Vacunas y desparasitaciones».

const TOBY = "/pacientes/1acf9b72-b082-4c05-b605-1258fd44b70c";

async function pestana(pagina, nombre) {
  await pagina.locator(`text=/^${nombre}$/`).first().click();
  await pagina.waitForTimeout(2200);
}

async function recorteDesde(pagina, texto, alto = 520) {
  const nodo = pagina.locator(`text=${texto}`).first();
  await nodo.waitFor({ timeout: 20000 });
  await nodo.scrollIntoViewIfNeeded();
  await pagina.waitForTimeout(700);
  const caja = await nodo.boundingBox();
  if (!caja) return undefined;
  const visor = pagina.viewportSize();
  const y = Math.max(0, caja.y - 40);
  return { x: 0, y, width: 1280, height: Math.min(alto, visor.height - y) };
}

export default [
  {
    nombre: "preventivos-pestana-vacunas",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestana(pagina, "Vacunas");
      return recorteDesde(pagina, "/Para registrar una vacuna/", 560);
    },
  },
  {
    nombre: "preventivos-panel-vacuna",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestana(pagina, "Atención actual");
      await pagina.keyboard.press("Alt+v");
      await pagina.waitForTimeout(2200);
      const panel = pagina.locator('[role="dialog"]').first();
      // Elegida la vacuna, el panel muestra el lote, la cantidad y la
      // próxima fecha: eso es lo que el capítulo explica, no el buscador.
      await panel.getByRole("button", { name: /Vacuna polivalente canina/ }).first().click();
      await pagina.waitForTimeout(2000);
    },
  },
  {
    nombre: "preventivos-panel-desparasitacion",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestana(pagina, "Atención actual");
      await pagina.keyboard.press("Alt+d");
      await pagina.waitForTimeout(2200);
      const panel = pagina.locator('[role="dialog"]').first();
      await panel
        .getByRole("button", { name: /Desparasitante interno/ })
        .first()
        .click();
      await pagina.waitForTimeout(2000);
    },
  },
  {
    nombre: "preventivos-historico",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestana(pagina, "Vacunas");
      await pagina.getByRole("button", { name: /Registrar histórico/ }).first().click();
      await pagina.waitForTimeout(2200);
    },
  },
  {
    // «VACUNAS POR VENCER», pantalla propia desde el 10 de diciembre.
    // Antes el contador del Inicio decia 925 y llevaba a una lista de
    // dos mil mascotas.
    nombre: "preventivos-vacunas-por-vencer",
    rol: "admin",
    ruta: "/pacientes/vacunas-por-vencer",
    alto: 1050,
    espera: 3000,
    marcas: [
      { numero: 1, selector: ':text("SE VAN A AVISAR")' },
      { numero: 2, selector: ':text("POR REVISAR")' },
      { numero: 3, selector: ':text("FUERA DE LA LISTA")' },
      { numero: 4, selector: ':text("Estado de la vacuna")' },
    ],
  },
];
