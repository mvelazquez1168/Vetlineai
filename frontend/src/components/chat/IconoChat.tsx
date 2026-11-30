import { useCallback, useEffect, useRef, useState } from "react";
import { AbrirChatDetalle, EVENTO_ABRIR_CHAT, chatApi } from "../../lib/chatApi";
import { Icono } from "../ui/Icono";
import { PanelChat } from "./PanelChat";

// ---------------------------------------------------------------------
// EL ÍCONO DEL CHAT EN LA BARRA SUPERIOR — prompt 18, §3.
//
// Al lado de la campana, con el contador de no leídos, y abre un PANEL
// LATERAL que no saca al usuario de su pantalla: puede seguir en la
// atención o en la caja mientras contesta. Es lo que pide el prompt y es
// la diferencia entre un chat que se usa y uno que obliga a abandonar lo
// que se estaba haciendo.
//
// EL CONTADOR SE SONDEA CADA 20 SEGUNDOS, no cada 5: un número en una
// barra no necesita la misma frescura que un hilo abierto, y son todas
// las pestañas de la clínica preguntando. El hilo abierto sí va a cinco.
//
// NO SONDEA CON LA PESTAÑA OCULTA (`document.hidden`): una clínica deja
// el sistema abierto todo el día en tres computadoras.
//
// EL PANEL ES EL MISMO COMPONENTE QUE LA PANTALLA `/chat`. Ver
// `PanelChat`.
// ---------------------------------------------------------------------

const SONDEO_CONTADOR_MS = 20_000;

export function IconoChat() {
  const [noLeidos, setNoLeidos] = useState(0);
  const [menciones, setMenciones] = useState(0);
  const [abierto, setAbierto] = useState(false);
  const [inicial, setInicial] = useState<AbrirChatDetalle | null>(null);
  const contenedorRef = useRef<HTMLDivElement>(null);

  const contar = useCallback(() => {
    if (document.hidden) return;
    chatApi
      .noLeidos()
      .then((r) => {
        setNoLeidos(r.total);
        setMenciones(r.menciones);
      })
      // Un contador que no carga no puede romper la barra superior: el
      // resto del sistema tiene que seguir funcionando igual.
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    contar();
    const id = window.setInterval(contar, SONDEO_CONTADOR_MS);
    return () => window.clearInterval(id);
  }, [contar]);

  // «Enviar mensaje sobre esto» desde cualquier pantalla.
  useEffect(() => {
    const alAbrir = (e: Event) => {
      setInicial((e as CustomEvent<AbrirChatDetalle>).detail ?? null);
      setAbierto(true);
    };
    window.addEventListener(EVENTO_ABRIR_CHAT, alAbrir);
    return () => window.removeEventListener(EVENTO_ABRIR_CHAT, alAbrir);
  }, []);

  // Al cerrar el panel, el contador se vuelve a pedir: lo que se leyó
  // adentro tiene que verse afuera.
  useEffect(() => {
    if (!abierto) contar();
  }, [abierto, contar]);

  return (
    <div ref={contenedorRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setInicial(null);
          setAbierto((v) => !v);
        }}
        aria-label={
          noLeidos > 0 ? `Chat del equipo, ${noLeidos} sin leer` : "Chat del equipo"
        }
        className="relative flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-muted hover:bg-black/5 hover:text-text-primary"
      >
        <Icono nombre="chat" tamano={20} />
        {noLeidos > 0 && (
          <span
            className={[
              "absolute right-1 top-1 min-w-4 rounded-full px-1 text-[10px] font-bold leading-4 text-white",
              // Una MENCIÓN se ve distinta de un mensaje más: es lo que
              // el prompt pide que llegue aunque todo esté silenciado.
              menciones > 0 ? "bg-warning text-text-primary" : "bg-error",
            ].join(" ")}
          >
            {noLeidos > 99 ? "99+" : noLeidos}
          </span>
        )}
      </button>

      {abierto && (
        <>
          {/* El fondo cierra el panel, y NO es un modal: debajo se sigue
              viendo la pantalla en la que estaba trabajando. */}
          <button
            type="button"
            aria-label="Cerrar el chat"
            className="fixed inset-0 z-40 cursor-default bg-black/10"
            onClick={() => setAbierto(false)}
          />
          <aside
            className="fixed bottom-0 right-0 top-0 z-50 flex w-full max-w-md flex-col border-l border-black/5 bg-surface shadow-2xl sm:w-[26rem]"
            role="dialog"
            aria-label="Chat del equipo"
          >
            <PanelChat modo="panel" inicial={inicial} onCerrar={() => setAbierto(false)} />
          </aside>
        </>
      )}
    </div>
  );
}
