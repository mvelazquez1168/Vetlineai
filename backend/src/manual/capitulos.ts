// =====================================================================
// DE QUÉ PANTALLA HABLA CADA CAPÍTULO DEL MANUAL
// =====================================================================
//
// El manual se abre en el capítulo de donde está parada la persona. Eso
// pide una tabla, y esta tabla **es la única del sistema**: la usan
// «¿Qué estoy viendo aquí?» del asesor y el «Ver en el manual» de la
// ayuda. Dos tablas con el mismo propósito se separan en cuanto alguien
// mueve una pantalla, y la que no se usó queda mintiendo.
//
// ---------------------------------------------------------------------
// CÓMO SE RESUELVE: EL PREFIJO MÁS LARGO
// ---------------------------------------------------------------------
//
// Una ruta real trae cosas que la tabla no puede listar: un id
// (`/pacientes/9f3c…`), una pestaña (`?tab=rentabilidad`), una
// subpantalla nueva. Así que no se busca la ruta exacta sino **la
// entrada más específica que sea prefijo de ella**, igual que las
// pestañas de Inventario. `/inventario/compras/nueva` cae en
// «compras» y no en «inventario» porque su prefijo es más largo.
//
// ---------------------------------------------------------------------
// LO QUE NO ESTÁ ACÁ NO ES UN OLVIDO
// ---------------------------------------------------------------------
//
// Una pantalla sin capítulo devuelve `null`, y la interfaz **no ofrece
// el botón**. Mandar a alguien a la portada del manual cuando pidió «el
// capítulo de esta pantalla» es peor que no ofrecerle nada: la primera
// vez lo prueba y la segunda ya no cree en el botón.
//
// `verificar_manual.ts` comprueba las dos mitades: que todo capítulo
// nombrado acá exista de verdad en el HTML publicado, y que toda ruta
// nombrada acá sea una ruta real de la aplicación.
// =====================================================================

/** Ruta de la aplicación → id del capítulo en el manual publicado. */
export const CAPITULO_POR_RUTA: Record<string, string> = {
  "/inicio": "inicio",
  "/chat": "chat",

  // --- La clínica ---
  "/agenda": "agenda",
  "/pacientes": "pacientes",
  "/admin/propietarios": "pacientes",
  // El expediente de un paciente es su ficha; el capítulo que explica
  // la atención es el que la persona necesita estando ahí.
  "/pacientes/": "expediente",
  "/workspace": "caso-ia",
  "/admin/casos": "caso-ia",
  "/admin/casos-sin-actividad": "caso-ia",
  "/admin/agentes": "caso-ia",

  // --- Operación y dinero ---
  "/ventas": "caja",
  "/ventas/presupuestos": "presupuestos",
  "/crm": "crm",
  "/crm/app-cliente": "app-cliente",
  "/facturacion": "facturacion",
  "/facturacion/recibidos": "compras",
  "/inventario": "inventario",
  "/inventario/compras": "compras",
  "/inventario/controlados": "controlados",
  "/finanzas": "finanzas",
  "/finanzas/gestion": "resultados",

  // --- Mirar el negocio ---
  "/reportes": "reportes",
  // Los tres reportes básicos comparten pantalla y capítulo: el prefijo
  // alcanza para los tres, y el más largo gana.
  "/reportes/basicos": "reportes",
  "/reportes/analisis": "analisis",
  "/reportes/ventas-estacionalidad": "estacionalidad",
  "/admin/iniciativas": "asesor",

  // --- Administración ---
  "/admin/personas": "personal",
  "/admin/clinica": "configuracion",
  "/admin/administracion": "configuracion",
  "/admin/fidelizacion": "fidelizacion",
  "/admin/envios": "envios",
  "/admin/plan": "plan",
  "/admin/migracion": "migracion",
  "/admin/importar-ventas": "migracion",
  "/admin/calidad-datos": "migracion",
  "/mi-perfil": "personal",
};

/**
 * Página de la ayuda del sistema (`docs/ayuda/*.md`) → capítulo.
 *
 * SON DOS MANUALES DISTINTOS, y conviene no confundirlos: `docs/ayuda/`
 * son las páginas cortas que el agente de «Preguntarle al sistema» lee
 * para contestar, y `docs/manual/` es el manual completo que se abre en
 * una pestaña. Esta tabla une las dos cosas para que una respuesta
 * pueda terminar en «ver en el manual».
 *
 * Se declara por PREFIJO del nombre del archivo: las páginas de la
 * ayuda ya vienen agrupadas por tema en su propio nombre
 * (`atencion-*`, `inventario-*`, `finanzas-*`), así que un prefijo
 * cubre a toda la familia y una página nueva de esa familia queda
 * cubierta sola.
 */
export const CAPITULO_POR_AYUDA: Array<[string, string]> = [
  // LAS SEIS PAGINAS NUEVAS DEL 15 DE DICIEMBRE. Cada pagina de la
  // ayuda tiene que llevar a un capitulo del manual: es lo que el
  // verificador comprueba, y lo que hace que el boton «leer mas» no
  // caiga en el vacio.
  ["cuenta-corriente-del-cliente", "cuenta-corriente"],
  ["entrar-al-sistema", "entrar"],
  ["estancia-y-cirugia", "estancia"],
  ["linea-de-tiempo-del-paciente", "expediente"],
  ["plan-y-suscripcion", "plan"],
  ["reporte-de-grooming", "reportes"],

  ["abrir-caso-con-ia", "caso-ia"],
  ["actividad-economica", "facturacion"],
  ["agenda-", "agenda"],
  ["analisis-y-correlaciones", "analisis"],
  ["app-cliente-", "app-cliente"],
  ["asesor-de-gestion", "asesor"],
  ["atencion-receta", "receta"],
  ["atencion-estudios", "laboratorio"],
  ["atencion-vacunas", "preventivos"],
  ["atencion-", "expediente"],
  ["avisos-del-sistema", "inicio"],
  ["buscar-pacientes-y-clientes", "inicio"],
  ["caja-", "caja"],
  ["cambiar-mi-contrasena", "personal"],
  ["cambios-sin-guardar", "inicio"],
  ["catalogo-de-productos", "inventario"],
  ["catalogo-de-reportes", "reportes"],
  ["catalogos-y-clasificacion", "inventario"],
  ["certificado-de-vacunas", "certificados"],
  ["chat-del-equipo", "chat"],
  ["clientes-", "pacientes"],
  ["codigo-cabys", "facturacion"],
  ["comprobantes-electronicos", "facturacion"],
  ["consentimientos-firma", "consentimientos"],
  // Las tres que el verificador del manual encontro sin capitulo el 9 de
  // diciembre. Las dos primeras son paginas que escribi en los dias
  // anteriores y me olvide de ubicar; la tercera es el indice mismo.
  ["corregir-un-estudio-cargado", "laboratorio"],
  ["crm-", "crm"],
  ["cumplimiento-y-auditoria", "cumplimiento"],
  ["descuentos", "descuentos"],
  ["dictado-", "expediente"],
  ["envios-a-clientes", "envios"],
  ["lo-que-se-enviaria", "envios"],
  ["facturas-de-proveedores", "compras"],
  ["fidelizacion-", "fidelizacion"],
  ["finanzas-", "finanzas"],
  ["flujo-presupuesto-y-iva", "resultados"],
  ["glosario", "donde"],
  ["historial-importado", "migracion"],
  ["horario-y-feriados", "configuracion"],
  ["imagenes-y-documentos", "documentos"],
  ["importar-ventas-digital-vet", "migracion"],
  ["existencias-por-producto", "inventario"],
  ["inventario-", "inventario"],
  ["laboratorio-", "laboratorio"],
  ["medicamentos-controlados", "controlados"],
  ["medicavet-criterio", "migracion"],
  ["mi-calendario", "agenda"],
  ["migracion-", "migracion"],
  ["paciente-", "pacientes"],
  ["paquetes-prepagados", "paquetes"],
  ["personal-y-roles", "personal"],
  ["politicas-de-la-clinica", "configuracion"],
  ["preguntarle-al-sistema", "inicio"],
  ["presupuestos", "presupuestos"],
  ["producto-consumo-y-trazabilidad", "inventario"],
  ["receta-validacion-con-ia", "receta"],
  ["recordatorios-a-los-clientes", "envios"],
  ["referidos", "fidelizacion"],
  ["registro-historico", "cumplimiento"],
  ["reportes-dashboards", "reportes"],
  ["resultados-y-rentabilidad", "resultados"],
  ["salas-y-equipos", "configuracion"],
  ["salud-del-negocio", "analisis"],
  ["servicios-editar-y-unificar", "inventario"],
  ["simulador-de-escenarios", "simulador"],
  ["turnos-ausencias-y-comisiones", "personal"],
  ["ventas-estacionalidad-proyeccion", "estacionalidad"],
  ["whatsapp-asistido", "whatsapp"],
];

/**
 * El capítulo de una pantalla, por el prefijo más largo que calce.
 *
 * La consulta y el fragmento se descartan: `?tab=` distingue pestañas
 * de una misma pantalla y el manual tiene un capítulo por pantalla, no
 * por pestaña.
 */
export function capituloDeLaRuta(ruta: string | null | undefined): string | null {
  if (!ruta) return null;
  const limpia = ruta.split("?")[0].split("#")[0];
  let mejor: string | null = null;
  let largo = -1;
  for (const [prefijo, capitulo] of Object.entries(CAPITULO_POR_RUTA)) {
    const calza = limpia === prefijo || limpia.startsWith(prefijo.endsWith("/") ? prefijo : `${prefijo}/`);
    if (calza && prefijo.length > largo) {
      mejor = capitulo;
      largo = prefijo.length;
    }
  }
  return mejor;
}

/**
 * El capítulo de una página de la ayuda, por el prefijo más largo.
 *
 * El más largo y no el primero: `atencion-receta` tiene que ganarle a
 * `atencion-`, y el orden en que estén escritos no puede decidirlo.
 */
export function capituloDeLaAyuda(archivo: string | null | undefined): string | null {
  if (!archivo) return null;
  const nombre = archivo.replace(/^.*[\\/]/, "").replace(/\.md$/, "");
  let mejor: string | null = null;
  let largo = -1;
  for (const [prefijo, capitulo] of CAPITULO_POR_AYUDA) {
    if (nombre.startsWith(prefijo) && prefijo.length > largo) {
      mejor = capitulo;
      largo = prefijo.length;
    }
  }
  return mejor;
}
