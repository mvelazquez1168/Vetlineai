import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { capa } from "./capas";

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

// ---------------------------------------------------------------------
// LAS MEDIDAS, ESCRITAS UNA VEZ
// ---------------------------------------------------------------------
//
// El alto estaba en dos lugares: `Math.min(320, ...)` para decidir si la
// lista se abre hacia arriba, y `maxHeight: 320` al dibujarla. Dos
// numeros que tenian que ser el mismo y nadie obligaba a que lo fueran.
//
// Las filas son de DOS lineas —nombre y, debajo, el dato que ayuda a
// elegir—, asi que una fila mide ~44 px y no ~34. Con el numero viejo la
// lista decia «me caben 320 px» y pedia 352: cerca del borde inferior se
// abria hacia abajo y se cortaba.
//
// Ocho filas es lo que pidio Miguel y es lo que se puede recorrer con la
// vista sin desplazarse.

/** Cuantas opciones se ven sin desplazar. */
const FILAS_VISIBLES = 8;
/** Lo que mide una fila de dos lineas, medido en pantalla. */
const ALTO_DE_FILA = 44;
/** El alto maximo de la lista. */
const ALTO_MAXIMO = FILAS_VISIBLES * ALTO_DE_FILA;

/**
 * El ancho minimo de la lista, en pixeles.
 *
 * MAS ANCHA QUE EL CAMPO A PROPOSITO. El selector de productos vive en
 * una fila de formulario de unos 220 px, y «AMOXICILINA 250 mg x 100
 * TABLETAS» no entra: se cortaba con puntos suspensivos justo donde
 * estaba la diferencia entre dos productos. La lista flota, asi que
 * puede ser mas ancha que su campo sin deformar nada.
 *
 * Se recorta al ancho de la ventana menos un margen, para que en un
 * celular no se salga por el costado.
 */
const ANCHO_MINIMO = 420;
/** El aire que queda entre la lista y el borde de la ventana. */
const MARGEN = 8;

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
  /**
   * Una linea arriba de las opciones, que no se elige: «Los mas
   * usados». Va DENTRO de la lista porque es un titulo de la lista; si
   * viviera en el formulario, con la lista cerrada quedaria un titulo
   * suelto hablando de algo que no esta.
   */
  encabezado?: React.ReactNode;
  /**
   * Lo que se ofrece cuando no hay resultados: «+ Crear». Va debajo del
   * mensaje de vacio, que es el momento en que hace falta.
   */
  vacioPie?: React.ReactNode;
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
  encabezado,
  vacioPie,
  anchoMinimo = ANCHO_MINIMO,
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
      const alto = Math.min(ALTO_MAXIMO, Math.max(120, items.length * ALTO_DE_FILA + 8));
      // EL ANCHO: al menos el minimo, al menos el del campo, y nunca
      // mas que la ventana. El recorte a la ventana es lo que hace que
      // esto sirva en un celular, donde la pantalla mide menos que el
      // minimo y antes la lista se salia por la derecha.
      const ancho = Math.min(
        Math.max(anchoMinimo, r.width),
        window.innerWidth - MARGEN * 2
      );
      const espacioAbajo = window.innerHeight - r.bottom;
      const haciaArriba = espacioAbajo < alto && r.top > espacioAbajo;
      setPos({
        top: haciaArriba ? Math.max(MARGEN, r.top - alto - 4) : r.bottom + 4,
        // Alineada con el campo, salvo que asi se saldria: entonces se
        // pega al borde derecho.
        left: Math.max(MARGEN, Math.min(r.left, window.innerWidth - ancho - MARGEN)),
        width: ancho,
        haciaArriba,
      });
    };
    calcular();
    // Al desplazar la PÁGINA o redimensionar, la posición calculada ya
    // no vale: se cierra en vez de quedar flotando en el lugar
    // equivocado.
    //
    // ---------------------------------------------------------------
    // DEFECTO REAL QUE ESTE `if` CIERRA (9 de diciembre)
    // ---------------------------------------------------------------
    //
    // Lo reportó Miguel en Caja → Presupuestos: escribir «cir» en el
    // servicio y hacer clic en una opción cerraba la lista **sin
    // elegirla**.
    //
    // No era el foco. Reproducido en el navegador, en Kárdex con 40
    // resultados: el oyente de `scroll` va en captura, así que atrapaba
    // también el desplazamiento **de la lista misma**. Pasar el mouse
    // por una opción que no está del todo a la vista mueve el resaltado,
    // el resaltado la trae con `scrollIntoView`, eso es un `scroll`, la
    // lista se cerraba, y el clic caía en la nada. Con pocas opciones no
    // pasa nunca —no hay nada que desplazar—, que es por qué sobrevivió
    // a la prueba de un catálogo corto.
    const cerrar = (e: Event) => {
      const dentro =
        e.target instanceof Node && listaRef.current && listaRef.current.contains(e.target);
      if (dentro) return;
      onCerrar();
    };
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
      // ESCAPE CIERRA LA LISTA, Y NADA MAS.
      //
      // Va antes del corte por lista vacia y detiene la propagacion: sin
      // eso, Escape con el selector abierto dentro de un modal llegaba
      // tambien al modal y cerraba las dos cosas de una vez. Quien
      // escribio mal y aprieta Escape quiere corregir lo escrito, no
      // perder el panel. Por eso el oyente es de CAPTURA: asi llega
      // antes que el del modal, que escucha en `document`.
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCerrar();
        return;
      }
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
      }
    };
    window.addEventListener("keydown", alTeclear, true);
    return () => window.removeEventListener("keydown", alTeclear, true);
  }, [items, resaltado, onElegir, onCerrar]);

  // El resaltado, siempre a la vista.
  useEffect(() => {
    // `+1` CUANDO HAY ENCABEZADO: el titulo es un `<li>` mas en la
    // lista, asi que el indice de la opcion resaltada no coincide con el
    // del nodo. Sin esto, mantener a la vista la opcion 0 desplazaba a
    // la 1.
    const nodo = listaRef.current?.children[resaltado + (encabezado ? 1 : 0)] as
      | HTMLElement
      | undefined;
    nodo?.scrollIntoView({ block: "nearest" });
  }, [resaltado, encabezado]);

  if (!ancla) return null;
  if (items.length === 0 && !vacio && !vacioPie) return null;

  return createPortal(
    <>
      {/* El fondo transparente cierra al hacer clic afuera. Va en el
          portal para que cubra todo, y NO oscurece: esto es un
          autocompletado, no un modal. */}
      <div className={`fixed inset-0 ${capa("DESPLEGABLE_FONDO")}`} onPointerDown={onCerrar} />
      <ul
        ref={listaRef}
        role="listbox"
        style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: ALTO_MAXIMO }}
        className={`fixed ${capa("DESPLEGABLE")} overflow-auto rounded-lg border border-black/10 bg-surface text-xs shadow-2xl`}
      >
        {encabezado && items.length > 0 && (
          <li className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            {encabezado}
          </li>
        )}
        {items.length === 0 ? (
          <li className="px-3 py-2 text-text-muted">
            <span className="block">{vacio}</span>
            {vacioPie && <span className="mt-1 block">{vacioPie}</span>}
          </li>
        ) : (
          items.map((item, i) => (
            <li key={claveDe(item)} role="option" aria-selected={i === resaltado}>
              <button
                type="button"
                className={[
                  "block w-full px-3 py-2 text-left",
                  i === resaltado ? "bg-primary/10" : "hover:bg-black/5",
                ].join(" ")}
                // `onPointerDown` Y NO `onClick`.
                //
                // Dos razones, las dos medidas:
                //
                //   · el fondo de arriba cierra al apretar, así que con
                //     `onClick` la lista ya no existiría cuando el clic
                //     llega;
                //   · `pointerdown` y no `mousedown` para que el **toque**
                //     en un teléfono elija igual que el ratón, sin
                //     depender de que el navegador emule un `mousedown`.
                //
                // El `preventDefault` evita que apretar saque el foco del
                // campo de texto: quien está escribiendo sigue
                // escribiendo.
                onPointerDown={(e) => {
                  e.preventDefault();
                  onElegir(item);
                }}
                // EL RESALTADO NO SE MUEVE CON EL MOUSE.
                //
                // Lo movía, y eso disparaba el `scrollIntoView` del
                // resaltado: la lista se desplazaba sola debajo del
                // cursor y la opción que alguien iba a tocar se corría de
                // lugar. El resaltado es del TECLADO; con el mouse manda
                // el `hover`, que ya se ve.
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
