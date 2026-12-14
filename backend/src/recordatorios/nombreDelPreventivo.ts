// ---------------------------------------------------------------------
// CÓMO SE LE NOMBRA AL DUEÑO LO QUE LE FALTA
// ---------------------------------------------------------------------
//
// Reporte de Miguel del 14 de diciembre, sobre el texto real que iba a
// salir el lunes:
//
//   «la vacuna vacuna rabia»
//   «la vacuna 1040 vacuna tos bordetella»
//
// Las dos cosas vienen del mismo lado: el nombre guardado es el NOMBRE
// DEL PRODUCTO DEL INVENTARIO de Digital Vet, no el nombre del
// preventivo. Trae el código interno adelante y la palabra «VACUNA»
// adentro, y la frase le agregaba «la vacuna» por su cuenta.
//
// ---------------------------------------------------------------------
// POR QUÉ SE LIMPIA Y NO SE TRADUCE
// ---------------------------------------------------------------------
//
// Medido en producción el 14 de diciembre: Medicavet tiene **95 nombres
// distintos** de preventivo. Una tabla que diga cómo se llama cada uno
// sería un catálogo de 95 entradas que alguien tiene que mantener, y el
// día que entre el 96 el correo volvería a decir cualquier cosa. Peor:
// traducir «VACUNA ANUAL (MULTIPLE+TOS+RABIA)» a una frase bonita es
// decidir qué contiene esa vacuna, y eso no lo sabe este módulo.
//
// Entonces se LIMPIA lo que sobra y se respeta lo que queda:
//
//   1035 VACUNA MULTIPLE                 ->  la vacuna múltiple
//   VACUNA RABIA                         ->  la vacuna contra la rabia
//   1040 VACUNA TOS BORDETELLA           ->  la vacuna tos bordetella
//   VACUNA ANUAL (MULTIPLE+TOS+RABIA)    ->  la vacuna anual (múltiple+tos+rabia)
//   VACUNACIÓN                           ->  la vacuna
//   7502010421125  ENDOGARD 10 KG        ->  Endogard 10 kg
//
// ---------------------------------------------------------------------
// LO QUE NO SE INVENTA
// ---------------------------------------------------------------------
//
// · Si al quitar el código y la palabra «vacuna» no queda nada --el caso
//   de «VACUNACIÓN», que son 87 preventivos--, la frase queda en «la
//   vacuna» a secas. Es lo que el registro dice: que toca una vacuna, sin
//   decir cuál. Rellenarlo con «múltiple» porque es la más común sería
//   escribirle al dueño algo que nadie anotó.
// · El «contra la» solo se pone cuando lo que queda es UNA enfermedad
//   conocida y sola. Con «tos bordetella» --dos palabras, una de ellas el
//   agente y la otra el síntoma-- se deja el nombre tal cual: meterlo en
//   una frase gramatical obligaría a decidir si la vacuna es contra la
//   tos o contra la bordetella.
// ---------------------------------------------------------------------

/** El código interno o el código de barras que Digital Vet pone adelante. */
const CODIGO_ADELANTE = /^\s*\d{3,14}\s+/;

/** «VACUNA», «VACUNAS» o «VACUNACIÓN» al principio de lo que quedó. */
const PALABRA_VACUNA = /^(vacunacion|vacunación|vacunas|vacuna)\b[\s.:-]*/i;

/**
 * Enfermedades que, cuando quedan SOLAS, piden «contra la».
 *
 * Es corta a propósito y solo tiene las que aparecen solas en los nombres
 * reales de Medicavet. No es un catálogo de enfermedades: es la lista de
 * los casos en que «la vacuna X» suena a etiqueta y «la vacuna contra la
 * X» suena a español.
 */
const PIDEN_CONTRA_LA = new Set(["rabia", "leucemia", "parvovirus", "moquillo", "leptospirosis"]);

/**
 * Palabras que el inventario escribe sin tilde y el correo sí lleva.
 *
 * El nombre viene en mayúsculas y sin acentos desde la migración. Pasar
 * a minúsculas se hace solo; los acentos hay que ponerlos, y se ponen
 * nada más donde se sabe cuál es la palabra.
 */
const CON_TILDE: Record<string, string> = {
  multiple: "múltiple",
  desparasitacion: "desparasitación",
  vacunacion: "vacunación",
};

function conSusTildes(texto: string): string {
  return texto.replace(/[a-záéíóúñ]+/gi, (palabra) => {
    const bien = CON_TILDE[palabra.toLowerCase()];
    return bien ?? palabra;
  });
}

/**
 * El nombre del preventivo, limpio: sin código y sin «vacuna» repetida.
 *
 * Devuelve `null` cuando no queda nada que nombrar, que es distinto de
 * devolver una cadena vacía: quien llama tiene que poder decir «la
 * vacuna» a secas en vez de «la vacuna ».
 */
export function nombreLimpioDelPreventivo(crudo: string | null | undefined): string | null {
  if (!crudo) return null;
  let t = String(crudo).replace(CODIGO_ADELANTE, "");
  t = t.replace(PALABRA_VACUNA, "");
  // Espacios dobles --el export de Digital Vet trae varios-- y los
  // separadores que quedan colgando al sacar el prefijo.
  t = t.replace(/\s+/g, " ").replace(/^[\s.:,-]+|[\s.:,-]+$/g, "").trim();
  if (t === "") return null;
  return t;
}

/**
 * Cómo se dice una vacuna en el mensaje al dueño.
 *
 * Es la frase completa, con su artículo: quien la usa la inserta tal
 * cual. Dejarla a medias --devolver solo el nombre y que cada plantilla
 * le ponga «la vacuna»-- es exactamente lo que produjo «la vacuna vacuna
 * rabia».
 */
export function comoSeDiceLaVacuna(crudo: string | null | undefined): string {
  const limpio = nombreLimpioDelPreventivo(crudo);
  if (!limpio) return "la vacuna";
  const enMinuscula = conSusTildes(limpio.toLowerCase());
  if (PIDEN_CONTRA_LA.has(enMinuscula)) return `la vacuna contra la ${enMinuscula}`;
  return `la vacuna ${enMinuscula}`;
}

/**
 * Cómo se dice una desparasitación.
 *
 * El subtipo manda --interna o externa es lo que el dueño entiende-- y el
 * nombre del producto NO se le dice: «Endogard 10 kg» es el envase que la
 * clínica compró, no lo que al dueño le toca hacer. Cuando no hay subtipo
 * queda «la desparasitación», que es verdad.
 */
export function comoSeDiceLaDesparasitacion(subtipo: string | null | undefined): string {
  if (subtipo === "externa") return "la desparasitación externa";
  if (subtipo === "interna") return "la desparasitación interna";
  return "la desparasitación";
}
