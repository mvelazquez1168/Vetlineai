// Capturas del capítulo «Inicio, el menú, el buscador, el asistente y los avisos».

export default [
  {
    nombre: "inicio-pantalla",
    rol: "admin",
    ruta: "/inicio",
    alto: 980,
    marcas: [
      { numero: 1, selector: "aside" },
      { numero: 2, selector: 'header button:has-text("Buscar")' },
      { numero: 3, selector: 'header button:has-text("Asesor")' },
      { numero: 4, selector: 'header button[aria-label="Chat del equipo"]' },
      { numero: 5, selector: 'header button[aria-label^="Notificaciones"]' },
      { numero: 6, selector: 'main :text("CITAS DE HOY") >> xpath=ancestor::div[3]' },
      { numero: 7, selector: 'h3:has-text("En la clínica ahora")' },
      { numero: 8, selector: 'h3:has-text("El resumen de la mañana")' },
    ],
  },
  {
    nombre: "inicio-menu",
    rol: "admin",
    ruta: "/inicio",
    alto: 980,
    // Solo el menú lateral: en el capítulo se explica grupo por grupo y
    // una captura de la pantalla entera lo deja ilegible.
    async antes(pagina) {
      const caja = await pagina.locator("aside").first().boundingBox();
      return { x: caja.x, y: caja.y, width: caja.width, height: Math.min(caja.height, 980) };
    },
  },
  {
    nombre: "paleta-comandos",
    rol: "admin",
    ruta: "/inicio",
    async antes(pagina) {
      await pagina.keyboard.press("Control+k");
      await pagina.waitForTimeout(1200);
    },
  },
  {
    nombre: "paleta-buscando",
    rol: "admin",
    ruta: "/inicio",
    async antes(pagina) {
      await pagina.keyboard.press("Control+k");
      await pagina.waitForTimeout(1000);
      await pagina.locator('[role="dialog"] input, input[placeholder]').first().fill("Nala");
      await pagina.waitForTimeout(2500);
    },
  },
  {
    nombre: "panel-ayuda",
    rol: "admin",
    ruta: "/inicio",
    async antes(pagina) {
      await pagina.keyboard.press("a");
      await pagina.waitForTimeout(1500);
    },
  },
  {
    nombre: "panel-asesor",
    rol: "admin",
    ruta: "/inicio",
    async antes(pagina) {
      await pagina.keyboard.press("d");
      await pagina.waitForTimeout(2500);
    },
  },
  {
    nombre: "avisos",
    rol: "admin",
    ruta: "/inicio",
    async antes(pagina) {
      await pagina.locator('header button[aria-label^="Notificaciones"]').click();
      await pagina.waitForTimeout(1500);
    },
  },
  {
    nombre: "inicio-al-entrar",
    rol: "admin",
    ruta: "/inicio",
    completa: true,
    async antes(pagina) {
      const caja = await pagina.locator(':text("Al entrar, ir a")').first().boundingBox();
      if (!caja) return undefined;
      return { x: Math.max(0, caja.x - 24), y: Math.max(0, caja.y - 60), width: 640, height: 340 };
    },
  },
  {
    nombre: "inicio-medico",
    rol: "medico",
    ruta: "/inicio",
    alto: 980,
  },
  {
    nombre: "inicio-recepcion",
    rol: "recepcion",
    ruta: "/inicio",
    alto: 980,
  },
];
