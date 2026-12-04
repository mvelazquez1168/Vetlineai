import { config } from "../config";

// ---------------------------------------------------------------------
// LA DIRECCIÓN DEL AVISO PUSH, EN UN SOLO LUGAR
//
// ---------------------------------------------------------------------
// EL DEFECTO QUE ESTE ARCHIVO EXISTE PARA CERRAR
// ---------------------------------------------------------------------
//
// Había dos cadenas distintas para la misma dirección:
//
//   · `index.ts` montaba el router en   «/api/avisos-calendario»
//   · `calendario.job.ts` le decía a Google que llamara a
//                                      «/api/calendario/avisos»
//
// Las dos estaban escritas a mano, en archivos distintos, y **no
// coincidían**. Mientras `BACKEND_URL_PUBLICA` no estuvo configurada
// esto no se notó —`abrirCanal` devuelve `null` sin HTTPS, así que el
// canal nunca se abría—, pero el día que la variable llegara, Google
// habría abierto el canal contra una dirección que **no existe**: los
// avisos habrían dado 404, Google habría desactivado el canal después de
// unos cuantos reintentos y la clínica se habría quedado con los dos
// minutos de la corrida periódica, creyendo que tenía avisos al
// instante.
//
// Un dato en dos lugares es un defecto aunque hoy coincidan. Acá no
// coincidían, y lo caro era que la divergencia no rompía nada visible.
// ---------------------------------------------------------------------

/**
 * El prefijo donde vive el router del aviso push.
 *
 * Lo usan `index.ts` para montarlo y `urlDeAvisosCalendario` para
 * decirle a Google dónde llamar. No hay una tercera copia.
 */
export const RUTA_AVISOS_CALENDARIO = "/api/avisos-calendario";

/**
 * La URL completa que se le pasa a Google al abrir el canal, o `null`
 * cuando no se puede abrir ninguno.
 *
 * DEVUELVE `null` Y NO UNA CADENA ROTA. Antes, sin la variable, se
 * construía «/api/calendario/avisos» a secas —con `?? ""`— y se le
 * pasaba a `abrirCanal`, que la descartaba por no empezar con «https».
 * Funcionaba por accidente: cualquiera que cambiara esa comprobación se
 * habría encontrado pidiéndole a Google que llamara a una ruta relativa.
 * Acá la ausencia de la variable es un `null` explícito.
 */
export function urlDeAvisosCalendario(): string | null {
  const base = config.backendUrlPublica?.trim();
  if (!base || !base.startsWith("https://")) return null;
  return `${base.replace(/\/+$/, "")}${RUTA_AVISOS_CALENDARIO}`;
}
