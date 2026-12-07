// Capturas del capítulo «Agenda y citas».
//
// Las toma RECEPCIÓN, que es quien vive en esta pantalla.

export default [
  {
    nombre: "agenda-calendario",
    rol: "recepcion",
    ruta: "/agenda/calendario",
    alto: 1050,
    marcas: [
      { numero: 1, selector: 'button:has-text("+ Nueva Cita")' },
      { numero: 2, selector: 'main :text("CITAS DE HOY") >> xpath=ancestor::div[2]' },
      { numero: 3, selector: 'button:has-text("Semana")' },
      { numero: 4, selector: ':text("Ver por") >> xpath=following-sibling::*[1]' },
      { numero: 5, selector: 'button:has-text("Hoy")' },
      { numero: 6, selector: ':text("MÉDICOS") >> xpath=ancestor::div[1]' },
    ],
  },
  {
    nombre: "agenda-nueva-cita",
    rol: "recepcion",
    ruta: "/agenda/calendario",
    alto: 1050,
    async antes(pagina) {
      await pagina.getByRole("button", { name: /Nueva Cita/i }).first().click();
      await pagina.waitForTimeout(1800);
    },
  },
  {
    nombre: "agenda-nueva-cita-mascota",
    rol: "recepcion",
    ruta: "/agenda/calendario",
    alto: 1050,
    async antes(pagina) {
      await pagina.getByRole("button", { name: /Nueva Cita/i }).first().click();
      await pagina.waitForTimeout(1500);
      await pagina.locator('input[placeholder*="propietario"]').fill("Ana María");
      await pagina.waitForTimeout(1500);
      await pagina
        .locator("button, li, div[role=option]")
        .filter({ hasText: "Ana María Rodríguez" })
        .first()
        .click();
      await pagina.waitForTimeout(1500);
    },
  },
  {
    nombre: "agenda-detalle-cita",
    rol: "recepcion",
    ruta: "/agenda/calendario",
    alto: 1050,
    async antes(pagina) {
      // UNA CITA DE LA GRILLA, no un hueco. Las citas son <button> con
      // el nombre del paciente adentro; los huecos son las celdas, y
      // hacerles clic abre «Nueva Cita» con esa fecha y esa hora ya
      // puestas —que es otra captura, no esta—.
      await pagina
        .locator("button")
        .filter({ hasText: /·\s*(Canino|Felino)/ })
        .first()
        .click();
      await pagina.waitForTimeout(2200);
    },
  },
  {
    nombre: "agenda-nueva-desde-hueco",
    rol: "recepcion",
    ruta: "/agenda/calendario",
    alto: 1050,
    async antes(pagina) {
      // Clic en un rato libre del calendario: el formulario abre con esa
      // fecha y esa hora puestas.
      await pagina
        .locator('[class*="cursor-pointer"]')
        .filter({ hasText: /Canino|Felino/ })
        .first()
        .click();
      await pagina.waitForTimeout(1800);
    },
  },
  {
    nombre: "agenda-centro-comando",
    rol: "recepcion",
    ruta: "/agenda/centro-comando",
    alto: 1050,
  },
  {
    nombre: "agenda-lista-espera",
    rol: "recepcion",
    ruta: "/agenda/lista-espera",
    alto: 1050,
  },
  {
    nombre: "agenda-analiticas",
    rol: "admin",
    ruta: "/agenda/analiticas",
    alto: 1050,
  },
  {
    nombre: "agenda-notificaciones",
    rol: "admin",
    ruta: "/agenda/notificaciones",
    alto: 1050,
  },
];
