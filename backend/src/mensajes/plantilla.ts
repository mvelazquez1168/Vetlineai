// ---------------------------------------------------------------------
// ¿SE PUEDE RESOLVER ESTA PLANTILLA? — punto 20, decisión del 15/12
// ---------------------------------------------------------------------
//
// Una sola función para las dos preguntas que antes se contestaban en
// lugares distintos y con criterios opuestos:
//
//   · **al enviar** — ¿sale o se frena?
//   · **al escribir** — ¿esta variable existe?
//
// ---------------------------------------------------------------------
// LAS DOS REGLAS QUE HABÍA, Y POR QUÉ LAS DOS ESTABAN MAL
// ---------------------------------------------------------------------
//
// 1. `rellenarPlantilla` (WhatsApp asistido, recordatorios) **dejaba el
//    hueco a la vista**. El comentario lo defendía así: «un hueco visible
//    lo arregla recepción; uno borrado se manda roto». Suena razonable y
//    falla en el caso que importa: en un envío AUTOMÁTICO nadie mira. La
//    madrugada del 15 el mensaje de prueba de la demo salió con
//    «la vacuna de {{servicio}} el {{fecha}}» y solo se vio porque yo
//    estaba leyendo la salida.
// 2. «Mensajes de las oportunidades» decía que **se borran**. Eso produce
//    «a Lola le toca la vacuna de  el », que es peor: parece un error de
//    redacción de la clínica, no un dato que faltó.
//
// Elegí entre esas dos y no se me ocurrió la tercera. **La decisión de
// Miguel del 15/12: el mensaje NO SE ENVÍA y queda registrado el motivo.**
// Es la única que no le llega rota al cliente. El costo está asumido y
// hay que decirlo: cambia el modo de falla de «sale mal» a «no sale», y
// por eso el registro del motivo, el resumen de la tanda y el aviso al
// administrador son parte de la misma decisión, no adornos.
//
// ---------------------------------------------------------------------
// QUÉ CUENTA COMO «NO SE PUEDE RESOLVER»
// ---------------------------------------------------------------------
//
// · La variable **no existe** en el catálogo del tipo: alguien escribió
//   `{{fehca}}` o `{{dueño}}`. Es un error de la plantilla.
// · La variable existe pero **llegó vacía**: el aviso no tiene servicio,
//   el paciente no tiene mascota. Es un error del dato.
//
// Las dos frenan, y a propósito se distinguen en el motivo: la primera la
// arregla quien escribe la plantilla, la segunda quien carga la ficha.
// ---------------------------------------------------------------------

/** Lo que una plantilla puede pedir. Vive acá para que la pantalla lo muestre. */
export interface CatalogoDeVariables {
  /** Las claves aceptadas, con una línea de qué es cada una. */
  [clave: string]: string;
}

/**
 * EL CATÁLOGO COMÚN: lo que cualquier mensaje al cliente puede usar.
 *
 * Es el mismo conjunto de `DatosDeLaPlantilla` del WhatsApp asistido, y
 * se mueve acá porque ahora lo comparten los avisos, las oportunidades y
 * los programas de fidelización. Que cada pantalla tuviera su lista era
 * lo que permitía que una ofreciera `{{mascota}}` y otra `{{paciente}}`.
 */
export const VARIABLES_DEL_CLIENTE: CatalogoDeVariables = {
  cliente: "El nombre de pila del cliente, bien escrito (ver nombreDePila.ts).",
  mascota: "El nombre de la mascota.",
  especie: "Perro, gato…",
  clinica: "El nombre de la clínica.",
  fecha: "La fecha del aviso, en palabras.",
  hora: "La hora, cuando el aviso la tiene.",
  servicio: "Qué servicio o preventivo es.",
};

/** El patrón de una variable. UNO SOLO: lo comparten leer y reemplazar. */
const VARIABLE = /\{\{(\w+)\}\}/g;

/** Las variables que una plantilla nombra, sin repetir y en orden. */
export function variablesQueUsa(plantilla: string): string[] {
  const vistas: string[] = [];
  for (const [, clave] of plantilla.matchAll(VARIABLE)) {
    if (!vistas.includes(clave)) vistas.push(clave);
  }
  return vistas;
}

/**
 * Las variables que la plantilla nombra y el catálogo no conoce.
 *
 * ES LA QUE USA LA VISTA PREVIA MIENTRAS SE ESCRIBE: no hace falta
 * ningún dato para contestarla, solo el catálogo, así que se puede llamar
 * en cada tecla.
 */
export function variablesDesconocidas(
  plantilla: string,
  catalogo: CatalogoDeVariables = VARIABLES_DEL_CLIENTE
): string[] {
  return variablesQueUsa(plantilla).filter((v) => !(v in catalogo));
}

export type ResueltaOk = { ok: true; texto: string };
export type ResueltaNo = {
  ok: false;
  /** Las que no se pudieron poner, para el motivo y el aviso. */
  faltan: string[];
  /** Las que ni siquiera existen en el catálogo: error de la plantilla. */
  desconocidas: string[];
  /** El motivo, listo para guardar y para mostrar en «Envíos a clientes». */
  motivo: string;
};
export type Resuelta = ResueltaOk | ResueltaNo;

/**
 * Resuelve la plantilla, o dice por qué no.
 *
 * NO DEVUELVE UN TEXTO A MEDIAS. Devolver el texto con los huecos y que
 * el que llama decida es exactamente cómo llegamos a tener dos reglas:
 * dos llamadores, dos decisiones. Acá o hay texto o hay motivo.
 */
export function resolverPlantilla(
  plantilla: string,
  datos: Record<string, string | null | undefined>,
  catalogo: CatalogoDeVariables = VARIABLES_DEL_CLIENTE
): Resuelta {
  const usadas = variablesQueUsa(plantilla);
  const desconocidas = usadas.filter((v) => !(v in catalogo));
  const vacias = usadas.filter(
    (v) => v in catalogo && !String(datos[v] ?? "").trim()
  );
  const faltan = [...desconocidas, ...vacias];

  if (faltan.length > 0) {
    // EL MOTIVO DICE CUÁL Y DE QUÉ TIPO, porque las arreglan personas
    // distintas: la desconocida, quien escribe la plantilla; la vacía,
    // quien carga la ficha.
    const partes: string[] = [];
    if (desconocidas.length > 0) {
      partes.push(
        `${desconocidas.length === 1 ? "la variable" : "las variables"} ` +
          desconocidas.map((v) => `{{${v}}}`).join(", ") +
          ` no existe${desconocidas.length === 1 ? "" : "n"} en este tipo de aviso`
      );
    }
    if (vacias.length > 0) {
      partes.push(
        `no hay dato para ` + vacias.map((v) => `{{${v}}}`).join(", ")
      );
    }
    return {
      ok: false,
      faltan,
      desconocidas,
      motivo: `No enviado: ${partes.join("; ")}.`,
    };
  }

  return {
    ok: true,
    texto: plantilla.replace(VARIABLE, (_, clave: string) => String(datos[clave])),
  };
}

/**
 * El motivo corto para la lista de envíos: «No enviado: falta {{fecha}}».
 *
 * La lista tiene una columna angosta y el motivo completo no entra. Se
 * arma acá y no en la pantalla para que el texto largo y el corto digan lo
 * mismo.
 */
export function motivoCorto(r: ResueltaNo): string {
  return `No enviado: falta ${r.faltan.map((v) => `{{${v}}}`).join(", ")}`;
}
