import { ReactNode } from "react";
import {
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ALTO_CHART_POR_DEFECTO, formatearCompacto, formatearNumero } from "./tipos";

// ---------------------------------------------------------------------
// Las piezas que comparten los charts: colores de eje, grilla,
// tooltip y estado vacío. Están acá para que todos se vean como un
// solo sistema — si cada uno eligiera su gris de grilla, dos charts
// vecinos en el mismo dashboard se verían de dos productos distintos.
//
// Todos los valores salen de los tokens de `tailwind.config.js`. Recharts
// pinta SVG con atributos, no con clases, así que acá hacen falta los
// hex: son los MISMOS que los tokens, y están nombrados para que se vea
// de dónde vienen.
// ---------------------------------------------------------------------

/** = text-muted. Ejes y etiquetas. */
export const COLOR_EJE = "#5A6B82";
/** = black/5, la línea de la grilla y los bordes de las tarjetas. */
export const COLOR_GRILLA = "#0000000d";
/** = surface. Fondo del tooltip. */
export const COLOR_SUPERFICIE = "#FFFFFF";
/** = text-primary. */
export const COLOR_TEXTO = "#121E36";

export const ESTILO_EJE = { fontSize: 12, fill: COLOR_EJE } as const;

/**
 * Cuantos caracteres de la etiqueta entran girada, antes de recortarla.
 *
 * No es un gusto: a 12 px, girada 35 grados, una etiqueta de mas de 18
 * caracteres se mete debajo de la vecina. El nombre completo sigue
 * estando en el tooltip, que es donde se lee de verdad.
 */
const LARGO_MAXIMO_GIRADA = 18;

/**
 * EL EJE NO SALTA NOMBRES.
 *
 * Reporte de Miguel sobre la matriz de volumen y margen: «el eje del
 * grafico de barras se salta un nombre si y otro no». No era un error de
 * datos. Recharts, por omision, usa `interval="preserveEnd"`: cuando las
 * etiquetas no entran lado a lado, **descarta una de cada dos en
 * silencio**. El grafico queda prolijo y miente: hay quince barras y
 * ocho nombres, asi que la mitad de las barras no se sabe de quien es.
 *
 * Con pocas categorias se muestran TODAS (`interval={0}`), giradas 35
 * grados y recortadas; con muchas se deja que recharts decida, porque
 * cuarenta etiquetas giradas tampoco se leen y ahi el eje es una
 * referencia, no la lista.
 *
 * `girar` lo decide `ChartBarras` por la cantidad de barras, no cada
 * pantalla: nadie se acuerda de pasar una bandera en treinta llamadas, y
 * el que se olvida no ve ningun error --ve un eje incompleto--.
 */
export function EjeX({
  dataKey = "etiqueta",
  girar = false,
}: {
  dataKey?: string;
  girar?: boolean;
}) {
  return (
    <XAxis
      dataKey={dataKey}
      tick={ESTILO_EJE}
      stroke={COLOR_GRILLA}
      tickLine={false}
      axisLine={{ stroke: COLOR_GRILLA }}
      {...(girar
        ? {
            interval: 0,
            angle: -35,
            textAnchor: "end" as const,
            height: 78,
            tickFormatter: (v: unknown) => {
              const t = String(v ?? "");
              return t.length > LARGO_MAXIMO_GIRADA
                ? `${t.slice(0, LARGO_MAXIMO_GIRADA - 1)}…`
                : t;
            },
          }
        : {})}
    />
  );
}

/**
 * EL EJE SE FORMATEA CORTO, SIEMPRE, y conserva el signo del
 * formateador que recibio.
 *
 * El mismo `formatearValor` alimentaba el eje Y y el tooltip, y por eso
 * el eje heredaba el formato largo del tooltip: «2 600 000» dentro de
 * 56 px. El tooltip es donde se quiere el numero completo; el eje es
 * una referencia y se lee mejor corto.
 *
 * El prefijo y el sufijo se sacan de una muestra del formateador —«₡»,
 * «%»— para no tener que pasar un parametro nuevo por siete charts y
 * treinta pantallas, y para que el dia que alguien agregue un
 * formateador de otra unidad el eje lo respete sin tocar esto.
 */
function compactoComoElFormateador(formatear: (v: number) => string) {
  const muestra = formatear(1234);
  const prefijo = muestra.match(/^[^\d-]*/)?.[0] ?? "";
  const sufijo = muestra.match(/[^\d]*$/)?.[0] ?? "";
  return (v: number) => `${prefijo}${formatearCompacto(v)}${sufijo}`;
}

export function EjeY({
  formatear = formatearNumero,
  enteros = false,
}: {
  formatear?: (v: number) => string;
  /**
   * El eje no parte en decimales.
   *
   * Con valores que son CUENTAS y llegan hasta dos o tres, recharts
   * reparte 0; 0,5; 1; 1,5; 2, el formateador les saca los decimales
   * y el eje queda «0 1 1 2 2»: dos etiquetas repetidas que parecen
   * un error de dibujo. Lo pone quien tiene los datos —un chart sabe
   * si todos sus valores son enteros— y no se fuerza de oficio, que
   * rompería un eje de porcentajes o de promedios.
   */
  enteros?: boolean;
}) {
  return (
    <YAxis
      tick={ESTILO_EJE}
      stroke={COLOR_GRILLA}
      tickLine={false}
      axisLine={false}
      allowDecimals={!enteros}
      tickFormatter={compactoComoElFormateador(formatear)}
      // 64 y no 56: con el formato corto alcanza de sobra, y el margen
      // extra evita que un «₡1.234 k» vuelva a recortarse.
      width={64}
    />
  );
}

export function Grilla() {
  return <CartesianGrid stroke={COLOR_GRILLA} vertical={false} />;
}

export function TooltipChart({ formatear = formatearNumero }: { formatear?: (v: number) => string }) {
  return (
    <Tooltip
      formatter={(valor) => formatear(Number(valor))}
      contentStyle={{
        backgroundColor: COLOR_SUPERFICIE,
        border: "1px solid rgba(0,0,0,0.05)",
        borderRadius: "0.75rem",
        fontSize: 12,
        color: COLOR_TEXTO,
        boxShadow: "0 1px 2px 0 rgb(0 0 0 / 0.05)",
      }}
      // Sin este cursor, recharts pinta un rectángulo gris opaco sobre la
      // barra señalada y tapa justamente el dato que se está mirando.
      cursor={{ fill: "rgba(0,0,0,0.04)" }}
    />
  );
}

export function LeyendaChart() {
  return <Legend wrapperStyle={{ fontSize: 12, color: COLOR_EJE }} iconType="circle" iconSize={8} />;
}

/**
 * Envoltorio común: resuelve el alto, el ancho responsivo y el estado
 * vacío. Un chart sin datos NO se dibuja — un eje vacío se lee como
 * "cero" cuando en realidad es "no hay nada cargado", que es distinto.
 */
export function MarcoChart({
  alto = ALTO_CHART_POR_DEFECTO,
  vacio,
  mensajeVacio = "No hay datos para este período.",
  className = "",
  children,
}: {
  alto?: number;
  vacio: boolean;
  mensajeVacio?: string;
  className?: string;
  children: ReactNode;
}) {
  if (vacio) {
    return (
      <div
        className={["flex items-center justify-center text-sm text-text-muted", className].join(" ")}
        style={{ height: alto }}
      >
        {mensajeVacio}
      </div>
    );
  }
  return (
    <div className={className} style={{ height: alto }}>
      <ResponsiveContainer width="100%" height="100%">
        {children as any}
      </ResponsiveContainer>
    </div>
  );
}

/** Cursor de mano solo si el chart es clickeable, para no mentir sobre la interacción. */
export function cursorSegunClic(alClic: unknown): string | undefined {
  return alClic ? "pointer" : undefined;
}
