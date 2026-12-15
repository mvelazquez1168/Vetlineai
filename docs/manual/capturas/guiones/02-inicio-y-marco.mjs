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
    // VISOR ALTO A PROPOSITO. Desde el menu nuevo del 10 de diciembre
    // son siete grupos con titulo y treinta y una opciones: con un
    // visor de 980 px la captura cortaba en «Lo que se enviaria» y el
    // capitulo explicaba cuatro grupos que no se veian.
    ruta: "/inicio",
    alto: 1500,
    // Solo el menú lateral: en el capítulo se explica grupo por grupo y
    // una captura de la pantalla entera lo deja ilegible.
    async antes(pagina) {
      const caja = await pagina.locator("aside").first().boundingBox();
      return { x: caja.x, y: caja.y, width: caja.width, height: Math.min(caja.height, 1500) };
    },
  },
  {
    // LA SEGUNDA MITAD DEL MENU. El panel tiene alto fijo y se desplaza
    // adentro, asi que una sola captura no puede mostrar los siete
    // grupos: esta arranca donde termina la anterior.
    nombre: "inicio-menu-abajo",
    rol: "admin",
    ruta: "/inicio",
    alto: 1500,
    async antes(pagina) {
      const aside = pagina.locator("aside").first();
      await aside.evaluate((n) => {
        const lista = n.querySelector("nav") ?? n;
        lista.scrollTop = lista.scrollHeight;
      });
      await pagina.waitForTimeout(700);
      const caja = await aside.boundingBox();
      return { x: caja.x, y: caja.y, width: caja.width, height: Math.min(caja.height, 1500) };
    },
  },
  {
    // EL MENU DE USUARIO, arriba a la derecha desde el 10 de diciembre.
    // Antes «Cerrar sesion» vivia abajo del todo del menu lateral,
    // debajo de siete grupos y dos selectores.
    nombre: "menu-de-usuario",
    rol: "admin",
    ruta: "/inicio",
    alto: 900,
    async antes(pagina) {
      await pagina.locator("header button").last().click();
      await pagina.waitForTimeout(1200);
      return { x: 640, y: 0, width: 640, height: 760 };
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
  // «Al entrar, ir a» y el aviso sonoro SE MUDARON al menu de usuario
  // el 10 de diciembre, asi que esta captura se fue con ellos: la
  // reemplaza «menu-de-usuario», mas arriba en este mismo guion.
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
