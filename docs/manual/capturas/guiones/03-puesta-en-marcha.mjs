// Capturas del capítulo «Puesta en marcha de una clínica, en orden».

export default [
  {
    nombre: "puesta-clinica-datos",
    rol: "admin",
    ruta: "/admin/clinica",
    alto: 1050,
  },
  {
    nombre: "puesta-horario",
    rol: "admin",
    ruta: "/admin/clinica?tab=agenda",
    alto: 1050,
  },
  {
    nombre: "puesta-personas",
    rol: "admin",
    ruta: "/admin/personas",
    alto: 1050,
  },
  {
    nombre: "puesta-bodegas",
    rol: "admin",
    ruta: "/inventario/bodegas",
    alto: 1050,
  },
  {
    nombre: "puesta-emisor",
    rol: "admin",
    ruta: "/facturacion/emisor",
    alto: 1050,
    // Solo el panel «¿Se puede facturar ya?»: es la lista de verificación
    // que el propio sistema lleva, y es lo que este capítulo explica.
    async antes(pagina) {
      const caja = await pagina.locator(':text("¿Se puede facturar ya?")').first().boundingBox();
      if (!caja) return undefined;
      return { x: Math.max(0, caja.x - 20), y: Math.max(0, caja.y - 20), width: Math.min(1040, 1280 - caja.x + 20), height: 540 };
    },
  },
  {
    nombre: "puesta-caja-config",
    rol: "admin",
    ruta: "/ventas/configuracion",
    alto: 1050,
  },
  {
    nombre: "puesta-politicas",
    rol: "admin",
    ruta: "/admin/clinica?tab=politicas",
    alto: 1050,
  },
];
