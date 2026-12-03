import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icono, NombreIcono } from "./Icono";

// ---------------------------------------------------------------------
// Toast — el aviso efímero que el proyecto no tenía.
//
// Hasta ahora había tres mecanismos y ninguno servía para "listo,
// guardado": barras persistentes arriba del área de trabajo (para
// estados que duran, como la ventana de purga), las campanas (para
// notificaciones que se acumulan), y mensajes inline dentro de la
// pantalla. Para el resultado de una acción, lo inline obliga a que cada
// pantalla invente dónde ponerlo, y en un modal que se cierra al guardar
// no hay dónde: el mensaje se va con el modal.
//
// UN SOLO PROVEEDOR Y UN SOLO HOOK. `useToast()` es la única forma de
// mostrar uno; no se exporta el componente de la lista ni el estado.
//
// ---------------------------------------------------------------------
// REESCRITO EL 2026-11-27 por tres defectos que Miguel vio en pantalla:
//
//   1. EL FONDO ERA SEMITRANSPARENTE (`bg-success/15`, `bg-warning/20`).
//      Sobre el oscurecido de un modal se veía rosado y sin contraste;
//      sobre una tabla se leía el texto de la fila A TRAVÉS del aviso.
//      Ahora el fondo es la superficie opaca, con una barra de color a
//      la izquierda y el ícono en color: el color sigue estando y el
//      texto se lee siempre.
//
//      Por qué no un fondo sólido de color con texto blanco: `warning`
//      rgb(180 120 20) da 3,72:1 contra el blanco y no llega a AA. Con
//      la superficie opaca y `text-primary` el contraste es ~16:1 en
//      los tres temas, sin excepciones por variante.
//
//   2. QUEDABA POR DEBAJO DEL MODAL. Ahora va en un PORTAL a `body` y en
//      una capa propia por encima de todo (z-[200]): más alta que los
//      modales (z-50), que la confirmación anidada (z-[100]) y que el
//      diálogo de cambios sin guardar (z-[120]).
//
//   3. DOS AVISOS IGUALES SE APILABAN. Un cierre de atención con el
//      backend caído mostró dos veces el mismo mensaje. Ahora el mismo
//      texto no se repite: se renueva el que ya está.
//
// Y UNA REGLA NUEVA: los errores NO se cierran solos. Un "guardado" que
// se va en cuatro segundos está bien; un error que se va antes de que
// la persona termine de leerlo es un error que no se reportó.
//
// ---------------------------------------------------------------------
// REVISADO EL 2026-12-03 (ajustes de caja, §4), con tres defectos más
// ---------------------------------------------------------------------
//
//   4. EL AVISO REPETIDO NO SE REINICIABA. La regla 3 decía «se renueva
//      el que ya está», y el código devolvía el mismo id y programaba un
//      `setTimeout` NUEVO… sin cancelar el viejo. El primero seguía
//      corriendo, así que el aviso se cerraba en su horario original: el
//      segundo intento fallido se veía menos tiempo que el primero,
//      justo al revés de lo que hacía falta. Los temporizadores ahora
//      viven en un `Map` y se cancelan antes de reprogramarse.
//
//   5. NO SE PAUSABA CON EL CURSOR ENCIMA. Un aviso de ocho segundos que
//      desaparece mientras alguien lo está leyendo —o mientras mueve el
//      mouse hacia su botón— es peor que uno de cuatro. Con el cursor
//      encima (o con el foco dentro, para quien navega con el teclado)
//      el reloj se detiene y vuelve a arrancar entero al salir.
//
//   6. NO HABÍA FORMA DE OFRECER UNA ACCIÓN. «Ya existe una cuenta
//      abierta de este cliente» sin un botón para ir a esa cuenta
//      obliga a buscarla a mano. Un aviso con acción dura 20 segundos
//      —hay algo que decidir— y se cierra al usarla.
// ---------------------------------------------------------------------

export type VarianteToast = "exito" | "aviso" | "error" | "info";

/** Lo que puede ofrecer un aviso además de su texto. */
export interface AccionDeAviso {
  etiqueta: string;
  alUsar: () => void;
}

interface Toast {
  id: number;
  variante: VarianteToast;
  mensaje: string;
  accion?: AccionDeAviso;
}

const ESTILO: Record<VarianteToast, { barra: string; icono: NombreIcono; color: string }> = {
  exito: { barra: "border-l-success", icono: "check", color: "text-success" },
  aviso: { barra: "border-l-warning", icono: "aviso", color: "text-warning" },
  error: { barra: "border-l-error", icono: "aviso", color: "text-error" },
  info: { barra: "border-l-info", icono: "info", color: "text-info" },
};

/**
 * Cuánto dura cada uno. `null` = hasta que lo cierren.
 *
 * Los errores duran MÁS que el resto porque son los que más cuesta leer
 * a tiempo. Pero ya no duran para siempre, y el motivo lo dio una
 * prueba en producción: un 403 de fondo —una pantalla pidiendo algo de
 * un módulo apagado— dejaba un cartel rojo anclado encima del trabajo,
 * sin nada que decidir y sin forma obvia de sacarlo.
 *
 * El argumento original («los errores piden una decisión») vale para
 * los que SON una decisión, y esos se contestan en mucho menos de
 * quince segundos. Para los demás, quedarse pegado no es insistencia:
 * es ruido que enseña a ignorar los carteles rojos. El botón de cerrar
 * sigue estando.
 */
const DURACION_MS: Record<VarianteToast, number | null> = {
  // OCHO SEGUNDOS LOS INFORMATIVOS (ajustes de caja, §4). Eran cuatro y
  // medio: alcanza para «Guardado» y no para «Se registró la vacuna de
  // Toby y se agregó a la cuenta», que es lo que de verdad se muestra.
  exito: 8000,
  info: 8000,
  aviso: 8000,
  // El error sigue durando casi el doble: es el que más cuesta leer a
  // tiempo y el único que puede obligar a rehacer algo.
  error: 15000,
};

/**
 * Un aviso CON ACCIÓN dura más: hay algo que decidir y el botón hay que
 * poder alcanzarlo. Se cierra solo al usarlo, así que los 20 segundos
 * son el techo, no la espera habitual.
 */
const DURACION_CON_ACCION_MS = 20000;

interface ToastContextValue {
  mostrar: (variante: VarianteToast, mensaje: string, accion?: AccionDeAviso) => void;
  exito: (mensaje: string, accion?: AccionDeAviso) => void;
  aviso: (mensaje: string, accion?: AccionDeAviso) => void;
  error: (mensaje: string, accion?: AccionDeAviso) => void;
  info: (mensaje: string, accion?: AccionDeAviso) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const siguienteId = useRef(1);
  /**
   * El temporizador de cada aviso, para poder cancelarlo.
   *
   * SIN ESTE MAPA no se puede ni reiniciar un aviso repetido ni pausarlo
   * con el cursor encima: `setTimeout` devuelve un identificador que, si
   * no se guarda, no se puede cancelar. Es un `ref` y no un estado
   * porque cambiarlo no tiene que redibujar nada.
   */
  const relojes = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const cerrar = useCallback((id: number) => {
    const reloj = relojes.current.get(id);
    if (reloj) {
      clearTimeout(reloj);
      relojes.current.delete(id);
    }
    setToasts((previos) => previos.filter((t) => t.id !== id));
  }, []);

  /** Arranca —o vuelve a arrancar— la cuenta regresiva de un aviso. */
  const programar = useCallback(
    (id: number, duracion: number | null) => {
      const anterior = relojes.current.get(id);
      if (anterior) clearTimeout(anterior);
      relojes.current.delete(id);
      if (duracion === null) return;
      // `setTimeout` y no una animación con callback: si la pestaña
      // pasa a segundo plano, una animación se pausa y el aviso queda
      // pegado.
      relojes.current.set(
        id,
        setTimeout(() => cerrar(id), duracion)
      );
    },
    [cerrar]
  );

  const duracionDe = (variante: VarianteToast, accion?: AccionDeAviso) =>
    accion ? DURACION_CON_ACCION_MS : DURACION_MS[variante];

  const mostrar = useCallback(
    (variante: VarianteToast, mensaje: string, accion?: AccionDeAviso) => {
      let id = 0;
      setToasts((previos) => {
        // EL MISMO TEXTO NO SE REPITE. Dos peticiones que fallan por lo
        // mismo son un problema, no dos. Lo que sí pasa es que el aviso
        // VUELVE A EMPEZAR: el reloj se reprograma más abajo.
        const ya = previos.find((t) => t.mensaje === mensaje && t.variante === variante);
        if (ya) {
          id = ya.id;
          // La acción puede haber cambiado entre un intento y el otro
          // —otra cuenta, otro paciente—: gana la última.
          return previos.map((t) => (t.id === ya.id ? { ...t, accion } : t));
        }
        id = siguienteId.current++;
        return [...previos, { id, variante, mensaje, accion }];
      });

      programar(id, duracionDe(variante, accion));
    },
    [programar]
  );

  const valor = useMemo<ToastContextValue>(
    () => ({
      mostrar,
      exito: (mensaje: string, accion?: AccionDeAviso) => mostrar("exito", mensaje, accion),
      aviso: (mensaje: string, accion?: AccionDeAviso) => mostrar("aviso", mensaje, accion),
      error: (mensaje: string, accion?: AccionDeAviso) => mostrar("error", mensaje, accion),
      info: (mensaje: string, accion?: AccionDeAviso) => mostrar("info", mensaje, accion),
    }),
    [mostrar]
  );

  const lista = (
    // EN PORTAL Y EN LA CAPA MÁS ALTA. Dentro del árbol, un ancestro con
    // `transform` o `backdrop-filter` —cualquier modal con desenfoque—
    // crea un bloque contenedor nuevo y el `fixed` deja de ser de la
    // ventana: el aviso termina atrapado detrás del oscurecido.
    //
    // ACCESIBILIDAD: `role="status"` con `aria-live="polite"` anuncia
    // sin interrumpir; los errores usan `assertive`, porque ahí sí hay
    // que interrumpir.
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-[200] flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={[
            // `bg-surface` OPACO, nunca una transparencia: el aviso tapa
            // lo que hay debajo en vez de mezclarse con ello.
            "pointer-events-auto flex items-start gap-3 rounded-xl border border-black/10 border-l-4",
            "bg-surface px-4 py-3 text-sm text-text-primary shadow-2xl",
            ESTILO[t.variante].barra,
          ].join(" ")}
          aria-live={t.variante === "error" ? "assertive" : undefined}
          // CON EL CURSOR ENCIMA, EL RELOJ SE DETIENE. `focus`/`blur`
          // van con `capture` porque el foco cae en el botón de cerrar o
          // en el de la acción, no en este `div`: sin capturarlo, quien
          // llega con el teclado ve desaparecer el aviso que acaba de
          // alcanzar.
          onMouseEnter={() => programar(t.id, null)}
          onMouseLeave={() => programar(t.id, duracionDe(t.variante, t.accion))}
          onFocusCapture={() => programar(t.id, null)}
          onBlurCapture={() => programar(t.id, duracionDe(t.variante, t.accion))}
        >
          <span className={["mt-0.5 flex-shrink-0", ESTILO[t.variante].color].join(" ")}>
            <Icono nombre={ESTILO[t.variante].icono} tamano={16} />
          </span>
          <div className="flex-1">
            <p>{t.mensaje}</p>
            {t.accion && (
              <button
                type="button"
                onClick={() => {
                  // SE CIERRA AL USARLA: el aviso ya cumplió, y dejarlo
                  // abierto sobre la pantalla a la que acaba de llevar
                  // es tapar lo que uno fue a ver.
                  cerrar(t.id);
                  t.accion!.alUsar();
                }}
                className="mt-1 font-semibold text-primary underline underline-offset-2"
              >
                {t.accion.etiqueta}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => cerrar(t.id)}
            className="flex-shrink-0 text-text-muted hover:text-text-primary"
            aria-label="Cerrar aviso"
          >
            <Icono nombre="cerrar" tamano={16} />
          </button>
        </div>
      ))}
    </div>
  );

  return (
    <ToastContext.Provider value={valor}>
      {children}
      {typeof document !== "undefined" ? createPortal(lista, document.body) : lista}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast debe usarse dentro de <ToastProvider>.");
  }
  return ctx;
}
