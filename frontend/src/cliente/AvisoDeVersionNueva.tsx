import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

// =====================================================================
// «HAY UNA VERSIÓN NUEVA DE LA APP»
//
// `vite.config.ts` dice `registerType: "prompt"` y remite a un
// `PwaUpdatePrompt.tsx` **que nunca existió**. Consecuencia real: con
// «prompt», el worker nuevo se descarga y se queda ESPERANDO para
// siempre; sin nadie que lo active, el cliente seguía con la versión
// vieja hasta cerrar todas las pestañas de la app —cosa que en un
// teléfono, con la app instalada, puede no pasar en semanas—.
//
// El sistema de la clínica sí tenía su aviso (`components/PwaPrompts`),
// pero la app del cliente registra su propio worker con alcance `/c/`
// por su cuenta, y ese registro no pasa por `virtual:pwa-register`. Por
// eso esto habla con la API del navegador directo, contra SU registro.
//
// ---------------------------------------------------------------------
// LO QUE NO HACE, Y ES LA MITAD DEL PEDIDO
// ---------------------------------------------------------------------
//
// **No recarga solo.** Nunca. Recargar sin avisar en medio de un pago,
// de un formulario o de una pregunta al asistente pierde lo escrito, y
// eso es peor que quedarse una hora más con la versión vieja.
//
// Y la barra **se esconde en las pantallas donde taparía algo**: el
// asistente, los pagos y el pedido de cita. No se cancela el aviso —si
// hay versión nueva la sigue habiendo—: vuelve a aparecer al salir de
// ahí.
// =====================================================================

/** Cada cuánto se le pregunta al servidor si hay algo nuevo. */
const CADA_MS = 15 * 60 * 1000;

/** Dónde la barra estorbaría. */
const PANTALLAS_SIN_AVISO = ["/asistente", "/paquetes", "/pedir-cita", "/pagos"];

export function AvisoDeVersionNueva() {
  const [esperando, setEsperando] = useState<ServiceWorker | null>(null);
  const [activando, setActivando] = useState(false);
  const { pathname } = useLocation();
  const registro = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let vivo = true;

    const mirar = (r: ServiceWorkerRegistration) => {
      if (r.waiting && navigator.serviceWorker.controller) setEsperando(r.waiting);
    };

    void navigator.serviceWorker.getRegistration("/c/").then((r) => {
      if (!vivo || !r) return;
      registro.current = r;
      mirar(r);
      // Un worker que termina de instalarse MIENTRAS la app está
      // abierta: `waiting` todavía no estaba cuando se registró.
      r.addEventListener("updatefound", () => {
        const nuevo = r.installing;
        if (!nuevo) return;
        nuevo.addEventListener("statechange", () => {
          if (nuevo.state === "installed" && navigator.serviceWorker.controller) {
            setEsperando(nuevo);
          }
        });
      });
    });

    const preguntar = () => void registro.current?.update().catch(() => {});

    // AL VOLVER A PRIMER PLANO. Es el momento que importa en un
    // teléfono: la app se queda en segundo plano días enteros y el
    // navegador no revisa nada mientras tanto. Sin esto, el intervalo
    // de quince minutos tampoco corre: el temporizador está dormido.
    const alVolver = () => {
      if (document.visibilityState === "visible") preguntar();
    };
    document.addEventListener("visibilitychange", alVolver);
    const reloj = window.setInterval(preguntar, CADA_MS);

    // Cuando el worker nuevo toma el control, la página se recarga una
    // sola vez. El `activando` evita el bucle si el navegador dispara
    // `controllerchange` por otro motivo.
    const alCambiar = () => {
      if (activando) window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", alCambiar);

    return () => {
      vivo = false;
      document.removeEventListener("visibilitychange", alVolver);
      navigator.serviceWorker.removeEventListener("controllerchange", alCambiar);
      window.clearInterval(reloj);
    };
  }, [activando]);

  if (!esperando) return null;
  if (PANTALLAS_SIN_AVISO.some((p) => pathname.includes(p))) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-24">
      <div
        className="pointer-events-auto col-telefono flex items-center gap-3 rounded-[16px] px-4 py-3"
        style={{
          background: "rgb(var(--color-text-primary))",
          color: "rgb(255 255 255)",
          boxShadow: "0 8px 24px rgb(18 48 47 / 0.25)",
        }}
        role="status"
      >
        <span className="flex-1 text-[14px] font-semibold leading-snug">
          Hay una versión nueva de la app
        </span>
        <button
          type="button"
          disabled={activando}
          onClick={() => {
            setActivando(true);
            esperando.postMessage({ type: "SKIP_WAITING" });
          }}
          className="shrink-0 rounded-full px-4 py-2 text-[14px] font-bold disabled:opacity-60"
          style={{ background: "rgb(var(--color-primary))", color: "rgb(var(--color-sobre-primary))" }}
        >
          {activando ? "Actualizando…" : "Actualizar"}
        </button>
      </div>
    </div>
  );
}

/**
 * La versión que está instalada, para mostrarla en Cuenta.
 *
 * Es la fecha del build, no un número que alguien tenga que acordarse
 * de subir: lo que una persona necesita saber al llamar a la clínica es
 * «la mía es del 7 de diciembre», y eso se puede comparar con la que
 * está publicada.
 */
export function versionInstalada(): string {
  const sello = __VERSION_APP__;
  const d = new Date(sello);
  if (Number.isNaN(d.getTime())) return sello;
  return d.toLocaleDateString("es-CR", { day: "numeric", month: "long", year: "numeric" });
}
