import React from "react";
import { colorDeTipoClinico } from "../../lib/paletaDatos";

// ---------------------------------------------------------------------
// CHIP — el botón-etiqueta que el sistema no tenía.
//
// Pedido del 2026-11-27: en Inventario › Sin clasificar, las acciones
// «Marcar sugeridos: vacuna / antiparasitario / …» se veían como texto
// con un borde gris y no se leían como botones. Cada pantalla que
// necesitaba un filtro rápido o una acción secundaria chica se inventaba
// sus clases, así que ninguno se parecía a otro.
//
// LOS CUATRO ESTADOS, y de dónde sale que cumplan AA:
//
//   reposo        fondo tenue del primario, borde y texto en primario
//   hover         el mismo fondo, un poco más intenso
//   seleccionado  fondo sólido primario, texto encima del primario
//   deshabilitado gris claro
//
// El primario es CONFIGURABLE por clínica, así que no se puede medir una
// vez y darlo por bueno. Por eso no se usa `text-primary` sobre el fondo
// tenue, sino `text-primary-texto`, y sobre el relleno sólido se usa
// `text-sobre-primary`: son dos tokens que el tema CALCULA con el
// contraste en la mano (ver `backend/src/tema.ts`) justamente para estos
// dos casos. Con un primario amarillo claro, `sobre-primary` es casi
// negro en vez de blanco. Eso es lo que hace que valga para los tres
// temas y para cualquier color de clínica, y no una medición mía.
//
// CHIPS POR TIPO CLÍNICO: cuando el chip representa un tipo clínico
// lleva el color fijo de ese tipo, el MISMO que la etiqueta «QUIZÁ …» de
// la fila (`COLOR_TIPO_CLINICO` en `lib/paletaDatos`). Si cada uno
// eligiera el suyo, la correspondencia habría que deducirla leyendo.
// ---------------------------------------------------------------------

export interface ChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Marcado: pasa a relleno sólido. */
  seleccionado?: boolean;
  /**
   * Un tipo clínico (`vacuna`, `medicamento`…) para que el chip tome su
   * color fijo en vez del primario de la clínica.
   */
  tipoClinico?: string | null;
  children: React.ReactNode;
}

export function Chip({
  seleccionado = false,
  tipoClinico,
  disabled,
  className = "",
  children,
  ...rest
}: ChipProps) {
  const base =
    "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs " +
    "font-semibold transition-colors disabled:cursor-not-allowed";

  // Con color de tipo clínico el color no es un token de Tailwind —sale
  // del mapa de la paleta—, así que va por estilo en línea. Es la misma
  // decisión que toman los charts con `fill`.
  if (tipoClinico) {
    const color = colorDeTipoClinico(tipoClinico);
    return (
      <button
        type="button"
        disabled={disabled}
        className={[base, disabled ? "opacity-50" : "", className].join(" ")}
        style={
          disabled
            ? { borderColor: "rgb(0 0 0 / 0.1)", background: "rgb(0 0 0 / 0.05)", color: "#5A6B82" }
            : seleccionado
              ? { borderColor: color, background: color, color: "#FFFFFF" }
              : { borderColor: color, background: `${color}1A`, color }
        }
        {...rest}
      >
        {children}
      </button>
    );
  }

  const estado = disabled
    ? "border-black/10 bg-black/5 text-text-muted"
    : seleccionado
      ? "border-primary bg-primary text-sobre-primary hover:opacity-90"
      : "border-primary-borde bg-primary/10 text-primary-texto hover:bg-primary/20";

  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={seleccionado}
      className={[base, estado, className].join(" ")}
      {...rest}
    >
      {children}
    </button>
  );
}
