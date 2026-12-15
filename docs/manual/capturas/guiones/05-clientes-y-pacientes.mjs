// Capturas del capítulo «Clientes y pacientes».
//
// El propietario de referencia es Ana María Rodríguez Jiménez (dos
// mascotas, identificación cargada, historial de visitas) y el paciente
// es Toby, N.º 2, Canino · Golden Retriever: tiene raza, así que su
// ficha muestra las predisposiciones raciales en vez del aviso de
// «mestizo o sin raza».

const TOBY = "/pacientes/1acf9b72-b082-4c05-b605-1258fd44b70c";

export default [
  {
    nombre: "propietarios-lista",
    rol: "recepcion",
    ruta: "/admin/propietarios",
    alto: 1050,
    marcas: [
      { numero: 1, selector: 'input[type="search"], input[placeholder*="Busc"]' },
      { numero: 2, selector: 'button:has-text("Filtros")' },
      { numero: 3, selector: 'button:has-text("Nuevo propietario")' },
      { numero: 4, selector: 'button:has-text("Exportar")' },
      { numero: 5, selector: "thead" },
      { numero: 6, selector: 'tbody tr:first-child td:last-child' },
    ],
  },
  {
    nombre: "propietario-nuevo",
    rol: "recepcion",
    ruta: "/admin/propietarios",
    alto: 1050,
    async antes(pagina) {
      await pagina.getByRole("button", { name: /Nuevo propietario/i }).first().click();
      await pagina.waitForTimeout(1800);
    },
  },
  {
    nombre: "propietario-ficha",
    rol: "recepcion",
    ruta: "/admin/propietarios",
    alto: 1050,
    async antes(pagina) {
      await pagina.getByRole("button", { name: "Ana María Rodríguez Jiménez" }).first().click();
      await pagina.waitForSelector('[role="dialog"]', { timeout: 20000 });
      await pagina.waitForTimeout(2500);
    },
  },
  {
    nombre: "pacientes-lista",
    rol: "recepcion",
    ruta: "/pacientes",
    alto: 1050,
    marcas: [
      { numero: 1, selector: 'input[type="search"], input[placeholder*="Busc"]' },
      { numero: 2, selector: 'main :text("PACIENTES ACTIVOS") >> xpath=ancestor::div[2]' },
      { numero: 3, selector: 'button:has-text("Nuevo paciente")' },
      { numero: 4, selector: ':text("Solo las fichas por completar")' },
      { numero: 5, selector: "thead" },
    ],
  },
  {
    nombre: "paciente-ficha",
    rol: "medico",
    ruta: TOBY,
    alto: 1050,
    marcas: [
      // La franja de alertas es lo primero de la pantalla, arriba de
      // todo y antes del nombre: es lo que hay que leer antes de tocar
      // al paciente.
      { numero: 1, selector: 'text=/Alergia a penicilina/ >> xpath=ancestor::div[2]' },
      { numero: 2, selector: "main h1" },
      { numero: 3, selector: 'button:has-text("Registrar atención")' },
      { numero: 4, selector: ':text("Datos del paciente") >> xpath=ancestor::div[1]' },
      { numero: 5, selector: ':text("Propietario") >> xpath=ancestor::div[1]' },
      // «Tendencias» arranca justo debajo del alto del visor, asi que no
      // se puede marcar: se explica en el texto del capitulo.
    ],
  },
  {
    nombre: "paciente-ficha-pestanas",
    rol: "medico",
    ruta: TOBY,
    alto: 1050,
    // Solo la fila de pestañas del expediente: en el capítulo se nombra
    // una por una y la captura entera las deja ilegibles.
    async antes(pagina) {
      // HAY QUE SUBIRLA AL VISOR PRIMERO: el recorte de una captura que
      // no es de pagina completa tiene que caer dentro de lo que se ve,
      // y la fila de pestanas del expediente arranca mas abajo de los
      // 1050 px. Sin esto, Playwright corta «fuera de la imagen».
      const fila = pagina.locator('text=/Línea de tiempo/').first();
      await fila.scrollIntoViewIfNeeded();
      await pagina.waitForTimeout(600);
      const caja = await fila.boundingBox();
      if (!caja) return undefined;
      return { x: 0, y: Math.max(0, caja.y - 26), width: 1280, height: 96 };
    },
  },
  {
    nombre: "paciente-nuevo",
    rol: "recepcion",
    ruta: "/pacientes",
    alto: 1050,
    async antes(pagina) {
      await pagina.getByRole("button", { name: /Nuevo paciente/i }).first().click();
      await pagina.waitForTimeout(1800);
    },
  },
  {
    // LA LINEA DE TIEMPO, pestana nueva del 11 de diciembre: la lista a
    // la izquierda y el evento elegido a la derecha.
    nombre: "paciente-linea-tiempo",
    rol: "medico",
    ruta: TOBY,
    alto: 1200,
    espera: 2500,
    async antes(pagina) {
      await pagina.locator("button", { hasText: /^Línea de tiempo$/ }).first().click();
      await pagina.waitForTimeout(3000);
      const nodo = pagina.locator("text=/EVENTOS/i").first();
      await nodo.evaluate((n) => n.scrollIntoView({ block: "start" }));
      await pagina.waitForTimeout(800);
      const caja = await nodo.boundingBox();
      const y = Math.max(0, caja.y - 110);
      return { x: 0, y, width: 1280, height: Math.min(760, 1200 - y) };
    },
  },
  {
    // UN CACHORRO, para la edad en meses. La regla la fijo Miguel el 14
    // de diciembre y el capitulo la cuenta entera.
    nombre: "paciente-edad-en-meses",
    rol: "recepcion",
    ruta: "/pacientes",
    alto: 900,
    espera: 2500,
    async antes(pagina) {
      // LA BUSQUEDA SE ESCRIBE, no viaja en la direccion: /pacientes?q=
      // no filtra nada y la captura salia con la lista entera.
      const campo = pagina.locator('input[type="search"], input[placeholder*="Busc"]').first();
      await campo.fill("Mila");
      await pagina.waitForTimeout(2500);
      const nodo = pagina.locator("table").first();
      await nodo.waitFor({ timeout: 30000 });
      const caja = await nodo.boundingBox();
      const y = Math.max(0, caja.y - 20);
      return { x: 0, y, width: 1280, height: Math.min(300, 900 - y) };
    },
  },
];
