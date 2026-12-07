// Capturas del capítulo «Chat del equipo».
//
// Las conversaciones que se ven son REALES y quedaron de recorrer el
// chat con dos personas a la vez —Karla en recepción y la Dra. Ramírez—:
// la directa con «El paciente llegó» y «La dueña de Toby está en caja»,
// el grupo «Cirugía del jueves» y el canal «General».
//
// TRES COSAS QUE HAY QUE SABER PARA TOCAR ESTE GUIÓN:
//
//  1. La bandeja tarda en cargar: pide conversaciones, personas y el
//     canal, y recién después dibuja la lista. Sin la espera, la captura
//     sale con los tres rectángulos del «cargando».
//  2. Las filas de la lista son `<button>`, no enlaces: hay que
//     clickear el botón, no el texto.
//  3. El panel lateral y la pantalla completa son el MISMO componente
//     con otro `modo`. Por eso vale la pena capturar los dos: lo que
//     cambia es dónde está, y es justo lo que el capítulo explica.

const TOBY = "/pacientes/1acf9b72-b082-4c05-b605-1258fd44b70c";

/**
 * Espera a que la bandeja termine de cargar y abre una conversación POR
 * SU TÍTULO, que es la primera línea de la fila.
 *
 * Buscar con `hasText` sobre la fila entera no sirve: la segunda línea
 * es la última frase que se dijo, así que «Lucia» también aparece en el
 * grupo donde la Dra. Ramírez escribió, y se abría el grupo.
 */
async function abrir(pagina, titulo) {
  await pagina.waitForSelector("ul li button", { timeout: 30000 });
  await pagina.waitForTimeout(1200);
  const filas = pagina.locator("ul li button");
  const cuantas = await filas.count();
  for (let i = 0; i < cuantas; i++) {
    const fila = filas.nth(i);
    const primera = (await fila.innerText()).split(String.fromCharCode(10))[0].trim();
    if (primera === titulo) {
      await fila.click();
      await pagina.waitForTimeout(2500);
      return;
    }
  }
  throw new Error("no encontre la conversacion «" + titulo + "» en la bandeja");
}

export default [
  {
    nombre: "chat-pantalla",
    rol: "recepcion",
    ruta: "/chat",
    alto: 1000,
    async antes(pagina) {
      await abrir(pagina, "Dra. Lucia Ramirez Mora");
    },
    marcas: [
      { numero: 1, selector: 'input[name="buscarChat"]' },
      { numero: 2, selector: 'button:has-text("Nuevo grupo")' },
      { numero: 3, selector: "ul li:first-child button" },
      { numero: 4, selector: "section header" },
      { numero: 5, selector: 'section button:has-text("El paciente llegó")' },
      { numero: 6, selector: 'textarea[aria-label="Mensaje"]' },
      { numero: 7, selector: 'section button:has-text("Adjuntar")' },
    ],
  },
  {
    // EL GRUPO, que es donde aparecen las menciones: en una directa no
    // hay a quién mencionar y la fila no se dibuja.
    nombre: "chat-grupo",
    rol: "recepcion",
    ruta: "/chat",
    alto: 1000,
    async antes(pagina) {
      await abrir(pagina, "Cirugía del jueves");
    },
    marcas: [
      { numero: 1, selector: 'section :text("Mencionar:")' },
      { numero: 2, selector: 'section header button' },
    ],
  },
  {
    // EL PANEL LATERAL desde la barra de arriba, estando en otra
    // pantalla: es la mitad del capítulo —chatear sin salir de lo que se
    // está haciendo— y no se entiende con la captura de /chat.
    //
    // SOBRE LA AGENDA y no sobre la caja: recepción no entra a la caja
    // en esta clínica y el sistema la devuelve a su pantalla de
    // siempre. Pedir /caja acá daba una captura de la agenda con el
    // guion diciendo otra cosa.
    nombre: "chat-panel",
    rol: "recepcion",
    ruta: "/agenda",
    alto: 1000,
    async antes(pagina) {
      await pagina.locator('[aria-label^="Chat del equipo"]').first().click();
      await pagina.waitForTimeout(3000);
    },
  },
  {
    // EL CONTEXTO LIGADO: «Enviar mensaje sobre esto» desde la ficha de
    // Toby. Va con la médica porque es quien tiene el expediente.
    nombre: "chat-contexto",
    rol: "medico",
    ruta: TOBY,
    alto: 1000,
    async antes(pagina) {
      await pagina.locator("button", { hasText: /Enviar mensaje sobre esto/i }).first().click();
      await pagina.waitForTimeout(3000);
    },
  },
];
