import { useEffect, useState } from "react";
import { chatApi } from "../lib/chatApi";
import { sonarAviso } from "../lib/avisoSonoro";
import {
  avisoQueCorresponde,
  NoLeidoDeConversacion,
  PreferenciaDeSonido,
} from "../lib/avisosQueSuenan";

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
//
// Y ES TAMBIÉN DONDE SUENA EL AVISO (pedido del 2026-11-30), por la
// misma razón por la que el sondeo es uno: es el único punto del sistema
// que ve cuándo el número SUBE, y lo ve una sola vez por pestaña. Si
// cada pantalla decidiera por su cuenta, el bip se oiría tres veces
// encimado, o ninguna.
//
// La decisión —si suena y con qué tono— no está acá: está en
// `avisosQueSuenan.ts`, que es una función pura y por eso se puede
// probar. Acá solo queda el sondeo, la memoria del sondeo anterior y la
// llamada al oscilador.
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

// ---------------------------------------------------------------------
// LO QUE EL AVISO SONORO NECESITA SABER, en el mismo singleton.
//
// `previo` es null hasta el primer sondeo, y eso NO es lo mismo que una
// lista vacía: con null no suena nada —al entrar hay mensajes de ayer—.
// ---------------------------------------------------------------------

let previo: NoLeidoDeConversacion[] | null = null;
let preferencia: PreferenciaDeSonido = "menciones";
let conversacionAbierta: string | null = null;

/**
 * La preferencia de la persona, que llega del `/auth/me`.
 *
 * La fija `useAuth` al resolver la sesión. Vive acá y no en un contexto
 * por lo mismo que el contador: el sondeo es de módulo, y envolver el
 * marco entero en un proveedor para pasar una cadena de texto sería
 * mover más de lo que hace falta.
 */
export function fijarPreferenciaDeSonido(p: PreferenciaDeSonido): void {
  preferencia = p;
}

/**
 * Qué conversación está abierta en la pantalla, o `null`.
 *
 * La fija el panel del chat. Es lo que hace que no suene lo que el
 * usuario está leyendo en ese momento.
 */
export function fijarConversacionAbierta(id: string | null): void {
  conversacionAbierta = id;
}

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

    // EL AVISO SONORO, ANTES DE AVISARLE A LAS PANTALLAS. El orden no
    // importa para el resultado, pero sí para leerlo: primero se decide
    // sobre el cambio, después se publica el número nuevo.
    const detalle = r.detalle ?? [];
    const clase = avisoQueCorresponde(previo, detalle, { preferencia, conversacionAbierta });
    if (clase !== null) sonarAviso(clase);
    previo = detalle;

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
