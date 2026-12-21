// ---------------------------------------------------------------------
// LAS CAPAS DE LA PANTALLA, EN UN SOLO LUGAR — punto 9 del 16/12 (el 4g)
// ---------------------------------------------------------------------
//
// EL DEFECTO QUE ESTO CIERRA, contado: un menú desplegable quedaba
// **tapado por el encabezado**. La causa no era ese menú, era que no
// había escala: contados el 17/12, el proyecto usaba **doce valores de
// z-index distintos** repartidos en catorce archivos —10, 20, 30, 40, 50,
// 75, 80, 90, 95, 100, 120, 200— y nadie podía decir, al escribir un
// componente nuevo, si su menú iba a quedar arriba o abajo del
// encabezado. `MenuAcciones` y `MenuExportar` estaban en 20; el
// encabezado, en 30.
//
// Un número suelto en cada archivo no es un defecto que rompa nada
// visible el día que se escribe: rompe seis meses después, en la pantalla
// que nadie relacionó con la que lo causó.
//
// ---------------------------------------------------------------------
// EL ORDEN, Y POR QUÉ ES ESE
// ---------------------------------------------------------------------
//
// De abajo hacia arriba, cada capa tapa a las anteriores y la razón es la
// misma siempre: **lo que acaba de abrirse por una acción de la persona
// va encima de lo que ya estaba**.
//
//   CONTENIDO_PEGADO  el encabezado de una tabla larga y la columna de
//                     acciones: se quedan quietos mientras el contenido
//                     se desplaza, pero son contenido.
//   MARCO             el encabezado de la aplicación y el menú lateral.
//                     Tapan al contenido, no a lo que uno abre.
//   DESPLEGABLE       un menú o una lista de autocompletado. **Va arriba
//                     del marco**: se abrió porque alguien lo pidió, y un
//                     menú debajo del encabezado es un menú invisible.
//   PANEL             el panel lateral de detalle y su fondo.
//   MODAL             un modal y su fondo: bloquea todo lo de atrás.
//   AVISO             los avisos efímeros. Arriba de todo, incluso de un
//                     modal, porque un aviso que no se ve no avisa —y el
//                     caso típico es justamente el error de guardar algo
//                     DESDE un modal—.
//
// Los huecos entre valores son a propósito: dejan lugar para una capa
// intermedia sin tener que renumerar todo.
// ---------------------------------------------------------------------

export const CAPA = {
  CONTENIDO_PEGADO: 10,
  /**
   * El fondo oscuro del menú lateral en el teléfono.
   *
   * Debajo del marco y encima del contenido: tiene que oscurecer la
   * pantalla sin tapar al propio menú que acompaña.
   */
  MARCO_FONDO: 28,
  MARCO: 30,
  /**
   * El fondo transparente que cierra un desplegable al tocar afuera.
   *
   * Va JUSTO DEBAJO de la lista y por encima del marco: tiene que tapar
   * al encabezado para que un clic ahí cierre el menú en vez de activar
   * lo que haya debajo, pero no a la lista que está cerrando.
   */
  DESPLEGABLE_FONDO: 58,
  DESPLEGABLE: 60,
  PANEL: 80,
  MODAL: 100,
  AVISO: 200,
} as const;

export type NombreDeCapa = keyof typeof CAPA;

/**
 * La clase de Tailwind de una capa.
 *
 * SE DEVUELVE LA CLASE Y NO EL NÚMERO porque Tailwind no puede generar
 * `z-${n}` en tiempo de ejecución: la clase tiene que existir literal en
 * el código para que el compilador la incluya. Por eso el mapa de abajo
 * está escrito a mano y por eso hay una prueba que comprueba que tiene
 * una entrada por capa.
 */
const CLASES: Record<NombreDeCapa, string> = {
  CONTENIDO_PEGADO: "z-[10]",
  MARCO_FONDO: "z-[28]",
  MARCO: "z-[30]",
  DESPLEGABLE_FONDO: "z-[58]",
  DESPLEGABLE: "z-[60]",
  PANEL: "z-[80]",
  MODAL: "z-[100]",
  AVISO: "z-[200]",
};

export function capa(nombre: NombreDeCapa): string {
  return CLASES[nombre];
}
