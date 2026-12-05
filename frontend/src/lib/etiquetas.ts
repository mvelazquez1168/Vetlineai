// ---------------------------------------------------------------------
// ETIQUETAS DE PRESENTACIÓN — prompt 01c, sección 6.
//
// Las enumeraciones se guardan en minúscula («canino», «hembra
// esterilizada») porque son valores, no texto. Pero en pantalla se leen
// como texto, y ahí «canino · macho» parece un error de carga.
//
// LA REGLA ES: el valor guardado no cambia; cambia cómo se muestra. Sin
// esto la alternativa es un UPDATE masivo que rompe cada comparación
// escrita contra el valor en minúscula, y hay varias.
//
// No es un diccionario cerrado a propósito. Hay enumeraciones que salen
// de catálogos por clínica (los tipos de interacción del CRM, los
// sistemas del examen físico) y una lista fija dejaría afuera lo que
// cada clínica agregue. Solo se nombran los casos donde la mayúscula
// inicial no alcanza.
// ---------------------------------------------------------------------

/** Los que no se resuelven con una mayúscula inicial. */
const EXCEPCIONES: Record<string, string> = {
  // Siglas y nombres propios que no llevan mayúscula inicial y ya está.
  sinpe: "SINPE",
  sinpe_movil: "SINPE Móvil",
  iva: "IVA",
  iah: "IAH",
  crc: "CRC",
  usd: "USD",
  // Marca registrada con mayúscula en el medio: «Whatsapp» no es el
  // nombre del producto.
  whatsapp: "WhatsApp",
};

/**
 * Una enumeración, lista para mostrar: «canino» → «Canino»,
 * «hembra_esterilizada» → «Hembra esterilizada».
 *
 * Devuelve `respaldo` (por defecto «—») cuando no hay valor: un guion
 * dice «no hay dato» y un vacío dice «la pantalla está rota».
 */
export function etiqueta(valor: string | null | undefined, respaldo = "—"): string {
  if (valor === null || valor === undefined) return respaldo;
  const limpio = valor.trim();
  if (limpio === "") return respaldo;
  const clave = limpio.toLowerCase().replace(/\s+/g, "_");
  if (EXCEPCIONES[clave]) return EXCEPCIONES[clave];
  const conEspacios = limpio.replace(/_/g, " ").toLowerCase();
  return conEspacios.charAt(0).toUpperCase() + conEspacios.slice(1);
}

/**
 * Varias enumeraciones unidas: «Canino · Macho».
 * Las vacías no dejan un separador suelto.
 */
export function etiquetas(valores: (string | null | undefined)[], separador = " · "): string {
  return valores
    .map((v) => (v === null || v === undefined || v.trim() === "" ? null : etiqueta(v)))
    .filter((v): v is string => v !== null)
    .join(separador);
}

// ---------------------------------------------------------------------
// LOS TIPOS DE AVISO, CON NOMBRE DE PERSONA
// ---------------------------------------------------------------------
//
// Va acá —y no en la pantalla que los muestra— porque ya hay TRES
// pantallas que los nombran: el historial de notificaciones de la
// agenda, la configuración de avisos y, desde el prompt 20, la bandeja
// de WhatsApp. La de la agenda tenía su propio diccionario con NUEVE de
// los doce tipos: los tres que faltaban se veían con el código crudo
// («preventivo_por_vencer») en cualquier pantalla que los recibiera.
//
// Es la misma regla del archivo: el valor guardado no cambia, cambia
// cómo se muestra, y en UN solo lugar.
// ---------------------------------------------------------------------

const TIPOS_DE_AVISO: Record<string, string> = {
  recordatorio_cita: "Recordatorio de cita",
  confirmacion_cita: "Confirmación de cita",
  cita_cancelada_o_reprogramada: "Cita cancelada o reprogramada",
  agenda_dia_siguiente: "Agenda del día siguiente",
  vacunacion_proxima: "Vacunación próxima",
  desparasitacion_proxima: "Desparasitación próxima",
  resumen_preventivos: "Resumen de preventivos",
  preventivo_por_vencer: "Preventivo por vencer",
  control_no_agendado: "Control sin agendar",
  seguimiento_posterior_consulta: "Seguimiento posterior a la consulta",
  seguimiento_faltante: "Seguimiento faltante",
  informe_disponible: "Informe clínico disponible",
  recompra: "Recompra",
  cumpleanos: "Cumpleaños",
  recordatorio_saldo: "Recordatorio de saldo",
  receta_emitida: "Receta emitida",
  resultado_laboratorio: "Resultado de laboratorio",
  certificado_vacunas: "Certificado de vacunas",
  consentimiento_a_firmar: "Consentimiento por firmar",
  consentimiento_firmado: "Consentimiento firmado",
  comprobante_electronico: "Comprobante electrónico",
};

/** Un tipo de aviso, listo para mostrar. */
export function etiquetaDeTipoDeAviso(tipo: string | null | undefined): string {
  if (!tipo) return "—";
  return TIPOS_DE_AVISO[tipo] ?? etiqueta(tipo);
}
