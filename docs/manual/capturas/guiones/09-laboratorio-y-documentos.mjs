// Capturas de «Estudios y laboratorio» e «Imágenes y documentos».

const TOBY = "/pacientes/1acf9b72-b082-4c05-b605-1258fd44b70c";

// LA BARRA DE PESTANAS CAMBIO EL 11 DE DICIEMBRE (`BarraDePestanas`):
// se volvio pegada y con desplazamiento propio, y `getByRole` con el
// nombre exacto dejo de encontrarla. Con el localizador por texto
// funciona igual que antes y no depende de como este construida.
async function pestana(pagina, nombre) {
  const boton = pagina.locator("button", { hasText: new RegExp("^" + nombre + "$") }).first();
  await boton.waitFor({ timeout: 30000 });
  await boton.scrollIntoViewIfNeeded();
  await boton.click();
  await pagina.waitForTimeout(2600);
}

async function recorteDesde(pagina, texto, alto = 560) {
  const nodo = pagina.locator(`text=${texto}`).first();
  await nodo.waitFor({ timeout: 20000 });
  // `scrollIntoViewIfNeeded` deja el elemento ABAJO del visor y el
  // recorte sale de ciento cuarenta pixeles. Con `block: "start"` queda
  // arriba y abajo hay pantalla para recortar.
  await nodo.evaluate((n) => n.scrollIntoView({ block: "start" }));
  await pagina.waitForTimeout(800);
  const caja = await nodo.boundingBox();
  if (!caja) return undefined;
  const visor = pagina.viewportSize();
  const y = Math.max(0, caja.y - 40);
  return { x: 0, y, width: 1280, height: Math.min(alto, visor.height - y) };
}

export default [
  {
    nombre: "lab-analitica",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestana(pagina, "Laboratorio");
      return recorteDesde(pagina, "/Cómo ha ido cada analito en el tiempo/", 620);
    },
  },
  {
    nombre: "lab-estudios",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestana(pagina, "Laboratorio");
      // En minusculas en el documento y en mayusculas por CSS: la busqueda
      // va sin distinguir mayusculas.
      return recorteDesde(pagina, "/pendiente de resultado/i", 600);
    },
  },
  {
    nombre: "lab-panel-registrar",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestana(pagina, "Atención actual");
      await pagina.keyboard.press("Alt+e");
      await pagina.waitForTimeout(2500);
    },
  },
  {
    nombre: "documentos-pestana",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestana(pagina, "Imágenes y documentos");
      return recorteDesde(pagina, "/Se pueden arrastrar varios archivos/", 620);
    },
  },
  {
    nombre: "consentimientos-pestana",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestana(pagina, "Consentimientos");
      return recorteDesde(pagina, "/Un consentimiento firmado guarda el texto/", 520);
    },
  },
  {
    // «LEER EL INFORME» SOBRE UN ESTUDIO SIN ARCHIVO. Es el caso de lo
    // importado: el estudio existe, el informe no vino, y la pantalla
    // ofrece subirlo en vez de dar un error.
    nombre: "lab-leer-informe-sin-archivo",
    rol: "medico",
    ruta: TOBY,
    alto: 1050,
    espera: 2500,
    async antes(pagina) {
      await pagina.locator("button", { hasText: /^Laboratorio$/ }).first().click();
      await pagina.waitForTimeout(3000);
      await pagina.locator("button", { hasText: /^Leer el informe$/ }).first().click();
      // La lectura intenta primero con el adjunto; sin adjunto cae en el
      // aviso, y eso tarda lo que tarde la respuesta.
      await pagina
        .locator("text=/no tiene un informe adjunto/i")
        .first()
        .waitFor({ timeout: 60000 });
      await pagina.waitForTimeout(1200);
    },
  },
];
