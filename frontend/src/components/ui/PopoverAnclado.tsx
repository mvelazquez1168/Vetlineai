import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { capa } from "./capas";

// ---------------------------------------------------------------------
// UN DESPLEGABLE QUE NO QUEDA ENCERRADO — defecto del punto 9, 17/12
// ---------------------------------------------------------------------
//
// EL DEFECTO, contado con sus números: en la ficha del paciente, el menú
// del perfil quedaba DEBAJO de la cabecera del paciente y de la franja
// «PREVENTIVO Vacuna vencida». Y no era que se saltara la escala: el menú
// estaba en `DESPLEGABLE` (z-60), que es la capa correcta.
//
// LO QUE PASABA ES OTRA COSA, y por eso subir el número no lo arreglaba:
//
//   · el `<header>` del AppShell es `sticky … z-30`, y **un elemento
//     posicionado con z-index crea un contexto de apilamiento**;
//   · el menú vive dentro de ese header, así que su 60 solo compite
//     ADENTRO; hacia afuera, todo el header vale 30;
//   · `.franja-pegada` (`index.css`) también vale 30 y va DESPUÉS en el
//     documento, así que gana ella.
//
// Un z-index de 60 dentro de un contexto de 30 no supera a un hermano de
// 30 que va después. La escala estaba bien; el encierro, no.
//
// ---------------------------------------------------------------------
// LA SOLUCIÓN ES SALIR DEL ÁRBOL, NO SUBIR EL NÚMERO
// ---------------------------------------------------------------------
//
// Se dibuja en un portal al `body` con posición fija calculada del
// rectángulo del disparador. Así ningún ancestro lo puede encerrar ni
// recortar. Es exactamente la misma técnica que `ListaFlotante` usa desde
// el 2026-11-30 para las listas de autocompletado; lo que faltaba era
// aplicarla a los menús.
//
// SE CIERRA al tocar afuera, al desplazar y al cambiar el tamaño: en esos
// tres casos la posición calculada deja de valer, y un menú que se queda
// flotando lejos de su botón es peor que uno que se cierra.
// ---------------------------------------------------------------------

export interface PopoverAncladoProps {
  /** El elemento desde el que se abre. Su rectángulo decide la posición. */
  anclaRef: React.RefObject<HTMLElement>;
  abierto: boolean;
  alCerrar: () => void;
  /** Ancho en píxeles. El contenido de un menú no estira como una tabla. */
  ancho?: number;
  children: React.ReactNode;
  /** Para el lector de pantalla: `menu` por omisión. */
  rol?: "menu" | "dialog" | "listbox";
  etiqueta?: string;
}

/** Lo que se deja entre el disparador y el panel. */
const SEPARACION = 8;
/** Margen mínimo contra el borde de la ventana. */
const MARGEN = 8;

export function PopoverAnclado({
  anclaRef,
  abierto,
  alCerrar,
  ancho = 288,
  children,
  rol = "menu",
  etiqueta,
}: PopoverAncladoProps) {
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // SE MIDE ANTES DE PINTAR (`useLayoutEffect`): con `useEffect` el panel
  // aparece un cuadro en la esquina y salta a su lugar.
  useLayoutEffect(() => {
    if (!abierto) {
      setPos(null);
      return;
    }
    const calcular = () => {
      const ancla = anclaRef.current;
      if (!ancla) return;
      const r = ancla.getBoundingClientRect();
      // ALINEADO A LA DERECHA DEL DISPARADOR, que es donde están estos
      // menús (arriba a la derecha), y recortado contra la ventana para
      // que en una pantalla angosta no se salga.
      const left = Math.min(
        Math.max(MARGEN, r.right - ancho),
        Math.max(MARGEN, window.innerWidth - ancho - MARGEN)
      );
      setPos({ top: r.bottom + SEPARACION, left });
    };
    calcular();
    // El desplazamiento y el cambio de tamaño invalidan la posición.
    const cerrar = () => alCerrar();
    window.addEventListener("resize", cerrar);
    window.addEventListener("scroll", cerrar, true);
    return () => {
      window.removeEventListener("resize", cerrar);
      window.removeEventListener("scroll", cerrar, true);
    };
  }, [abierto, anclaRef, ancho, alCerrar]);

  useEffect(() => {
    if (!abierto) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") alCerrar();
    };
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, [abierto, alCerrar]);

  if (!abierto || !pos) return null;

  return createPortal(
    <>
      {/* EL FONDO QUE CIERRA AL TOCAR AFUERA. Va por debajo del panel y
          por encima del marco, para que un clic sobre el encabezado
          cierre el menú en vez de activar lo que haya ahí. */}
      <div
        className={`fixed inset-0 ${capa("DESPLEGABLE_FONDO")}`}
        onPointerDown={alCerrar}
        aria-hidden="true"
      />
      <div
        ref={panel}
        role={rol}
        aria-label={etiqueta}
        style={{ top: pos.top, left: pos.left, width: ancho }}
        className={`fixed ${capa("DESPLEGABLE")} max-h-[80vh] overflow-auto rounded-xl border border-black/10 bg-surface shadow-xl`}
      >
        {children}
      </div>
    </>,
    document.body
  );
}
