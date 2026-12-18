// ---------------------------------------------------------------------
// LOS GRUPOS DEL MENÚ LATERAL — propuesta aprobada el 10 de diciembre
// ---------------------------------------------------------------------
//
// El relevamiento y la propuesta están en
// `docs/diseno/menu-lateral-relevamiento-y-propuesta.md`. Esto es la
// parte que el código necesita: **en qué grupo va cada opción**, y en
// qué orden van los grupos.
//
// POR QUÉ UNA TABLA DE RUTA A GRUPO, Y NO MOVER LAS OPCIONES
//
// Cada opción de `AppShell` declara su permiso, su módulo y su contador,
// y son veintiocho. Moverlas de lugar en el archivo es mover veintiocho
// bloques de diez líneas para no cambiar ni uno de sus datos: mucha
// superficie para equivocarse en un permiso, que es el error que deja
// una opción visible para quien no puede usarla.
//
// Acá la reagrupación es **un dato**: una ruta y un grupo. Lo que decide
// si la opción se ve sigue estando donde estaba.
//
// LOS AJUSTES DE MIGUEL SOBRE LA PROPUESTA, tal como los aprobó:
//
//   · «Propietarios» conserva su nombre;
//   · el grupo con CRM, Fidelización y la app se llama «Clientes»;
//   · hay un grupo «Vetline Ai»;
//   · «Envíos a clientes» va en Clientes;
//   · «Atenciones» es opción propia de Clínica.
//
// LO QUE NO ENTRA ESTA NOCHE, Y HAY QUE DECIRLO
//
// La propuesta describe tres FUSIONES de pantallas y una pantalla
// nueva, y ninguna de las cuatro existe todavía:
//
//   · Reportes con «Análisis» y «Ventas y estacionalidad» adentro;
//   · Finanzas con «Resultados y rentabilidad» adentro;
//   · «Casos» fusionando «Casos clínicos» y «Casos sin actividad»;
//   · «Atenciones», la lista de atenciones.
//
// Sacar del menú una pantalla cuya pestaña todavía no existe la deja
// sin ninguna forma de llegar, y por la §12 de la guía eso es igual que
// borrarla. Así que las cuatro pantallas siguen siendo opciones de su
// grupo, y la fusión queda como trabajo aparte. Por eso hoy son 31
// opciones en vez de 28: las tres de más son exactamente las tres que
// la fusión va a absorber.
// ---------------------------------------------------------------------

/** El orden de los grupos. El primero, sin título, va arriba de todo. */
export const ORDEN_DE_GRUPOS = [
  "",
  "Clínica",
  "Ventas",
  "Clientes",
  "Análisis",
  "Vetline Ai",
  "Configuración",
  "Datos",
] as const;

export type GrupoDelMenu = (typeof ORDEN_DE_GRUPOS)[number];

/**
 * De ruta a grupo.
 *
 * Una opción que no esté acá se queda en el grupo que traía. No se cae
 * ni desaparece: aparece donde estaba, que es lo que permite agregar una
 * pantalla sin tocar este archivo y notarlo después.
 */
export const GRUPO_POR_RUTA: Record<string, GrupoDelMenu> = {
  // Arriba de todo, sin título.
  "/inicio": "",
  "/chat": "",

  // CLÍNICA
  "/agenda": "Clínica",
  "/pacientes": "Clínica",
  // Las consultas que se cerraron con algo sin llenar (D-042). Va en
  // Clínica porque lo que falta es contenido clínico.
  "/admin/consultas-por-completar": "Clínica",
  "/admin/propietarios": "Clínica",

  // VENTAS
  "/ventas": "Ventas",
  // «Cuentas de clientes» entró al menú en `976c2eb` y se quedó fuera de
  // esta tabla, así que `verificar_menu_lateral.mjs` venía fallando y con
  // él TODO el build del frontend —es parte de `npm run build`—. No se
  // notó porque entre ese commit y hoy no hubo ningún despliegue: el
  // primero que lo intentó fue este.
  "/ventas/cuenta-corriente": "Ventas",
  "/inventario": "Ventas",
  "/inventario/controlados": "Ventas",
  "/facturacion": "Ventas",
  "/facturacion/recibidos": "Ventas",

  // CLIENTES
  "/crm": "Clientes",
  "/admin/fidelizacion": "Clientes",
  "/crm/app-cliente": "Clientes",
  "/admin/envios": "Clientes",
  "/admin/lo-que-se-enviaria": "Clientes",

  // ANÁLISIS
  "/reportes": "Análisis",
  "/reportes/analisis": "Análisis",
  "/reportes/ventas-estacionalidad": "Análisis",
  "/finanzas": "Análisis",
  "/finanzas/gestion": "Análisis",
  "#asesor": "Análisis",
  "/admin/iniciativas": "Análisis",

  // VETLINE AI
  "/admin/casos": "Vetline Ai",
  "/admin/casos-sin-actividad": "Vetline Ai",
  "/admin/agentes": "Vetline Ai",
  "/workspace": "Vetline Ai",

  // CONFIGURACIÓN
  "/admin/personas": "Configuración",
  "/admin/clinica": "Configuración",
  "/admin/administracion": "Configuración",
  "/admin/plan": "Configuración",
  "/clinic": "Configuración",

  // DATOS
  "/admin/calidad-datos": "Datos",
  "/admin/importar-ventas": "Datos",
  "/admin/migracion": "Datos",
};

/** El grupo de una ruta, o el que traía si no está declarada. */
export function grupoDeLaRuta(ruta: string, grupoOriginal: string): string {
  return GRUPO_POR_RUTA[ruta] ?? grupoOriginal;
}
