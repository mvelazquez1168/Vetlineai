// ---------------------------------------------------------------------
// CÓMO SE NOMBRA EL SISTEMA DEL QUE VINO UN REGISTRO
// ---------------------------------------------------------------------
//
// El mapa de `origen_sistema` a nombre legible vivía dentro de
// `MarcaDeOrigen`, y la regla de «en la demostración no se nombra»
// estaba escrita dos veces: ahí y en `ResumenDeLaConsulta`. Hoy entra
// un tercer lugar —la etiqueta de cada evento de la línea de tiempo— y
// tres copias de la misma decisión son tres textos que un día no
// coinciden, sin que nada se rompa de forma visible.
//
// POR QUÉ LA DEMOSTRACIÓN NO LO NOMBRA: la marca existe para que el
// médico sepa si una raza escrita raro la escribió alguien de la
// clínica —y hay a quién preguntarle— o si vino del sistema anterior.
// En la demostración esa pregunta no tiene destinatario, y en cambio le
// dice a quien está mirando la demo de dónde salieron los datos, que es
// exactamente lo que no debe mostrar.
// ---------------------------------------------------------------------

/** Los sistemas que sabemos nombrar. */
export const NOMBRE_DEL_SISTEMA: Record<string, string> = {
  digital_vet: "Digital Vet",
};

/**
 * El nombre para mostrar, o `null` cuando no corresponde mostrarlo.
 *
 * Devuelve `null` en dos casos distintos a propósito: el registro no
 * vino de ningún lado, o estamos en la demostración. La pantalla no
 * tiene que distinguirlos: en los dos no se dibuja nada.
 */
export function etiquetaDeOrigen(
  origenSistema: string | null | undefined,
  esDemostracion: boolean | undefined
): string | null {
  if (!origenSistema) return null;
  if (esDemostracion) return null;
  return NOMBRE_DEL_SISTEMA[origenSistema] ?? origenSistema;
}
