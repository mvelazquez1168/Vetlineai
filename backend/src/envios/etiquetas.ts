// ---------------------------------------------------------------------
// EL NOMBRE DE CADA TIPO DE ENVÍO, PARA UNA PERSONA (punto 25)
//
// `seguimiento_posterior_consulta` es un valor; «Seguimiento posterior a
// la consulta» es lo que se lee. El registro de envíos y su exportación
// a Excel los muestran a una persona, así que el nombre tiene que
// llegarles armado.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTA LISTA ESTÁ ACÁ Y NO SOLO EN EL NAVEGADOR
// ---------------------------------------------------------------------
//
// `frontend/src/lib/etiquetas.ts` ya nombra los DOCE tipos de aviso que
// muestran las pantallas de la agenda. Esta lista nombra los SETENTA Y
// TRES que admite `correos_enviados`, porque la exportación a Excel la
// escribe el servidor y una planilla que dice
// `seguimiento_posterior_consulta` no sirve.
//
// Son dos listas para el mismo hecho, y eso es un defecto en potencia.
// Por eso `verificar_envios_registro.ts` comprueba que **todo tipo que
// las dos nombran lo nombre igual**: el día que alguien cambie un nombre
// en un lado, la cadena de verificación lo dice. La alternativa —que la
// pantalla pida los nombres al servidor— haría asíncrono algo que hoy
// son tres pantallas llamando a una función.
// ---------------------------------------------------------------------

const TIPOS: Record<string, string> = {
  // --- Avisos de servicio al cliente ---------------------------------
  recordatorio_cita: "Recordatorio de cita",
  confirmacion_cita: "Confirmación de cita",
  cita_cancelada_o_reprogramada: "Cita cancelada o reprogramada",
  cita_solicitada: "Cita solicitada",
  cita_confirmada_app: "Cita confirmada desde la app",
  cita_rechazada_app: "Cita rechazada desde la app",
  cita_otra_hora: "Propuesta de otra hora",
  agenda_dia_siguiente: "Agenda del día siguiente",
  vacunacion_proxima: "Vacunación próxima",
  desparasitacion_proxima: "Desparasitación próxima",
  resumen_preventivos: "Resumen de preventivos",
  preventivo_por_vencer: "Preventivo por vencer",
  control_no_agendado: "Control sin agendar",
  seguimiento_posterior_consulta: "Seguimiento posterior a la consulta",
  seguimiento_faltante: "Seguimiento faltante",
  seguimiento_app: "Seguimiento por la app",
  informe_disponible: "Informe clínico disponible",
  recordatorio_dosis: "Recordatorio de dosis",
  cumpleanos: "Cumpleaños",
  aniversario_cliente: "Aniversario del cliente",
  cambio_etapa_vida: "Cambio de etapa de vida",
  condolencia: "Condolencia",
  recordatorio_saldo: "Recordatorio de saldo",
  oportunidad_contacto: "Oportunidad de contacto",

  // --- Documentos ----------------------------------------------------
  receta_emitida: "Receta emitida",
  resultado_laboratorio: "Resultado de laboratorio",
  certificado_vacunas: "Certificado de vacunas",
  consentimiento_a_firmar: "Consentimiento por firmar",
  consentimiento_firmado: "Consentimiento firmado",
  documento_compartido: "Documento compartido",
  comprobante_electronico: "Comprobante electrónico",

  // --- Encuesta ------------------------------------------------------
  encuesta_satisfaccion: "Encuesta de satisfacción",

  // --- Comercial -----------------------------------------------------
  recompra: "Recompra",
  recompra_sugerida: "Recompra sugerida",
  recuperacion_cliente: "Recuperación de cliente",
  referido_premiado: "Referido premiado",
  paquete_agotado: "Paquete agotado",
  paquete_por_vencer: "Paquete por vencer",
  paquete_saldo_bajo: "Paquete con saldo bajo",
  paquete_sesion_programada: "Sesión de paquete programada",

  // --- Acceso al sistema ---------------------------------------------
  bienvenida: "Bienvenida",
  bienvenida_cliente: "Bienvenida al cliente",
  codigo_acceso_app: "Código de acceso a la app",
  correo_nuevo_codigo: "Código para el correo nuevo",
  verificacion_correo: "Verificación del correo",
  invitacion_medico: "Invitación a un médico",
  restablecer_contrasena: "Restablecer la contraseña",
  restablecimiento_contrasena: "Restablecimiento de contraseña",
  contrasena_cambiada: "Contraseña cambiada",

  // --- La cuenta de la clínica (no van al cliente final) -------------
  cambio_plan: "Cambio de plan",
  cobro_fallido: "Cobro fallido",
  pago_recibido: "Pago recibido",
  recarga_credito: "Recarga de crédito",
  autorecarga: "Autorecarga",
  autorecarga_fallida: "Autorecarga fallida",
  tarjeta_por_vencer: "Tarjeta por vencer",
  prueba_por_terminar: "Prueba por terminar",
  prueba_terminada: "Prueba terminada",
  suspension: "Suspensión",
  cuenta_suspendida: "Cuenta suspendida",
  cuenta_suspendida_manual: "Cuenta suspendida a mano",
  cuenta_bloqueada: "Cuenta bloqueada",
  cuenta_no_operativa: "Cuenta no operativa",
  entrada_ventana_cierre: "Entrada en la ventana de cierre",
  purga_aviso: "Aviso de purga",
  purga_recordatorio: "Recordatorio de purga",
  recordatorio_eliminacion: "Recordatorio de eliminación",
  solicitud_vencida: "Solicitud vencida",
  exportacion_lista: "Exportación lista",
  saldo_proveedor_bajo: "Saldo del proveedor de IA bajo",

  // --- Interno de la clínica -----------------------------------------
  arqueo_con_diferencia: "Arqueo con diferencia",
};

/**
 * Un tipo de envío, listo para mostrar.
 *
 * Lo que no está en la lista se convierte igual que en el navegador
 * —guiones bajos por espacios y mayúscula inicial—, que es la verdad:
 * «no tenemos un nombre propio para esto», y no un nombre inventado.
 */
export function etiquetaDeTipoDeEnvio(tipo: string | null | undefined): string {
  if (!tipo) return "—";
  if (TIPOS[tipo]) return TIPOS[tipo];
  const conEspacios = tipo.replace(/_/g, " ").toLowerCase();
  return conEspacios.charAt(0).toUpperCase() + conEspacios.slice(1);
}

/** Para el verificador: todos los tipos con nombre propio. */
export const TIPOS_CON_NOMBRE = TIPOS;

/** El nombre de cada origen, para el filtro y la planilla. */
export const ETIQUETA_DE_ORIGEN: Record<string, string> = {
  aviso_automatico: "Aviso automático",
  campana: "Campaña del CRM",
  encuesta: "Encuesta",
  documento: "Documento",
  facturacion: "Facturación",
  fidelizacion: "Fidelización",
  acceso: "Acceso al sistema",
  suscripcion: "Suscripción de la clínica",
  interno: "Interno de la clínica",
  otro: "Sin clasificar",
};

/** El nombre de cada grupo. */
export const ETIQUETA_DE_GRUPO: Record<string, string> = {
  servicio: "Servicio",
  comercial: "Comercial",
  transaccional: "Transaccional",
  interno: "Interno",
};
