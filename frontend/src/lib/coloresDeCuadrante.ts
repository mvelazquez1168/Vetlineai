// ---------------------------------------------------------------------
// EL COLOR DE CADA CUADRANTE — punto 4 de la cola del 14 de diciembre
// ---------------------------------------------------------------------
//
// «Un color por cuadrante en la matriz de volumen y margen». Los cuatro
// cuadrantes existen con su nombre desde el 10b
// (`finanzas/rentabilidad.ts`) —Estrella, Caballo de batalla, Enigma,
// Perro— y hasta hoy no tenían color.
//
// ESTE ARCHIVO NO INVENTA UNA PALETA. Usa los cuatro tokens de estado
// que `index.css` ya define —`success`, `warning`, `info`, `error`— y
// declara el mapa de cuadrante a token. Es el MISMO patrón de
// `coloresDeGrupo.ts`, y por el mismo motivo: dos mapas que hoy
// coinciden son dos mapas que un día no, y la divergencia no rompe nada
// visible —solo deja a la misma cosa de dos colores en dos pantallas—.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTOS CUATRO, Y NO OTROS
// ---------------------------------------------------------------------
//
// El pedido fija los colores y cada uno dice algo:
//
//   Estrella ............ verde  (`success`) — se cuida, no se toca
//   Caballo de batalla .. ámbar  (`warning`) — mirarle el precio
//   Enigma .............. azul   (`info`)    — averiguar por qué no se vende
//   A revisar ........... rojo   (`error`)   — decidir qué hacer con él
//
// La cuarta clave es `a_revisar` y NO `ni_volumen_ni_margen`, que es como
// la escribí la primera vez. El nombre clásico del cuadrante es «perro»,
// pero la clave que viaja por la API es la del backend, y es la que vale.
//
// El rojo del Perro va **suave**: es un cuadrante, no una alarma. Por eso
// el tinte es el mismo 8 % que los otros tres y el nombre del ítem NO va
// en rojo —va en `text-text-primary`—. Un listado entero en rojo deja de
// querer decir nada.
//
// ---------------------------------------------------------------------
// LAS MEDIDAS, PORQUE «SE VE BIEN» NO ES UNA ESPECIFICACIÓN
// ---------------------------------------------------------------------
//
// Las mide `scripts/verificar_color_por_cuadrante.mjs`, que lee los
// tokens reales de `index.css` y los vuelve a calcular —así esto no se
// puede quedar viejo en silencio—. Las dos reglas que tiene que cumplir:
//
//   · el **texto chico** de la tarjeta es `text-muted`, y sobre el tinte
//     al 8 % tiene que dar **4.5 : 1** (AA para texto);
//   · el **sólido** —la pastilla de la etiqueta, con texto blanco
//     encima— tiene que dar **4.5 : 1** contra el blanco.
//
// Y una conclusión que `KpiCard` y `coloresDeGrupo` ya habían sacado, y
// que acá vale igual: **el color sobre su propio lavado no llega**. Por
// eso la etiqueta del cuadrante es una pastilla de color sólido con
// texto blanco, y no texto de color sobre un tinte.
//
// ---------------------------------------------------------------------
// POR QUÉ LAS CLASES ESTÁN ESCRITAS ENTERAS
// ---------------------------------------------------------------------
//
// Tailwind lee el código fuente como texto para saber qué clases
// generar. `bg-${token}` no aparece nunca escrito, así que esa clase no
// se genera y el color no se ve: no falla, no avisa, no se ve. Por eso
// cada variante va completa, aunque se repita.
// ---------------------------------------------------------------------

/**
 * Las cuatro claves de `finanzas/rentabilidad.ts:291`. No se inventan acá:
 * las copia, y `verificar_resultados_10b` comprueba que sigan siendo las
 * mismas comparando los dos archivos.
 */
export type ClaveDeCuadrante =
  | "estrella"
  | "volumen_sin_margen"
  | "margen_sin_volumen"
  | "a_revisar";

export interface ColorDeCuadrante {
  /** El token de `index.css`. Lo lee el verificador para medir. */
  token: "success" | "warning" | "info" | "error";
  /**
   * EL MISMO COLOR, EN HEX, PARA RECHARTS.
   *
   * Recharts pinta SVG con atributos (`fill="#..."`), no con clases: una
   * clase de Tailwind no le sirve. Así que el color tiene que existir
   * dos veces, y eso es exactamente la clase de divergencia que un día
   * deja la barra de un color y su tarjeta de otro --sin romper nada--.
   *
   * Por eso `verificar_color_por_cuadrante.mjs` compara este hex contra
   * el RGB del token en `index.css` y falla si no son el mismo color. Es
   * la única copia que se admite: medida, no prometida.
   */
  hex: string;
  /** La pastilla de la etiqueta: sólido con texto blanco encima. */
  pastilla: string;
  /** El tinte de fondo de la celda o la fila, al 8 % medido. */
  tinte: string;
  /** El borde izquierdo de la fila, para distinguir sin depender del color. */
  borde: string;
  /** El punto de la matriz. Es un objeto gráfico, no texto. */
  punto: string;
}

const PALETA: Record<ClaveDeCuadrante, ColorDeCuadrante> = {
  estrella: {
    token: "success",
    hex: "#168061",
    pastilla: "bg-success text-white",
    tinte: "bg-success/[0.08]",
    borde: "border-l-success",
    punto: "fill-success",
  },
  volumen_sin_margen: {
    token: "warning",
    hex: "#996611",
    pastilla: "bg-warning text-white",
    tinte: "bg-warning/[0.08]",
    borde: "border-l-warning",
    punto: "fill-warning",
  },
  margen_sin_volumen: {
    token: "info",
    hex: "#2A6EBE",
    pastilla: "bg-info text-white",
    tinte: "bg-info/[0.08]",
    borde: "border-l-info",
    punto: "fill-info",
  },
  a_revisar: {
    token: "error",
    hex: "#BE3C37",
    pastilla: "bg-error text-white",
    tinte: "bg-error/[0.08]",
    borde: "border-l-error",
    punto: "fill-error",
  },
};

/**
 * El color de un cuadrante.
 *
 * SIN RESPALDO SILENCIOSO. Si llega una clave que no está en el mapa
 * —porque alguien agregó un quinto cuadrante en el backend y no pasó por
 * acá— devuelve `null` y quien llama decide. Un respaldo gris es
 * exactamente la forma de que un cuadrante nuevo salga sin color y nadie
 * se entere: eso ya lo aprendió `colorDeGrupo`.
 */
export function colorDeCuadrante(clave: string): ColorDeCuadrante | null {
  return PALETA[clave as ClaveDeCuadrante] ?? null;
}

/** Las cuatro claves, para que el verificador recorra el mapa entero. */
export const CUADRANTES: ClaveDeCuadrante[] = [
  "estrella",
  "volumen_sin_margen",
  "margen_sin_volumen",
  "a_revisar",
];
