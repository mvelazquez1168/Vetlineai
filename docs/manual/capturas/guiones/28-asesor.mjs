// Capturas del capítulo «Asesor de gestión».
//
// EL ASESOR NO TIENE DIRECCIÓN PROPIA: es un panel que se abre con el
// botón de la barra de arriba, y por eso las dos capturas arrancan en
// otra pantalla y lo abren con un clic. Es también lo que el capítulo
// tiene que enseñar: se pregunta desde donde uno está.
//
// LA RESPUESTA ES REAL. Se pulsa una de las preguntas sugeridas y se
// espera a que el modelo conteste —tarda, y por eso la espera es de un
// minuto—. Una captura del panel vacío no mostraría lo único que
// importa: que la respuesta viene con su tabla, su «ver de dónde sale»
// y su salvedad.

export default [
  {
    nombre: "asesor-panel",
    rol: "admin",
    ruta: "/reportes",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      await pagina.locator('button:has-text("Asesor")').first().click();
      await pagina.waitForTimeout(4000);
    },
    marcas: [
      { numero: 1, selector: 'aside :text("Las cifras las calcula el sistema")' },
      { numero: 2, selector: 'aside :text("DE ESTA PANTALLA")' },
      { numero: 3, selector: 'aside :text("QUÉ SIGNIFICA CADA COSA")' },
      { numero: 4, selector: 'aside :text("RECIENTES")' },
    ],
  },
  {
    nombre: "asesor-respuesta",
    rol: "admin",
    ruta: "/reportes",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      await pagina.locator('button:has-text("Asesor")').first().click();
      await pagina.waitForTimeout(4000);
      await pagina
        .locator("aside button", { hasText: /Qué línea de negocio me deja más margen/ })
        .first()
        .click();
      // El modelo tarda. Se espera a que aparezca la tabla de la
      // respuesta, no un rato fijo.
      await pagina
        .locator('aside :text("MARGEN POR LÍNEA DE NEGOCIO")')
        .first()
        .waitFor({ timeout: 120000 });
      await pagina.waitForTimeout(2500);
    },
  },
  {
    nombre: "asesor-iniciativas",
    rol: "admin",
    ruta: "/admin/iniciativas",
    alto: 1050,
    espera: 3000,
    marcas: [
      { numero: 1, selector: ':text("EN CURSO")' },
      { numero: 2, selector: ':text("Cómo leer esta pantalla")' },
      { numero: 3, selector: "thead" },
    ],
  },
];
