import { useCallback, useEffect, useRef, useState } from "react";
import { AbrirChatDetalle, EVENTO_ABRIR_CHAT } from "../../lib/chatApi";
import { refrescarNoLeidos, useChatNoLeidos } from "../../hooks/useChatNoLeidos";
import { useToast } from "../ui";
import { Icono } from "../ui/Icono";
import { PanelChat } from "./PanelChat";
import { PanelLateral } from "../ui/PanelLateral";

// ---------------------------------------------------------------------
// EL ÍCONO DEL CHAT EN LA BARRA SUPERIOR — prompt 18, §3.
//
// Al lado de la campana, con el contador de no leídos, y abre un PANEL
// LATERAL que no saca al usuario de su pantalla: puede seguir en la
// atención o en la caja mientras contesta. Es lo que pide el prompt y es
// la diferencia entre un chat que se usa y uno que obliga a abandonar lo
// que se estaba haciendo.
//
// EL CONTADOR SE SONDEA CADA 20 SEGUNDOS y lo hace `useChatNoLeidos`,
// una sola vez para toda la pantalla: el ícono y la opción del menú
// muestran el mismo número y no pueden decir cosas distintas. El hilo
// abierto va a cinco segundos, que es otra cosa.
//
// EL PANEL ES EL MISMO COMPONENTE QUE LA PANTALLA `/chat`. Ver
// `PanelChat`.
// ---------------------------------------------------------------------

export function IconoChat() {
  // EL CONTADOR ES COMPARTIDO (pedido del 2026-11-30): el mismo número
  // que muestra la opción «Chat del equipo» del menú, de un solo sondeo.
  // Antes este componente tenía el suyo.
  const n = useChatNoLeidos();
  const noLeidos = n.total;
  const menciones = n.menciones;
  const [abierto, setAbierto] = useState(false);
  const [inicial, setInicial] = useState<AbrirChatDetalle | null>(null);
  const contenedorRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  const contar = useCallback(() => refrescarNoLeidos(), []);

  // SI UN AVISO LLEVA 15 MINUTOS SIN LEERSE, SE VUELVE A AVISAR.
  //
  // «Avisar al médico» lo manda la caja con el cliente delante: un
  // número en un ícono alcanza para un mensaje y no para esto. Se
  // insiste UNA VEZ POR VENTANA de quince minutos —no en cada sondeo—,
  // y la cuenta vive en el servidor (`avisoEsperandoMinutos`), así que
  // recargar la página no la reinicia.
  const ultimoReaviso = useRef(0);
  useEffect(() => {
    const espera = n.avisoEsperandoMinutos;
    if (n.avisos === 0 || espera === null || espera < 15) return;
    const ventana = Math.floor(espera / 15);
    if (ventana === ultimoReaviso.current) return;
    ultimoReaviso.current = ventana;
    toast.aviso(
      `Hace ${espera} minutos que tiene un aviso sin leer en el chat. ` +
        `Alguien está esperando su respuesta.`
    );
  }, [n.avisos, n.avisoEsperandoMinutos, toast]);

  // «Avisar al equipo» desde cualquier pantalla. (Se llamaba «Enviar
  // mensaje sobre esto»; se renombro el 14/12 porque hacia creer que le
  // escribia al dueno.)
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

      {/* EN SU PROPIA CAPA, CON PORTAL (revisión del 2026-11-30). Lo que
          había era un `aside` con `z-50` DENTRO de la cabecera del marco,
          que tiene `z-30` y por lo tanto su propio contexto de apilado:
          el panel entero valía 30 para la página y la cabecera fija de la
          ficha del paciente lo tapaba. `PanelLateral` lo saca a
          `document.body`, le pone fondo y lo cierra con Escape. */}
      <PanelLateral
        abierto={abierto}
        titulo="Chat del equipo"
        etiqueta="el chat"
        onCerrar={() => setAbierto(false)}
      >
        <PanelChat modo="panel" inicial={inicial} onCerrar={() => setAbierto(false)} />
      </PanelLateral>
    </div>
  );
}
