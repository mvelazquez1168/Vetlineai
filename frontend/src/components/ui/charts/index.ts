// Los siete charts del sistema de diseño. `recharts` se importa solo
// dentro de este directorio; ninguna pantalla la ve.
export { ChartArea } from "./ChartArea";
export type { ChartAreaProps } from "./ChartArea";
export { ChartBarras } from "./ChartBarras";
export type { ChartBarrasProps } from "./ChartBarras";
export { ChartDona } from "./ChartDona";
export type { ChartDonaProps } from "./ChartDona";
export { ChartLinea } from "./ChartLinea";
export { ChartProyeccion } from "./ChartProyeccion";
export type { ChartProyeccionProps, PuntoProyeccion } from "./ChartProyeccion";
export { ChartTendencia, LeyendaReferencia } from "./ChartTendencia";
export type { ChartTendenciaProps } from "./ChartTendencia";
export type { ChartLineaProps } from "./ChartLinea";
export { Sparkline } from "./Sparkline";
export type { SparklineProps } from "./Sparkline";
export { ALTO_CHART_POR_DEFECTO, formatearNumero } from "./tipos";
export type { AlClicElemento, PropsChartBase, PuntoDato, SerieDato } from "./tipos";
// El azul oscuro de los charts. Se exporta porque el tablero resalta
// «hoy» con él (revisión de la tarde del 2026-11-30, §4): es un color
// del sistema de gráficos, no uno que la pantalla deba inventar.
export { COLOR_TEXTO } from "./base";
