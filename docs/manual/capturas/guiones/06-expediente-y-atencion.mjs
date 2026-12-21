// Capturas del capítulo «Expediente y atención».
//
// Toby (N.º 2) tiene una atención abierta, así que sirve para todo lo
// que pasa DENTRO de una atención. Canela (N.º 6) no tiene ninguna
// abierta, y por eso es la que muestra el estado de «todavía no hay».

const TOBY = "/pacientes/1acf9b72-b082-4c05-b605-1258fd44b70c";
const CANELA = "/pacientes/4b37b39c-34bc-4967-a8d3-fb39756042e2";

/** Abre la pestaña «Atención actual» de la ficha que esté abierta. */
async function pestanaAtencion(pagina) {
  await pagina.locator("text=/^Atención actual$/").first().click();
  await pagina.waitForTimeout(2500);
}

/**
 * Recorta alrededor de un texto de la pantalla.
 *
 * SUBE EL ELEMENTO AL VISOR PRIMERO: un recorte que no es de página
 * completa tiene que caer dentro de lo que se ve, y casi todo lo de una
 * atención está más abajo del alto del visor. Y busca SIN distinguir
 * mayúsculas, porque varios rótulos están en minúsculas en el documento
 * y en mayúsculas por CSS —«CONTEXTO DEL PACIENTE» es uno—.
 */
async function recorteAlrededorDe(pagina, texto, { arriba = 30, ancho = 1280, alto = 600, x = 0 } = {}) {
  const nodo = pagina.locator(`text=${texto}`).first();
  await nodo.waitFor({ timeout: 20000 });
  await nodo.scrollIntoViewIfNeeded();
  await pagina.waitForTimeout(700);
  const caja = await nodo.boundingBox();
  if (!caja) return undefined;
  const visor = pagina.viewportSize();
  const y = Math.max(0, caja.y - arriba);
  return { x: x === "elemento" ? Math.max(0, caja.x - 24) : 0, y, width: ancho, height: Math.min(alto, visor.height - y) };
}

export default [
  {
    nombre: "atencion-sin-abrir",
    rol: "medico",
    ruta: CANELA,
    alto: 1100,
    async antes(pagina) {
      await pestanaAtencion(pagina);
      return recorteAlrededorDe(pagina, "/No hay ninguna atención abierta/", { arriba: 40, alto: 420 });
    },
  },
  {
    nombre: "atencion-abierta",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestanaAtencion(pagina);
      // Desde el encabezado de la atención hacia abajo: la ficha del
      // paciente ya tiene su propia captura y acá solo estorba.
      return recorteAlrededorDe(pagina, "/Atención en curso/", { arriba: 30, alto: 1060 });
    },
    marcas: [
      { numero: 1, selector: "text=/Atención en curso/" },
      { numero: 2, selector: 'text=/Entró a las/ >> xpath=ancestor::div[1]' },
      // Tres marcas y no cuatro: «Subjetivo» arranca mas abajo del
      // recorte, y una marca fuera del recorte no se dibuja.
      { numero: 3, selector: 'button:has-text("Dictar la consulta") >> nth=0' },
    ],
  },
  {
    nombre: "atencion-examen",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestanaAtencion(pagina);
      return recorteAlrededorDe(pagina, "/Los signos y el examen por sistemas/", { arriba: 60, alto: 780 });
    },
  },
  {
    nombre: "atencion-lo-realizado",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestanaAtencion(pagina);
      return recorteAlrededorDe(pagina, "/^Lo realizado$/", { arriba: 30, alto: 420 });
    },
  },
  {
    nombre: "atencion-contexto",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    // La columna de la derecha: lo que el sistema le recuerda al médico
    // mientras escribe.
    async antes(pagina) {
      await pestanaAtencion(pagina);
      return recorteAlrededorDe(pagina, "/contexto del paciente/i", { arriba: 24, ancho: 400, alto: 560, x: "elemento" });
    },
  },
  {
    nombre: "atencion-panel-servicio",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestanaAtencion(pagina);
      await pagina.keyboard.press("Alt+s");
      await pagina.waitForTimeout(1800);
    },
  },
  {
    // CONSULTAS POR COMPLETAR (D-042). La lista nace vacia: la marca
    // aparece solo cuando alguien cierra con algo sin llenar. Para esta
    // captura se cerro UNA atencion de la clinica de demostracion sin
    // evaluacion, por el camino real de la pantalla.
    nombre: "consultas-por-completar",
    rol: "admin",
    ruta: "/admin/consultas-por-completar",
    alto: 760,
  },
  {
    nombre: "atencion-cerrar",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestanaAtencion(pagina);
      await pagina.keyboard.press("Alt+c");
      await pagina.waitForTimeout(1800);
    },
  },
];
