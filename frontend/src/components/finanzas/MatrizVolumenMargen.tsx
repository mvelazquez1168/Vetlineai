import { Cuadrante } from "../../lib/resultadosApi";
import { colorDeCuadrante } from "../../lib/coloresDeCuadrante";

// ---------------------------------------------------------------------
// LA MATRIZ DE VOLUMEN Y MARGEN, EN 2 × 2 DE VERDAD
// Pedido de Miguel del 15 de diciembre.
// ---------------------------------------------------------------------
//
// Los cuatro cuadrantes YA EXISTÍAN —con su nombre, su explicación, su
// acción y su color—, pero se dibujaban con `REJILLA_DE_TARJETAS`:
// `grid-cols-[repeat(auto-fit,minmax(240px,1fr))]`. Es decir, **cuatro
// tarjetas en fila**, o en dos, o en una, según el ancho de la ventana.
//
// Eso es una lista, no una matriz. Y la diferencia no es estética: en una
// matriz **la posición es el dato**. «Esto se vende mucho y deja poco» se
// lee de que está arriba a la izquierda, sin leer la etiqueta. En cuatro
// tarjetas alineadas hay que leer los cuatro nombres y recordar qué
// significa cada uno — que es justo lo que la técnica evita.
//
// Y con `auto-fit`, el mismo cuadro cambiaba de forma al angostar la
// ventana: en un monitor salía 4×1, en un portátil 2×2 pero con los
// cuadrantes en el orden del arreglo —Estrella arriba a la izquierda—,
// que es el orden EQUIVOCADO y además distinto según el ancho.
//
// ---------------------------------------------------------------------
// DÓNDE VA CADA UNO, Y POR QUÉ AHÍ
// ---------------------------------------------------------------------
//
//                   ← menos margen        más margen →
//     más volumen │ Caballo de batalla │ Estrella  │
//    menos volumen│ Perro              │ Enigma    │
//
// Es la disposición de la ingeniería de menú: el margen crece hacia la
// derecha y el volumen hacia arriba, así que **arriba a la derecha está
// lo mejor** y abajo a la izquierda lo que hay que mirar. Quien ya
// conoce la técnica lo lee sin instrucciones; quien no, lo aprende una
// vez con los rótulos de los ejes.
//
// ---------------------------------------------------------------------
// LO QUE NO SE TOCA
// ---------------------------------------------------------------------
//
// · Los **nombres, explicaciones y acciones** siguen viniendo del
//   backend (`CUADRANTES` en `finanzas/rentabilidad.ts`), que es su
//   único lugar. Acá no se escribe ninguno.
// · El **color** sigue saliendo de `coloresDeCuadrante`, el mismo mapa
//   que usan la tabla, la ficha del ítem y el asesor.
// · La **posición** sí se decide acá, porque es propia del dibujo: el
//   backend clasifica, no dispone.
//
// Y el borde grueso acompaña al tinte a propósito: el color por sí solo
// deja afuera a quien no distingue verde de rojo.
// ---------------------------------------------------------------------

/**
 * En qué celda del 2 × 2 va cada cuadrante.
 *
 * Se declara como una matriz de dos filas y no como un orden lineal para
 * que el dibujo sea el mismo a cualquier ancho: con una lista y
 * `auto-fit`, la disposición dependía del tamaño de la ventana.
 */
const DISPOSICION: Cuadrante[][] = [
  // Fila de arriba: MÁS VOLUMEN.
  ["volumen_sin_margen", "estrella"],
  // Fila de abajo: MENOS VOLUMEN.
  ["a_revisar", "margen_sin_volumen"],
];

export interface CuadranteDeLaMatriz {
  clave: string;
  nombre: string;
  explicacion: string;
  accion: string;
}

export interface MatrizVolumenMargenProps {
  /** Los cuatro, como los manda el backend. */
  cuadrantes: CuadranteDeLaMatriz[];
  /** Cuántos ítems cayeron en cada uno. */
  conteo: Record<string, number>;
  /** El que está seleccionado, si hay alguno. */
  elegido: Cuadrante | null;
  /** Al tocar uno. Tocar el que ya está elegido lo suelta. */
  alElegir: (c: Cuadrante | null) => void;
}

export function MatrizVolumenMargen({
  cuadrantes,
  conteo,
  elegido,
  alElegir,
}: MatrizVolumenMargenProps) {
  const porClave = new Map(cuadrantes.map((c) => [c.clave, c]));

  return (
    <div className="mt-3">
      {/* EL RÓTULO DEL EJE HORIZONTAL, arriba y alineado con las dos
          columnas: es lo que convierte cuatro cajas en una matriz. */}
      <div className="mb-1 grid grid-cols-[auto_1fr_1fr] items-end gap-2">
        <span aria-hidden="true" className="w-6" />
        <span className="text-center text-xs font-medium text-text-muted">← Menos margen</span>
        <span className="text-center text-xs font-medium text-text-muted">Más margen →</span>
      </div>

      <div className="grid grid-cols-[auto_1fr_1fr] gap-2">
        {DISPOSICION.map((fila, i) => (
          // Cada fila del 2 × 2 va con su rótulo de volumen a la
          // izquierda, escrito en vertical para no robarle ancho a las
          // celdas.
          <div key={i} className="contents">
            <span className="flex w-6 items-center justify-center">
              <span
                className="whitespace-nowrap text-xs font-medium text-text-muted"
                style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
              >
                {i === 0 ? "Más volumen ↑" : "↓ Menos volumen"}
              </span>
            </span>
            {fila.map((clave) => {
              const c = porClave.get(clave);
              const color = colorDeCuadrante(clave);
              const seleccionado = elegido === clave;
              // UN CUADRANTE QUE EL BACKEND NO MANDÓ IGUAL SE DIBUJA,
              // vacío: si faltara, el 2 × 2 se desarmaría y las otras
              // tres celdas cambiarían de posición — que es exactamente
              // el defecto que este componente viene a arreglar.
              return (
                <button
                  key={clave}
                  type="button"
                  onClick={() => alElegir(seleccionado ? null : clave)}
                  aria-pressed={seleccionado}
                  disabled={!c}
                  className={[
                    "flex min-h-[7rem] flex-col rounded-lg border border-l-4 p-3 text-left",
                    color ? color.borde : "border-l-black/10",
                    seleccionado
                      ? `border-primary ring-1 ring-primary ${color ? color.tinte : "bg-primary/5"}`
                      : `border-black/5 ${color ? color.tinte : "bg-surface"}`,
                    c ? "" : "opacity-50",
                  ].join(" ")}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold text-text">{c?.nombre ?? "—"}</p>
                    <p className="text-2xl font-semibold text-text">{conteo[clave] ?? 0}</p>
                  </div>
                  {c && (
                    <>
                      <p className="text-xs text-text-muted">{c.explicacion}</p>
                      <p className="mt-1 text-xs text-text-secondary">{c.accion}</p>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
