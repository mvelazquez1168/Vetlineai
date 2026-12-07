// Capturas del capítulo «Salud del negocio y análisis».
//
// LAS CINCO PESTAÑAS SE ABREN POR LA DIRECCIÓN (`?tab=`), que es como
// las lee la pantalla; el asesor también las usa así.
//
// «Gasto asociado» no se captura: es un formulario en blanco hasta que
// alguien elige dos líneas y pulsa Calcular, y una captura de tres
// desplegables vacíos no explica nada que el texto no diga mejor.

async function recorteDesde(pagina, texto, alto = 600) {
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
    nombre: "analisis-salud",
    rol: "admin",
    ruta: "/reportes/analisis?tab=salud",
    alto: 1050,
    espera: 3500,
    marcas: [
      { numero: 1, selector: ':text("Correlación no es causa")' },
      { numero: 2, selector: 'button:has-text("Recalcular ahora")' },
      { numero: 3, selector: ':text("Cómo viene la clínica")' },
      { numero: 4, selector: ':text("11.2 MESES")' },
    ],
  },
  {
    nombre: "analisis-palancas",
    rol: "admin",
    ruta: "/reportes/analisis?tab=salud",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/Cuánto podría crecer/", 660);
    },
  },
  {
    nombre: "analisis-afinidad",
    rol: "admin",
    ruta: "/reportes/analisis?tab=afinidad",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/De los clientes de/", 620);
    },
  },
  {
    nombre: "analisis-temporal",
    rol: "admin",
    ruta: "/reportes/analisis?tab=temporal",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/se mueven juntas semana a semana/", 620);
    },
  },
  {
    nombre: "analisis-linea",
    rol: "admin",
    ruta: "/reportes/analisis?tab=linea",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/Por qué cambió el ingreso/", 620);
    },
  },
];
