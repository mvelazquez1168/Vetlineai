import { Bar, BarChart, Cell, ComposedChart, Line, ReferenceLine, YAxis } from "recharts";
import { colorPorIndice } from "../../../lib/paletaDatos";
import { EjeX, EjeY, Grilla, LeyendaChart, TooltipChart, cursorSegunClic } from "./base";
import { PropsChartBase, PuntoDato, SerieDato, formatearNumero } from "./tipos";
import { MarcoChart } from "./base";

// ---------------------------------------------------------------------
// ChartBarras — vertical u horizontal, simple o apilada.
//
// Un solo componente para las cuatro variantes en vez de cuatro: las
// cuatro son el mismo chart con otra orientación o otra forma de los
// datos, y tener cuatro archivos garantiza que el tooltip de uno termine
// distinto del de otro.
//
// Clic por elemento: cada barra devuelve su etiqueta, su valor, su
// `clave` (lo que el drill-down necesita) y, en las apiladas, el nombre
// de la serie. Sin eso un dashboard no puede llevar de la barra a la
// lista que la compone, que es obligatorio en esta aplicación.
// ---------------------------------------------------------------------

export interface ChartBarrasProps extends PropsChartBase {
  /** Barras simples: un dato por barra. Excluyente con `series`. */
  datos?: PuntoDato[];
  /** Barras apiladas o agrupadas: varias series sobre las mismas etiquetas. */
  series?: SerieDato[];
  /** Etiquetas del eje, obligatorias cuando se usan `series`. */
  etiquetas?: string[];
  /** "vertical" = barras que crecen hacia arriba (por defecto). */
  orientacion?: "vertical" | "horizontal";
  /** Solo con `series`: apiladas (una barra por etiqueta) o agrupadas (una al lado de otra). */
  apiladas?: boolean;
  /**
   * LA CURVA ACUMULADA Y LA MARCA DEL 80 % — punto 10 del 16/12 (el 4i).
   *
   * Un gráfico de barras ordenadas de mayor a menor **no es un Pareto**:
   * le falta lo único que un Pareto contesta, que es «¿cuántos ítems
   * hacen el 80 %?». Las barras dicen quién es el más grande; la curva
   * dice dónde está el corte.
   *
   * El porcentaje acumulado de cada barra, en el mismo orden que
   * `datos`. Se recibe en vez de calcularse acá a propósito: el backend
   * ya lo calcula (`acumuladoPct` en `rentabilidad.ts`) y volver a
   * sumarlo en el navegador serían dos números que un día no coinciden
   * --y el de la tabla y el del gráfico se ven uno al lado del otro--.
   */
  acumuladoPct?: number[];
}

export function ChartBarras({
  datos,
  series,
  etiquetas,
  orientacion = "vertical",
  apiladas = false,
  acumuladoPct,
  alto,
  alClic,
  formatearValor = formatearNumero,
  className,
  mensajeVacio,
}: ChartBarrasProps) {
  const esMultiserie = Array.isArray(series) && series.length > 0;

  // Recharts quiere un arreglo de objetos planos. Las dos formas de
  // entrada se normalizan a eso acá, no en cada pantalla.
  const filas = esMultiserie
    ? (etiquetas ?? []).map((etiqueta, i) => {
        const fila: Record<string, string | number> = { etiqueta };
        for (const s of series!) fila[s.nombre] = s.valores[i] ?? 0;
        return fila;
      })
    : (datos ?? []).map((d) => ({ etiqueta: d.etiqueta, valor: d.valor }));

  // Si TODO lo que se dibuja es entero, el eje tampoco parte en
  // decimales: ver `enteros` en `EjeY`.
  const todosEnteros = (
    esMultiserie ? (series ?? []).flatMap((x) => x.valores) : (datos ?? []).map((d) => d.valor)
  ).every((v) => Number.isInteger(v));

  const vacio = filas.length === 0;
  const horizontal = orientacion === "horizontal";

  /**
   * Hasta aca se muestran TODAS las etiquetas del eje.
   *
   * Arriba de este numero, recharts vuelve a decidir cuales entran: con
   * mas de dieciseis etiquetas giradas el eje es una maraña y deja de
   * ayudar. El limite esta en el componente --y no en cada pantalla--
   * porque lo que decide es la cantidad de barras, que el chart ya
   * conoce. Ver `EjeX` para por que saltarlas en silencio es lo peor de
   * los tres comportamientos posibles.
   */
  const MAXIMO_ETIQUETAS_GIRADAS = 16;
  const girarEje = !horizontal && filas.length > 0 && filas.length <= MAXIMO_ETIQUETAS_GIRADAS;

  /**
   * EL PARETO SOLO TIENE SENTIDO EN VERTICAL Y CON UNA SOLA SERIE.
   *
   * No se avisa con un error: se ignora. Una pantalla que pida la curva
   * sobre barras apiladas está pidiendo algo que no significa nada, y
   * romperle el gráfico por eso sería peor que dibujarle las barras.
   */
  const conCurva =
    Array.isArray(acumuladoPct) &&
    acumuladoPct.length === filas.length &&
    filas.length > 0 &&
    !esMultiserie &&
    !horizontal;

  const filasConAcumulado = conCurva
    ? filas.map((fila, i) => ({ ...fila, acumulado: acumuladoPct![i] }))
    : filas;

  // El mismo chart con las barras y, si hay curva, la línea encima. Es
  // `ComposedChart` y no dos charts superpuestos porque la curva tiene
  // que compartir el eje de categorías con las barras: con dos charts, la
  // primera barra y el primer punto no caen en el mismo lugar.
  const Contenedor = conCurva ? ComposedChart : BarChart;

  return (
    <MarcoChart alto={alto} vacio={vacio} mensajeVacio={mensajeVacio} className={className}>
      <Contenedor data={filasConAcumulado} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: 8, right: conCurva ? 44 : 8, bottom: girarEje ? 24 : 0, left: 0 }}>
        <Grilla />
        {/* En horizontal los ejes se invierten: el de categorías pasa a
            ser el vertical. Es el detalle que más se olvida al hacer un
            chart horizontal a mano. */}
        {horizontal ? (
          <EjeY formatear={formatearValor} enteros={todosEnteros} />
        ) : (
          <EjeX girar={girarEje} />
        )}
        {horizontal ? <EjeX /> : <EjeY formatear={formatearValor} enteros={todosEnteros} />}
        <TooltipChart formatear={formatearValor} />
        {esMultiserie && <LeyendaChart />}

        {esMultiserie
          ? series!.map((s, i) => (
              <Bar
                key={s.nombre}
                dataKey={s.nombre}
                stackId={apiladas ? "apilada" : undefined}
                fill={s.color ?? colorPorIndice(i)}
                radius={apiladas ? 0 : 4}
                cursor={cursorSegunClic(alClic)}
                onClick={(datoBarra: any) =>
                  alClic?.({
                    etiqueta: String(datoBarra?.payload?.etiqueta ?? ""),
                    valor: Number(datoBarra?.payload?.[s.nombre] ?? 0),
                    clave: s.clave,
                    serie: s.nombre,
                  })
                }
              />
            ))
          : (
              <Bar dataKey="valor" radius={4} cursor={cursorSegunClic(alClic)}>
                {/* Una Cell por barra: es la única forma de que cada
                    barra lleve SU color (el fijo de su línea de negocio)
                    en vez de un color único para toda la serie. */}
                {(datos ?? []).map((d, i) => (
                  <Cell
                    key={d.etiqueta}
                    fill={d.color ?? colorPorIndice(i)}
                    onClick={() => alClic?.({ etiqueta: d.etiqueta, valor: d.valor, clave: d.clave })}
                  />
                ))}
              </Bar>
            )}
        {/* LA CURVA Y LA MARCA DEL 80 %, en su propio eje de la derecha.
            Sin un segundo eje, un porcentaje de 0 a 100 dibujado sobre
            un eje de colones queda pegado al piso y no se ve. */}
        {conCurva && (
          <>
            <YAxis
              yAxisId="acumulado"
              orientation="right"
              domain={[0, 100]}
              ticks={[0, 50, 80, 100]}
              tickFormatter={(v: number) => `${v} %`}
              tick={{ fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={40}
            />
            {/* LA MARCA DEL 80 % ES LA RESPUESTA, no una decoración:
                donde la curva la cruza está el corte entre la clase A y
                el resto. Va con su etiqueta porque una línea punteada sin
                número no dice qué es. */}
            <ReferenceLine
              yAxisId="acumulado"
              y={80}
              stroke="currentColor"
              strokeDasharray="4 4"
              className="text-text-muted"
              label={{ value: "80 %", position: "right", fontSize: 11 }}
            />
            <Line
              yAxisId="acumulado"
              type="monotone"
              dataKey="acumulado"
              stroke="currentColor"
              className="text-text-secondary"
              strokeWidth={2}
              dot={false}
              // No participa del tooltip de valores: el tooltip ya muestra
              // el monto de la barra, y agregarle el acumulado en la misma
              // caja mezcla colones con porcentaje.
              isAnimationActive={false}
            />
          </>
        )}
      </Contenedor>
    </MarcoChart>
  );
}
