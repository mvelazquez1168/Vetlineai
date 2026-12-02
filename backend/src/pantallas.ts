// ---------------------------------------------------------------------
// LAS PANTALLAS A LAS QUE EL BACKEND PUEDE MANDAR — una sola fuente.
//
// POR QUÉ EXISTE, con el dato que lo motivó (2026-12-01, relevando el
// panel del asesor del 16b):
//
// El asesor promete, en su propio código, que «ver de dónde sale» lleva
// a la pantalla donde está el mismo número —es la única forma de que
// alguien pueda no creerle al asesor y comprobarlo—. Esa promesa se
// escribía como una cadena de caracteres suelta en cada diagnóstico:
// **33 literales distintos repartidos en 5 módulos**, y cuatro de ellos
// no eran rutas:
//
//   · `/finanzas/rentabilidad` —los DOCE diagnósticos de rentabilidad—,
//     cuando la pantalla es `/finanzas/gestion?tab=rentabilidad`;
//   · `/fidelizacion?tab=paquetes`, que vive bajo `/admin`;
//   · `/ventas/caja`, cuando la caja del día es el índice `/ventas`
//     —`caja/:id` pide el id de la sesión—;
//   · `/inventario?tab=compras`, que no es una pestaña sino la ruta
//     `/inventario/compras`. En el mismo módulo convivían las dos
//     formas de escribir lo mismo.
//
// Las cuatro caían en el comodín `*` de las rutas, y ningún chequeo
// podía verlo: `tsc` no compara dos cadenas de caracteres y las pruebas
// de API no abren pantallas.
//
// ASÍ QUE LA DIRECCIÓN DE CADA PANTALLA SE ESCRIBE UNA VEZ, ACÁ. Lo que
// gana no es prolijidad: `verificar_pantallas_prometidas.ts` recorre
// este objeto contra el árbol de rutas de `App.tsx` —y contra las
// pestañas de la pantalla de destino—, así que una ruta que cambie de
// lugar rompe el chequeo en vez de romper un botón. Y el mismo chequeo
// falla si alguien vuelve a escribir una ruta a mano en esos módulos.
//
// NO ES EL MENÚ: el menú vive en `AppShell.tsx` con sus permisos. Esto
// es solo el destino de los enlaces que el backend produce.
// ---------------------------------------------------------------------

export const PANTALLA = {
  // Agenda
  agenda: "/agenda",

  // Clientes y mercadeo
  crm: "/crm",
  crmHoy: "/crm?tab=hoy",
  crmCampanas: "/crm?tab=campanas",
  crmOportunidades: "/crm?tab=oportunidades",
  pacientes: "/pacientes",

  // Fidelización (vive bajo `/admin`)
  fidelizacion: "/admin/fidelizacion",
  fidelizacionTablero: "/admin/fidelizacion?tab=tablero",
  fidelizacionVoz: "/admin/fidelizacion?tab=voz",
  fidelizacionPaquetes: "/admin/fidelizacion?tab=paquetes",

  // Las iniciativas del asesor
  iniciativas: "/admin/iniciativas",

  // Inventario
  inventario: "/inventario",
  inventarioCompras: "/inventario/compras",
  inventarioServicios: "/inventario/servicios",

  // Reportes
  reportes: "/reportes",
  reportesAnalisis: "/reportes/analisis",
  saludDelNegocio: "/reportes/analisis?tab=salud",

  /** El calendario externo de cada persona (prompt 05, §3). */
  miCalendario: "/mi-perfil/calendario",
  /** El estado de los calendarios conectados, para quien administra (§4). */
  estadoDeCalendarios: "/admin/clinica?tab=agenda",
  cargosFugados: "/reportes/lista/cargos_fugados",
  ventasEstacionalidad: "/reportes/ventas-estacionalidad",
  ventasTendencia: "/reportes/ventas-estacionalidad?tab=tendencia",
  ventasProyeccion: "/reportes/ventas-estacionalidad?tab=proyeccion",
  ventasEstacional: "/reportes/ventas-estacionalidad?tab=estacionalidad",
  // OJO CON ESTAS DOS: las pestañas se llaman `diahora` y `picos`, y el
  // asesor prometía `dia-hora` y `calendario`. Un `?tab=` que no
  // coincide no falla: abre la primera pestaña —Resumen— y el que
  // apretó «ver de dónde sale» cree que está viendo lo que pidió.
  ventasDiaHora: "/reportes/ventas-estacionalidad?tab=diahora",
  ventasCalendario: "/reportes/ventas-estacionalidad?tab=picos",

  // Finanzas
  finanzas: "/finanzas",
  finanzasPorCobrar: "/finanzas?tab=por-cobrar",
  resultados: "/finanzas/gestion",
  rentabilidad: "/finanzas/gestion?tab=rentabilidad",
  flujo: "/finanzas/gestion?tab=flujo",
  presupuesto: "/finanzas/gestion?tab=presupuesto",
  iva: "/finanzas/gestion?tab=iva",
  simulador: "/finanzas/gestion?tab=simulador",

  // Caja y ventas
  caja: "/ventas",
  presupuestosDeVenta: "/ventas/presupuestos",
} as const;

export type Pantalla = (typeof PANTALLA)[keyof typeof PANTALLA];
