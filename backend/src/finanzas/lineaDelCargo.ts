// ---------------------------------------------------------------------
// LA LÍNEA DE NEGOCIO DE UN CARGO: UNA SOLA REGLA
// Decisión de Miguel del 15 de diciembre.
// ---------------------------------------------------------------------
//
// **La línea de un cargo es la línea de su servicio o de su producto.**
// Una sola regla, y vale igual para lo que se importó de Digital Vet y
// para lo que se cobra en Vetline.
//
// ---------------------------------------------------------------------
// QUÉ HABÍA, Y POR QUÉ NO ALCANZABA
// ---------------------------------------------------------------------
//
// La regla YA EXISTÍA para lo que se cobra en Vetline: `agregarCargo`
// copia `inv_servicios.linea_negocio` o `inv_productos.linea_negocio` a
// `vta_cargos.linea_negocio` al escribir el cargo (`ventas/cuentas.ts`).
//
// Lo que no existía era aplicarla a lo importado. El importador diario
// SÍ resuelve el servicio del catálogo y lo guarda en `servicio_id`,
// pero su `INSERT` no escribe `linea_negocio`. Medido en producción el
// 15/12: de los **49 050 cargos importados** de Medicavet (2020-2026),
// **cero** tenían línea en la columna.
//
// Consecuencia: el Pareto por línea, la matriz y el estado de resultados
// no veían NADA de las ventas históricas. No fallaban —mostraban todo
// como «sin línea»—, que es la peor forma de no funcionar.
//
// ---------------------------------------------------------------------
// SE DERIVA, NO SE COPIA
// ---------------------------------------------------------------------
//
// La alternativa era rellenar la columna de esos 49 050 cargos. Se
// descartó, y la decisión tiene una consecuencia que hay que decir:
//
//  · **A favor**: no hay que reescribir 49 050 registros de venta reales,
//    y un cargo cuyo servicio se clasifique mañana queda clasificado sin
//    que nadie corra nada. Con la columna copiada haría falta un
//    rellenado por cada corrección del catálogo, y el día que no se
//    corriera, el reporte mentiría sin avisar.
//  · **En contra, y es real**: si un servicio pasa de Grooming a Pet
//    shop, su historia entera se reclasifica. Es lo coherente con
//    «se deriva del servicio», que es la regla que se pidió, pero
//    significa que el reporte del mes pasado puede cambiar. Queda
//    anotado acá y en el informe.
//
// `vta_cargos.linea_negocio` NO se elimina: la emisión del comprobante
// la usa para resolver la actividad económica (`actividadParaEmitir`), y
// ahí sí tiene que ser la del momento de la venta —lo que se le declaró
// a Hacienda no se reinterpreta—. Son dos preguntas distintas con dos
// respuestas legítimas, y por eso una se guarda y la otra se deriva.
// Esto está escrito acá para que nadie «unifique» las dos sin leerlo.
//
// ---------------------------------------------------------------------
// «SIN CLASIFICAR» SE VE, CON SU MONTO
// ---------------------------------------------------------------------
//
// Lo pidió Miguel explícito: los cargos que no se puedan ligar a un
// servicio o producto quedan como «Sin clasificar», **visibles en el
// Pareto y en la matriz con su monto, no ocultos**. Esconderlos haría
// que las líneas sumaran menos que el ingreso total y nadie sabría por
// qué.
//
// Y NO es una fila de `lineas_negocio`: no es una línea de negocio, es
// la ausencia de una. Agregarla al catálogo la metería en los selectores
// donde se le asigna línea a un producto, y «Sin clasificar» no es algo
// que alguien elija.
// ---------------------------------------------------------------------

/**
 * El código de los cargos sin línea.
 *
 * Es `sin_linea` y no `sin_clasificar` porque ya estaba en las siete
 * consultas de análisis y en los mapas de etiqueta del frontend:
 * renombrarlo tocaría las dos puntas para que diga lo mismo. Lo que sí
 * se unificó es **la etiqueta**, que es lo que la gente lee.
 */
export const SIN_LINEA = "sin_linea";

/**
 * Cómo se lee en pantalla. UNA SOLA, y es la palabra que pidió Miguel.
 *
 * Había **nueve copias** de este texto y no coincidían: «Sin línea
 * asignada» en cuatro lugares, «Sin línea» en otros cuatro y «sin línea
 * asignada» en uno. Nadie lo iba a notar nunca, porque cada pantalla se
 * ve por separado.
 */
export const ETIQUETA_SIN_LINEA = "Sin clasificar";

/**
 * LOS JOINS que la regla necesita. Van aparte del `SELECT` para poder
 * pegarlos en consultas que ya tienen su propio `FROM`.
 *
 * Requiere la tabla de cargos aliasada como `c`. Los alias llevan
 * sufijo `_ln` para no chocar con los que las consultas ya usan: varias
 * unen `inv_productos` como `p` o `prod_ref` para otra cosa.
 */
export const JOIN_LINEA_DEL_CARGO = `
  LEFT JOIN inv_servicios serv_ln ON serv_ln.id = c.servicio_id
  LEFT JOIN inv_presentaciones pres_ln ON pres_ln.id = c.presentacion_id
  LEFT JOIN inv_productos prod_ln ON prod_ln.id = pres_ln.producto_id
`;

/**
 * LA REGLA. Un solo lugar donde se decide la línea de un cargo.
 *
 * El orden importa y no es arbitrario: un cargo tiene servicio **o**
 * presentación, nunca las dos (la base no lo prohíbe, pero `agregarCargo`
 * es la puerta única y elige una). Si alguna vez tuviera las dos, gana el
 * servicio, que es lo que describe la prestación.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ RECIBE LOS ALIAS
 * ---------------------------------------------------------------------
 *
 * Varias consultas de rentabilidad YA unen el servicio y el producto, con
 * sus propios alias (`s` y `pr`), porque necesitan el nombre del ítem.
 * Obligarlas a usar `JOIN_LINEA_DEL_CARGO` les agregaría dos joins a las
 * mismas tablas para leer la misma columna.
 *
 * Así, la EXPRESIÓN es una sola y cada consulta la arma sobre los joins
 * que ya tiene. Lo que se comparte es la regla, no el `FROM`.
 */
export function lineaDelCargo(aliasServicio = "serv_ln", aliasProducto = "prod_ln"): string {
  return (
    `COALESCE(${aliasServicio}.linea_negocio, ${aliasProducto}.linea_negocio, '${SIN_LINEA}')`
  );
}

/** La regla con los alias de `JOIN_LINEA_DEL_CARGO`, para pegarla directo. */
export const LINEA_DEL_CARGO = lineaDelCargo();

/**
 * El nombre de una línea para mostrar, con el catálogo ya leído.
 *
 * Se le pasa el mapa en vez de consultar: las pantallas que agrupan por
 * línea ya traen el catálogo, y una consulta por fila sería una consulta
 * por fila.
 */
export function nombreDeLinea(codigo: string | null, catalogo: Map<string, string>): string {
  if (!codigo || codigo === SIN_LINEA) return ETIQUETA_SIN_LINEA;
  return catalogo.get(codigo) ?? codigo;
}
