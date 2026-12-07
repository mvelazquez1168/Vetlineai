// Capturas del capítulo «Ventas y estacionalidad».
//
// Seis pestañas, seis capturas: cada una contesta una pregunta distinta
// y ninguna se entiende con la captura de otra.
//
// El pie de la pantalla —el que explica por qué esta serie no coincide
// con los «Ingresos» del tablero— aparece en todas, así que alcanza con
// citarlo una vez en el texto.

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

const base = "/reportes/ventas-estacionalidad";

export default [
  {
    nombre: "ventas-resumen",
    rol: "admin",
    ruta: base + "?tab=resumen",
    alto: 1050,
    espera: 3500,
    marcas: [
      { numero: 1, selector: 'button:has-text("Estacionalidad")' },
      { numero: 2, selector: 'button:has-text("Recalcular ahora")' },
      { numero: 3, selector: ':text("CONTRA EL AÑO ANTERIOR")' },
      { numero: 4, selector: ':text("¿Por qué cambió la venta?")' },
    ],
  },
  {
    nombre: "ventas-estacionalidad",
    rol: "admin",
    ruta: base + "?tab=estacionalidad",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/Cómo se lee un índice/", 660);
    },
  },
  {
    nombre: "ventas-dia-hora",
    rol: "admin",
    ruta: base + "?tab=diahora",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/Venta por día y hora/", 620);
    },
  },
  {
    nombre: "ventas-tendencia",
    rol: "admin",
    ruta: base + "?tab=tendencia",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/Qué crece y qué cae, por línea/", 620);
    },
  },
  {
    nombre: "ventas-proyeccion",
    rol: "admin",
    ruta: base + "?tab=proyeccion",
    alto: 1050,
    espera: 4000,
    async antes(pagina) {
      return recorteDesde(pagina, "/Por qué no es un número exacto/", 660);
    },
  },
  {
    nombre: "ventas-picos",
    rol: "admin",
    ruta: base + "?tab=picos",
    alto: 1050,
    espera: 3500,
    async antes(pagina) {
      return recorteDesde(pagina, "/fecha\\(s\\) por confirmar/", 640);
    },
  },
];
