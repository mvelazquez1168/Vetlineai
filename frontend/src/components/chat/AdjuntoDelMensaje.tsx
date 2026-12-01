import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button, useToast } from "../ui";
import { Icono } from "../ui/Icono";
import { chatApi } from "../../lib/chatApi";

// ---------------------------------------------------------------------
// LOS ADJUNTOS DEL CHAT, ABRIBLES — prompt 18, pedido del 2026-11-30.
//
// ---------------------------------------------------------------------
// QUÉ HABÍA
// ---------------------------------------------------------------------
//
// Se podían adjuntar archivos y no había forma de verlos: el mensaje
// mostraba un enlace subrayado con el nombre, y al tocarlo se bajaba el
// blob y se abría con `window.open(URL.createObjectURL(...))` en otra
// pestaña. Eso falla de tres maneras distintas:
//
//   · el bloqueador de ventanas emergentes lo frena, y como el clic sí
//     descargó, no pasa nada visible: parece que el botón está roto;
//   · una foto —que es lo que más se manda en una clínica: la radiografía,
//     la herida, la etiqueta del alimento— obliga a salir del chat para
//     verla, y a volver;
//   · no se sabe qué es hasta abrirlo. Un PDF de 40 MB y uno de 200 kB
//     se ven igual.
//
// ---------------------------------------------------------------------
// CÓMO FUNCIONA AHORA
// ---------------------------------------------------------------------
//
//   · IMAGEN: miniatura dentro del mensaje. Un clic la abre en grande,
//     con zoom y descarga.
//   · PDF: tarjeta con su nombre y su tamaño. Un clic lo abre en una
//     vista previa DENTRO del sistema, con su botón de descargar.
//   · OTROS: nombre, tamaño y botón de descarga. Sin vista previa,
//     porque no hay forma honesta de previsualizar un .docx.
//
// TODO PASA POR EL BACKEND, con la misma regla de siempre: la ruta
// `/archivos/:id` pide el token y comprueba el tenant y la conversación.
// NUNCA UN ENLACE PÚBLICO: el `blob:` que se arma acá vive en esta
// pestaña y muere con ella, y no es una dirección que alguien pueda
// mandar por WhatsApp.
//
// LA MINIATURA SE PIDE UNA VEZ por adjunto visible. No hay caché global:
// el hilo muestra cien mensajes como mucho y el navegador ya guarda la
// respuesta. Lo que sí se hace es LIBERAR el object URL al desmontar,
// porque sin eso un hilo con treinta fotos deja treinta blobs vivos en
// memoria hasta recargar la página.
// ---------------------------------------------------------------------

export interface AdjuntoChat {
  id: string;
  nombre: string;
  tipo: string | null;
  tamano: number | null;
}

/** «2,4 MB». Null cuando el archivo es anterior a la migración 210. */
export function tamanoLegible(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes)) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

// EL `tipo` DEL BACKEND NO ES UN MIME: `inferirTipo` guarda la familia
// —«imagen», «pdf», «documento», «hoja_calculo», «otro»—. La primera
// versión de esto comparaba contra «image/» y «application/pdf», así que
// ninguna imagen se habría visto como imagen. Se mira la familia Y la
// extensión, porque las filas viejas pueden tener cualquiera de las dos
// formas.
export function esImagen(tipo: string | null, nombre = ""): boolean {
  const t = tipo ?? "";
  return t === "imagen" || t.startsWith("image/") || /\.(jpe?g|png|gif|webp)$/i.test(nombre);
}

export function esPdf(tipo: string | null, nombre: string): boolean {
  const t = tipo ?? "";
  return t === "pdf" || t === "application/pdf" || /\.pdf$/i.test(nombre);
}

/** Baja el adjunto y devuelve su URL local, liberándola al desmontar. */
function useArchivoLocal(archivoId: string, pedir: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!pedir) return;
    let vivo = true;
    let creada: string | null = null;
    chatApi
      .adjunto(archivoId)
      .then((blob) => {
        if (!vivo) return;
        creada = URL.createObjectURL(blob);
        setUrl(creada);
      })
      .catch(() => setUrl(null));
    return () => {
      vivo = false;
      if (creada) URL.revokeObjectURL(creada);
    };
  }, [archivoId, pedir]);
  return url;
}

function descargar(url: string, nombre: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.click();
}

export function AdjuntoDelMensaje({ adjunto, mio }: { adjunto: AdjuntoChat; mio: boolean }) {
  const toast = useToast();
  const [abierto, setAbierto] = useState(false);
  const imagen = esImagen(adjunto.tipo, adjunto.nombre);
  const pdf = esPdf(adjunto.tipo, adjunto.nombre);
  // La miniatura se baja sola; lo demás, recién al abrirlo.
  const url = useArchivoLocal(adjunto.id, imagen || abierto);
  const tamano = tamanoLegible(adjunto.tamano);

  const bajar = () => {
    chatApi
      .adjunto(adjunto.id)
      .then((blob) => {
        const u = URL.createObjectURL(blob);
        descargar(u, adjunto.nombre);
        // Un respiro para que el navegador empiece la descarga antes de
        // soltar la URL.
        window.setTimeout(() => URL.revokeObjectURL(u), 10_000);
      })
      .catch(() => toast.error("No se pudo descargar el adjunto."));
  };

  return (
    <>
      {imagen ? (
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="mt-1 block overflow-hidden rounded-lg border border-black/10"
          title={`${adjunto.nombre}${tamano ? ` · ${tamano}` : ""}`}
        >
          {url ? (
            <img
              src={url}
              alt={adjunto.nombre}
              className="max-h-48 max-w-full object-cover"
            />
          ) : (
            <span className="block h-24 w-40 animate-pulse bg-black/5" />
          )}
        </button>
      ) : (
        <div
          className={[
            "mt-1 flex items-center gap-2 rounded-lg px-2 py-1.5",
            mio ? "bg-white/15" : "bg-black/5",
          ].join(" ")}
        >
          <Icono nombre={pdf ? "pdf" : "descargar"} className="h-4 w-4 flex-shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium">{adjunto.nombre}</span>
            {tamano && <span className="block text-[11px] opacity-70">{tamano}</span>}
          </span>
          {pdf ? (
            <button
              type="button"
              onClick={() => setAbierto(true)}
              className="text-xs underline"
            >
              Ver
            </button>
          ) : (
            <button type="button" onClick={bajar} className="text-xs underline">
              Descargar
            </button>
          )}
        </div>
      )}

      {abierto &&
        typeof document !== "undefined" &&
        createPortal(
          // EN SU PROPIA CAPA, arriba del panel lateral del chat (80) y
          // debajo de los avisos (200): ver la escala en `PanelLateral`.
          <div
            role="dialog"
            aria-modal="true"
            aria-label={adjunto.nombre}
            className="fixed inset-0 z-[100] flex flex-col bg-primary/70 p-4"
            onClick={() => setAbierto(false)}
          >
            <div
              className="mx-auto flex h-full w-full max-w-5xl flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 rounded-t-xl bg-surface px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-text-primary">
                    {adjunto.nombre}
                  </p>
                  {tamano && <p className="text-xs text-text-muted">{tamano}</p>}
                </div>
                <div className="flex flex-shrink-0 items-center gap-2">
                  {imagen && <ControlesDeZoom />}
                  <Button variant="secondary" size="sm" onClick={bajar}>
                    Descargar
                  </Button>
                  <button
                    type="button"
                    onClick={() => setAbierto(false)}
                    aria-label="Cerrar"
                    className="rounded-lg px-2 py-1 text-text-muted hover:bg-black/5 hover:text-error"
                  >
                    <Icono nombre="cerrar" tamano={16} />
                  </button>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-auto rounded-b-xl bg-surface p-3">
                {!url ? (
                  <p className="py-10 text-center text-sm text-text-muted">Abriendo…</p>
                ) : imagen ? (
                  <img src={url} alt={adjunto.nombre} className="mx-auto" id="adjunto-imagen" />
                ) : (
                  // LA VISTA PREVIA DEL PDF ES DEL NAVEGADOR, sobre el
                  // blob que ya se bajó con el token. No se usa un
                  // visor propio: el del navegador imprime, busca y
                  // navega páginas, y escribir uno peor no le sirve a
                  // nadie.
                  <iframe
                    src={url}
                    title={adjunto.nombre}
                    className="h-full min-h-[70vh] w-full rounded-lg border border-black/10"
                  />
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

/**
 * El zoom de la imagen, con los botones y la rueda.
 *
 * ES CSS SOBRE LA IMAGEN ABIERTA y no una biblioteca: lo que hace falta
 * es acercarse a una radiografía, y eso son tres niveles de escala.
 */
function ControlesDeZoom() {
  const [escala, setEscala] = useState(1);
  useEffect(() => {
    const img = document.getElementById("adjunto-imagen");
    if (img) img.style.transform = `scale(${escala})`;
    if (img) img.style.transformOrigin = "top center";
  }, [escala]);
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-label="Alejar"
        onClick={() => setEscala((e) => Math.max(0.5, Math.round((e - 0.25) * 100) / 100))}
        className="rounded-lg px-2 py-1 text-sm text-text-muted hover:bg-black/5"
      >
        −
      </button>
      <span className="w-12 text-center text-xs text-text-muted">
        {Math.round(escala * 100)} %
      </span>
      <button
        type="button"
        aria-label="Acercar"
        onClick={() => setEscala((e) => Math.min(4, Math.round((e + 0.25) * 100) / 100))}
        className="rounded-lg px-2 py-1 text-sm text-text-muted hover:bg-black/5"
      >
        +
      </button>
    </div>
  );
}
