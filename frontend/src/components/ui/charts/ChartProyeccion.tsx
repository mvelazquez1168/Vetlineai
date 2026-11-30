import { Area, ComposedChart, Line, ReferenceLine } from "recharts";
import { colorDeMetrica } from "../../../lib/paletaDatos";
import { COLOR_EJE, EjeX, EjeY, Grilla, LeyendaChart, MarcoChart, TooltipChart } from "./base";
import { PropsChartBase, formatearNumero } from "./tipos";

// ---------------------------------------------------------------------
// ChartProyeccion — lo real, lo proyectado y la BANDA DEL RANGO.
//
// Prompt 13b, §8: «gráfico con lo real, lo proyectado y las bandas de
// rango». Es un componente propio y no una `ChartLinea` con cuatro
// series por una razón que no es estética:
//
//   UNA LÍNEA DE PROYECCIÓN SIN SU BANDA MIENTE. Dibujada igual que la
//   serie real, se lee como un dato. La banda es lo que dice «esto es
//   un rango de escenarios», y por eso acá no es opcional: si no viene,
//   el componente no dibuja la proyección.
//
// Cómo se distingue lo medido de lo estimado, sin leyenda:
//
//   · lo REAL va en línea continua y con puntos;
//   · lo PROYECTADO, en línea de trazos y sin puntos;
//   · entre las dos hay una línea vertical de referencia con la fecha
//     de corte, que es la pregunta que todos hacen primero: «¿desde
//     dónde esto es un pronóstico?».
//
// LAS DOS BANDAS SE DIBUJAN UNA SOBRE OTRA: la del 95 % más clara y la
// del 80 % encima. El ojo lee el ancho sin tener que mirar la leyenda, y
// queda claro que el 80 % está dentro del 95 % y no al lado.
// ---------------------------------------------------------------------

export interface PuntoProyeccion {
  /** Ya formateada por la pantalla: «dic 2026». */
  etiqueta: string;
  /** La venta real del período, si ya ocurrió. */
  real?: number | null;
  /** Lo más probable. Solo en los períodos proyectados. */
  p50?: number | null;
  p10?: number | null;
  p90?: number | null;
  p025?: number | null;
  p975?: number | null;
}

export interface ChartProyeccionProps extends PropsChartBase {
  puntos: PuntoProyeccion[];
  /** La métrica, para que el color sea el mismo que en todas las pantallas. */
  metrica?: string;
  /** La etiqueta donde empieza lo proyectado, para la línea vertical. */
  cortePrimerProyectado?: string | null;
}

export function ChartProyeccion({
  puntos,
  metrica = "ingresos",
  cortePrimerProyectado,
  alto,
  formatearValor = formatearNumero,
  className,
  mensajeVacio,
}: ChartProyeccionProps) {
  const color = colorDeMetrica(metrica) ?? "#1E5BFF";

  // Las bandas se dibujan como un área apilada: la base es el extremo
  // inferior (invisible) y encima el ANCHO. Es la forma de que recharts
  // pinte una franja entre dos valores sin un tipo de área propio.
  const filas = puntos.map((p) => {
    const tieneBanda = p.p10 != null && p.p90 != null;
    const tieneBanda95 = p.p025 != null && p.p975 != null;
    return {
      etiqueta: p.etiqueta,
      real: p.real ?? null,
      p50: p.p50 ?? null,
      base95: tieneBanda95 ? (p.p025 as number) : null,
      ancho95: tieneBanda95 ? (p.p975 as number) - (p.p025 as number) : null,
      // La del 80 % se pinta sobre la del 95 %, así que su base es su
      // propio extremo inferior y no la del 95.
      base80: tieneBanda ? (p.p10 as number) : null,
      ancho80: tieneBanda ? (p.p90 as number) - (p.p10 as number) : null,
      // Para el tooltip, que tiene que decir el rango y no el ancho.
      p10: p.p10 ?? null,
      p90: p.p90 ?? null,
    };
  });

  const hayProyeccion = filas.some((f) => f.p50 !== null);
  const hayBanda = filas.some((f) => f.ancho80 !== null);

  return (
    <MarcoChart
      alto={alto}
      vacio={filas.length === 0 || (hayProyeccion && !hayBanda)}
      mensajeVacio={
        mensajeVacio ??
        (hayProyeccion && !hayBanda
          ? "Hay una proyección sin rango, y una proyección sin rango no se muestra: se leería como un dato."
          : "Todavía no hay proyección calculada.")
      }
      className={className}
    >
      <ComposedChart data={filas} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="relleno-real" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.18} />
            <stop offset="100%" stopColor={color} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <Grilla />
        <EjeX />
        <EjeY formatear={formatearValor} />
        <TooltipChart formatear={formatearValor} />
        <LeyendaChart />

        {/* LA BANDA DEL 95 %, la más clara y la más ancha. Va primero
            para quedar debajo de todo. */}
        <Area
          dataKey="base95"
          stackId="banda95"
          stroke="none"
          fill="transparent"
          isAnimationActive={false}
          legendType="none"
          name=" "
        />
        <Area
          dataKey="ancho95"
          stackId="banda95"
          stroke="none"
          fill={color}
          fillOpacity={0.1}
          isAnimationActive={false}
          name="Rango del 95 %"
        />

        {/* LA DEL 80 %, encima y más marcada. */}
        <Area
          dataKey="base80"
          stackId="banda80"
          stroke="none"
          fill="transparent"
          isAnimationActive={false}
          legendType="none"
          name="  "
        />
        <Area
          dataKey="ancho80"
          stackId="banda80"
          stroke="none"
          fill={color}
          fillOpacity={0.2}
          isAnimationActive={false}
          name="Rango del 80 %"
        />

        {/* LO REAL: continuo, con puntos y con relleno suave. */}
        <Area
          dataKey="real"
          stroke={color}
          strokeWidth={2}
          fill="url(#relleno-real)"
          dot={{ r: 2.5, fill: color, stroke: "none" }}
          connectNulls={false}
          isAnimationActive={false}
          name="Real"
        />

        {/* LO PROYECTADO: trazos y sin puntos. La diferencia se ve sin
            leer la leyenda, que es el punto. */}
        <Line
          dataKey="p50"
          stroke={color}
          strokeWidth={2}
          strokeDasharray="5 4"
          dot={false}
          connectNulls
          isAnimationActive={false}
          name="Lo más probable"
        />

        {/* DESDE DÓNDE ESTO ES UN PRONÓSTICO. Es la primera pregunta de
            cualquiera que mire el gráfico. */}
        {cortePrimerProyectado ? (
          <ReferenceLine
            x={cortePrimerProyectado}
            stroke={COLOR_EJE}
            strokeDasharray="3 3"
            label={{
              value: "proyección →",
              position: "insideTopLeft",
              fill: COLOR_EJE,
              fontSize: 11,
            }}
          />
        ) : null}
      </ComposedChart>
    </MarcoChart>
  );
}
