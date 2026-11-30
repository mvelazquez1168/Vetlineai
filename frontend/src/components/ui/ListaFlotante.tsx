import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// ---------------------------------------------------------------------
// LA LISTA DE UN AUTOCOMPLETADO, FUERA DE SU CONTENEDOR.
//
// EL DEFECTO QUE ESTO CIERRA (revisión del 2026-11-30, §3): la búsqueda
// de CABYS de «Emitir comprobante» vive en una celda de una tabla que
// está dentro de un `overflow-x-auto`. Una lista `absolute` dentro de un
// contenedor con `overflow` **se recorta**: no alcanza con subir el
// `z-index`, porque el recorte lo hace el contenedor, no el apilamiento.
// Se veían dos resultados y medio de los diez que había.
//
// LA SOLUCIÓN ES SACARLA DEL ÁRBOL: se dibuja en un portal al `body` con
// posición fija, calculada del rectángulo del campo. Así ningún
// contenedor la puede recortar.
//
// LO QUE ESTE COMPONENTE SÍ RESUELVE, y por eso es compartido:
//
//   · el POSICIONAMIENTO, incluido el caso de un campo cerca del borde
//     inferior —la lista se abre hacia arriba en vez de salirse de la
//     pantalla—;
//   · el TECLADO: flechas para moverse, Enter para elegir, Escape para
//     cerrar, y el elemento resaltado siempre visible;
//   · el CIERRE al hacer clic afuera, al desplazar el contenedor o al
//     cambiar el tamaño de la ventana, porque en esos tres casos la
//     posición calculada deja de valer.
//
// LO QUE NO RESUELVE: la búsqueda. Quien lo usa trae sus resultados ya
// filtrados —cada autocompletado busca distinto— y esto solo los dibuja.
// ---------------------------------------------------------------------

export interface ListaFlotanteProps<T> {
  /** El campo que la ancla. */
  ancla: HTMLElement | null;
  items: T[];
  /** Cómo se dibuja cada fila. */
  render: (item: T, resaltado: boolean) => React.ReactNode;
  claveDe: (item: T) => string;
  onElegir: (item: T) => void;
  onCerrar: () => void;
  /** Mensaje cuando no hay resultados. Sin esto, no se dibuja nada. */
  vacio?: string;
  anchoMinimo?: number;
}

export function ListaFlotante<T>({
  ancla,
  items,
  render,
  claveDe,
  onElegir,
  onCerrar,
  vacio,
  anchoMinimo = 320,
}: ListaFlotanteProps<T>) {
  const [pos, setPos] = useState<{ top: number; left: number; width: number; haciaArriba: boolean }>(
    { top: 0, left: 0, width: anchoMinimo, haciaArriba: false }
  );
  const [resaltado, setResaltado] = useState(0);
  const listaRef = useRef<HTMLUListElement>(null);

  // LA POSICIÓN SE CALCULA ANTES DE PINTAR (`useLayoutEffect`): con
  // `useEffect` la lista aparece un cuadro en (0,0) y salta.
  useLayoutEffect(() => {
    if (!ancla) return;
    const calcular = () => {
      const r = ancla.getBoundingClientRect();
      const alto = Math.min(320, Math.max(120, items.length * 34 + 8));
      const espacioAbajo = window.innerHeight - r.bottom;
      const haciaArriba = espacioAbajo < alto && r.top > espacioAbajo;
      setPos({
        top: haciaArriba ? Math.max(8, r.top - alto - 4) : r.bottom + 4,
        left: Math.min(Math.max(8, r.left), window.innerWidth - Math.max(anchoMinimo, r.width) - 8),
        width: Math.max(anchoMinimo, r.width),
        haciaArriba,
      });
    };
    calcular();
    // Al desplazar o redimensionar, la posición calculada ya no vale: se
    // cierra en vez de quedar flotando en el lugar equivocado.
    const cerrar = () => onCerrar();
    window.addEventListener("scroll", cerrar, true);
    window.addEventListener("resize", cerrar);
    return () => {
      window.removeEventListener("scroll", cerrar, true);
      window.removeEventListener("resize", cerrar);
    };
  }, [ancla, items.length, anchoMinimo, onCerrar]);

  useEffect(() => setResaltado(0), [items]);

  // EL TECLADO. Se escucha en la ventana porque el foco sigue en el
  // campo de texto, no en la lista: quien escribe no tiene que sacar la
  // mano del teclado para elegir.
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (items.length === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setResaltado((i) => (i + 1) % items.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setResaltado((i) => (i - 1 + items.length) % items.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        onElegir(items[resaltado]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        onCerrar();
      }
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [items, resaltado, onElegir, onCerrar]);

  // El resaltado, siempre a la vista.
  useEffect(() => {
    const nodo = listaRef.current?.children[resaltado] as HTMLElement | undefined;
    nodo?.scrollIntoView({ block: "nearest" });
  }, [resaltado]);

  if (!ancla) return null;
  if (items.length === 0 && !vacio) return null;

  return createPortal(
    <>
      {/* El fondo transparente cierra al hacer clic afuera. Va en el
          portal para que cubra todo, y NO oscurece: esto es un
          autocompletado, no un modal. */}
      <div className="fixed inset-0 z-[90]" onMouseDown={onCerrar} />
      <ul
        ref={listaRef}
        role="listbox"
        style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: 320 }}
        className="fixed z-[95] overflow-auto rounded-lg border border-black/10 bg-surface text-xs shadow-2xl"
      >
        {items.length === 0 ? (
          <li className="px-3 py-2 text-text-muted">{vacio}</li>
        ) : (
          items.map((item, i) => (
            <li key={claveDe(item)} role="option" aria-selected={i === resaltado}>
              <button
                type="button"
                className={[
                  "block w-full px-3 py-2 text-left",
                  i === resaltado ? "bg-primary/10" : "hover:bg-black/5",
                ].join(" ")}
                // `onMouseDown` y no `onClick`: el fondo de arriba cierra
                // en `mousedown`, así que con `onClick` la lista ya no
                // existiría cuando el clic llega.
                onMouseDown={(e) => {
                  e.preventDefault();
                  onElegir(item);
                }}
                onMouseEnter={() => setResaltado(i)}
              >
                {render(item, i === resaltado)}
              </button>
            </li>
          ))
        )}
      </ul>
    </>,
    document.body
  );
}
