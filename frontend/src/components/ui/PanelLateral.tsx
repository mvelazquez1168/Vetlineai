import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Icono } from "./Icono";

// ---------------------------------------------------------------------
// EL PANEL LATERAL, EN SU PROPIA CAPA — revisión del chat del
// 2026-11-30, defecto 2.
//
// ---------------------------------------------------------------------
// QUÉ PASABA
// ---------------------------------------------------------------------
//
// El panel del chat abierto desde la ficha del paciente quedaba TAPADO
// por la cabecera fija del paciente. Y no era un `z-index` mal elegido:
// era un problema de **contexto de apilado**.
//
// El ícono del chat vive dentro de la cabecera del marco
// (`AppShell`, `sticky top-0 z-30`). Un elemento posicionado con
// `z-index` crea su propio contexto, así que el `z-50` del panel no se
// comparaba con el resto de la página: se comparaba con sus hermanos
// DENTRO de esa cabecera, y el panel entero valía 30 para el mundo. Una
// cabecera de contenido con `z-40` le gana, y eso es exactamente lo que
// se veía.
//
// Subirle el número al panel no arregla nada —seguiría encerrado en el
// mismo contexto—. La solución es sacarlo del árbol: un PORTAL a
// `document.body`, donde su `z-index` sí se compara con todo lo demás.
//
// ---------------------------------------------------------------------
// LA ESCALA DE CAPAS, ESCRITA EN UN SOLO LUGAR
// ---------------------------------------------------------------------
//
//    30  la cabecera del marco
//    40  la barra lateral, las cabeceras fijas de contenido
//    75  el fondo de un panel lateral      ← este archivo
//    80  el panel lateral
//    90  el fondo de una lista flotante
//    95  la lista flotante (autocompletar)
//   100  un modal
//   120  el diálogo de cambios sin guardar
//   200  los avisos (toast)
//
// EL PANEL VA DEBAJO DEL MODAL a propósito: desde un panel se abren
// modales —resolver una cita, confirmar un envío— y tienen que verse
// arriba. Y por encima de todo lo que es «la pantalla de atrás», que es
// lo que el panel viene a cubrir.
//
// ---------------------------------------------------------------------
// LO QUE TRAE, Y POR QUÉ ES UN COMPONENTE Y NO UNA CORRECCIÓN PUNTUAL
// ---------------------------------------------------------------------
//
// Había CINCO paneles laterales con el mismo molde copiado —el chat, el
// asesor, la ayuda, la receta y el detalle de la cita—, con tres
// `z-index` distintos, dos sin fondo y ninguno que cerrara con Escape.
// Arreglar solo el del chat habría dejado los otros cuatro esperando su
// turno de que alguien los reportara.
//
//   · portal a `document.body`;
//   · fondo semitransparente que cierra al tocarlo;
//   · Escape cierra;
//   · X en la cabecera;
//   · en pantallas angostas ocupa TODA la pantalla, porque medio panel
//     en un teléfono no sirve para escribir.
// ---------------------------------------------------------------------

// Los dos últimos son del rediseño del panel del asesor (16b, §7.5): «por
// defecto ocupa alrededor de un tercio de la pantalla (mínimo cómodo para
// tablas)» y un botón lo lleva a «casi toda la pantalla».
//
// `medio` —32 rem— era el del asesor y en un monitor de 1920 px son 512 px,
// el 27 %: ahí adentro se dibujaban tablas de cinco columnas con los
// nombres crudos de los campos.
//
// `tercio` lleva un mínimo en `lg` para que en pantallas intermedias no
// quede más angosto que el `medio` que reemplaza.
const ANCHOS = {
  angosto: "sm:max-w-md",
  medio: "sm:max-w-lg",
  ancho: "sm:max-w-2xl",
  tercio: "sm:max-w-xl lg:max-w-[38vw] lg:min-w-[34rem]",
  "casi-completo": "sm:max-w-none lg:max-w-[95vw]",
} as const;

export function PanelLateral({
  abierto,
  titulo,
  subtitulo,
  onCerrar,
  ancho = "angosto",
  empujaElContenido = false,
  etiqueta,
  acciones,
  children,
  refRaiz,
}: {
  abierto: boolean;
  /**
   * El titulo de la cabecera.
   *
   * SIN TITULO NO HAY CABECERA: los paneles que ya tenian la suya —la
   * receta, el detalle de la cita— la conservan, con sus insignias y su
   * linea explicativa, y de este componente toman lo que les faltaba:
   * la capa, el fondo y Escape. Ponerles una segunda cabecera para
   * uniformar habria sido rehacer tres pantallas que funcionan.
   */
  titulo?: string;
  subtitulo?: string;
  onCerrar: () => void;
  ancho?: keyof typeof ANCHOS;
  /**
   * El contenido de atras se corre para que el panel no lo tape.
   *
   * Solo tiene sentido en pantallas anchas y con un panel angosto: el
   * asesor a un tercio (urgente del 2026-12-01, punto 6). Un panel
   * expandido cubre a proposito, y en un telefono el panel ES la
   * pantalla.
   */
  empujaElContenido?: boolean;
  /** Para los lectores de pantalla, cuando el título no alcanza. */
  etiqueta?: string;
  /** Botones extra a la izquierda de la X. */
  acciones?: React.ReactNode;
  children: React.ReactNode;
  /** Para el gancho de cambios sin guardar, que necesita la raíz. */
  refRaiz?: React.RefObject<HTMLDivElement>;
}) {
  // ESCAPE CIERRA. Se registra en `document` y no en el panel porque el
  // foco puede estar en el cuadro de texto, en un botón o en ninguna
  // parte, y en los tres casos Escape significa lo mismo.
  useEffect(() => {
    if (!abierto) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
    };
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, [abierto, onCerrar]);

  // EL ANCHO SE PUBLICA EN UNA VARIABLE DEL ROOT, y el marco la usa
  // como relleno derecho. Es una variable y no un estado compartido por
  // el mismo motivo que el resto de este archivo: el panel no conoce al
  // marco, y el marco no sabe cual de los cinco paneles esta abierto.
  useEffect(() => {
    const raiz = document.documentElement;
    const corresponde =
      abierto && empujaElContenido && window.matchMedia("(min-width: 1024px)").matches;
    if (!corresponde) {
      raiz.style.removeProperty("--panel-lateral");
      return;
    }
    raiz.style.setProperty("--panel-lateral", "calc(38vw + 1.5rem)");
    return () => {
      raiz.style.removeProperty("--panel-lateral");
    };
  }, [abierto, empujaElContenido]);

  if (!abierto) return null;
  if (typeof document === "undefined") return null;

  return createPortal(
    <>
      {/* EL FONDO ES SEMITRANSPARENTE y no opaco: el panel acompaña la
          pantalla de atrás —se sigue viendo en qué paciente está— pero
          queda claro que el resto no se puede tocar. */}
      <button
        type="button"
        aria-label={`Cerrar ${etiqueta ?? titulo?.toLowerCase() ?? "el panel"}`}
        className="fixed inset-0 z-[75] cursor-default bg-primary/20"
        onClick={onCerrar}
      />
      <aside
        ref={refRaiz}
        role="dialog"
        aria-modal="true"
        aria-label={etiqueta ?? titulo ?? "Panel"}
        className={[
          // `inset-0` en angosto = pantalla completa; desde `sm`, panel
          // pegado a la derecha.
          "fixed inset-0 z-[80] flex flex-col bg-surface shadow-2xl",
          "sm:left-auto sm:border-l sm:border-black/10",
          ANCHOS[ancho],
        ].join(" ")}
      >
        {titulo !== undefined && (
        <header className="flex flex-shrink-0 items-center justify-between gap-2 border-b border-black/5 px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-primary">{titulo}</h2>
            {subtitulo && <p className="truncate text-xs text-text-muted">{subtitulo}</p>}
          </div>
          <div className="flex flex-shrink-0 items-center gap-2">
            {acciones}
            <button
              type="button"
              onClick={onCerrar}
              aria-label={`Cerrar ${etiqueta ?? titulo?.toLowerCase() ?? "el panel"}`}
              className="rounded-lg px-2 py-1 text-text-muted hover:bg-black/5 hover:text-error"
            >
              <Icono nombre="cerrar" tamano={16} />
            </button>
          </div>
        </header>
        )}
        <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      </aside>
    </>,
    document.body
  );
}
