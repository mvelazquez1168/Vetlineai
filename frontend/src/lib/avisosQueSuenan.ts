// ---------------------------------------------------------------------
// CUÁNDO SUENA EL AVISO DEL CHAT — prompt 18, pedido del 2026-11-30.
//
// Está acá, en una función pura, y no dentro del hook, por una razón
// concreta: es la única parte del aviso sonoro que tiene REGLAS, y las
// reglas hay que poder probarlas. Un oscilador y un temporizador no se
// prueban; «no suena la conversación que tengo abierta» sí.
//
// LAS TRES REGLAS, en el orden en que se aplican:
//
//   1. La preferencia de la persona manda. `ninguno` no suena nunca;
//      `menciones` suena solo lo que la nombra o la llama.
//   2. La conversación ABIERTA en la pantalla no suena: la está leyendo.
//      Avisarle de lo que tiene delante de los ojos es ruido.
//   3. Solo suena lo que SUBIÓ. Marcar como leído, salir de una
//      conversación o que otro conteste bajan el número, y nada de eso
//      es un mensaje nuevo.
//
// LO SILENCIADO NO LLEGA HASTA ACÁ. `noLeidosDe` ya deja afuera del
// conteo las conversaciones silenciadas —salvo que haya una mención o un
// «Avisar al médico», que atraviesan el silencio a propósito—, así que
// una conversación silenciada no puede hacer subir ningún número. Se
// vuelve a chequear igual, abajo, porque una regla que depende de que
// otro módulo no cambie es una regla a medias.
// ---------------------------------------------------------------------

/** Lo que el usuario eligió en su preferencia (`personas.chat_aviso_sonoro`). */
export type PreferenciaDeSonido = "todos" | "menciones" | "ninguno";

/** Una conversación con algo sin leer, como la devuelve `GET /no-leidos`. */
export interface NoLeidoDeConversacion {
  conversacionId: string;
  noLeidos: number;
  mencion: boolean;
  aviso: boolean;
  silenciada: boolean;
}

export interface ContextoDelAviso {
  preferencia: PreferenciaDeSonido;
  /** La conversación abierta en la pantalla, o `null` si el chat está cerrado. */
  conversacionAbierta: string | null;
}

/** Qué clase de aviso corresponde, o `null` si no corresponde ninguno. */
export type ClaseDeAviso = "mensaje" | "mencion";

/**
 * Decide si hay que sonar, comparando el sondeo anterior con el nuevo.
 *
 * Devuelve la clase de aviso MÁS IMPORTANTE de todo lo que subió, o
 * `null`. Una sola, no una por conversación: tres mensajes que llegan en
 * el mismo sondeo son un aviso, no tres bips encimados —y si entre esos
 * tres hay una mención, lo que se oye es el tono de la mención—.
 */
export function avisoQueCorresponde(
  previo: NoLeidoDeConversacion[] | null,
  actual: NoLeidoDeConversacion[],
  ctx: ContextoDelAviso
): ClaseDeAviso | null {
  // REGLA 1: la preferencia.
  if (ctx.preferencia === "ninguno") return null;

  // EL PRIMER SONDEO NO SUENA. Al entrar al sistema hay seis mensajes
  // sin leer de ayer; sonar ahí sería avisar de algo que no acaba de
  // pasar, y además sonaría en cada recarga de la página.
  if (previo === null) return null;

  const antes = new Map(previo.map((c) => [c.conversacionId, c]));
  let hayMensaje = false;

  for (const c of actual) {
    // REGLA 2: la que está abierta en la pantalla, no.
    if (ctx.conversacionAbierta !== null && c.conversacionId === ctx.conversacionAbierta) continue;

    const a = antes.get(c.conversacionId);
    // REGLA 3: solo lo que subió.
    const subioElConteo = c.noLeidos > (a?.noLeidos ?? 0);
    // Una mención o un aviso que ANTES no estaban pendientes son nuevos
    // aunque el conteo no se mueva: la mención puede venir en el mismo
    // mensaje que ya se contó en el sondeo anterior.
    const mencionNueva = c.mencion && !(a?.mencion ?? false);
    const avisoNuevo = c.aviso && !(a?.aviso ?? false);

    if (mencionNueva || avisoNuevo) {
      // La mención gana sobre todo lo demás: se devuelve ya.
      return "mencion";
    }
    if (subioElConteo && !c.silenciada) hayMensaje = true;
  }

  if (!hayMensaje) return null;
  // REGLA 1, otra vez: con `menciones`, un mensaje común no suena.
  return ctx.preferencia === "todos" ? "mensaje" : null;
}
