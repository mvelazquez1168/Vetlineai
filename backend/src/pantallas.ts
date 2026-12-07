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
  /**
   * La primera pantalla del día, y la que faltaba en este catálogo.
   *
   * Que no estuviera no era un olvido inocuo: el asesor arma el nombre
   * legible de la pantalla desde acá, así que preguntarle «¿Qué estoy
   * viendo aquí?» en Inicio contestaba «Todavía no tengo escrita la
   * explicación de /inicio» —con la ruta cruda, que es lo peor que
   * puede decir una respuesta—.
   */
  inicio: "/inicio",

  // Agenda.
  //
  // `/agenda` REDIRIGE a `/agenda/calendario`: no es una pantalla con
  // pestañas sino seis rutas hermanas, y quien pregunta «¿qué estoy
  // viendo?» nunca está parado en `/agenda` a secas. Por eso las
  // secciones se nombran y se explican por su ruta real.
  agenda: "/agenda",
  agendaCalendario: "/agenda/calendario",
  agendaCentroComando: "/agenda/centro-comando",
  agendaListaEspera: "/agenda/lista-espera",
  agendaHorarios: "/agenda/horarios",
  agendaAnaliticas: "/agenda/analiticas",

  // Clientes y mercadeo
  crm: "/crm",
  crmHoy: "/crm?tab=hoy",
  crmCampanas: "/crm?tab=campanas",
  crmOportunidades: "/crm?tab=oportunidades",
  /** La configuración de la app del cliente: reservas, promociones y retos. */
  appCliente: "/crm/app-cliente",
  pacientes: "/pacientes",
  /**
   * La ficha y el expediente de UN paciente.
   *
   * Se escribe con `:id` porque es lo que se puede escribir: la ruta
   * real trae un UUID distinto en cada visita. `normalizarRuta` cambia
   * ese tramo por `:id` antes de buscar, así que la explicación y las
   * preguntas de la ficha se encuentran desde cualquier paciente.
   */
  pacienteFicha: "/pacientes/:id",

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

// ---------------------------------------------------------------------
// EL NOMBRE QUE LEE UNA PERSONA — nunca la ruta cruda.
// ---------------------------------------------------------------------
//
// POR QUÉ, con el caso que lo pidió (prueba en navegador del 2026-12-02):
// en Inicio, «¿Qué estoy viendo aquí?» contestaba «Todavía no tengo
// escrita la explicación de **/inicio**». Una dirección no le dice nada
// a nadie, y encima deja la sensación de que el asesor no sabe dónde
// está parada la persona.
//
// El panel manda el título cuando la pantalla lo publicó
// (`useContextoDeTabs`), pero las pantallas sin pestañas —Inicio, entre
// otras— no publican nada. El respaldo tiene que estar del lado del
// backend, porque es el backend el que redacta la frase.
//
// LA FUENTE DEL NOMBRE ES EL MENÚ, y eso lo sostiene un chequeo, no la
// buena voluntad: `verificar_pantallas_prometidas.ts` compara esta tabla
// contra las etiquetas de `GRUPOS` en `AppShell.tsx` y falla si alguien
// renombra una opción del menú y no renombra esto. Sin ese chequeo
// serían dos nombres para la misma pantalla, que es como empiezan a
// divergir.
// ---------------------------------------------------------------------

const NOMBRE_DE_RUTA: Record<string, string> = {
  // Las que están en el menú: el nombre es la etiqueta del menú, tal cual.
  "/inicio": "Inicio",
  "/chat": "Chat del equipo",
  "/agenda": "Agenda",
  "/pacientes": "Pacientes",
  "/admin/propietarios": "Propietarios",
  "/ventas": "Caja",
  "/crm": "CRM",
  // El respaldo derivado daría «App cliente» (del último tramo de la
  // ruta) y el menú dice «App del cliente». El verificador de pantallas
  // prometidas exige que coincidan, y tiene razón: el asesor nombra
  // pantallas con esto, y mandar a alguien a una opción que en su menú
  // se llama distinto es mandarlo a buscar.
  "/crm/app-cliente": "App del cliente",
  "/facturacion": "Facturación electrónica",
  // Los comprobantes que la clínica RECIBE. Se llama como su opción
  // del menú —no «Recibidos»— porque es el nombre por el que la
  // busca quien compra, y porque el asesor nombra las pantallas
  // igual que el menú o la persona no sabe de cuál le habla.
  "/facturacion/recibidos": "Facturas de proveedores",
  "/inventario": "Inventario",
  "/inventario/controlados": "Medicamentos controlados",
  "/finanzas": "Finanzas",
  "/finanzas/gestion": "Resultados y rentabilidad",
  "/admin/casos": "Casos clínicos",
  "/admin/casos-sin-actividad": "Casos sin actividad",
  "/admin/agentes": "Agentes IA",
  "/workspace": "Área de trabajo",
  "/reportes": "Reportes",
  "/admin/iniciativas": "Iniciativas",
  "/admin/fidelizacion": "Fidelización",
  "/reportes/ventas-estacionalidad": "Ventas y estacionalidad",
  "/reportes/analisis": "Análisis",
  "/admin/personas": "Personas",
  "/admin/clinica": "Clínica",
  "/admin/administracion": "Catálogos y cumplimiento",
  "/admin/calidad-datos": "Calidad de datos",
  // Punto 25. El nombre tiene que decir lo mismo que la opción del menú:
  // el asesor la nombra cuando explica dónde está algo, y el verificador
  // de pantallas compara las dos cosas.
  "/admin/envios": "Envíos a clientes",
  "/admin/importar-ventas": "Importar ventas de Digital Vet",
  "/admin/migracion": "Migración y envíos",
  "/admin/plan": "Plan y suscripción",
  "/clinic": "Estado de Vetline Clinic",

  // Las que no están en el menú pero sí en este catálogo: se nombran
  // colgando de la que sí está, que es como las encuentra la persona.
  "/agenda/calendario": "Agenda › Calendario",
  "/agenda/centro-comando": "Agenda › Centro de comando",
  "/agenda/lista-espera": "Agenda › Lista de espera",
  "/agenda/horarios": "Agenda › Horarios",
  "/agenda/analiticas": "Agenda › Analíticas",
  "/agenda/notificaciones": "Agenda › Notificaciones",
  "/pacientes/:id": "Ficha del paciente",
  // LAS CUATRO SECCIONES DE INVENTARIO Y SUS SUBPESTAÑAS (2026-12-07).
  // El asesor nombra las pantallas igual que la pantalla: si dice
  // «Inventario › Kárdex» y arriba pone «Existencias › Kárdex», la
  // persona busca una pestaña que no existe.
  "/inventario/servicios": "Inventario › Catálogo › Servicios",
  "/inventario/precios": "Inventario › Catálogo › Precios",
  "/inventario/sin-clasificar": "Inventario › Catálogo › Sin clasificar",
  "/inventario/bodegas": "Inventario › Existencias › Bodegas",
  "/inventario/movimientos": "Inventario › Existencias › Movimientos",
  "/inventario/kardex": "Inventario › Existencias › Kárdex",
  "/inventario/alertas": "Inventario › Existencias › Alertas",
  "/inventario/conteos": "Inventario › Toma física",
  "/inventario/compras": "Inventario › Compras › Órdenes de compra",
  "/ventas/presupuestos": "Caja › Presupuestos",
  "/mi-perfil/calendario": "Mi perfil › Calendario",
  "/reportes/lista/cargos_fugados": "Reportes › Cargos sin cobrar",
};

/**
 * La ruta de una pantalla, sin el id de la fila que está abierta.
 *
 * `/pacientes/7f2a…-9c31` es la ficha de un paciente, y el catálogo no
 * puede tener una entrada por paciente. Acá se reemplaza el tramo que
 * es un id —UUID o número— por `:id`, que es como está escrita la ruta
 * en el árbol del frontend y en este catálogo.
 *
 * ES UNA SOLA FUNCIÓN y la usan los tres que buscan por ruta: el nombre
 * legible, las explicaciones escritas y las preguntas de la pantalla.
 * Con una copia en cada uno, el día que alguien agregue otra forma de
 * id la ficha del paciente contestaría bien en dos de los tres.
 */
export function normalizarRuta(ruta: string | null | undefined): string {
  const limpia = (ruta ?? "").split("?")[0].replace(/\/+$/, "");
  if (!limpia) return "/inicio";
  return (
    "/" +
    limpia
      .split("/")
      .filter(Boolean)
      .map((t) => (/^[0-9a-f]{8}-[0-9a-f-]{4,}$/i.test(t) || /^\d+$/.test(t) ? ":id" : t))
      .join("/")
  );
}

/**
 * El nombre legible de una pantalla, con su pestaña si la hay.
 *
 * «Inicio», «Reportes › Ventas y estacionalidad › Tendencia». La ruta
 * puede venir con `?tab=`: se parte y la pestaña del `?tab=` se usa solo
 * si no vino una con nombre propio —el `?tab=` trae la clave (`diahora`)
 * y no la etiqueta («Día y hora»)—.
 *
 * NUNCA DEVUELVE UNA RUTA. Para una ruta desconocida arma el nombre con
 * el último tramo: `/admin/calidad-datos` → «Calidad datos». Es peor que
 * el nombre escrito y mucho mejor que la dirección.
 */
export function nombreDePantalla(ruta: string | null | undefined, pestana?: string | null): string {
  const limpia = normalizarRuta(ruta);
  const base = NOMBRE_DE_RUTA[limpia] ?? nombreDerivado(limpia);
  const p = pestana?.trim();
  if (!p || base.toLowerCase().endsWith(p.toLowerCase())) return base;
  return `${base} › ${p}`;
}

/**
 * ¿El nombre de esta pantalla está ESCRITO, o es el respaldo derivado?
 *
 * La distinción no se puede hacer comparando textos —«Inicio» es a la
 * vez el nombre escrito y lo que daría el respaldo para `/inicio`—, y
 * el verificador necesita saberlo para exigir que ninguna pantalla del
 * catálogo se quede sin nombre propio.
 */
export function tieneNombreEscrito(ruta: string): boolean {
  return normalizarRuta(ruta) in NOMBRE_DE_RUTA;
}

/** El último tramo de la ruta, hecho palabras. Respaldo, no destino. */
function nombreDerivado(ruta: string): string {
  const tramos = ruta.split("/").filter(Boolean);
  const ultimo = tramos[tramos.length - 1] ?? "";
  // Un id suelto al final —`/pacientes/9f3b…`— no nombra nada: se usa el
  // tramo anterior, que es el de la pantalla.
  const esId = ultimo === ":id";
  const util = esId ? tramos[tramos.length - 2] ?? ultimo : ultimo;
  const palabras = util.replace(/[-_]/g, " ").trim();
  if (!palabras) return "esta pantalla";
  return palabras.charAt(0).toUpperCase() + palabras.slice(1);
}
