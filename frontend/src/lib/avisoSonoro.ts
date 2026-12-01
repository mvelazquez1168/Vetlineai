// ---------------------------------------------------------------------
// EL AVISO SONORO — prompt 18, pedido del 2026-11-30.
//
// Un contador que sube no sirve si nadie está mirando la pantalla, y en
// una clínica nadie la está mirando: el médico está con el paciente y
// quien atiende el mostrador está con un cliente.
//
// SE SINTETIZA, NO SE DESCARGA. Dos razones, y la segunda es la que
// decide:
//
//   1. Un .mp3 son 20 KB en el bundle y una petición más en el
//      arranque, para dos bips de 150 ms.
//   2. El service worker de la PWA no cachea nada de /api pero sí los
//      estáticos, y un archivo de sonido que falla al cargar es un
//      aviso que no suena SIN DECIR NADA: nadie se enteraría hasta que
//      un cliente esperara media hora en el mostrador. Un oscilador no
//      se puede «no encontrar».
//
// EL NAVEGADOR NO DEJA SONAR ANTES DEL PRIMER CLIC. Es una política
// deliberada de Chrome y de Safari —una pestaña que suena sola es
// publicidad—, y no hay forma de saltearla. Así que el contexto de
// audio nace suspendido y se reanuda en la primera interacción del
// usuario con la página, que en este sistema es inmediata: entrar es
// escribir usuario y contraseña.
// ---------------------------------------------------------------------

/** Qué clase de aviso es. Define el tono, no el volumen. */
export type ClaseDeAviso = "mensaje" | "mencion";

let contexto: AudioContext | null = null;
let desbloqueado = false;

/**
 * Prepara el audio en la primera interacción del usuario.
 *
 * Se llama solo, desde `engancharDesbloqueoDeAudio()`. No hace falta
 * llamarla a mano.
 */
function desbloquear() {
  if (desbloqueado) return;
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    contexto = contexto ?? new Ctor();
    void contexto.resume();
    desbloqueado = true;
  } catch {
    // Sin audio disponible el sistema sigue igual: el contador y el
    // reaviso visual no dependen de esto.
  }
}

/**
 * Engancha el desbloqueo al primer clic, toque o tecla.
 *
 * Se llama UNA VEZ, al montar el marco de la aplicación. Los oyentes se
 * quitan solos en cuanto cumplen.
 */
export function engancharDesbloqueoDeAudio(): () => void {
  const una = () => {
    desbloquear();
    quitar();
  };
  const quitar = () => {
    window.removeEventListener("pointerdown", una);
    window.removeEventListener("keydown", una);
    window.removeEventListener("touchstart", una);
  };
  window.addEventListener("pointerdown", una, { once: true });
  window.addEventListener("keydown", una, { once: true });
  window.addEventListener("touchstart", una, { once: true });
  return quitar;
}

/** `true` si el audio ya está habilitado por una interacción del usuario. */
export function audioDesbloqueado(): boolean {
  return desbloqueado && contexto !== null;
}

/**
 * Las dos voces del aviso.
 *
 * SON DISTINGUIBLES SIN MIRAR LA PANTALLA, que es el único punto de
 * tener dos: un mensaje normal es un bip corto y grave; una mención o un
 * «Avisar al médico» son dos notas que SUBEN, y eso se oye distinto
 * desde el otro lado del consultorio. Si los dos fueran el mismo bip
 * habría que ir a mirar para saber si es urgente, y entonces el tono
 * urgente no serviría de nada.
 */
const VOCES: Record<ClaseDeAviso, Array<{ hz: number; desde: number; dura: number }>> = {
  mensaje: [{ hz: 587.33, desde: 0, dura: 0.12 }],
  mencion: [
    { hz: 587.33, desde: 0, dura: 0.11 },
    { hz: 880, desde: 0.14, dura: 0.16 },
  ],
};

/**
 * Suena el aviso. No hace nada si el audio no está desbloqueado.
 *
 * NO FALLA NUNCA HACIA AFUERA: un aviso que no se puede reproducir no
 * puede romper el sondeo del chat ni la barra superior.
 */
export function sonarAviso(clase: ClaseDeAviso): void {
  if (!contexto || !desbloqueado) return;
  try {
    const ctx = contexto;
    const ahora = ctx.currentTime;
    for (const nota of VOCES[clase]) {
      const osc = ctx.createOscillator();
      const vol = ctx.createGain();
      // Seno y no cuadrada: una onda cuadrada al mismo volumen suena
      // como una alarma de horno, y esto va a sonar muchas veces al día.
      osc.type = "sine";
      osc.frequency.value = nota.hz;
      // LA RAMPA NO ES DECORACIÓN. Un oscilador que arranca y corta de
      // golpe produce un chasquido audible en los parlantes baratos de
      // una computadora de mostrador.
      const t0 = ahora + nota.desde;
      vol.gain.setValueAtTime(0, t0);
      vol.gain.linearRampToValueAtTime(0.12, t0 + 0.015);
      vol.gain.linearRampToValueAtTime(0, t0 + nota.dura);
      osc.connect(vol).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + nota.dura + 0.02);
    }
  } catch {
    // Ídem: nunca hacia afuera.
  }
}
