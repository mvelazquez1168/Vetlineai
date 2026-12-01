import { useEffect, useState } from "react";
import { chatApi } from "../lib/chatApi";

// ---------------------------------------------------------------------
// LOS NO LEÍDOS DEL CHAT, UNA SOLA VEZ PARA TODA LA PANTALLA — prompt
// 18, pedido del 2026-11-30.
//
// El ícono de la barra superior, la opción «Chat del equipo» del menú y
// el reaviso de los avisos sin leer muestran EL MISMO número. Si cada
// uno lo pidiera por su cuenta serían tres sondeos cada veinte segundos
// —por pestaña, por computadora de la clínica— y, peor, tres números
// que se actualizan en momentos distintos: el menú diría 3 y el ícono 4.
//
// ASÍ QUE EL SONDEO ES UNO Y LOS QUE MIRAN SE SUSCRIBEN. Es un singleton
// de módulo y no un contexto de React a propósito: el ícono vive en la
// cabecera y la opción en la barra lateral, y envolver el marco entero
// en un proveedor para compartir un número sería mover más de lo que
// hace falta.
//
// NO SONDEA CON LA PESTAÑA OCULTA: una clínica deja el sistema abierto
// todo el día en tres computadoras.
// ---------------------------------------------------------------------

const CADA_MS = 20_000;

export interface NoLeidosDelChat {
  total: number;
  conversaciones: number;
  menciones: number;
  avisos: number;
  avisoEsperandoMinutos: number | null;
}

const VACIO: NoLeidosDelChat = {
  total: 0,
  conversaciones: 0,
  menciones: 0,
  avisos: 0,
  avisoEsperandoMinutos: null,
};

let actual: NoLeidosDelChat = VACIO;
let temporizador: number | null = null;
const suscriptores = new Set<(n: NoLeidosDelChat) => void>();

async function consultar() {
  if (typeof document !== "undefined" && document.hidden) return;
  try {
    const r = await chatApi.noLeidos();
    actual = {
      total: r.total,
      conversaciones: r.conversaciones,
      menciones: r.menciones,
      avisos: r.avisos ?? 0,
      avisoEsperandoMinutos: r.avisoEsperandoMinutos ?? null,
    };
    for (const f of suscriptores) f(actual);
  } catch {
    // Un contador que no carga no puede romper la barra superior: el
    // resto del sistema tiene que seguir funcionando igual.
  }
}

/** Para después de leer una conversación: no esperar al próximo sondeo. */
export function refrescarNoLeidos(): void {
  void consultar();
}

export function useChatNoLeidos(): NoLeidosDelChat {
  const [n, setN] = useState<NoLeidosDelChat>(actual);
  useEffect(() => {
    suscriptores.add(setN);
    if (temporizador === null) {
      void consultar();
      temporizador = window.setInterval(() => void consultar(), CADA_MS);
    }
    return () => {
      suscriptores.delete(setN);
      if (suscriptores.size === 0 && temporizador !== null) {
        window.clearInterval(temporizador);
        temporizador = null;
      }
    };
  }, []);
  return n;
}
