// Capturas del capítulo «Migración, importación y calidad de datos».
//
// Las tres pantallas del traslado desde el sistema anterior, en el
// orden en que se usan: primero la migración, después —mientras la
// caja siga afuera— la importación diaria, y todo el tiempo la calidad
// de datos.

export default [
  {
    nombre: "migracion-estado",
    rol: "admin",
    ruta: "/admin/migracion",
    alto: 1050,
    espera: 3000,
    marcas: [
      { numero: 1, selector: ':text("Los envíos están encendidos")' },
      { numero: 2, selector: ':text("Lo que se importó")' },
      { numero: 3, selector: ':text("Ir a Calidad de datos")' },
      { numero: 4, selector: ':text("Las corridas")' },
    ],
  },
  {
    nombre: "migracion-ventas",
    rol: "admin",
    ruta: "/admin/importar-ventas",
    alto: 1050,
    espera: 3000,
    marcas: [
      { numero: 1, selector: ':text("Subir el archivo del día")' },
      { numero: 2, selector: ':text("El orden importa")' },
      { numero: 3, selector: ':text("Lo que se importó antes")' },
    ],
  },
  {
    nombre: "migracion-calidad",
    rol: "admin",
    ruta: "/admin/calidad-datos",
    alto: 1050,
    espera: 3500,
    marcas: [
      { numero: 1, selector: ':text("Productos sin clasificar")' },
      { numero: 2, selector: ':text("De la migración")' },
      { numero: 3, selector: ':text("Ya unificadas")' },
    ],
  },
];
