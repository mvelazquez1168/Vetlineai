// Capturas del capítulo «Facturación electrónica».

export default [
  {
    nombre: "facturacion-lista",
    rol: "caja",
    ruta: "/facturacion",
    alto: 1050,
    marcas: [
      { numero: 1, selector: 'text=/pendiente de transmitir a Hacienda/ >> xpath=ancestor::div[1]' },
      { numero: 2, selector: 'a:has-text("Emitir"), button:has-text("Emitir")' },
      { numero: 3, selector: 'a:has-text("Recibidos"), button:has-text("Recibidos")' },
      { numero: 4, selector: 'a:has-text("Emisor"), button:has-text("Emisor")' },
      { numero: 5, selector: "thead" },
    ],
  },
  { nombre: "facturacion-emitir", rol: "caja", ruta: "/facturacion/emitir", alto: 1050 },
  { nombre: "facturacion-recibidos", rol: "caja", ruta: "/facturacion/recibidos", alto: 700 },
  { nombre: "facturacion-perfiles", rol: "caja", ruta: "/facturacion/perfiles", alto: 1050 },
];
