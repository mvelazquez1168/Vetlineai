import { Pool, PoolClient } from "pg";
import { config } from "./config";
import { enviarEmail, resendConfigurado, AdjuntoEmail } from "./email";
import { MarcaCorreo, resolverMarca } from "./marcaCorreo";
import {
  TIPOS_QUE_LA_LISTA_DE_PRUEBA_DESBLOQUEA,
  esDireccionDePrueba,
  veredictoDeDemostracion,
} from "./clinicaDemostracion";

// ---------------------------------------------------------------------
// Correos transaccionales — plantillas con identidad visual + registro
// de envíos (Paso 5: "cada envío queda registrado con destinatario,
// tipo, fecha y resultado").
//
// Los 4 correos de cobro (cobro_fallido, cuenta_suspendida,
// autorecarga_fallida, tarjeta_por_vencer — prompt_code_correos_y_logo)
// tienen un destinatario que es un veterinario, no un moroso: la mayoría
// de los fallos de cobro son inocentes (tarjeta vencida, saldo momentáneo,
// rechazo de seguridad del banco). Tono informativo, nunca conminatorio,
// UNA sola acción por correo, y en todos la aclaración de que el acceso a
// expedientes/agenda/recetas/informes NUNCA se interrumpe por un tema de
// pago — es lo que más ansiedad evita, sobre todo en cuenta_suspendida.
// ---------------------------------------------------------------------

type EjecutorSql = Pool | PoolClient;

export type TipoCorreo =
  | "invitacion_medico"
  | "prueba_por_terminar"
  | "prueba_terminada"
  | "recordatorio_eliminacion"
  | "verificacion_correo"
  | "cuenta_no_operativa"
  | "cobro_fallido"
  | "cuenta_suspendida"
  | "autorecarga_fallida"
  | "tarjeta_por_vencer"
  | "recordatorio_cita"
  | "desparasitacion_proxima"
  | "seguimiento_faltante"
  | "cuenta_suspendida_manual"
  | "entrada_ventana_cierre"
  | "recordatorio_cierre"
  | "cuenta_bloqueada"
  | "vacunacion_proxima"
  | "seguimiento_posterior_consulta"
  | "agenda_dia_siguiente"
  // Controlados (prompt 19 §8): el arqueo cerró con diferencia y la
  // dirección tiene que enterarse el mismo día.
  | "arqueo_con_diferencia"
  | "confirmacion_cita"
  | "cita_cancelada_o_reprogramada"
  | "informe_disponible"
  | "cumpleanos"
  | "saldo_proveedor_bajo"
  | "restablecimiento_contrasena"
  | "contrasena_cambiada"
  | "comprobante_electronico"
  | "receta_emitida"
  | "consentimiento_firmado"
  | "consentimiento_a_firmar"
  | "certificado_vacunas"
  | "resultado_laboratorio"
  // LOS TRES RECORDATORIOS COMERCIALES DEL CRM (prompt 14, §4). Son
  // promociones: salen apagados y la clínica los enciende en
  // Administración › Notificaciones.
  | "recompra_sugerida"
  | "preventivo_por_vencer"
  | "control_no_agendado"
  // LOS SEIS DE FIDELIZACION (prompt 15a). Los seis comparten la misma
  // forma de datos y la misma plantilla, con un titulo distinto cada
  // uno: el cuerpo lo escribe la CLINICA en la configuracion del
  // programa, con sus variables ya resueltas. Seis plantillas con el
  // mismo HTML y texto distinto serian seis copias del mismo layout.
  | "recuperacion_cliente"
  | "bienvenida_cliente"
  | "aniversario_cliente"
  | "cambio_etapa_vida"
  | "condolencia"
  | "encuesta_satisfaccion"
  | "recordatorio_saldo"
  // LOS CINCO DEL 15b. Comparten la misma forma de datos y la misma
  // plantilla que los seis del 15a, por el mismo motivo: el cuerpo lo
  // escribe la clinica y la plantilla solo lo envuelve. Cuatro son del
  // paquete prepagado y el quinto avisa a quien refirio que su
  // beneficio ya esta.
  | "paquete_saldo_bajo"
  | "paquete_por_vencer"
  | "paquete_sesion_programada"
  | "paquete_agotado"
  | "referido_premiado"
  // EL MENSAJE DE UNA OPORTUNIDAD (§2 del paquete de la noche del
  // 2026-11-30). Mismo molde que los de fidelizacion —la plantilla solo
  // envuelve el cuerpo— y por el mismo motivo: el texto lo escribe la
  // clinica, y acá se le agrega que el ASUNTO tambien.
  | "oportunidad_contacto"
  // EL RESUMEN DE PREVENTIVOS POR DUEÑO (recordatorios del arranque del
  // 16 de diciembre). REEMPLAZA a `vacunacion_proxima` y
  // `desparasitacion_proxima`, que mandaban un correo por aplicación:
  // medido en Medicavet, eran 1 569 correos el primer día a 429 dueños,
  // 3,7 por persona. Los dos tipos viejos siguen declarados porque hay
  // filas históricas que los nombran, pero ya nadie los emite.
  | "resumen_preventivos"
  // EL CÓDIGO DE ACCESO A LA APP DEL CLIENTE (fase 1).
  //
  // Es TRANSACCIONAL, y la distinción no es una etiqueta: no pasa por
  // `avisoActivo()` ni por `puedeEnviar()`, igual que la invitación de
  // un médico o el restablecimiento de una contraseña. El cliente lo
  // está esperando —lo pidió hace diez segundos— y frenarlo porque la
  // clínica apagó los recordatorios sería dejarlo afuera de su propia
  // app. Por eso tampoco lleva enlace de baja: no hay de qué darse de
  // baja.
  | "codigo_acceso_app"
  // LOS TRES DE LA FASE 2 de la app del cliente.
  //
  // `informe_disponible` ya existía y se reusa tal cual: es exactamente
  // el aviso de «la doctora publicó el resumen de su visita». Estos
  // tres no tenían equivalente.
  | "recordatorio_dosis"
  | "seguimiento_app"
  | "documento_compartido"
  // LOS SEIS DE LA FASE 3 — citas pedidas desde la app y el correo
  // nuevo. Ninguno reemplaza a los que ya hay: `confirmacion_cita` y
  // `cita_cancelada_o_reprogramada` siguen saliendo igual para las
  // citas que agenda la clínica. Estos son los que no existían porque
  // no existía el camino: la clínica nunca «recibía» un pedido.
  | "cita_solicitada"
  | "cita_confirmada_app"
  | "cita_rechazada_app"
  | "cita_otra_hora"
  | "solicitud_vencida"
  | "correo_nuevo_codigo";

/**
 * LOS CORREOS QUE SON PARA EL PERSONAL DE LA CLÍNICA, no para sus
 * clientes (punto 18, 2026-12-04).
 *
 * ---------------------------------------------------------------------
 * POR QUÉ ESTA LISTA EXISTE
 * ---------------------------------------------------------------------
 *
 * El 4 de diciembre, en la demostración, «¿Olvidó su contraseña?» no
 * mandó nada. La causa: el correo de restablecimiento pasaba por la
 * misma puerta que los avisos a los dueños de las mascotas, y esa puerta
 * estaba cerrada —`CORREOS_APAGADOS=1`, puesto para el arranque de
 * Medicavet del 16—. Apagar los avisos a los clientes dejó al personal
 * sin poder entrar al sistema.
 *
 * Son dos clases de correo con dos decisiones distintas detrás:
 *
 *   · AL CLIENTE —recordatorios, promociones, comprobantes— los decide
 *     la clínica, y durante el arranque están apagados a propósito;
 *   · AL PERSONAL —entrar al sistema, verificar la propia dirección,
 *     aceptar una invitación— son la llave de la puerta. Si no salen, la
 *     clínica no puede trabajar, y ninguna razón comercial justifica
 *     apagarlos.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ SON ESTOS CUATRO Y NO MÁS
 * ---------------------------------------------------------------------
 *
 * El criterio es estrecho a propósito: **sin este correo, alguien del
 * equipo no puede usar el sistema**. No entran los que son para el
 * personal pero solo informan —`agenda_dia_siguiente`,
 * `saldo_proveedor_bajo`, los de facturación de la suscripción—: si esos
 * esperan a que se enciendan los envíos, nadie queda afuera.
 *
 * Una lista más ancha convertiría `CORREOS_APAGADOS` en un interruptor
 * que no apaga casi nada, y entonces no serviría para lo que se creó.
 */
export const CORREOS_AL_PERSONAL: ReadonlySet<TipoCorreo> = new Set<TipoCorreo>([
  "restablecimiento_contrasena",
  "contrasena_cambiada",
  "verificacion_correo",
  "invitacion_medico",
]);

/** `true` si este tipo de correo es para el personal de la clínica. */
export function esCorreoAlPersonal(tipo: TipoCorreo): boolean {
  return CORREOS_AL_PERSONAL.has(tipo);
}

/**
 * LA COPIA OCULTA DE LA CLÍNICA (pedido del 14/12).
 *
 * Devuelve la dirección a la que va la copia oculta de este correo, o
 * `null` cuando no corresponde. Las tres razones para que no corresponda,
 * todas acá y no repartidas:
 *
 *  1. **No hay clínica.** Los correos de plataforma --el saldo del
 *     proveedor de IA, la invitación a una clínica nueva-- no son de
 *     nadie, y no hay casilla a la que copiarlos.
 *  2. **Es un correo al PERSONAL.** El restablecimiento de contraseña de
 *     la doctora no es asunto de la recepción, y una copia oculta de un
 *     correo con un enlace de un solo uso es un enlace de un solo uso en
 *     dos buzones. Se excluye por la misma lista que ya decide qué correos
 *     esquivan `CORREOS_APAGADOS`.
 *  3. **La clínica no la pidió.** Apagada por omisión.
 *
 * ES UNA FUNCIÓN Y NO UN `SELECT` ADENTRO DEL ENVÍO para que el
 * verificador pueda preguntarle lo mismo que le pregunta el envío. Un
 * criterio que solo existe adentro de una función de 200 líneas es un
 * criterio que no se puede probar sin mandar un correo.
 */
export async function copiaOcultaDeLaClinica(
  db: EjecutorSql,
  tenantId: string | null,
  tipo: TipoCorreo
): Promise<string | null> {
  if (!tenantId) return null;
  if (esCorreoAlPersonal(tipo)) return null;
  const r = await db.query<{ cco_activo: boolean; cco_email: string | null }>(
    `SELECT COALESCE(cco_activo, false) AS cco_activo, cco_email
       FROM configuracion_notificaciones WHERE tenant_id = $1`,
    [tenantId]
  );
  const f = r.rows[0];
  if (!f || !f.cco_activo || !f.cco_email) return null;
  return f.cco_email;
}

/**
 * LOS CORREOS CUYO ASUNTO LLEVA UN SECRETO, Y POR ESO NO SE GUARDA.
 *
 * ---------------------------------------------------------------------
 * EL DEFECTO QUE ESTO CIERRA, visto en producción el 5 de diciembre
 * ---------------------------------------------------------------------
 *
 * El punto 25 empezó a guardar el asunto de cada correo en
 * `correos_enviados.asunto`, para que el registro de envíos pueda decir
 * qué se mandó. Minutos después del despliegue, la primera fila del
 * registro era:
 *
 *     «289478 es su código de acceso»
 *
 * Es decir: **el código de acceso de un cliente, en claro, legible por
 * cualquiera del personal con `cliente.ver`**. El código es la llave de
 * la app —no hay contraseña— y vive diez minutos: diez minutos alcanzan
 * para entrar a ver el expediente de las mascotas de ese cliente.
 *
 * El asunto de estos tipos NO SE GUARDA. El registro muestra el nombre
 * del tipo —«Código de acceso a la app»—, que es lo que una persona
 * necesita saber («se le mandó el código»), sin el secreto.
 *
 * ---------------------------------------------------------------------
 * POR QUÉ UNA LISTA Y NO «NO GUARDAR NINGÚN ASUNTO»
 * ---------------------------------------------------------------------
 *
 * Porque el asunto es justamente lo que hace útil el registro en los
 * otros setenta tipos: «Recordatorio de la cita de Nube el martes» dice
 * qué se mandó, y el nombre del tipo no. Lo que hay que quitar es el
 * secreto, no la información.
 *
 * El criterio para entrar acá es estrecho: **el asunto contiene algo que
 * sirve para entrar al sistema**. Un enlace de restablecimiento o un
 * código de verificación cuentan; «Su comprobante electrónico» no.
 */
export const ASUNTO_CON_SECRETO: ReadonlySet<TipoCorreo> = new Set<TipoCorreo>([
  "codigo_acceso_app",
  "correo_nuevo_codigo",
  "verificacion_correo",
  "restablecimiento_contrasena",
]);
// `restablecer_contrasena` NO esta en la lista porque no es un tipo del
// codigo: el CHECK de la base lo admite por una fila vieja, y el tipo
// que el sistema manda hoy es `restablecimiento_contrasena`. Agregarlo
// seria declarar que protegemos algo que no existe.

/** `true` si el asunto de este tipo no se puede guardar. */
export function elAsuntoLlevaUnSecreto(tipo: string): boolean {
  return ASUNTO_CON_SECRETO.has(tipo as TipoCorreo);
}

/**
 * Lo que necesitan los seis correos de fidelizacion.
 *
 * EL CUERPO VIENE ARMADO. Lo escribio la clinica en la configuracion
 * del programa y el motor ya le resolvio las variables; la plantilla
 * solo lo envuelve. Es deliberado: el texto de un mensaje de
 * recuperacion es una decision de la clinica, no nuestra, y una
 * plantilla que lo reescriba le quitaria el control.
 */
export interface DatosFidelizacion {
  nombreCliente: string;
  nombrePaciente: string;
  cuerpo: string;
  enlace: string | null;
}

export interface DatosPlantilla {
  invitacion_medico: { nombreClinica: string; enlace: string; vigenciaDias: number; nombreMedico?: string | null };
  prueba_por_terminar: { diasRestantes: number; enlacePlanes: string };
  prueba_terminada: { fechaEliminacion: string; enlaceExportar: string; enlacePlanes: string };
  recordatorio_eliminacion: { fechaEliminacion: string; enlaceExportar: string; enlacePlanes: string };
  verificacion_correo: { nombreClinica: string; enlace: string; vigenciaHoras: number };
  cuenta_no_operativa: { nombreClinica: string; motivos: string[]; diasRestantes: number; enlace: string };
  cobro_fallido: {
    montoUsd: number;
    intentoNumero: number;
    esUltimoIntento: boolean;
    proximoIntentoFecha: string | null;
    enlace: string;
  };
  cuenta_suspendida: { montoUsd: number; enlace: string };
  autorecarga_fallida: { montoUsd: number; enlaceAutorecarga: string; enlaceRecargarManual: string };
  tarjeta_por_vencer: {
    marca: string | null;
    ultimos4: string | null;
    vencimiento: string;
    proximoCobroFecha: string | null;
    enlace: string;
  };
  recordatorio_cita: { nombrePaciente: string; fecha: string; hora: string; medicoNombre: string };
  desparasitacion_proxima: { nombrePaciente: string; fechaProxima: string };
  seguimiento_faltante: { nombrePaciente: string; estadoClinico: string };
  cuenta_suspendida_manual: { motivo: string | null; enlace: string };
  entrada_ventana_cierre: { fechaEliminacion: string; enlaceExportar: string; enlacePlanes: string };
  recordatorio_cierre: { fechaEliminacion: string; enlaceExportar: string; enlacePlanes: string };
  cuenta_bloqueada: { motivo: string | null; enlaceSoporte: string };
  vacunacion_proxima: { nombrePaciente: string; vacuna: string; fechaProxima: string };
  seguimiento_posterior_consulta: { nombrePaciente: string };
  agenda_dia_siguiente: { fecha: string; citas: { hora: string; pacienteNombre: string; motivoConsulta: string | null }[] };
  arqueo_con_diferencia: {
    cuando: string;
    quienConto: string | null;
    testigo: string | null;
    diferencias: Array<{
      producto: string;
      lote: string | null;
      libro: number;
      contado: number;
      unidad: string;
      justificacion: string | null;
    }>;
  };
  confirmacion_cita: { nombrePaciente: string; fecha: string; hora: string; medicoNombre: string };
  cita_cancelada_o_reprogramada: {
    nombrePaciente: string;
    fechaOriginal: string;
    horaOriginal: string;
    reprogramada: boolean;
    fechaNueva?: string;
    horaNueva?: string;
  };
  informe_disponible: { nombrePaciente: string };
  // El comprobante electrónico que se le manda al receptor con su PDF y
  // su XML adjuntos. `estadoHacienda` va en el cuerpo a propósito: un
  // comprobante todavía no aceptado es válido para el cliente, pero si
  // Hacienda lo rechaza después hay que poder rastrear qué se le dijo.
  // La receta de la atencion, con su PDF adjunto (prompt 07c). El
  // cuerpo NO repite la posologia: esta en el PDF, que es el documento
  // que el propietario lleva a la farmacia, y dos copias del mismo
  // texto son dos textos que un dia dicen cosas distintas.
  receta_emitida: {
    nombrePaciente: string;
    medicoNombre: string;
    fecha: string;
    lineas: number;
  };
  // El consentimiento firmado que se le manda al cliente (corrección de
  // firmas, 2026-11-27). El cuerpo NO repite el texto del
  // consentimiento: está en el PDF, que es el documento que vale, y dos
  // copias del mismo texto son dos textos que un día dicen distinto.
  consentimiento_firmado: {
    nombrePaciente: string;
    titulo: string;
    fecha: string;
  };
  // EL RESULTADO DEL LABORATORIO, EN LENGUAJE SIMPLE. El texto lo
  // escribió el modelo, lo REVISÓ EL MÉDICO y el médico decidió
  // publicarlo: acá no se genera nada ni se reescribe nada, se manda lo
  // que quedó aprobado.
  resultado_laboratorio: {
    nombrePaciente: string;
    texto: string;
  };
  // LOS TRES DEL CRM. Los tres llevan el nombre de la mascota y el
  // motivo concreto: «se le acaba el alimento» sin decir cuál ni cuándo
  // es un mensaje que el dueño no puede usar.
  recompra_sugerida: {
    nombrePaciente: string;
    producto: string;
    seAcaba: string;
  };
  preventivo_por_vencer: {
    nombrePaciente: string;
    que: string;
    vence: string;
  };
  control_no_agendado: {
    nombrePaciente: string;
    propuesto: string;
    motivo: string | null;
  };
  // LOS SEIS DE FIDELIZACION comparten forma: el cuerpo ya viene
  // armado por el programa, con sus variables resueltas, y el enlace
  // —cuando lo hay— es el de la pagina publica por token.
  paquete_saldo_bajo: DatosFidelizacion;
  paquete_por_vencer: DatosFidelizacion;
  paquete_sesion_programada: DatosFidelizacion;
  paquete_agotado: DatosFidelizacion;
  referido_premiado: DatosFidelizacion;
  // El asunto viaja con los datos porque lo escribe la clinica, a
  // diferencia de los de fidelizacion, donde el titulo es fijo por tipo.
  oportunidad_contacto: DatosFidelizacion & { asunto: string };
  recuperacion_cliente: DatosFidelizacion;
  bienvenida_cliente: DatosFidelizacion;
  aniversario_cliente: DatosFidelizacion;
  cambio_etapa_vida: DatosFidelizacion;
  condolencia: DatosFidelizacion;
  encuesta_satisfaccion: DatosFidelizacion;
  // EL CERTIFICADO DE VACUNAS. El cuerpo NO repite la lista de dosis:
  // está en el PDF, que es el documento que vale. Lo que sí lleva es el
  // enlace de verificación, porque quien recibe el certificado —un
  // hotel, una guardería, una aduana— necesita poder comprobarlo sin
  // llamar a la clínica.
  certificado_vacunas: {
    nombrePaciente: string;
    enlace: string;
  };
  // El enlace de la firma a distancia. El código va en el MISMO
  // mensaje: el segundo factor acá no es «otro dispositivo», es «el
  // dueño del número».
  consentimiento_a_firmar: {
    nombrePaciente: string;
    titulo: string;
    enlace: string;
    codigo: string;
    horas: number;
  };
  comprobante_electronico: {
    tipoComprobanteNombre: string;
    consecutivo: string;
    clave: string;
    total: string;
    moneda: string;
    fecha: string;
    estadoHacienda: string;
  };
  cumpleanos: { nombrePaciente: string };
  // EL RECORDATORIO DE SALDO (prompt 10a, §4). Cobranza amable: dice
  // cuánto y desde cuándo, y no amenaza. Un recordatorio que amenaza al
  // cliente de una veterinaria le cuesta a la clínica el cliente y la
  // mascota.
  recordatorio_saldo: {
    saldo: string;
    moneda: string;
    facturas: number;
    masAntigua: string | null;
    mensajeDeLaClinica: string | null;
  };
  saldo_proveedor_bajo: { saldoUsd: number; umbralUsd: number };
  restablecimiento_contrasena: { nombre: string | null; enlace: string; vigenciaMinutos: number };
  contrasena_cambiada: { nombre: string | null; fecha: string };
  /**
   * EL RESUMEN DE PREVENTIVOS: UN CORREO, TODAS SUS MASCOTAS.
   *
   * `pendientes` son frases ya armadas («la vacuna múltiple, vencida
   * desde el 3 de marzo de 2026») y no datos crudos. El motivo: quién
   * decide cómo se dice que algo está atrasado es el módulo que conoce
   * la regla —`vencimientoDe()`, el subtipo, la serie—, no la
   * plantilla. Una plantilla que reconstruya la frase a partir de
   * fechas y tipos sería el segundo lugar donde vive la regla.
   *
   * `esPrimerContacto` cambia el arranque del mensaje: la primera vez,
   * presenta que la clínica cambió de sistema. Después, no — nadie
   * quiere leer la misma presentación cada vez.
   */
  resumen_preventivos: {
    nombreCliente: string;
    nombreClinica: string;
    telefonoClinica: string | null;
    mascotas: Array<{ nombre: string; pendientes: string[] }>;
    esPrimerContacto: boolean;
  };
  /**
   * El código de 6 dígitos de la app del cliente.
   *
   * `minutos` viaja como dato y no está escrito en la plantilla porque
   * el vencimiento lo fija el módulo de sesión: si algún día deja de
   * ser diez, el correo no puede seguir diciendo diez.
   *
   * NO LLEVA BOTÓN NI ENLACE, y es deliberado: un correo de acceso con
   * un enlace en el que hay que tocar es un correo de acceso que se
   * puede suplantar. El cliente ya tiene la app abierta esperando el
   * número — lo único que necesita es el número.
   */
  codigo_acceso_app: {
    codigo: string;
    minutos: number;
    nombreClinica: string;
  };
  /**
   * El código para confirmar un correo NUEVO (fase 3).
   *
   * Es otro tipo y no `codigo_acceso_app` aunque se parezcan: este va
   * a una dirección que todavía NO es la del cliente, dice otra cosa
   * —«alguien pidió cambiar el correo de su cuenta»— y si llegó por
   * error a una casilla ajena, el texto tiene que dejar claro que no
   * hay que hacer nada.
   */
  correo_nuevo_codigo: {
    nombreCliente: string;
    codigo: string;
    minutos: number;
  };
  /** A la clínica: un cliente pidió una hora y hay que contestarle. */
  cita_solicitada: {
    nombreCliente: string;
    nombrePaciente: string;
    servicio: string;
    fecha: string;
    hora: string;
    enlace: string;
  };
  /** Al cliente: recepción le confirmó la hora que pidió. */
  cita_confirmada_app: {
    nombreCliente: string;
    nombrePaciente: string;
    fecha: string;
    hora: string;
    medico: string | null;
    enlace: string;
  };
  /** Al cliente: esa hora no se pudo, con el motivo de la clínica. */
  cita_rechazada_app: {
    nombreCliente: string;
    nombrePaciente: string;
    fecha: string;
    hora: string;
    motivo: string | null;
    enlace: string;
  };
  /** Al cliente: la clínica le propone otra hora. */
  cita_otra_hora: {
    nombreCliente: string;
    nombrePaciente: string;
    fechaPedida: string;
    horaPedida: string;
    fechaPropuesta: string;
    horaPropuesta: string;
    enlace: string;
  };
  /** Al cliente: nadie contestó a tiempo y la hora se soltó. */
  solicitud_vencida: {
    nombreCliente: string;
    nombrePaciente: string;
    fecha: string;
    hora: string;
    enlace: string;
  };
  /**
   * Las dosis que quedan por dar hoy.
   *
   * `dosis` son frases ya armadas («Meloxicam a las 8:00, para Toby»),
   * por el mismo motivo que `resumen_preventivos`: quién sabe cómo se
   * dice una pauta es el módulo que conoce la receta, no la plantilla.
   */
  recordatorio_dosis: {
    nombreCliente: string;
    dosis: string[];
    enlace: string;
  };
  seguimiento_app: {
    nombrePaciente: string;
    diasDesdeLaVisita: number;
    enlace: string;
  };
  documento_compartido: {
    nombrePaciente: string;
    nombreDocumento: string;
    mensaje: string | null;
    enlace: string;
  };
}

// ---------------------------------------------------------------------
// LOS CORREOS QUE LLEVAN ENLACE DE BAJA
// ---------------------------------------------------------------------
//
// HASTA HOY NO HABÍA NINGUNO. Se buscó en todo el repositorio:
// `crm_palabras_baja` es para cuando el cliente escribe «baja» por
// WhatsApp, y para el correo no existía nada. Un recordatorio que el
// cliente no puede cortar no es un recordatorio, es correo no
// solicitado.
//
// LA REGLA PARA ESTA LISTA: entra lo que la clínica manda **porque
// quiere acordarse del cliente** —recordatorios, promociones,
// fidelización—. No entra lo que el cliente **está esperando**: su
// comprobante, su receta, su resultado de laboratorio, su certificado,
// el consentimiento que tiene que firmar, el saldo que debe. De eso no
// se puede dar de baja a nadie, y ofrecerlo sería mentirle.
//
// Tres exclusiones que conviene leer explicadas, porque podrían parecer
// recordatorios:
//
//   · `condolencia`: un enlace de «dejar de recibir avisos» abajo de un
//     mensaje de condolencia es la clase de detalle que una clínica no
//     se perdona;
//   · `recordatorio_saldo`: avisar de una deuda no es opcional;
//   · `agenda_dia_siguiente` y `seguimiento_faltante`: van al MÉDICO de
//     la clínica, no al cliente. Un empleado no se da de baja de su
//     trabajo.
//
// Los dos tipos viejos de preventivo están en la lista aunque ya no se
// emitan: si algún día alguien los vuelve a usar, lo hace con enlace.
// ---------------------------------------------------------------------
export const LLEVA_ENLACE_DE_BAJA: ReadonlySet<TipoCorreo> = new Set<TipoCorreo>([
  // El recordatorio de dosis SÍ lleva enlace de baja: es un aviso
  // repetido que la clínica manda, y el cliente tiene que poder
  // cortarlo. Los otros dos de la fase 2 NO: el seguimiento es una
  // pregunta que el cliente contesta una vez, y el documento es algo
  // que está esperando. De eso no se da de baja a nadie.
  "recordatorio_dosis",
  "resumen_preventivos",
  "vacunacion_proxima",
  "desparasitacion_proxima",
  "recordatorio_cita",
  "cumpleanos",
  "seguimiento_posterior_consulta",
  "recompra_sugerida",
  "preventivo_por_vencer",
  "control_no_agendado",
  "oportunidad_contacto",
  "recuperacion_cliente",
  "bienvenida_cliente",
  "aniversario_cliente",
  "cambio_etapa_vida",
  "encuesta_satisfaccion",
]);

// Escapa lo que se interpola en el HTML desde un dato del tenant (hoy:
// su nombre, en el encabezado y en el pie). El resto de las plantillas
// interpola datos clínicos con la misma exposición, pero eso es
// preexistente y ajeno a este cambio — acá se escapa lo que este cambio
// introduce.
function esc(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Encabezado claro y neutro, con el logo haciendo el trabajo — decisión
// explícita del usuario sobre el criterio 1/3/4 del prompt: en correo un
// encabezado claro se lee mejor que una banda de color, y sin color de
// marca no hace falta ni un campo nuevo en `tenants` ni un cálculo de
// contraste. Si algún día el producto tiene color de marca en la
// interfaz, se suma acá.
//
// Tres detalles que no son cosméticos:
//   - `alt` con el nombre: la mayoría de los clientes de correo bloquea
//     imágenes por omisión, y ahí el texto alternativo ES el encabezado.
//     Va estilado para que en ese caso se lea como un título y no como
//     una etiqueta rota.
//   - sin logo cargado, el nombre en texto, nunca un hueco.
//   - la URL del logo no lleva ningún dato del destinatario (ver
//     marcaCorreo.ts): un intermediario que la vea no aprende nada.
//
// El tamaño va con ancho Y alto explícitos, ya escalados dentro de la
// caja por marcaCorreo.ts a partir de las dimensiones reales del archivo.
// El logo lo sube la clínica y puede tener cualquier proporción: con solo
// el alto fijo, un logo apaisado (12:1 y peores existen) se pasa del
// ancho del cuerpo. Acotar con `max-width` no alcanza porque Outlook lo
// ignora — usa el motor de Word, que respeta los atributos width/height y
// poco más. Dando los dos números escalados a la misma proporción, el
// logo queda acotado en todos los clientes y no se deforma en ninguno.
function encabezado(marca: MarcaCorreo): string {
  if (marca.logoUrl && marca.logoTamano) {
    const { width, height } = marca.logoTamano;
    return `<img src="${esc(marca.logoUrl)}" alt="${esc(marca.nombre)}" width="${width}" height="${height}" style="display:block;width:${width}px;height:${height}px;max-width:100%;border:0;font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:bold;color:#1f2937;text-decoration:none;">`;
  }
  return `<span style="font-size:18px;font-weight:bold;color:#1f2937;">${esc(marca.nombre)}</span>`;
}

// El pie va SOLO en los correos con marca del comercio, y no es marca:
// es honestidad y protección. Si el destinatario responde, reclama o
// denuncia el correo como no deseado, tiene que poder saber quién es
// quién; y ante una queja por correo no solicitado, que la plataforma
// esté identificada nos cubre. En los correos de plataforma sería
// redundante — el encabezado ya somos nosotros.
function pie(marca: MarcaCorreo, enlaceBaja?: string | null): string {
  // EL ENLACE DE BAJA VA EN EL PIE Y NO EN EL CUERPO, y va en los dos
  // casos de marca. Si alguna vez un correo de plataforma necesitara
  // enlace de baja, lo tendría: condicionarlo a `esComercio` ataría una
  // cosa (quién firma) a otra (si se puede cortar).
  const baja = enlaceBaja
    ? `
        <tr><td style="padding:12px 32px 0;text-align:center;">
          <a href="${enlaceBaja}" style="font-size:11px;color:#9ca3af;line-height:1.5;">Dejar de recibir estos avisos</a>
        </td></tr>`
    : "";
  if (!marca.esComercio) return baja;
  return `
        <tr><td style="padding:16px 32px 0;text-align:center;">
          <span style="font-size:11px;color:#9ca3af;line-height:1.5;">Enviado por ${esc(marca.nombre)} a través de Vetline Ai.</span>
        </td></tr>${baja}`;
}

// Layout único para las dos categorías (decisión del usuario): lo único
// que cambia entre una y otra es qué marca entra en el encabezado y si
// lleva pie. El botón sigue en el azul del producto porque hoy ningún
// correo con marca de comercio tiene botón — los 10 son informativos —;
// si alguna vez lo tuviera, `esComercio` lo baja a un neutro oscuro en
// vez de teñir de azul nuestro un correo que dice ser de la clínica.
function envolver(
  marca: MarcaCorreo,
  tituloInterno: string,
  cuerpoHtml: string,
  boton?: { texto: string; enlace: string },
  enlaceBaja?: string | null
): string {
  const colorTitulo = marca.esComercio ? "#1f2937" : "#1e3a5f";
  const colorBoton = marca.esComercio ? "#1f2937" : "#1e3a5f";
  const botonHtml = boton
    ? `
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:24px;">
            <tr><td style="border-radius:8px;background-color:${colorBoton};">
              <a href="${boton.enlace}" style="display:inline-block;padding:12px 24px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;">${boton.texto}</a>
            </td></tr>
          </table>`
    : "";

  return `<!DOCTYPE html>
<html lang="es">
<body style="margin:0;padding:0;background-color:#f4f5f7;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f5f7;padding:32px 0;">
    <tr><td align="center">
      <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="width:480px;max-width:100%;">
        <tr><td style="background-color:#ffffff;border-radius:12px 12px 0 0;border-bottom:1px solid #e5e7eb;padding:20px 32px;">
          ${encabezado(marca)}
        </td></tr>
        <tr><td style="background-color:#ffffff;border-radius:0 0 12px 12px;padding:32px;">
          <h1 style="font-size:18px;color:${colorTitulo};margin:0 0 16px;">${tituloInterno}</h1>
          <div style="font-size:14px;color:#333333;line-height:1.6;">${cuerpoHtml}</div>${botonHtml}
        </td></tr>${pie(marca, enlaceBaja)}
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export function construirCorreo<T extends TipoCorreo>(
  tipo: T,
  datos: DatosPlantilla[T],
  marca: MarcaCorreo,
  /**
   * El enlace para dejar de recibir estos avisos.
   *
   * OBLIGATORIO para los tipos de `LLEVA_ENLACE_DE_BAJA`, y la función
   * se niega a armar el correo sin él. Es deliberado que FALLE y no que
   * mande el correo sin enlace: un recordatorio sin forma de cortarlo es
   * exactamente el defecto que esto viene a cerrar, y un `console.warn`
   * lo dejaría salir igual.
   *
   * Lo arma `enviarNotificacionPorCorreo`, que es el único lugar del
   * sistema que sabe a qué dueño va el aviso.
   */
  opciones?: { enlaceBaja?: string | null }
): { asunto: string; texto: string; html: string } {
  if (LLEVA_ENLACE_DE_BAJA.has(tipo) && !opciones?.enlaceBaja) {
    throw new Error(
      `El correo «${tipo}» es un recordatorio al cliente y no se puede armar sin enlace de baja. ` +
        `Se emite por enviarNotificacionPorCorreo, que lo arma; si estás llamando a construirCorreo ` +
        `directo, pasale opciones.enlaceBaja.`
    );
  }
  const enlaceBaja = opciones?.enlaceBaja ?? null;
  // Los dos envoltorios que usan los 27 casos de abajo, cerrados sobre la
  // marca de este envío — así el switch no tiene que arrastrar `marca`
  // caso por caso. `envolverLayoutInformativo` es la variante sin botón:
  // muchos avisos al tutor no tienen un enlace natural al que mandarlo
  // y forzar un botón a un enlace inventado sería peor que no tener
  // botón.
  //
  // ESO CAMBIÓ EN PARTE: desde la app del cliente SÍ hay a dónde
  // mandarlo —`/c/<clínica>/...`— y los avisos de la fase 3 usan
  // `envolverLayout` con su botón. El decía «no hay portal del
  // propietario», y lo hay desde la fase 1.
  const envolverLayout = (titulo: string, cuerpo: string, textoBoton: string, enlace: string) =>
    envolver(marca, titulo, cuerpo, { texto: textoBoton, enlace }, enlaceBaja);
  const envolverLayoutInformativo = (titulo: string, cuerpo: string) =>
    envolver(marca, titulo, cuerpo, undefined, enlaceBaja);

  switch (tipo) {
    case "invitacion_medico": {
      const d = datos as DatosPlantilla["invitacion_medico"];
      const saludo = d.nombreMedico ? `Hola ${d.nombreMedico},` : "¡Hola!";
      const cuerpo =
        `<p>${saludo}</p>` +
        `<p>${d.nombreClinica} le invitó a sumarse como médico veterinario en Vetline Ai.</p>` +
        `<p>El enlace es válido por ${d.vigenciaDias} días.</p>`;
      return {
        asunto: `Le invitaron a trabajar con ${d.nombreClinica} en Vetline Ai`,
        texto:
          `${saludo} ${d.nombreClinica} le invitó a sumarse como médico veterinario en Vetline Ai. ` +
          `Complete su alta en el siguiente enlace (válido por ${d.vigenciaDias} días): ${d.enlace}`,
        html: envolverLayout("Le invitaron a Vetline Ai", cuerpo, "Completar mi alta", d.enlace),
      };
    }
    case "prueba_por_terminar": {
      const d = datos as DatosPlantilla["prueba_por_terminar"];
      const dias = d.diasRestantes === 1 ? "1 día" : `${d.diasRestantes} días`;
      const cuerpo = `<p>Su período de prueba en Vetline Ai termina en ${dias}. Elija un plan para seguir generando con IA sin interrupciones.</p>`;
      return {
        asunto: `Su prueba en Vetline Ai termina en ${dias}`,
        texto: `Su período de prueba termina en ${dias}. Elija un plan para seguir usando Vetline Ai sin interrupciones: ${d.enlacePlanes}`,
        html: envolverLayout("Su prueba está por terminar", cuerpo, "Elegir un plan", d.enlacePlanes),
      };
    }
    case "prueba_terminada": {
      const d = datos as DatosPlantilla["prueba_terminada"];
      const cuerpo =
        `<p>Su período de prueba terminó. Los datos de su clínica se eliminan el <strong>${d.fechaEliminacion}</strong> si no elige un plan antes.</p>` +
        `<p>Mientras tanto puede seguir consultando sus casos y <a href="${d.enlaceExportar}">exportar toda su información</a>.</p>`;
      return {
        asunto: "Su período de prueba en Vetline Ai terminó",
        texto:
          `Su período de prueba terminó. Los datos de su clínica se eliminan el ${d.fechaEliminacion} si no elige un plan antes. ` +
          `Puede exportar su información en ${d.enlaceExportar} o elegir un plan en ${d.enlacePlanes}.`,
        html: envolverLayout("Su prueba terminó", cuerpo, "Elegir un plan", d.enlacePlanes),
      };
    }
    case "recordatorio_eliminacion": {
      const d = datos as DatosPlantilla["recordatorio_eliminacion"];
      const cuerpo =
        `<p>En pocos días vamos a eliminar definitivamente los datos de su clínica en Vetline Ai, el <strong>${d.fechaEliminacion}</strong>.</p>` +
        `<p>Si todavía no <a href="${d.enlaceExportar}">exportó su información</a>, hágalo antes de esa fecha.</p>`;
      return {
        asunto: "Últimos días antes de eliminar los datos de su clínica",
        texto:
          `En pocos días vamos a eliminar definitivamente los datos de su clínica, el ${d.fechaEliminacion}. ` +
          `Exporte su información en ${d.enlaceExportar} o elija un plan en ${d.enlacePlanes} antes de esa fecha.`,
        html: envolverLayout("Últimos días antes de eliminar sus datos", cuerpo, "Exportar mis datos", d.enlaceExportar),
      };
    }
    case "verificacion_correo": {
      const d = datos as DatosPlantilla["verificacion_correo"];
      const cuerpo =
        `<p>Confirme que este es el correo de acceso de ${d.nombreClinica} en Vetline Ai.</p>` +
        `<p>El enlace es válido por ${d.vigenciaHoras} horas. Hasta que lo confirme, su crédito de prueba queda retenido — el resto del producto sigue disponible.</p>`;
      return {
        asunto: "Confirme su correo en Vetline Ai",
        texto:
          `Confirme que este es el correo de acceso de ${d.nombreClinica} en Vetline Ai. ` +
          `El enlace es válido por ${d.vigenciaHoras} horas: ${d.enlace}`,
        html: envolverLayout("Confirme su correo", cuerpo, "Confirmar mi correo", d.enlace),
      };
    }
    case "cuenta_no_operativa": {
      const d = datos as DatosPlantilla["cuenta_no_operativa"];
      const listaMotivos = d.motivos.map((m) => `<li>${m}</li>`).join("");
      const cuerpo =
        `<p>${d.nombreClinica} todavía no está operativa en Vetline Ai:</p>` +
        `<ul>${listaMotivos}</ul>` +
        `<p>Si en ${d.diasRestantes} días sigue así, la cuenta entra en ventana de eliminación, igual que una prueba vencida.</p>`;
      return {
        asunto: `${d.nombreClinica} todavía no está operativa en Vetline Ai`,
        texto:
          `${d.nombreClinica} todavía no está operativa: ${d.motivos.join("; ")}. ` +
          `Si en ${d.diasRestantes} días sigue así, la cuenta entra en ventana de eliminación. Resolvelo en ${d.enlace}`,
        html: envolverLayout("Su clínica todavía no está operativa", cuerpo, "Resolverlo ahora", d.enlace),
      };
    }
    case "cobro_fallido": {
      const d = datos as DatosPlantilla["cobro_fallido"];
      const monto = `USD ${d.montoUsd.toFixed(2)}`;
      const parrafoServicio = `<p>Mientras tanto, su clínica sigue funcionando con normalidad: el acceso a expedientes, agenda, recetas e informes nunca se interrumpe por un tema de pago.</p>`;
      if (d.esUltimoIntento) {
        const cuerpo =
          `<p>No pudimos procesar el cobro de su suscripción por ${monto}.</p>` +
          `<p><strong>Este es el último intento antes de suspender la cuenta.</strong> Si tampoco procede, su cuenta quedará suspendida: no se le otorgará el crédito del período nuevo, pero el saldo que ya tiene — incluido el comprado — sigue disponible, y el acceso a expedientes, agenda, recetas e informes no se interrumpe.</p>` +
          `<p>Revise o actualice su medio de pago para evitarlo.</p>`;
        return {
          asunto: `Último intento de cobro — ${monto}`,
          texto:
            `No pudimos procesar el cobro de su suscripción por ${monto}. Este es el último intento antes de suspender la cuenta: ` +
            `si tampoco procede, no se otorgará el crédito del período nuevo, pero su saldo actual y el acceso a expedientes, agenda, recetas e informes siguen disponibles. ` +
            `Revise su medio de pago: ${d.enlace}`,
          html: envolverLayout("No pudimos procesar su cobro", cuerpo, "Revisar medio de pago", d.enlace),
        };
      }
      const cuerpo =
        `<p>No pudimos procesar el cobro de su suscripción por ${monto}.</p>` +
        `<p>Vamos a reintentarlo automáticamente${d.proximoIntentoFecha ? ` el <strong>${d.proximoIntentoFecha}</strong>` : " en los próximos días"}.</p>` +
        parrafoServicio +
        `<p>Si quiere, puede revisar o actualizar su medio de pago desde ahora.</p>`;
      return {
        asunto: `No pudimos procesar el cobro de su suscripción — ${monto}`,
        texto:
          `No pudimos procesar el cobro de su suscripción por ${monto}. Vamos a reintentarlo automáticamente` +
          `${d.proximoIntentoFecha ? ` el ${d.proximoIntentoFecha}` : " en los próximos días"}. ` +
          `Su clínica sigue funcionando con normalidad mientras tanto. Revise su medio de pago: ${d.enlace}`,
        html: envolverLayout("No pudimos procesar su cobro", cuerpo, "Revisar medio de pago", d.enlace),
      };
    }
    case "cuenta_suspendida": {
      const d = datos as DatosPlantilla["cuenta_suspendida"];
      const monto = `USD ${d.montoUsd.toFixed(2)}`;
      const cuerpo =
        `<p>Después de varios intentos, no pudimos procesar el cobro de su suscripción por ${monto} y su cuenta quedó suspendida.</p>` +
        `<p>Qué significa concretamente:</p>` +
        `<ul>` +
        `<li>No se otorga el crédito del período nuevo.</li>` +
        `<li>El saldo que ya tenías — incluido el comprado — sigue disponible y utilizable.</li>` +
        `<li>El acceso a expedientes, agenda, recetas e informes ya generados sigue completo.</li>` +
        `</ul>` +
        `<p>Un cobro exitoso reactiva su suscripción de inmediato y otorga el crédito pendiente.</p>`;
      return {
        asunto: "Su cuenta en Vetline Ai quedó suspendida",
        texto:
          `Después de varios intentos no pudimos procesar el cobro de su suscripción por ${monto} y su cuenta quedó suspendida. ` +
          `No se otorga el crédito del período nuevo, pero su saldo existente y el acceso a expedientes, agenda, recetas e informes siguen disponibles. ` +
          `Actualice su medio de pago para reactivar: ${d.enlace}`,
        html: envolverLayout("Su cuenta quedó suspendida", cuerpo, "Actualizar medio de pago", d.enlace),
      };
    }
    case "autorecarga_fallida": {
      const d = datos as DatosPlantilla["autorecarga_fallida"];
      const monto = `USD ${d.montoUsd.toFixed(2)}`;
      const cuerpo =
        `<p>La recarga automática de crédito por ${monto} no se pudo procesar.</p>` +
        `<p>No la vamos a reintentar sola: insistir con un cargo que ya fue rechazado puede hacer que su banco bloquee la tarjeta.</p>` +
        `<p>Su saldo actual sigue disponible. Puede recargar manualmente ahora, o <a href="${d.enlaceAutorecarga}">actualizar su medio de pago</a> para que la próxima autorecarga funcione.</p>`;
      return {
        asunto: `No se pudo procesar la autorecarga — ${monto}`,
        texto:
          `La recarga automática de crédito por ${monto} no se pudo procesar y no se va a reintentar sola (para evitar que su banco bloquee la tarjeta). ` +
          `Su saldo actual sigue disponible. Recargue manualmente en ${d.enlaceRecargarManual} o actualice su medio de pago en ${d.enlaceAutorecarga}`,
        html: envolverLayout("No se pudo procesar la autorecarga", cuerpo, "Recargar manualmente", d.enlaceRecargarManual),
      };
    }
    case "tarjeta_por_vencer": {
      const d = datos as DatosPlantilla["tarjeta_por_vencer"];
      const tarjeta = d.marca && d.ultimos4 ? `${d.marca} terminada en ${d.ultimos4}` : "su tarjeta registrada";
      const cuerpo =
        `<p>${tarjeta[0].toUpperCase()}${tarjeta.slice(1)} vence en ${d.vencimiento}.</p>` +
        `<p>${d.proximoCobroFecha ? `Su próximo cobro previsto es el <strong>${d.proximoCobroFecha}</strong>.` : "Registrá una tarjeta nueva antes de su próximo cobro."} Renovala antes para que ese cobro no falle.</p>`;
      return {
        asunto: `${tarjeta[0].toUpperCase()}${tarjeta.slice(1)} vence pronto`,
        texto:
          `${tarjeta} vence en ${d.vencimiento}. ` +
          `${d.proximoCobroFecha ? `Su próximo cobro previsto es el ${d.proximoCobroFecha}. ` : ""}` +
          `Registrá una tarjeta nueva antes para que ese cobro no falle: ${d.enlace}`,
        html: envolverLayout("Su tarjeta vence pronto", cuerpo, "Registrar tarjeta nueva", d.enlace),
      };
    }
    case "recordatorio_cita": {
      const d = datos as DatosPlantilla["recordatorio_cita"];
      const cuerpo = `<p>Le recordamos la cita de ${d.nombrePaciente} el ${d.fecha} a las ${d.hora} con ${d.medicoNombre}.</p>`;
      return {
        asunto: `Recordatorio de cita — ${d.nombrePaciente}`,
        texto: `Le recordamos la cita de ${d.nombrePaciente} el ${d.fecha} a las ${d.hora} con ${d.medicoNombre}.`,
        html: envolverLayoutInformativo("Recordatorio de cita", cuerpo),
      };
    }
    case "desparasitacion_proxima": {
      const d = datos as DatosPlantilla["desparasitacion_proxima"];
      const cuerpo = `<p>La próxima desparasitación de ${d.nombrePaciente} está recomendada para el ${d.fechaProxima}.</p>`;
      return {
        asunto: `Desparasitación próxima — ${d.nombrePaciente}`,
        texto: `La próxima desparasitación de ${d.nombrePaciente} está recomendada para el ${d.fechaProxima}.`,
        html: envolverLayoutInformativo("Desparasitación próxima", cuerpo),
      };
    }
    case "seguimiento_faltante": {
      const d = datos as DatosPlantilla["seguimiento_faltante"];
      const cuerpo =
        `<p>El caso de ${d.nombrePaciente} está en estado clínico "${d.estadoClinico}" y no tiene ` +
        `ninguna cita futura agendada — considerá programar un seguimiento.</p>`;
      return {
        asunto: `Seguimiento pendiente — ${d.nombrePaciente}`,
        texto:
          `El caso de ${d.nombrePaciente} está en estado clínico "${d.estadoClinico}" y no tiene ` +
          `ninguna cita futura agendada — considerá programar un seguimiento.`,
        html: envolverLayoutInformativo("Seguimiento pendiente", cuerpo),
      };
    }
    case "vacunacion_proxima": {
      const d = datos as DatosPlantilla["vacunacion_proxima"];
      const cuerpo = `<p>La próxima vacuna de ${d.nombrePaciente} (${d.vacuna}) está recomendada para el ${d.fechaProxima}.</p>`;
      return {
        asunto: `Vacunación próxima — ${d.nombrePaciente}`,
        texto: `La próxima vacuna de ${d.nombrePaciente} (${d.vacuna}) está recomendada para el ${d.fechaProxima}.`,
        html: envolverLayoutInformativo("Vacunación próxima", cuerpo),
      };
    }
    // prompt_code_notificaciones_pendientes.md, Parte B2 — "de cortesía",
    // al tutor. NO confundir con seguimiento_faltante, que es una alerta
    // interna al médico por severidad clínica; este pregunta cómo
    // evolucionó, sin ningún dato clínico.
    case "seguimiento_posterior_consulta": {
      const d = datos as DatosPlantilla["seguimiento_posterior_consulta"];
      const cuerpo = `<p>Esperamos que ${d.nombrePaciente} esté evolucionando bien. Si notás algo que le preocupe, no dudes en contactarnos.</p>`;
      return {
        asunto: `¿Cómo sigue ${d.nombrePaciente}?`,
        texto: `Esperamos que ${d.nombrePaciente} esté evolucionando bien. Si notás algo que le preocupe, no dudes en contactarnos.`,
        html: envolverLayoutInformativo(`¿Cómo sigue ${d.nombrePaciente}?`, cuerpo),
      };
    }
    case "arqueo_con_diferencia": {
      const d = datos as DatosPlantilla["arqueo_con_diferencia"];
      const filas = d.diferencias
        .map(
          (x) =>
            `<li><strong>${x.producto}</strong>${x.lote ? ` · lote ${x.lote}` : ""}: el libro dice ${
              x.libro
            } ${x.unidad} y se contaron ${x.contado} ${x.unidad}${
              x.justificacion ? ` — ${x.justificacion}` : ""
            }</li>`
        )
        .join("");
      const cuerpo =
        `<p>El arqueo de medicamentos controlados del ${d.cuando} cerró con ` +
        `${d.diferencias.length} diferencia(s).</p><ul>${filas}</ul>` +
        `<p>Contó ${d.quienConto ?? "—"}, con ${d.testigo ?? "—"} como testigo. ` +
        `Cada diferencia quedó corregida en el libro con un asiento de ajuste y su justificación.</p>`;
      return {
        asunto: `Arqueo de controlados con ${d.diferencias.length} diferencia(s) — ${d.cuando}`,
        texto:
          `El arqueo de controlados del ${d.cuando} cerró con ${d.diferencias.length} diferencia(s): ` +
          d.diferencias
            .map(
              (x) =>
                `${x.producto}${x.lote ? ` (lote ${x.lote})` : ""}: libro ${x.libro} ${
                  x.unidad
                }, contado ${x.contado} ${x.unidad}`
            )
            .join("; ") +
          `. Contó ${d.quienConto ?? "—"} con ${d.testigo ?? "—"} como testigo.`,
        html: envolverLayoutInformativo("Diferencia en el arqueo de controlados", cuerpo),
      };
    }
    case "agenda_dia_siguiente": {
      const d = datos as DatosPlantilla["agenda_dia_siguiente"];
      const filas = d.citas
        .map((c) => `<li>${c.hora} — ${c.pacienteNombre}${c.motivoConsulta ? ` (${c.motivoConsulta})` : ""}</li>`)
        .join("");
      const cuerpo = `<p>Sus citas para el ${d.fecha}:</p><ul>${filas}</ul>`;
      const textoLista = d.citas
        .map((c) => `${c.hora} — ${c.pacienteNombre}${c.motivoConsulta ? ` (${c.motivoConsulta})` : ""}`)
        .join(", ");
      return {
        asunto: `Su agenda de mañana — ${d.fecha}`,
        texto: `Sus citas para el ${d.fecha}: ${textoLista}.`,
        html: envolverLayoutInformativo(`Su agenda del ${d.fecha}`, cuerpo),
      };
    }
    case "confirmacion_cita": {
      const d = datos as DatosPlantilla["confirmacion_cita"];
      const cuerpo = `<p>Se registró la cita de ${d.nombrePaciente} para el ${d.fecha} a las ${d.hora} con ${d.medicoNombre}.</p>`;
      return {
        asunto: `Cita confirmada — ${d.nombrePaciente}`,
        texto: `Se registró la cita de ${d.nombrePaciente} para el ${d.fecha} a las ${d.hora} con ${d.medicoNombre}.`,
        html: envolverLayoutInformativo("Cita registrada", cuerpo),
      };
    }
    case "cita_cancelada_o_reprogramada": {
      const d = datos as DatosPlantilla["cita_cancelada_o_reprogramada"];
      const cuerpo = d.reprogramada
        ? `<p>La cita de ${d.nombrePaciente} del ${d.fechaOriginal} a las ${d.horaOriginal} se reprogramó ` +
          `para el <strong>${d.fechaNueva}</strong> a las <strong>${d.horaNueva}</strong>.</p>`
        : `<p>La cita de ${d.nombrePaciente} del ${d.fechaOriginal} a las ${d.horaOriginal} fue cancelada.</p>`;
      return {
        asunto: d.reprogramada ? `Cita reprogramada — ${d.nombrePaciente}` : `Cita cancelada — ${d.nombrePaciente}`,
        texto: d.reprogramada
          ? `La cita de ${d.nombrePaciente} del ${d.fechaOriginal} a las ${d.horaOriginal} se reprogramó para el ${d.fechaNueva} a las ${d.horaNueva}.`
          : `La cita de ${d.nombrePaciente} del ${d.fechaOriginal} a las ${d.horaOriginal} fue cancelada.`,
        html: envolverLayoutInformativo(d.reprogramada ? "Cita reprogramada" : "Cita cancelada", cuerpo),
      };
    }
    case "consentimiento_a_firmar": {
      const d = datos as DatosPlantilla["consentimiento_a_firmar"];
      const cuerpo =
        `<p>Para autorizar el procedimiento de <strong>${d.nombrePaciente}</strong> hace falta su firma.</p>` +
        `<p><a href="${d.enlace}">Abrir y firmar</a></p>` +
        `<p>Su código de verificación es <strong>${d.codigo}</strong>.</p>` +
        `<p>El enlace vence en ${d.horas} horas y sirve <strong>una sola vez</strong>. ` +
        `Si no pediste esto, avisale a la clínica y no lo abras.</p>`;
      return {
        asunto: `${d.titulo} — ${d.nombrePaciente}: falta su firma`,
        texto:
          `Para autorizar el procedimiento de ${d.nombrePaciente} hace falta su firma.

` +
          `${d.enlace}

Su código de verificación es ${d.codigo}.
` +
          `El enlace vence en ${d.horas} horas y sirve una sola vez.`,
        html: envolverLayoutInformativo(d.titulo, cuerpo),
      };
    }
    case "consentimiento_firmado": {
      const d = datos as DatosPlantilla["consentimiento_firmado"];
      const cuerpo =
        `<p>Adjuntamos el ${d.titulo.toLowerCase()} que firmó para ${d.nombrePaciente} el ${d.fecha}.</p>` +
        `<p>Guárdelo: trae el texto completo que firmó, su firma y la huella del documento, ` +
        `que sirve para comprobar que es el mismo que quedó en el expediente.</p>`;
      return {
        asunto: `${d.titulo} — ${d.nombrePaciente}`,
        texto:
          `Adjuntamos el ${d.titulo.toLowerCase()} que firmó para ${d.nombrePaciente} el ${d.fecha}.

` +
          `Guárdelo: trae el texto completo, su firma y la huella del documento.`,
        html: envolverLayoutInformativo(d.titulo, cuerpo),
      };
    }
    case "resultado_laboratorio": {
      const d = datos as DatosPlantilla["resultado_laboratorio"];
      // El texto va tal cual, partido en párrafos. No se le agrega
      // nada: lo que el médico revisó es lo que el dueño lee, y una
      // frase nuestra en medio sería una frase que nadie revisó.
      const cuerpo = d.texto
        .split(/\n\s*\n/)
        .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
        .join("");
      return {
        asunto: `Resultado del laboratorio de ${d.nombrePaciente}`,
        texto: d.texto,
        html: envolverLayoutInformativo(
          `Resultado del laboratorio de ${d.nombrePaciente}`,
          cuerpo
        ),
      };
    }
    case "recompra_sugerida": {
      const d = datos as DatosPlantilla["recompra_sugerida"];
      const cuerpo =
        `<p>Según la última receta de ${d.nombrePaciente}, ${d.producto} le alcanza hasta el ` +
        `${d.seAcaba}.</p>` +
        `<p>Si quiere que se lo tengamos listo, respóndanos este mensaje y lo dejamos aparte.</p>`;
      return {
        asunto: `A ${d.nombrePaciente} se le está acabando ${d.producto}`,
        texto:
          `Según la última receta de ${d.nombrePaciente}, ${d.producto} le alcanza hasta el ` +
          `${d.seAcaba}. Si quiere que se lo tengamos listo, respóndanos este mensaje.`,
        html: envolverLayoutInformativo(
          `A ${d.nombrePaciente} se le está acabando ${d.producto}`,
          cuerpo
        ),
      };
    }
    case "preventivo_por_vencer": {
      const d = datos as DatosPlantilla["preventivo_por_vencer"];
      // AVISA ANTES, no después: es la diferencia con «vacunacion_proxima»,
      // que sale cuando ya venció. Por eso el texto no se disculpa.
      const cuerpo =
        `<p>A ${d.nombrePaciente} le toca ${d.que} el ${d.vence}.</p>` +
        `<p>Avísenos qué día le queda bien y le reservamos el espacio.</p>`;
      return {
        asunto: `A ${d.nombrePaciente} le toca ${d.que} pronto`,
        texto:
          `A ${d.nombrePaciente} le toca ${d.que} el ${d.vence}. Avísenos qué día le queda bien ` +
          `y le reservamos el espacio.`,
        html: envolverLayoutInformativo(`A ${d.nombrePaciente} le toca ${d.que}`, cuerpo),
      };
    }
    case "control_no_agendado": {
      const d = datos as DatosPlantilla["control_no_agendado"];
      const cuerpo =
        `<p>En la última consulta quedamos en volver a ver a ${d.nombrePaciente} alrededor del ` +
        `${d.propuesto}${d.motivo ? ` (${d.motivo})` : ""}, y todavía no tenemos la cita.</p>` +
        `<p>Respóndanos y lo coordinamos.</p>`;
      return {
        asunto: `El control de ${d.nombrePaciente} quedó sin agendar`,
        texto:
          `En la última consulta quedamos en volver a ver a ${d.nombrePaciente} alrededor del ` +
          `${d.propuesto}${d.motivo ? ` (${d.motivo})` : ""}, y todavía no tenemos la cita. ` +
          `Respóndanos y lo coordinamos.`,
        html: envolverLayoutInformativo(
          `El control de ${d.nombrePaciente} quedó sin agendar`,
          cuerpo
        ),
      };
    }
    case "recuperacion_cliente":
    case "bienvenida_cliente":
    case "aniversario_cliente":
    case "cambio_etapa_vida":
    case "condolencia":
    case "encuesta_satisfaccion":
    case "paquete_saldo_bajo":
    case "paquete_por_vencer":
    case "paquete_sesion_programada":
    case "paquete_agotado":
    case "referido_premiado":
    case "oportunidad_contacto": {
      const d = datos as DatosFidelizacion & { asunto?: string };
      const titulos: Record<string, string> = {
        recuperacion_cliente: `Sobre ${d.nombrePaciente}`,
        bienvenida_cliente: `Gracias por confiarnos a ${d.nombrePaciente}`,
        aniversario_cliente: "Un ano con nosotros",
        cambio_etapa_vida: `${d.nombrePaciente} cambio de etapa`,
        condolencia: `Por ${d.nombrePaciente}`,
        encuesta_satisfaccion: "Como le fue en su visita",
        paquete_saldo_bajo: `Le queda poco de su paquete de ${d.nombrePaciente}`,
        paquete_por_vencer: `Su paquete de ${d.nombrePaciente} esta por vencer`,
        paquete_sesion_programada: `Le toca una sesion de ${d.nombrePaciente}`,
        paquete_agotado: `Se termino el paquete de ${d.nombrePaciente}`,
        referido_premiado: "Gracias por recomendarnos",
      };
      // EL ASUNTO DE LA CLINICA GANA, cuando lo hay: es el caso de
      // «oportunidad_contacto», donde el asunto es parte de la plantilla
      // configurable y de lo que la persona puede editar antes de
      // mandar.
      const titulo = d.asunto?.trim() || titulos[tipo] || "Un mensaje de su veterinaria";
      const parrafos = d.cuerpo
        .split(/\n\s*\n/)
        .map((x) => `<p>${x.replace(/\n/g, "<br>")}</p>`)
        .join("");
      // CON ENLACE SE USA EL LAYOUT CON BOTON; sin enlace, el
      // informativo. La condolencia NUNCA lleva boton: un mensaje de
      // condolencia con un boton de agendar es exactamente lo que no se
      // debe mandar.
      return {
        asunto: titulo,
        texto: d.enlace ? `${d.cuerpo}\n\n${d.enlace}` : d.cuerpo,
        html:
          d.enlace && tipo !== "condolencia"
            ? envolverLayout(titulo, parrafos, "Abrir", d.enlace)
            : envolverLayoutInformativo(titulo, parrafos),
      };
    }
    case "certificado_vacunas": {
      const d = datos as DatosPlantilla["certificado_vacunas"];
      const cuerpo =
        `<p>Adjuntamos el certificado de vacunación y desparasitación de ${d.nombrePaciente}.</p>` +
        `<p>Quien lo reciba —un hotel, una guardería, una aduana— puede comprobar que lo emitimos ` +
        `nosotros escaneando el código del papel, o entrando a ` +
        `<a href="${d.enlace}">${d.enlace}</a>. No hace falta llamarnos.</p>` +
        `<p>Las dosis que dicen «histórico» son las que usted nos trajo de otra clínica: están en ` +
        `el certificado y marcadas como tales, porque no las aplicamos nosotros.</p>`;
      return {
        asunto: `Certificado de vacunación de ${d.nombrePaciente}`,
        texto:
          `Adjuntamos el certificado de vacunación y desparasitación de ${d.nombrePaciente}. ` +
          `Se puede verificar en ${d.enlace} o escaneando el código del papel.`,
        html: envolverLayoutInformativo(`Certificado de ${d.nombrePaciente}`, cuerpo),
      };
    }
    case "receta_emitida": {
      const d = datos as DatosPlantilla["receta_emitida"];
      const cuerpo =
        `<p>Adjuntamos la receta de ${d.nombrePaciente}, emitida el ${d.fecha} por ${d.medicoNombre}.</p>` +
        `<p>Son ${d.lineas === 1 ? "una indicación" : `${d.lineas} indicaciones`}. ` +
        `El PDF tiene la dosis, cada cuánto y por cuántos días de cada una.</p>` +
        `<p>Si algo no se entiende, consúltelo antes de administrarlo.</p>`;
      return {
        asunto: `Receta de ${d.nombrePaciente}`,
        texto:
          `Adjuntamos la receta de ${d.nombrePaciente}, emitida el ${d.fecha} por ${d.medicoNombre}.

` +
          `El PDF tiene la dosis, cada cuánto y por cuántos días de cada indicación.
` +
          `Si algo no se entiende, consúltelo antes de administrarlo.`,
        html: envolverLayoutInformativo("Receta médica", cuerpo),
      };
    }
    case "comprobante_electronico": {
      const d = datos as DatosPlantilla["comprobante_electronico"];
      const cuerpo =
        `<p>Adjuntamos su ${d.tipoComprobanteNombre.toLowerCase()} electrónica por ${d.moneda} ${d.total}, emitida el ${d.fecha}.</p>` +
        `<p>Van dos archivos: el <strong>PDF</strong> para leerlo, y el <strong>XML</strong>, que es el documento con validez legal ` +
        `— conservalo si lo necesita para su contabilidad.</p>` +
        `<table style="border-collapse:collapse;font-size:14px;margin:16px 0">` +
        `<tr><td style="padding:2px 12px 2px 0;color:#5A6B82">Consecutivo</td><td style="padding:2px 0"><code>${d.consecutivo}</code></td></tr>` +
        `<tr><td style="padding:2px 12px 2px 0;color:#5A6B82">Clave</td><td style="padding:2px 0"><code style="font-size:12px">${d.clave}</code></td></tr>` +
        `<tr><td style="padding:2px 12px 2px 0;color:#5A6B82">Estado en Hacienda</td><td style="padding:2px 0">${d.estadoHacienda}</td></tr>` +
        `</table>`;
      return {
        asunto: `${d.tipoComprobanteNombre} ${d.consecutivo} — ${d.moneda} ${d.total}`,
        texto:
          `Adjuntamos su ${d.tipoComprobanteNombre.toLowerCase()} electrónica por ${d.moneda} ${d.total}, emitida el ${d.fecha}.

` +
          `Consecutivo: ${d.consecutivo}
Clave: ${d.clave}
Estado en Hacienda: ${d.estadoHacienda}

` +
          `Van dos archivos adjuntos: el PDF para leerlo y el XML, que es el documento con validez legal.`,
        html: envolverLayoutInformativo(d.tipoComprobanteNombre, cuerpo),
      };
    }
    case "informe_disponible": {
      const d = datos as DatosPlantilla["informe_disponible"];
      const cuerpo = `<p>El veterinario generó un nuevo informe clínico de ${d.nombrePaciente}. Consultalo en su próxima visita a la clínica.</p>`;
      return {
        asunto: `Informe clínico disponible — ${d.nombrePaciente}`,
        texto: `El veterinario generó un nuevo informe clínico de ${d.nombrePaciente}. Consultalo en su próxima visita a la clínica.`,
        html: envolverLayoutInformativo("Informe clínico disponible", cuerpo),
      };
    }
    // prompt_code_paciente_nacimiento_estado.md, Parte B3 — el único aviso
    // puramente comercial de los diez. Tono cálido y breve a propósito, SIN
    // ningún llamado a agendar ni mención de servicios: un saludo que
    // intenta vender pierde el efecto que lo justifica.
    case "recordatorio_saldo": {
      const d = datos as DatosPlantilla["recordatorio_saldo"];
      const cuerpo =
        `<p>Le escribimos para recordarte que tiene un saldo pendiente de ` +
        `<strong>${d.moneda} ${d.saldo}</strong>` +
        (d.facturas > 1 ? ` en ${d.facturas} facturas` : "") +
        (d.masAntigua ? `, la más antigua del ${d.masAntigua}` : "") +
        `.</p>` +
        (d.mensajeDeLaClinica ? `<p>${esc(d.mensajeDeLaClinica)}</p>` : "") +
        `<p>Si ya lo pagaste o si quiere arreglar una forma de pago, escríbanos y lo vemos: ` +
        `avísenos y lo revisamos juntos.</p>`;
      return {
        asunto: `Saldo pendiente — ${d.moneda} ${d.saldo}`,
        texto:
          `Tiene un saldo pendiente de ${d.moneda} ${d.saldo}` +
          (d.facturas > 1 ? ` en ${d.facturas} facturas` : "") +
          (d.masAntigua ? `, la más antigua del ${d.masAntigua}` : "") +
          `. Si ya lo pagaste o quiere arreglar una forma de pago, escríbanos.`,
        html: envolverLayoutInformativo("Saldo pendiente", cuerpo),
      };
    }
    case "cumpleanos": {
      const d = datos as DatosPlantilla["cumpleanos"];
      const cuerpo = `<p>¡Feliz cumpleaños, ${d.nombrePaciente}! 🎉 Todo el equipo le manda un saludo muy cariñoso.</p>`;
      return {
        asunto: `¡Feliz cumpleaños, ${d.nombrePaciente}!`,
        texto: `¡Feliz cumpleaños, ${d.nombrePaciente}! Todo el equipo le manda un saludo muy cariñoso.`,
        html: envolverLayoutInformativo(`¡Feliz cumpleaños, ${d.nombrePaciente}!`, cuerpo),
      };
    }
    case "cuenta_suspendida_manual": {
      const d = datos as DatosPlantilla["cuenta_suspendida_manual"];
      const cuerpo =
        `<p>Su cuenta en Vetline Ai fue suspendida por nuestro equipo${d.motivo ? ` (motivo: ${d.motivo})` : ""}.</p>` +
        `<p>Qué significa concretamente:</p>` +
        `<ul>` +
        `<li>No se otorga crédito nuevo de inteligencia artificial.</li>` +
        `<li>El saldo que ya tenías — incluido el comprado — sigue disponible y utilizable.</li>` +
        `<li>El acceso a expedientes, agenda, recetas e informes no se interrumpe.</li>` +
        `</ul>` +
        `<p>Esta suspensión no se levanta automáticamente con un pago: si tiene dudas, contactanos.</p>`;
      return {
        asunto: "Su cuenta en Vetline Ai fue suspendida",
        texto:
          `Su cuenta en Vetline Ai fue suspendida por nuestro equipo${d.motivo ? ` (motivo: ${d.motivo})` : ""}. ` +
          `No se otorga crédito nuevo, pero su saldo existente y el acceso a expedientes, agenda, recetas e informes siguen disponibles. ` +
          `Contactanos si tiene dudas: ${d.enlace}`,
        html: envolverLayout("Su cuenta fue suspendida", cuerpo, "Contactar a soporte", d.enlace),
      };
    }
    case "entrada_ventana_cierre": {
      const d = datos as DatosPlantilla["entrada_ventana_cierre"];
      const cuerpo =
        `<p>Después de varios períodos sin poder procesar el cobro de su suscripción, su cuenta entró en ventana de cierre.</p>` +
        `<p>Los datos de su clínica se eliminan el <strong>${d.fechaEliminacion}</strong> si no regularizás el pago antes.</p>` +
        `<p>Mientras tanto puede seguir consultando sus casos y <a href="${d.enlaceExportar}">exportar toda su información</a>. ` +
        `Regularizar el pago cancela el cierre y restaura el acceso completo de inmediato.</p>`;
      return {
        asunto: "Su cuenta en Vetline Ai entró en ventana de cierre",
        texto:
          `Después de varios períodos sin poder procesar el cobro de su suscripción, su cuenta entró en ventana de cierre. ` +
          `Sus datos se eliminan el ${d.fechaEliminacion} si no regularizás el pago antes. ` +
          `Puede exportar su información en ${d.enlaceExportar} o regularizar su pago en ${d.enlacePlanes}.`,
        html: envolverLayout("Su cuenta entró en ventana de cierre", cuerpo, "Regularizar mi pago", d.enlacePlanes),
      };
    }
    case "recordatorio_cierre": {
      const d = datos as DatosPlantilla["recordatorio_cierre"];
      const cuerpo =
        `<p>En pocos días vamos a eliminar definitivamente los datos de su clínica por impago prolongado, el <strong>${d.fechaEliminacion}</strong>.</p>` +
        `<p>Si todavía no <a href="${d.enlaceExportar}">exportó su información</a>, hágalo antes de esa fecha. ` +
        `Regularizar su pago cancela el cierre y restaura el acceso completo.</p>`;
      return {
        asunto: "Últimos días antes de eliminar los datos de su clínica",
        texto:
          `En pocos días vamos a eliminar definitivamente los datos de su clínica por impago prolongado, el ${d.fechaEliminacion}. ` +
          `Exporte su información en ${d.enlaceExportar} o regularice su pago en ${d.enlacePlanes} antes de esa fecha.`,
        html: envolverLayout("Últimos días antes de eliminar sus datos", cuerpo, "Regularizar mi pago", d.enlacePlanes),
      };
    }
    case "cuenta_bloqueada": {
      const d = datos as DatosPlantilla["cuenta_bloqueada"];
      const cuerpo =
        `<p>Su cuenta en Vetline Ai fue bloqueada${d.motivo ? ` (motivo: ${d.motivo})` : ""}.</p>` +
        `<p>Ningún usuario de su clínica puede acceder a la plataforma mientras dure el bloqueo. Sus datos NO fueron eliminados.</p>` +
        `<p>Si quiere apelar esta decisión, contacte a nuestro equipo de soporte.</p>`;
      return {
        asunto: "Su cuenta en Vetline Ai fue bloqueada",
        texto:
          `Su cuenta en Vetline Ai fue bloqueada${d.motivo ? ` (motivo: ${d.motivo})` : ""}. ` +
          `Ningún usuario de su clínica puede acceder mientras dure el bloqueo. Sus datos no fueron eliminados. ` +
          `Contacte a soporte si quiere apelar: ${d.enlaceSoporte}`,
        html: envolverLayout("Su cuenta fue bloqueada", cuerpo, "Contactar a soporte", d.enlaceSoporte),
      };
    }
    // prompt_code_panel_consumo_sin_api — aviso interno (destinatario es
    // el correo configurado en saldo_proveedor.correo_destino, no un
    // cliente). El saldo es una ESTIMACIÓN derivada (recargas menos
    // costo de uso_api), no el número real del proveedor — el correo lo
    // dice explícitamente para que no se tome como definitivo.
    case "saldo_proveedor_bajo": {
      const d = datos as DatosPlantilla["saldo_proveedor_bajo"];
      const cuerpo =
        `<p>El saldo <strong>estimado</strong> de la cuenta de Anthropic bajó de USD ${d.umbralUsd.toFixed(2)}: ` +
        `ahora está en USD ${d.saldoUsd.toFixed(2)}.</p>` +
        `<p>Este número es una derivación (recargas registradas menos el consumo ya calculado en la plataforma), ` +
        `no el saldo real del proveedor. <strong>Verificalo en la consola de Anthropic antes de decidir una recarga.</strong></p>`;
      return {
        asunto: `Saldo estimado del proveedor de IA por debajo de USD ${d.umbralUsd.toFixed(2)}`,
        texto:
          `El saldo estimado de la cuenta de Anthropic bajó de USD ${d.umbralUsd.toFixed(2)} (ahora USD ${d.saldoUsd.toFixed(2)}). ` +
          `Es una derivación, no el número real del proveedor — verificalo en la consola de Anthropic antes de decidir una recarga.`,
        html: envolverLayoutInformativo("Saldo estimado del proveedor de IA bajo", cuerpo),
      };
    }
    // prompt_code_restablecer_contrasena, Paso 3 — un solo uso, vigencia
    // corta (1h, mucho menos que las 72h de verificación de correo). El
    // párrafo "si no fuiste vos" es obligatorio: sin él, alguien que no
    // pidió esto no sabe que puede ignorarlo con tranquilidad.
    case "restablecimiento_contrasena": {
      const d = datos as DatosPlantilla["restablecimiento_contrasena"];
      const saludo = d.nombre ? `Hola ${d.nombre},` : "¡Hola!";
      const cuerpo =
        `<p>${saludo}</p>` +
        `<p>Recibimos un pedido para restablecer su contraseña en Vetline Ai. El enlace es válido por ${d.vigenciaMinutos} minutos.</p>` +
        `<p>Si no fuiste usted quien lo pidió, no hace falta que hagas nada: su contraseña no cambió y el enlace vence solo.</p>`;
      return {
        asunto: "Restablezca su contraseña en Vetline Ai",
        texto:
          `${saludo} Recibimos un pedido para restablecer su contraseña en Vetline Ai. ` +
          `El enlace es válido por ${d.vigenciaMinutos} minutos: ${d.enlace} ` +
          `Si no fuiste usted, no hace falta que hagas nada: su contraseña no cambió y el enlace vence solo.`,
        html: envolverLayout("Restablezca su contraseña", cuerpo, "Elegir una contraseña nueva", d.enlace),
      };
    }
    // Paso 5 — la única señal que tiene alguien cuya cuenta fue tomada:
    // si le llega este aviso sin haberlo pedido, sabe que algo pasó. Sin
    // botón/enlace a propósito: es una notificación, no una acción.
    case "contrasena_cambiada": {
      const d = datos as DatosPlantilla["contrasena_cambiada"];
      const saludo = d.nombre ? `Hola ${d.nombre},` : "¡Hola!";
      const cuerpo =
        `<p>${saludo}</p>` +
        `<p>Su contraseña en Vetline Ai cambió el <strong>${d.fecha}</strong>.</p>` +
        `<p>Si fuiste usted, no hace falta que hagas nada más. Si no reconocés este cambio, contacte a nuestro equipo de soporte de inmediato: ${urlSoporte()}</p>`;
      return {
        asunto: "Su contraseña en Vetline Ai cambió",
        texto:
          `${saludo} Su contraseña en Vetline Ai cambió el ${d.fecha}. ` +
          `Si fuiste usted, no hace falta que hagas nada más. Si no reconocés este cambio, contacte a soporte de inmediato: ${urlSoporte()}`,
        html: envolverLayoutInformativo("Su contraseña cambió", cuerpo),
      };
    }
    // -----------------------------------------------------------------
    // EL RESUMEN DE PREVENTIVOS — un correo, todas sus mascotas
    // -----------------------------------------------------------------
    //
    // DOS COSAS QUE EL TEXTO HACE A PROPÓSITO:
    //
    //   · NO DICE «vencido» NI «atrasado» EN EL ASUNTO. El dueño que
    //     abre el correo tiene que querer agendar, no sentirse
    //     retado. El detalle de cuánto lleva pendiente está adentro,
    //     donde corresponde.
    //
    //   · NO PONE BOTÓN. No hay portal del cliente todavía (el prompt
    //     17 es el que lo trae), así que el único camino es llamar a la
    //     clínica: por eso el teléfono va en el cuerpo y no un botón
    //     que lleve a ningún lado.
    // -----------------------------------------------------------------
    case "resumen_preventivos": {
      const d = datos as DatosPlantilla["resumen_preventivos"];
      const varias = d.mascotas.length > 1;
      const presentacion = d.esPrimerContacto
        ? `<p>${esc(d.nombreClinica)} cambió su sistema de expedientes, y desde ahora le vamos a ` +
          `avisar por correo cuando a ${varias ? "sus mascotas" : "su mascota"} le toque algo. ` +
          `Este es el primer aviso.</p>`
        : "";
      const lista = d.mascotas
        .map(
          (m) =>
            `<p style="margin:0 0 4px;"><strong>${esc(m.nombre)}</strong></p>` +
            `<ul style="margin:0 0 16px;padding-left:20px;">` +
            m.pendientes.map((x) => `<li>${esc(x)}</li>`).join("") +
            `</ul>`
        )
        .join("");
      const comoAgendar = d.telefonoClinica
        ? `<p>Para agendar, llámenos al ${esc(d.telefonoClinica)}.</p>`
        : `<p>Para agendar, responda este correo o llámenos.</p>`;
      const cuerpo =
        `<p>Hola ${esc(d.nombreCliente)},</p>` +
        presentacion +
        `<p>${varias ? "Esto es lo que tienen pendiente sus mascotas" : "Esto es lo que tiene pendiente"}:</p>` +
        lista +
        comoAgendar;

      const textoPlano =
        `Hola ${d.nombreCliente}. ` +
        (d.esPrimerContacto
          ? `${d.nombreClinica} cambió su sistema de expedientes y desde ahora le avisamos por correo. `
          : "") +
        d.mascotas
          .map((m) => `${m.nombre}: ${m.pendientes.join("; ")}.`)
          .join(" ") +
        (d.telefonoClinica ? ` Para agendar, llámenos al ${d.telefonoClinica}.` : "");

      return {
        asunto: varias
          ? `Cuidados pendientes de sus mascotas`
          : `${d.mascotas[0]?.nombre ?? "Su mascota"} tiene cuidados pendientes`,
        texto: textoPlano,
        html: envolverLayoutInformativo(
          varias ? "Cuidados pendientes" : `Cuidados pendientes de ${d.mascotas[0]?.nombre ?? ""}`.trim(),
          cuerpo
        ),
      };
    }

    // -----------------------------------------------------------------
    // EL CÓDIGO DE ACCESO A LA APP (fase 1, pantalla 1).
    //
    // El código VA EN EL ASUNTO además del cuerpo. No es redundancia:
    // en un teléfono, la vista previa de la bandeja muestra el asunto, y
    // así el cliente puede leer el número sin abrir el correo ni salir
    // de la app que le está pidiendo el código. Es la diferencia entre
    // dos toques y seis.
    //
    // Dígitos separados por espacios finos en el cuerpo
    // (`4 8 2 1 9 3`): un número de seis cifras seguidas se copia mal a
    // mano. En el asunto va junto, porque ahí lo que importa es que
    // quepa en la vista previa.
    // -----------------------------------------------------------------
    // -----------------------------------------------------------------
    // LOS TRES DE LA FASE 2 DE LA APP DEL CLIENTE.
    //
    // Los tres son cortos a propósito: el contenido está en la app y lo
    // que el correo tiene que lograr es que la persona la abra. Un
    // correo que repite el informe entero compite con la pantalla que
    // lo muestra mejor.
    // -----------------------------------------------------------------
    case "recordatorio_dosis": {
      const d = datos as DatosPlantilla["recordatorio_dosis"];
      const lista = d.dosis.map((x) => `<li>${esc(x)}</li>`).join("");
      const cuerpo =
        `<p>Hola ${esc(d.nombreCliente)},</p>` +
        `<p>Esto es lo que hay que dar hoy:</p>` +
        `<ul style="margin:0 0 16px;padding-left:20px;">${lista}</ul>` +
        `<p>Puede marcarlas como dadas en la app, para no perder la cuenta.</p>`;
      return {
        asunto:
          d.dosis.length === 1
            ? "Una dosis para hoy"
            : `${d.dosis.length} dosis para hoy`,
        texto:
          `Hola ${d.nombreCliente}. Esto es lo que hay que dar hoy: ` +
          `${d.dosis.join("; ")}. Puede marcarlas en la app: ${d.enlace}`,
        html: envolverLayout("Las dosis de hoy", cuerpo, "Ver las dosis", d.enlace),
      };
    }

    case "seguimiento_app": {
      const d = datos as DatosPlantilla["seguimiento_app"];
      const cuerpo =
        `<p>Pasaron ${d.diasDesdeLaVisita} ` +
        `${d.diasDesdeLaVisita === 1 ? "día" : "días"} desde la visita de ` +
        `${esc(d.nombrePaciente)}.</p>` +
        `<p>¿Cómo sigue? Son tres toques y nos sirve mucho saberlo.</p>`;
      return {
        asunto: `¿Cómo sigue ${d.nombrePaciente}?`,
        texto:
          `Pasaron ${d.diasDesdeLaVisita} días desde la visita de ${d.nombrePaciente}. ` +
          `¿Cómo sigue? Cuéntenos acá: ${d.enlace}`,
        html: envolverLayout(
          `¿Cómo sigue ${d.nombrePaciente}?`,
          cuerpo,
          "Contestar",
          d.enlace
        ),
      };
    }

    case "documento_compartido": {
      const d = datos as DatosPlantilla["documento_compartido"];
      const cuerpo =
        `<p>Le compartimos un documento de ${esc(d.nombrePaciente)}: ` +
        `<strong>${esc(d.nombreDocumento)}</strong>.</p>` +
        (d.mensaje ? `<p>${esc(d.mensaje)}</p>` : "");
      return {
        asunto: `Un documento de ${d.nombrePaciente}`,
        texto:
          `Le compartimos un documento de ${d.nombrePaciente}: ${d.nombreDocumento}. ` +
          (d.mensaje ? `${d.mensaje} ` : "") +
          `Puede verlo acá: ${d.enlace}`,
        html: envolverLayout("Un documento para usted", cuerpo, "Verlo", d.enlace),
      };
    }

    case "codigo_acceso_app": {
      const d = datos as DatosPlantilla["codigo_acceso_app"];
      const espaciado = d.codigo.split("").join(" ");
      const cuerpo =
        `<p>Este es su código para entrar a la app de ${esc(d.nombreClinica)}:</p>` +
        `<p style="margin:24px 0;text-align:center;font-size:34px;font-weight:700;` +
        `letter-spacing:6px;color:#12302F;">${esc(espaciado)}</p>` +
        `<p>Vence en ${d.minutos} minutos y sirve una sola vez.</p>` +
        `<p style="color:#4A6563;font-size:13px;">Si no fue usted quien lo pidió, ignore este ` +
        `correo: sin el código nadie puede entrar.</p>`;
      return {
        asunto: `${d.codigo} es su código de acceso`,
        texto:
          `Su código para entrar a la app de ${d.nombreClinica} es ${d.codigo}. ` +
          `Vence en ${d.minutos} minutos y sirve una sola vez. ` +
          `Si no fue usted quien lo pidió, ignore este correo.`,
        html: envolverLayoutInformativo("Su código de acceso", cuerpo),
      };
    }
    // -----------------------------------------------------------------
    // LOS SEIS DE LA FASE 3 — citas desde la app y el correo nuevo.
    // -----------------------------------------------------------------
    case "correo_nuevo_codigo": {
      const d = datos as DatosPlantilla["correo_nuevo_codigo"];
      const espaciado = d.codigo.split("").join(" ");
      const cuerpo =
        `<p>Hola, ${esc(d.nombreCliente)}. Alguien pidió cambiar el correo de su cuenta ` +
        `a esta dirección. Para confirmarlo, use este código:</p>` +
        `<p style="margin:24px 0;text-align:center;font-size:34px;font-weight:700;` +
        `letter-spacing:6px;color:#12302F;">${esc(espaciado)}</p>` +
        `<p>Vence en ${d.minutos} minutos.</p>` +
        // EL TEXTO PARA QUIEN NO PIDIÓ NADA. Este correo puede llegarle
        // a una casilla ajena —justamente porque alguien se equivocó al
        // escribirla— y esa persona tiene que entender en una línea que
        // no tiene que hacer nada.
        `<p style="color:#4A6563;font-size:13px;">Si no fue usted, ignore este correo: sin el ` +
        `código no se cambia nada, y su dirección no quedó registrada en ninguna parte.</p>`;
      return {
        asunto: `${d.codigo} para confirmar su correo`,
        texto:
          `Alguien pidió cambiar el correo de su cuenta a esta dirección. ` +
          `El código es ${d.codigo} y vence en ${d.minutos} minutos. ` +
          `Si no fue usted, ignore este correo.`,
        html: envolverLayoutInformativo("Confirme su correo", cuerpo),
      };
    }
    case "cita_solicitada": {
      const d = datos as DatosPlantilla["cita_solicitada"];
      const cuerpo =
        `<p><strong>${esc(d.nombreCliente)}</strong> pidió una hora desde la app:</p>` +
        `<p style="margin:16px 0;font-size:16px;">${esc(d.servicio)} · ` +
        `${esc(d.nombrePaciente)}<br><strong>${esc(d.fecha)} a las ${esc(d.hora)}</strong></p>` +
        `<p>La hora le quedó guardada mientras ustedes contestan.</p>`;
      return {
        asunto: `Pidieron una hora: ${d.nombrePaciente}, ${d.fecha}`,
        texto:
          `${d.nombreCliente} pidió ${d.servicio} para ${d.nombrePaciente} el ${d.fecha} ` +
          `a las ${d.hora}. Confírmenla o propongan otra hora en ${d.enlace}`,
        html: envolverLayout("Una solicitud de cita", cuerpo, "Ver la solicitud", d.enlace),
      };
    }
    case "cita_confirmada_app": {
      const d = datos as DatosPlantilla["cita_confirmada_app"];
      const cuerpo =
        `<p>Hola, ${esc(d.nombreCliente)}. Su cita quedó confirmada:</p>` +
        `<p style="margin:16px 0;font-size:16px;"><strong>${esc(d.fecha)} a las ` +
        `${esc(d.hora)}</strong><br>${esc(d.nombrePaciente)}` +
        (d.medico ? ` · con ${esc(d.medico)}` : "") +
        `</p>`;
      return {
        asunto: `Confirmada: ${d.nombrePaciente}, ${d.fecha} a las ${d.hora}`,
        texto: `Su cita para ${d.nombrePaciente} quedó confirmada: ${d.fecha} a las ${d.hora}.`,
        html: envolverLayout("Su cita está confirmada", cuerpo, "Ver mis citas", d.enlace),
      };
    }
    case "cita_rechazada_app": {
      const d = datos as DatosPlantilla["cita_rechazada_app"];
      // NO DICE «RECHAZADA». El cliente no hizo nada mal: la hora no se
      // pudo. El asunto y el texto dicen eso, y lo que sigue —elegir
      // otra— está a un toque.
      const cuerpo =
        `<p>Hola, ${esc(d.nombreCliente)}. No pudimos darle la hora que pidió para ` +
        `${esc(d.nombrePaciente)} el ${esc(d.fecha)} a las ${esc(d.hora)}.</p>` +
        (d.motivo ? `<p>${esc(d.motivo)}</p>` : "") +
        `<p>Puede elegir otra desde la app, o llamarnos.</p>`;
      return {
        asunto: `No pudimos darle esa hora · ${d.nombrePaciente}`,
        texto:
          `No pudimos darle la hora del ${d.fecha} a las ${d.hora} para ${d.nombrePaciente}. ` +
          (d.motivo ? `${d.motivo} ` : "") +
          `Puede elegir otra en ${d.enlace}`,
        html: envolverLayout("Esa hora no se pudo", cuerpo, "Elegir otra hora", d.enlace),
      };
    }
    case "cita_otra_hora": {
      const d = datos as DatosPlantilla["cita_otra_hora"];
      const cuerpo =
        `<p>Hola, ${esc(d.nombreCliente)}. La hora que pidió para ${esc(d.nombrePaciente)} ` +
        `—${esc(d.fechaPedida)} a las ${esc(d.horaPedida)}— no estaba libre, pero le ` +
        `proponemos esta:</p>` +
        `<p style="margin:16px 0;font-size:16px;"><strong>${esc(d.fechaPropuesta)} a las ` +
        `${esc(d.horaPropuesta)}</strong></p>` +
        `<p>Si le sirve, acéptela desde la app. Si no, puede elegir otra.</p>`;
      return {
        asunto: `Le proponemos otra hora · ${d.nombrePaciente}`,
        texto:
          `La hora del ${d.fechaPedida} a las ${d.horaPedida} no estaba libre. ` +
          `Le proponemos el ${d.fechaPropuesta} a las ${d.horaPropuesta}. ` +
          `Acéptela o elija otra en ${d.enlace}`,
        html: envolverLayout("Otra hora para su cita", cuerpo, "Ver la propuesta", d.enlace),
      };
    }
    case "solicitud_vencida": {
      const d = datos as DatosPlantilla["solicitud_vencida"];
      const cuerpo =
        `<p>Hola, ${esc(d.nombreCliente)}. No alcanzamos a contestarle a tiempo la hora que ` +
        `pidió para ${esc(d.nombrePaciente)} —${esc(d.fecha)} a las ${esc(d.hora)}— así que ` +
        `la soltamos para no dejársela reservada sin confirmar.</p>` +
        `<p>Perdón por eso. Puede pedirla otra vez, o llamarnos y la agendamos juntos.</p>`;
      return {
        asunto: `Su solicitud venció · ${d.nombrePaciente}`,
        texto:
          `No alcanzamos a contestar su solicitud del ${d.fecha} a las ${d.hora} para ` +
          `${d.nombrePaciente}. Puede pedirla otra vez en ${d.enlace}`,
        html: envolverLayout("No alcanzamos a contestarle", cuerpo, "Pedir otra hora", d.enlace),
      };
    }
  }
}

export function urlPlanes(): string {
  return `${config.frontendUrl}/admin/plan-consumo/cambiar-plan`;
}

export function urlExportar(): string {
  return `${config.frontendUrl}/admin/plan-consumo/exportar`;
}

export function urlVerificarCorreo(token: string): string {
  return `${config.frontendUrl}/verificar-correo/${token}`;
}

export function urlRestablecerContrasena(token: string): string {
  return `${config.frontendUrl}/restablecer-contrasena/${token}`;
}

export function urlDatosClinica(): string {
  return `${config.frontendUrl}/admin/clinica`;
}

// Canal de contacto para el correo de bloqueo (spec: "el motivo se
// comunica por correo al administrador, no en una pantalla que
// cualquier usuario de la clínica puede ver" — acá sí corresponde, es el
// admin quien recibe este correo).
export function urlSoporte(): string {
  return "mailto:soporte@vetlineai.com";
}

export function urlMedioPago(): string {
  return `${config.frontendUrl}/admin/facturacion/medio-de-pago`;
}

export function urlRecargar(): string {
  return `${config.frontendUrl}/admin/plan-consumo/recargar`;
}

export function urlInvitacion(token: string): string {
  return `${config.frontendUrl}/invitacion/${token}`;
}

// Único destinatario válido de los correos de cuenta/cobro: el admin de
// clínica, mismo criterio que purga.ts (excluye un correo que ya rebotó
// — no tiene sentido seguir intentando ahí).
export async function obtenerAdminClinica(
  db: EjecutorSql,
  tenantId: string
): Promise<{ email: string; nombreClinica: string } | null> {
  const result = await db.query(
    `SELECT p.email, t.nombre AS nombre_clinica
     FROM personas p JOIN tenants t ON t.id = p.tenant_id
     WHERE p.tenant_id = $1 AND p.es_admin_clinica = true AND p.correo_rebotado_en IS NULL
     LIMIT 1`,
    [tenantId]
  );
  const fila = result.rows[0];
  return fila ? { email: fila.email, nombreClinica: fila.nombre_clinica } : null;
}

// Best-effort, igual que el resto del proyecto (purga.ts, invitaciones.ts):
// un fallo de correo nunca debe tirar abajo el flujo que lo dispara. Cada
// intento — exitoso o no — queda en correos_enviados; ese registro es lo
// que permite demostrar que se avisó, y sobrevive a la eliminación del
// tenant (columna sin FK, ver migración 036) A PROPÓSITO — no es que
// falte la FK por descuido: purgar sus filas junto con el tenant
// destruiría exactamente la evidencia de que se avisó antes de eliminar
// los datos, que es lo que esta auditoría existe para demostrar
// (prompt_code_optimizacion_contexto, Cambio 4 — confirmado con el
// usuario explícitamente). Devuelve el id de
// correos_enviados (no el de Resend) para que el llamador pueda guardar el
// proveedor_message_id en la misma fila cuando corresponda (verificación
// de correo — ver verificacionCorreo.ts) sin otra ida y vuelta.
// ---------------------------------------------------------------------
// EL ORIGEN POR OMISIÓN DE CADA TIPO (punto 25)
//
// El TIPO dice qué se mandó; el ORIGEN, por qué. La pantalla «Envíos a
// clientes» agrupa por origen porque es la pregunta que hace la clínica:
// «¿esto lo mandó el sistema solo, una campaña, o se lo mandé yo?».
//
// Se deriva del tipo y no se guarda en una tabla aparte: el tipo ya está
// en el CHECK de `correos_enviados` y una segunda lista sería la misma
// información en dos lugares. Quien manda el correo puede pasar un
// origen más preciso —el id de una campaña, por ejemplo— y entonces
// gana el que pasó.
//
// Lo que NO hace esta función es inventar: un tipo que no esté acá
// devuelve `otro`, que es la verdad —«no sabemos por qué salió»— y no un
// origen plausible.
// ---------------------------------------------------------------------
const ORIGEN_POR_TIPO: Record<string, string> = {
  // La suscripción y la cuenta de la clínica: no son mensajes al cliente
  // final, y el registro los muestra aparte.
  autorecarga: "suscripcion",
  autorecarga_fallida: "suscripcion",
  cambio_plan: "suscripcion",
  cobro_fallido: "suscripcion",
  cuenta_bloqueada: "suscripcion",
  cuenta_no_operativa: "suscripcion",
  cuenta_suspendida: "suscripcion",
  cuenta_suspendida_manual: "suscripcion",
  entrada_ventana_cierre: "suscripcion",
  pago_recibido: "suscripcion",
  prueba_por_terminar: "suscripcion",
  prueba_terminada: "suscripcion",
  purga_aviso: "suscripcion",
  purga_recordatorio: "suscripcion",
  recarga_credito: "suscripcion",
  recordatorio_eliminacion: "suscripcion",
  saldo_proveedor_bajo: "suscripcion",
  solicitud_vencida: "suscripcion",
  suspension: "suscripcion",
  tarjeta_por_vencer: "suscripcion",
  exportacion_lista: "suscripcion",

  // El acceso al sistema: personal de la clínica y dueños de la app.
  bienvenida: "acceso",
  codigo_acceso_app: "acceso",
  contrasena_cambiada: "acceso",
  correo_nuevo_codigo: "acceso",
  invitacion_medico: "acceso",
  restablecer_contrasena: "acceso",
  restablecimiento_contrasena: "acceso",
  verificacion_correo: "acceso",

  // Facturación electrónica y documentos.
  comprobante_electronico: "facturacion",
  certificado_vacunas: "documento",
  documento_compartido: "documento",
  informe_disponible: "documento",
  receta_emitida: "documento",
  resultado_laboratorio: "documento",
  consentimiento_a_firmar: "documento",
  consentimiento_firmado: "documento",

  // La encuesta de satisfacción.
  encuesta_satisfaccion: "encuesta",

  // Lo comercial del CRM y la fidelización.
  recompra_sugerida: "campana",
  recuperacion_cliente: "campana",
  oportunidad_contacto: "campana",
  referido_premiado: "fidelizacion",
  paquete_agotado: "fidelizacion",
  paquete_por_vencer: "fidelizacion",
  paquete_saldo_bajo: "fidelizacion",
  paquete_sesion_programada: "fidelizacion",

  // Lo interno de la clínica, que no va a un cliente.
  agenda_dia_siguiente: "interno",
  arqueo_con_diferencia: "interno",
  seguimiento_faltante: "interno",
};

/** El origen por omisión de un tipo de correo. Ver arriba. */
export function origenDelTipo(tipo: string): string {
  // Todo lo demás es un aviso automático al cliente: recordatorios de
  // cita, preventivos, cumpleaños, condolencias, seguimientos.
  return ORIGEN_POR_TIPO[tipo] ?? "aviso_automatico";
}

export async function enviarCorreoTransaccional<T extends TipoCorreo>(
  db: EjecutorSql,
  tenantId: string | null,
  destinatario: string,
  tipo: T,
  datos: DatosPlantilla[T],
  // Los adjuntos son un dato del ENVÍO, no de la plantilla: la plantilla
  // dice qué se escribe y esto qué se acompaña. De ahí que vaya como
  // parámetro aparte y opcional, en vez de meter un Buffer dentro de
  // DatosPlantilla, donde lo tendrían que ignorar las otras 27.
  adjuntos?: AdjuntoEmail[],
  /**
   * El enlace de baja, para los tipos que lo exigen.
   *
   * Va como parámetro del ENVÍO por el mismo motivo que los adjuntos: no
   * es parte de lo que la plantilla dice, y meterlo en `DatosPlantilla`
   * obligaría a las otras 27 a declarar un campo que ignoran.
   */
  enlaceBaja?: string | null,
  /**
   * DE QUIÉN ES ESTE CORREO Y QUÉ LO ORIGINÓ (punto 25).
   *
   * Opcional porque no todos los correos tienen cliente —la invitación a
   * un médico, el aviso de saldo del proveedor de IA— y porque los que
   * sí lo tienen se van cableando de a poco. Cuando falta, el registro
   * de envíos resuelve el cliente por la dirección de correo y lo
   * muestra marcado como tal: una dirección no es una identidad, y decir
   * que sí lo es sería inventar el dato.
   */
  contexto?: {
    propietarioId?: string | null;
    pacienteId?: string | null;
    /** Por qué salió: aviso_automatico, campana, encuesta, facturacion… */
    origen?: string | null;
  }
): Promise<{
  correoEnviadoId: string | null;
  proveedorMessageId: string | null;
  resultado: "enviado" | "simulado" | "fallido" | "frenado" | "no_configurado";
}> {
  if (!resendConfigurado()) return { correoEnviadoId: null, proveedorMessageId: null, resultado: "no_configurado" };

  // -------------------------------------------------------------------
  // LA CLÍNICA DE DEMOSTRACIÓN NO MANDA CORREOS (prompt 21c).
  //
  // Va ACÁ y no en cada job ni en cada ruta: este es el único punto por
  // el que pasan los 29 tipos. Es el mismo motivo por el que
  // `avisoActivo()` vive en un solo lugar — un criterio repetido en
  // veinte sitios es un criterio que mañana va a decir veinte cosas.
  //
  // Se registra CON su motivo, en vez de devolver sin dejar rastro: la
  // pregunta «¿por qué el cliente no recibió el aviso?» tiene que poder
  // contestarse desde la base.
  //
  // Y SE REGISTRA COMO 'frenado', NO COMO 'fallido' (migración 282).
  // Decía fallido, y eso era una mentira con consecuencias: la pantalla
  // de Envíos a clientes cuenta los fallidos como fallas del sistema, y
  // la demostración de producción mostraba decenas de fallas que nunca
  // ocurrieron. Un correo frenado no se reintenta, no indica un problema
  // de entrega, y tampoco es «simulado» —simulado es «se hizo todo menos
  // mandarlo»; frenado es «se decidió no mandarlo»—.
  // -------------------------------------------------------------------
  const demo = await veredictoDeDemostracion(db, tenantId, tipo, destinatario);
  if (demo.bloquear) {
    let correoEnviadoId: string | null = null;
    try {
      const r = await db.query(
        `INSERT INTO correos_enviados (tenant_id, destinatario, tipo, resultado, error)
         VALUES ($1, $2, $3, 'frenado', $4) RETURNING id`,
        [tenantId, destinatario, tipo, demo.motivo]
      );
      correoEnviadoId = r.rows[0].id;
    } catch (errLog) {
      console.error("correos: no se pudo registrar el bloqueo por clínica de demostración", errLog);
    }
    return { correoEnviadoId, proveedorMessageId: null, resultado: "frenado" };
  }

  // Quién firma este correo — ver marcaCorreo.ts. En los correos al
  // consumidor final el nombre visible del remitente también es el del
  // comercio: si el encabezado dice la clínica y la bandeja dice
  // "Vetline Ai", la incoherencia se nota más que antes. El DOMINIO no
  // cambia (es el que autentica DKIM), solo el nombre.
  const marca = await resolverMarca(db, tipo, tenantId);
  const { asunto, texto, html } = construirCorreo(tipo, datos, marca, { enlaceBaja });
  try {
    const { id: proveedorMessageId, simulado } = await enviarEmail(
      destinatario,
      asunto,
      texto,
      html,
      {
        nombreRemitente: marca.esComercio ? marca.nombre : null,
        replyTo: marca.replyTo,
        adjuntos,
        // LA MARCA QUE ABRE LA PUERTA: ver `CORREOS_AL_PERSONAL` arriba.
        alPersonal: esCorreoAlPersonal(tipo),
        // LA COPIA OCULTA DE LA CLÍNICA. Va acá, en el punto único por el
        // que pasan los 29 tipos, y no en cada job: de eso depende que
        // «todos los correos automáticos al cliente» signifique todos.
        cco: await copiaOcultaDeLaClinica(db, tenantId, tipo),
        // LA SEGUNDA PUERTA: el código de acceso de la app, a una
        // dirección de la lista de prueba, sale aunque los avisos al
        // cliente estén apagados. Es la misma excepción que ya aplica la
        // clínica de demostración unas líneas más arriba —misma lista,
        // mismos tipos, una sola función que la decide—, usada acá para
        // el otro freno: `CORREOS_APAGADOS`.
        aLaListaDePrueba:
          TIPOS_QUE_LA_LISTA_DE_PRUEBA_DESBLOQUEA.has(tipo) &&
          (await esDireccionDePrueba(db, destinatario)),
      }
    );
    // «ENVIADO» SOLO SI SALIÓ DE VERDAD (punto 18).
    //
    // Antes esta fila decía siempre `enviado`, incluso cuando el envío
    // se había simulado porque `CORREOS_APAGADOS` estaba puesto. Así, al
    // diagnosticar por qué un correo no llegaba, el registro afirmaba
    // que sí se había mandado: los tres intentos de restablecimiento de
    // la demostración del 4 de diciembre figuraban como `enviado` y
    // ninguno había salido del servidor.
    //
    // Es el mismo defecto que ya apareció tres veces en este sistema: un
    // nombre que dice algo que el código no hace. El estado nuevo es
    // `simulado` y la migración 247 lo admite en el CHECK.
    const estado = simulado ? "simulado" : "enviado";
    // EL ASUNTO SE GUARDA ACÁ, donde ya está armado: es lo que la
    // clínica lee para saber qué se mandó, y lo que la purga por
    // retención borra pasado el plazo.
    const insert = await db.query(
      `INSERT INTO correos_enviados (tenant_id, destinatario, tipo, resultado, proveedor_message_id,
                                     asunto, propietario_id, paciente_id, origen)
       VALUES ($1, $2, $3, $5, $4, $6, $7, $8, $9) RETURNING id`,
      [
        tenantId,
        destinatario,
        tipo,
        proveedorMessageId,
        estado,
        // EL ASUNTO NO VIAJA CUANDO LLEVA UN SECRETO: ver
        // `ASUNTO_CON_SECRETO`. El registro muestra el nombre del tipo.
        elAsuntoLlevaUnSecreto(tipo) ? null : asunto,
        contexto?.propietarioId ?? null,
        contexto?.pacienteId ?? null,
        contexto?.origen ?? origenDelTipo(tipo),
      ]
    );
    return {
      correoEnviadoId: insert.rows[0].id,
      proveedorMessageId,
      resultado: estado as "enviado" | "simulado",
    };
  } catch (err) {
    console.error(`correos: no se pudo enviar "${tipo}" a ${destinatario}`, err);
    // RETURNING id acá también (a diferencia de la versión anterior) — un
    // llamador que necesite referenciar esta fila (ej. notificaciones.job.ts,
    // vía notificaciones.correo_enviado_id) tiene que poder hacerlo incluso
    // cuando el envío falló: es la misma fila que el webhook de rebotes
    // podría actualizar después si el fallo fue un rebote tardío.
    let correoEnviadoId: string | null = null;
    try {
      const insertFallido = await db.query(
        `INSERT INTO correos_enviados (tenant_id, destinatario, tipo, resultado, error,
                                       propietario_id, paciente_id, origen)
         VALUES ($1, $2, $3, 'fallido', $4, $5, $6, $7) RETURNING id`,
        [
          tenantId,
          destinatario,
          tipo,
          err instanceof Error ? err.message : String(err),
          contexto?.propietarioId ?? null,
          contexto?.pacienteId ?? null,
          contexto?.origen ?? origenDelTipo(tipo),
        ]
      );
      correoEnviadoId = insertFallido.rows[0].id;
    } catch (errLog) {
      console.error("correos: no se pudo registrar el envío fallido", errLog);
    }
    return { correoEnviadoId, proveedorMessageId: null, resultado: "fallido" };
  }
}
