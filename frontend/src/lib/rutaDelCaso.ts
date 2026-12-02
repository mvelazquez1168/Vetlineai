// ---------------------------------------------------------------------
// A DÓNDE LLEVA EL CLIC EN UN CASO — una sola decisión, un solo lugar.
//
// ---------------------------------------------------------------------
// EL DEFECTO
// ---------------------------------------------------------------------
//
// En el expediente del paciente, pestaña «Casos de Vetline Ai», el clic
// en un caso llevaba SIEMPRE a `/admin/casos/:id`: la vista de
// administración, con su banner de «esta acción queda registrada» y
// casi vacía. Y al médico ni siquiera eso: el caso se mostraba como
// texto, sin enlace.
//
// Lo vio Miguel con una sesión de doble rol —administración y
// medicina—, que es el caso más común en una clínica chica: la dueña
// que también atiende. Esa persona, mirando el expediente de SU
// paciente, terminaba en la pantalla de auditoría de otro.
//
// ---------------------------------------------------------------------
// LA REGLA
// ---------------------------------------------------------------------
//
//   1. **El médico tratante va a su área de trabajo**, con el caso
//      cargado: es la pantalla donde trabaja, con «Agregar información»
//      y «Analizar el caso». Tiene prioridad sobre la vista de
//      administración aunque la persona tenga los dos roles, porque
//      sobre SU caso lo que quiere hacer es medicina.
//   2. **Quien no es el tratante y administra la clínica** va a la
//      vista de administración, que existe para eso y deja su registro
//      de auditoría. Sin cambios.
//   3. **Quien no es ninguna de las dos cosas no tiene a dónde ir**, y
//      se devuelve `null`: el caso se muestra como texto. Mandarlo a
//      una ruta que lo va a rebotar a `/unauthorized` es peor que no
//      enlazar.
//
// ---------------------------------------------------------------------
// POR QUÉ UN HELPER Y NO UN `if` EN CADA PANTALLA
// ---------------------------------------------------------------------
//
// Son cuatro lugares que enlazan a un caso desde fuera del área de
// trabajo, y la regla tiene tres ramas. Copiada cuatro veces, la
// próxima pantalla que enlace un caso va a copiar la versión que
// encuentre —probablemente la vieja— y el defecto vuelve por el
// costado. Acá se decide una vez y se prueba una vez.
// ---------------------------------------------------------------------

export interface CasoParaEnlazar {
  id: string;
  /** El agente de IA del caso. La ruta del área de trabajo lo necesita. */
  agente_id?: string | null;
  /** El médico tratante. */
  medico_id?: string | null;
}

export interface QuienMira {
  /** El id de la persona en sesión. */
  userId?: string | null;
  esMedico?: boolean;
  esAdminClinica?: boolean;
}

/**
 * La ruta a la que lleva el caso para esta persona, o `null` si no hay
 * ninguna a la que pueda entrar.
 */
export function rutaDelCaso(caso: CasoParaEnlazar, quien: QuienMira): string | null {
  const esElTratante =
    Boolean(quien.esMedico) &&
    Boolean(quien.userId) &&
    Boolean(caso.medico_id) &&
    caso.medico_id === quien.userId;

  // EL ÁREA DE TRABAJO NECESITA EL AGENTE. Sin él no hay ruta posible,
  // y el tratante cae a la vista de administración si puede entrar —no
  // se queda sin enlace por un dato que falta—.
  if (esElTratante && caso.agente_id) {
    return `/workspace/agentes/${caso.agente_id}/casos/${caso.id}`;
  }
  if (quien.esAdminClinica) return `/admin/casos/${caso.id}`;
  return null;
}

/**
 * Lo que la pantalla le dice a la persona sobre a dónde va.
 *
 * El destino no es obvio —la misma lista lleva a dos pantallas
 * distintas según quién mire— y una sesión de doble rol merece saber
 * cuál le va a tocar antes de hacer clic.
 */
export function tituloDelEnlaceAlCaso(caso: CasoParaEnlazar, quien: QuienMira): string | undefined {
  const ruta = rutaDelCaso(caso, quien);
  if (!ruta) return undefined;
  return ruta.startsWith("/workspace")
    ? "Abrir el caso en su área de trabajo"
    : "Ver el caso como administrador de la clínica (queda registrado)";
}
