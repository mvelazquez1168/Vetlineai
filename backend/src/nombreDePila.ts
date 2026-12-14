// ---------------------------------------------------------------------
// CÓMO SE LE DICE EL NOMBRE AL CLIENTE
// ---------------------------------------------------------------------
//
// Reporte de Fiorela del 14 de diciembre sobre el correo de Kobe:
//
//     «Hola TATIANA. Medicavet cambió su sistema de expedientes…»
//
// Los nombres vienen de la migración de Digital Vet **en mayúsculas**
// —«TATIANA BRENES BONILLA»—, y el saludo los pegaba tal cual. En un
// correo, un nombre en mayúsculas se lee como un grito o como un formulario
// del banco, no como alguien que te escribe.
//
// ---------------------------------------------------------------------
// POR QUÉ UNA SOLA FUNCIÓN, Y NO UN `.split()` EN CADA LADO
// ---------------------------------------------------------------------
//
// Antes de esto había **siete** lugares que cortaban el primer nombre por
// su cuenta, todos con la misma línea escrita a mano:
//
//     nombre.trim().split(/\s+/)[0] || nombre
//
// —el resumen de preventivos, el WhatsApp asistido, la cuenta de la app
// del cliente, sus solicitudes, su job, los avisos de fidelización y las
// acciones de oportunidad—. Siete copias de la misma decisión, y ninguna
// capitalizaba. Arreglar una y dejar las otras seis es exactamente el
// defecto que esto evita: el día que alguien cambie la regla, seis
// mensajes van a seguir diciendo otra cosa, y **la divergencia no rompe
// nada visible** —queda distinta, nada más—.
//
// ---------------------------------------------------------------------
// LA REGLA, TAL CUAL LA FIJÓ MIGUEL
// ---------------------------------------------------------------------
//
// Mayúscula inicial y el resto en minúscula, respetando tildes y ñ.
//
//     TATIANA BRENES BONILLA  ->  Tatiana
//     MARÍA JOSÉ CAPITAN      ->  María
//     josé                    ->  José
//     PEÑA                    ->  Peña
//
// `toLocaleUpperCase`/`toLocaleLowerCase` ya respetan tildes y ñ: «Á» y
// «á» son la misma letra con el caso cambiado, y la ñ también. No hace
// falta --ni se debe-- quitar los acentos: el nombre de alguien se
// escribe como se escribe.
//
// LOS NOMBRES COMPUESTOS CON GUION O APÓSTROFO se capitalizan por tramo
// («ANA-MARIA» -> «Ana-María», «D'ANGELO» -> «D'Angelo»). Es poco
// frecuente, pero el costo de contemplarlo es una línea y el de no
// hacerlo es un nombre mal escrito.
//
// LO QUE NO SE TOCA: las partículas («de», «del», «la», «van»). No
// aparecen nunca como primer nombre, y una lista de excepciones es una
// lista que hay que mantener.
// ---------------------------------------------------------------------

/** Los tramos de un nombre compuesto, cada uno con su mayúscula. */
const SEPARADORES_INTERNOS = /([-'’])/;

function capitalizarTramo(tramo: string): string {
  if (tramo === "") return tramo;
  return tramo.charAt(0).toLocaleUpperCase("es") + tramo.slice(1).toLocaleLowerCase("es");
}

/**
 * Una palabra de nombre, con su mayúscula inicial y el resto en minúscula.
 *
 * Se exporta porque el nombre completo lo necesita tramo por tramo, y
 * porque hay pantallas que muestran un apellido suelto.
 */
export function conMayusculaInicial(palabra: string): string {
  return palabra
    .split(SEPARADORES_INTERNOS)
    .map((t) => (SEPARADORES_INTERNOS.test(t) ? t : capitalizarTramo(t)))
    .join("");
}

/**
 * El nombre con el que se saluda al cliente: solo el de pila, bien escrito.
 *
 * ES EL ÚNICO PUNTO que decide esto. Quien arme un saludo lo llama; nadie
 * vuelve a cortar por espacios.
 *
 * Devuelve cadena vacía cuando no hay nombre, y eso es a propósito: las
 * plantillas ya saben qué hacer sin él —`rellenarPlantilla` deja el hueco
 * a la vista y los correos caen en «¡Hola!»—. Inventar un «Cliente» acá
 * sería escribirle al dueño una palabra que nadie eligió.
 */
export function nombreDePila(nombre: string | null | undefined): string {
  if (!nombre) return "";
  const primero = String(nombre).trim().split(/\s+/)[0];
  if (!primero) return "";
  return conMayusculaInicial(primero);
}

/**
 * El nombre completo bien escrito, para cuando el mensaje lo nombra entero.
 *
 * No es el saludo: lo usan los avisos que le dicen al personal quién
 * pidió algo. Va acá porque es la misma decisión de capitalización, y
 * tenerla en dos archivos sería volver al problema de las siete copias.
 */
export function nombreCompletoLegible(nombre: string | null | undefined): string {
  if (!nombre) return "";
  return String(nombre)
    .trim()
    .split(/\s+/)
    .map(conMayusculaInicial)
    .join(" ");
}
