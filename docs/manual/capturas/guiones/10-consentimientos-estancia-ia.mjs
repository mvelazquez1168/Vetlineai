// Capturas de «Consentimientos», «Certificados», «Hospitalización y
// cirugía» y «Abrir caso con IA».

const TOBY = "/pacientes/1acf9b72-b082-4c05-b605-1258fd44b70c";

// LAS PESTANAS DEL EXPEDIENTE, POR TEXTO Y NO POR ROL.
//
// `getByRole("button", { name, exact: true })` dejo de encontrarlas
// —mismo sintoma que tuvieron las capturas de laboratorio cuando la
// barra se volvio pegajosa—. El localizador por texto si las encuentra,
// y el `scrollIntoView` hace falta porque la barra queda tapada por las
// franjas de alertas del paciente.
async function pestana(pagina, nombre) {
  const tab = pagina.locator("button").filter({ hasText: new RegExp("^" + nombre + "$") }).last();
  await tab.waitFor({ timeout: 30000 });
  await tab.evaluate((n) => n.scrollIntoView({ block: "center" }));
  await pagina.waitForTimeout(400);
  await tab.click();
  await pagina.waitForTimeout(2600);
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
    nombre: "consentimiento-firmar",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestana(pagina, "Consentimientos");
      await pagina.getByRole("button", { name: /Firmar uno/i }).first().click();
      await pagina.waitForTimeout(2200);
    },
  },
  {
    nombre: "certificado-vacunas-botones",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestana(pagina, "Vacunas");
      return recorteDesde(pagina, "/Certificado de vacunas/", 360);
    },
  },
  {
    nombre: "estancia-ingreso-salida",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pestana(pagina, "Atención actual");
      return recorteDesde(pagina, "/Entró a las/", 300);
    },
  },
  {
    nombre: "caso-ia-abrir",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    async antes(pagina) {
      await pagina.getByRole("button", { name: /Caso de IA abierto|Abrir caso/i }).first().click();
      await pagina.waitForTimeout(2500);
    },
  },
  {
    nombre: "caso-ia-que-le-llega",
    rol: "medico",
    ruta: TOBY,
    alto: 1100,
    // Desplegado «Qué le llega al agente»: es lo que el capítulo usa
    // para explicar que del dueño no va nada.
    async antes(pagina) {
      await pagina.getByRole("button", { name: /Caso de IA abierto|Abrir caso/i }).first().click();
      await pagina.waitForTimeout(2500);
      const panel = pagina.locator('[role="dialog"]').first();
      await panel.locator("text=/Qué le llega al agente/").first().click();
      await pagina.waitForTimeout(1500);
    },
  },
  {
    nombre: "workspace-areas",
    rol: "medico",
    ruta: "/workspace",
    alto: 900,
  },
];
