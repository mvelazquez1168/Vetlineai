import { Area, AreaChart, Dot, ReferenceArea } from "recharts";
import { colorDeMetrica, colorPorIndice } from "../../../lib/paletaDatos";
import { COLOR_EJE, EjeX, EjeY, Grilla, MarcoChart, TooltipChart } from "./base";
import { AlClicElemento, PropsChartBase, formatearNumero } from "./tipos";

// ---------------------------------------------------------------------
// ChartTendencia — la evolución de UNA medición en el tiempo, con su
// rango de referencia.
//
// Pedido del 2026-11-27. Hasta hoy una tendencia se dibujaba con
// `ChartLinea`, que sirve para comparar varias series y no para esto.
// Las cuatro diferencias que lo justifican como componente propio:
//
//   1. EL COLOR SALE DE LA MÉTRICA, no de la posición. `ChartLinea` usa
//      `colorPorIndice(i)`, así que la primera serie siempre era
//      `datos1`: el peso del paciente y los ingresos de la clínica
//      salían del mismo color, y una serie que cambiaba de orden
//      cambiaba de color. Acá el color viene de `colorDeMetrica()`, el
//      mismo mapa que usan las tarjetas de indicadores.
//   2. RELLENO SUAVE BAJO LA LÍNEA. Con una sola serie no hay nada que
//      tapar, y el degradado deja leer la forma de un vistazo.
//   3. LA BANDA DE REFERENCIA. Una temperatura de 39,4 no dice nada sin
//      saber dónde empieza la fiebre. La banda se dibuja ATRÁS, en gris
//      y no en verde: pintar de verde la franja normal convierte el
//      fondo en un semáforo y el ojo se va al color en vez de a la
//      curva. Lo que sí se tiñe son los PUNTOS que caen afuera.
//   4. EL HOVER DICE VALOR, UNIDAD Y FECHA. «39,4» no es un dato;
//      «39,4 °C · 12 nov 2026» sí.
//
// LA BANDA ES UN DATO, NO UNA DECORACIÓN: la pasa quien tiene el rango
// (el laboratorio lo trae con el resultado; los signos vitales, del
// catálogo por especie). Este componente no inventa ningún rango — sin
// `referencia` no dibuja banda y los puntos van todos del color de la
// métrica. Un rango supuesto pintado como si fuera clínico es peor que
// no tener rango.
// ---------------------------------------------------------------------

export interface ChartTendenciaProps extends PropsChartBase {
  /** Nombre de la métrica: decide el color y titula el tooltip. */
  metrica: string;
  /** Etiquetas del eje, ya formateadas por la pantalla (zona del tenant). */
  etiquetas: string[];
  valores: number[];
  /** La unidad, para el hover: «kg», «°C», «mg/dL». */
  unidad?: string | null;
  /**
   * El rango normal. Cualquiera de los dos extremos puede faltar (hay
   * analitos con solo un máximo). Sin ninguno, no hay banda.
   */
  referencia?: { min?: number | null; max?: number | null; fuente?: string | null };
  alClic?: AlClicElemento;
}

/** Fuera de rango con el extremo que falte tratado como «sin límite». */
function fueraDeRango(
  valor: number,
  referencia: ChartTendenciaProps["referencia"]
): boolean {
  if (!referencia) return false;
  const bajo = referencia.min !== null && referencia.min !== undefined && valor < referencia.min;
  const alto = referencia.max !== null && referencia.max !== undefined && valor > referencia.max;
  return bajo || alto;
}

/** = error. Los puntos fuera de rango. */
const COLOR_FUERA = "#B42318";
/** = black/5 con un poco más de cuerpo: la banda tiene que verse sin competir. */
const COLOR_BANDA = "#0000000f";

export function ChartTendencia({
  metrica,
  etiquetas,
  valores,
  unidad,
  referencia,
  alto = 180,
  alClic,
  formatearValor = formatearNumero,
  className,
  mensajeVacio,
}: ChartTendenciaProps) {
  const color = colorDeMetrica(metrica) ?? colorPorIndice(0);
  const filas = etiquetas.map((etiqueta, i) => ({ etiqueta, valor: valores[i] ?? 0 }));

  const hayBanda =
    referencia != null &&
    ((referencia.min !== null && referencia.min !== undefined) ||
      (referencia.max !== null && referencia.max !== undefined));

  // La banda necesita los dos extremos para dibujarse. El que falte se
  // estira hasta el borde del gráfico, que es lo que significa «sin
  // límite por ese lado» — y no cero, que sería un límite inventado.
  const minVisto = Math.min(...valores, referencia?.min ?? Infinity);
  const maxVisto = Math.max(...valores, referencia?.max ?? -Infinity);
  const margen = (maxVisto - minVisto) * 0.1 || 1;
  const bandaDesde = referencia?.min ?? minVisto - margen;
  const bandaHasta = referencia?.max ?? maxVisto + margen;

  // El id del degradado tiene que ser único en la página: dos
  // tendencias en la misma pantalla con el mismo id comparten el
  // relleno y la segunda sale del color de la primera.
  const idDegradado = `relleno-${metrica.replace(/[^a-zA-Z0-9]/g, "")}-${color.replace("#", "")}`;

  const conUnidad = (valor: number) =>
    `${formatearValor(valor)}${unidad ? ` ${unidad}` : ""}`;

  return (
    <MarcoChart
      alto={alto}
      vacio={filas.length === 0}
      mensajeVacio={mensajeVacio}
      className={className}
    >
      <AreaChart data={filas} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id={idDegradado} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.28} />
            <stop offset="100%" stopColor={color} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <Grilla />
        {/* Atrás de la serie: el orden de los hijos es el orden de pintado. */}
        {hayBanda && (
          <ReferenceArea
            y1={bandaDesde}
            y2={bandaHasta}
            fill={COLOR_BANDA}
            stroke={COLOR_EJE}
            strokeOpacity={0.25}
            strokeDasharray="3 3"
            ifOverflow="extendDomain"
          />
        )}
        <EjeX />
        <EjeY formatear={formatearValor} />
        <TooltipChart formatear={conUnidad} />
        <Area
          type="monotone"
          dataKey="valor"
          name={metrica}
          stroke={color}
          strokeWidth={2}
          fill={`url(#${idDegradado})`}
          // Un punto por medición, y teñido si cae afuera. Es la única
          // parte del gráfico que usa el color de estado.
          dot={(props: {
            cx?: number;
            cy?: number;
            index?: number;
            payload?: { valor?: number };
          }) => {
            const valor = props.payload?.valor ?? 0;
            const afuera = fueraDeRango(valor, referencia);
            return (
              <Dot
                key={`punto-${props.index}`}
                cx={props.cx}
                cy={props.cy}
                r={afuera ? 4.5 : 3}
                fill={afuera ? COLOR_FUERA : color}
                stroke="#FFFFFF"
                strokeWidth={afuera ? 1.5 : 1}
              />
            );
          }}
          activeDot={{ r: 5, cursor: alClic ? "pointer" : undefined }}
          // `any` como en los otros charts: recharts tipa el handler con
          // su `Props` interna y el payload no está en ese tipo.
          onClick={(punto: any) =>
            alClic?.({
              etiqueta: String(punto?.payload?.etiqueta ?? ""),
              valor: Number(punto?.payload?.valor ?? 0),
              serie: metrica,
            })
          }
        />
      </AreaChart>
    </MarcoChart>
  );
}

/**
 * La leyenda de la banda, en texto. Va aparte del gráfico porque el
 * rango tiene una FUENTE —el laboratorio que lo informó, el catálogo de
 * la clínica— y esa procedencia es parte del dato: un rango sin saber de
 * dónde salió no se puede discutir ni corregir.
 */
export function LeyendaReferencia({
  referencia,
  unidad,
}: {
  referencia?: { min?: number | null; max?: number | null; fuente?: string | null };
  unidad?: string | null;
}) {
  if (!referencia || (referencia.min == null && referencia.max == null)) {
    return (
      <p className="text-xs text-text-muted">
        Sin rango de referencia cargado: los puntos no se pueden marcar como fuera de rango.
      </p>
    );
  }
  const desde = referencia.min ?? null;
  const hasta = referencia.max ?? null;
  const texto =
    desde !== null && hasta !== null
      ? `${desde} a ${hasta}`
      : desde !== null
        ? `desde ${desde}`
        : `hasta ${hasta}`;
  return (
    <p className="text-xs text-text-muted">
      <span className="mr-1 inline-block h-2 w-4 rounded-sm bg-black/[0.08] align-middle ring-1 ring-black/10" />
      Rango normal: {texto}
      {unidad ? ` ${unidad}` : ""}
      {referencia.fuente ? ` · ${referencia.fuente}` : ""}
    </p>
  );
}
