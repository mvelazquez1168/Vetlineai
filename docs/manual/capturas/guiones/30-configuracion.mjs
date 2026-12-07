// Capturas del capítulo «Configuración de la clínica».
//
// Cuatro de las seis pestañas. «Salas y equipos» y «Agenda» no se
// capturan acá porque ya están en Puesta en marcha y en Agenda, y
// repetir la misma imagen en tres capítulos no agrega nada: el
// capítulo enlaza a donde ya están explicadas.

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

export default [
  {
    nombre: "config-datos",
    rol: "admin",
    ruta: "/admin/clinica?tab=datos",
    alto: 1050,
    espera: 3000,
    // Las seis pestañas, el país que no se cambia, el correo de acceso
    // verificado y el recuadro del plan. «Numeración de casos» queda más
    // abajo del recorte y por eso no lleva marca: se explica en el texto.
    marcas: [
      { numero: 1, selector: ':text("Apariencia")' },
      { numero: 2, selector: ':text("El país se fija en el registro")' },
      { numero: 3, selector: ':text("Correo de acceso")' },
      { numero: 4, selector: ':text("Agentes habilitados")' },
    ],
  },
  {
    // LA APARIENCIA TRAE SU PROPIA COMPROBACIÓN DE CONTRASTE y es lo
    // que hay que mostrar: el sistema dice con cuántos a uno se lee
    // cada combinación, en vez de dejar elegir un color ilegible.
    nombre: "config-apariencia",
    rol: "admin",
    ruta: "/admin/clinica?tab=apariencia",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      return recorteDesde(pagina, "/El color de la clínica/", 700);
    },
  },
  {
    nombre: "config-politicas",
    rol: "admin",
    ruta: "/admin/clinica?tab=politicas",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      return recorteDesde(pagina, "/Descuento máximo sin autorización/", 640);
    },
  },
  {
    nombre: "config-notificaciones",
    rol: "admin",
    ruta: "/admin/clinica?tab=notificaciones",
    alto: 1050,
    espera: 3000,
    async antes(pagina) {
      return recorteDesde(pagina, "/Avisos a tus clientes/i", 640);
    },
  },
];
