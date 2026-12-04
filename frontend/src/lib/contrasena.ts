// ---------------------------------------------------------------------
// EL MÍNIMO DE LA CONTRASEÑA, UNA SOLA VEZ EN EL NAVEGADOR — D-013
//
// El número 8 estaba escrito a mano en tres pantallas (registro,
// establecer contraseña nueva y, al empezar este trabajo, también la de
// cambiarla) más una vez en el backend. Cuatro copias de la misma regla:
// el día que la clínica pida diez, tres pantallas van a seguir diciendo
// ocho y el usuario va a ver «Mínimo 8 caracteres» junto a un rechazo
// del servidor.
//
// QUIEN MANDA ES EL BACKEND —`MINIMO_CARACTERES_CONTRASENA` en
// `backend/src/contrasenaPropia.ts`—, porque es el único que puede
// negarse de verdad. Lo de acá es la cortesía de decirlo antes de ir al
// servidor, y `verificar_contrasena_propia.ts` comprueba que los dos
// números sigan siendo el mismo: sin esa aserción, esto sería una cuarta
// copia con un comentario que dice que no lo es.
// ---------------------------------------------------------------------

export const MINIMO_CARACTERES_CONTRASENA = 8;

/** El aviso, también una sola vez: estaba repetido palabra por palabra. */
export const AVISO_MINIMO_CONTRASENA = `Mínimo ${MINIMO_CARACTERES_CONTRASENA} caracteres.`;

/** ¿Alcanza el largo? La única pregunta que el navegador puede contestar. */
export function largoSuficiente(contrasena: string): boolean {
  return contrasena.length >= MINIMO_CARACTERES_CONTRASENA;
}
