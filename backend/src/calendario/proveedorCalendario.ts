// ---------------------------------------------------------------------
// LA INTERFAZ DEL CALENDARIO EXTERNO (prompt 05, §3).
//
// Solo tipos y la interfaz. No importa ninguna implementación, para que
// un módulo que necesita los tipos —la cola, un verificador— no arrastre
// el código de `fetch` contra Google. Es el mismo reparto de
// `proveedorHacienda.ts` / `proveedorActivo.ts`.
//
// El objetivo declarado del prompt: «sumar Microsoft 365 sin tocar la
// agenda». Por eso acá no aparece la palabra Google en ningún tipo, y
// nada de lo que la agenda usa habla de OAuth: la agenda encola una
// acción y esta interfaz la ejecuta.
// ---------------------------------------------------------------------

import { createHash } from "crypto";

/** La conexión de una persona, ya con sus tokens descifrados. */
export interface ConexionDeCalendario {
  id: string;
  tenantId: string;
  personaId: string;
  proveedor: "simulado" | "google" | "microsoft";
  cuenta: string | null;
  calendarioId: string | null;
  tokenAcceso: string | null;
  tokenRefresco: string | null;
  tokenExpira: Date | null;
  syncToken: string | null;
  /** Reloj del simulado. Ver el comentario de la migración 223. */
  versionVista: string;
  /** El canal de avisos push abierto, si hay. Lo necesita `cerrarCanal`. */
  canalId: string | null;
  canalRecurso: string | null;
  canalExpira: Date | null;
  incluirCliente: boolean;
}

/** Lo que se escribe en el calendario externo para una cita. */
export interface EventoAEscribir {
  /**
   * EL ID QUE EL EVENTO VA A TENER, calculado de la cita.
   *
   * No es cosmético: es la clave de idempotencia. Sin esto, un envío que
   * crea el evento y falla al guardar el mapeo deja un evento huérfano, y
   * el reintento crea OTRO. Lo vi pasar hoy: la huella no cabía en su
   * columna, el mapeo nunca se guardaba y el verificador encontró OCHO
   * eventos para la misma cita.
   *
   * Con el id derivado de la cita, crear dos veces es crear una vez: el
   * proveedor rechaza el duplicado y eso se interpreta como «ya estaba».
   */
  idPropuesto: string;
  /**
   * El título. Lo arma `contenidoDelEvento`, no cada implementación: el
   * §3 limita qué se puede publicar («Consulta — Toby (Golden)», sin
   * nada clínico) y esa regla tiene que vivir en UN lugar.
   */
  titulo: string;
  descripcion: string;
  /** Instantes absolutos. La conversión desde la hora local de la clínica ya ocurrió. */
  desde: Date;
  hasta: Date;
  /** La cita de Vetline, para marcar el evento como nuestro. */
  citaId: string;
  /** El enlace a la cita en Vetline. */
  enlace: string;
}

/** Un evento tal como lo devuelve el calendario externo. */
export interface EventoExterno {
  eventoId: string;
  /**
   * La cita de Vetline que este evento representa, si el proveedor
   * puede decirlo (lo marcamos al crearlo). `null` = evento propio del
   * médico.
   *
   * NO ALCANZA CON ESTO para decidir: `sincronizar.ts` cruza además
   * contra `cal_eventos`, porque un evento que el médico copió y pegó
   * puede traer nuestra marca sin ser la cita.
   */
  citaId: string | null;
  titulo: string | null;
  desde: Date | null;
  hasta: Date | null;
  todoElDia: boolean;
  /** El evento dice «estoy disponible»: no ocupa al médico. */
  transparente: boolean;
  cancelado: boolean;
}

export interface CambiosDelCalendario {
  eventos: EventoExterno[];
  /** Para pedir la próxima vez solo lo que cambió. */
  syncToken: string | null;
  /** El reloj del simulado. Ver la migración 223. */
  versionVista: string | null;
  /**
   * El proveedor pidió empezar de cero (en Google, un `410 Gone`: el
   * token de sincronización caducó). Quien llama tiene que recargar la
   * ventana entera en vez de creer que no hubo cambios.
   */
  reiniciar: boolean;
}

export interface CanalDeAvisos {
  canalId: string;
  recurso: string;
  expira: Date;
}

export class ErrorDeCalendario extends Error {
  constructor(
    message: string,
    /** `true` si vale la pena reintentar (red, 5xx, cuota). */
    readonly reintentable: boolean,
    /** `true` si el acceso se perdió y hay que pedir reconexión. */
    readonly accesoPerdido = false
  ) {
    super(message);
    this.name = "ErrorDeCalendario";
  }
}

export interface ProveedorCalendario {
  readonly nombre: "simulado" | "google" | "microsoft";

  /** ¿Está configurado para operar? Si no, dice exactamente qué falta. */
  disponible(): { ok: true } | { ok: false; falta: string };

  // --- Conexión -----------------------------------------------------
  /** A dónde manda al médico para que autorice. `estado` vuelve en el callback. */
  urlDeAutorizacion(estado: string, urlRetorno: string): string;
  /** Cambia el código del callback por los tokens. */
  canjearCodigo(
    codigo: string,
    urlRetorno: string
  ): Promise<{
    tokenAcceso: string;
    tokenRefresco: string | null;
    expiraEn: Date | null;
    cuenta: string | null;
  }>;
  /** Renueva el token de acceso. */
  refrescar(tokenRefresco: string): Promise<{ tokenAcceso: string; expiraEn: Date | null }>;
  /** Corta el acceso del lado del proveedor. Se llama ANTES de borrar los tokens. */
  revocar(conexion: ConexionDeCalendario): Promise<void>;
  /** Los calendarios de la cuenta, para que la persona elija uno. */
  listarCalendarios(
    conexion: ConexionDeCalendario
  ): Promise<Array<{ id: string; nombre: string; principal: boolean }>>;

  // --- Escritura ----------------------------------------------------
  crearEvento(
    conexion: ConexionDeCalendario,
    evento: EventoAEscribir
  ): Promise<{ eventoId: string; huella: string }>;
  actualizarEvento(
    conexion: ConexionDeCalendario,
    eventoId: string,
    evento: EventoAEscribir
  ): Promise<{ huella: string }>;
  borrarEvento(conexion: ConexionDeCalendario, eventoId: string): Promise<void>;

  // --- Lectura ------------------------------------------------------
  /**
   * Lo que cambió desde la última vez. Si no hay con qué pedir
   * incremental, se pide la ventana completa `desde`–`hasta`.
   */
  cambios(
    conexion: ConexionDeCalendario,
    ventana: { desde: Date; hasta: Date; completo: boolean }
  ): Promise<CambiosDelCalendario>;

  // --- Avisos push --------------------------------------------------
  /** Abre el canal de avisos. `null` si el proveedor no los soporta o no se puede. */
  abrirCanal(
    conexion: ConexionDeCalendario,
    urlCallback: string
  ): Promise<CanalDeAvisos | null>;
  cerrarCanal(conexion: ConexionDeCalendario): Promise<void>;
}

/**
 * EL CONTENIDO DEL EVENTO, EN UN SOLO LUGAR.
 *
 * El §3 es explícito: en el calendario del médico va «solo lo
 * necesario», sin diagnóstico ni datos clínicos, y el nombre del cliente
 * **solo si la clínica lo habilitó**. Si cada implementación armara su
 * título, bastaría con que la de Google creciera un campo para publicar
 * un dato clínico en un calendario que puede estar compartido con la
 * familia del médico.
 *
 * Lo que entra: tipo de cita, nombre del paciente y su raza, el enlace.
 * Lo que no entra NUNCA: motivo de consulta, diagnóstico, notas.
 */
export function contenidoDelEvento(datos: {
  tipoCita: string | null;
  paciente: string;
  raza: string | null;
  cliente: string | null;
  incluirCliente: boolean;
  enlace: string;
  sala: string | null;
}): { titulo: string; descripcion: string } {
  const mascota = datos.raza ? `${datos.paciente} (${datos.raza})` : datos.paciente;
  const titulo = `${datos.tipoCita ?? "Cita"} — ${mascota}`;
  const lineas: string[] = [];
  if (datos.incluirCliente && datos.cliente) lineas.push(`Cliente: ${datos.cliente}`);
  if (datos.sala) lineas.push(`Lugar: ${datos.sala}`);
  lineas.push(`Ver la cita en Vetline: ${datos.enlace}`);
  lineas.push("");
  lineas.push(
    "Este evento lo creó Vetline. La agenda de Vetline es la fuente de verdad: si mueve o cancela acá, el cambio se aplica allá."
  );
  return { titulo, descripcion: lineas.join("\n") };
}

/**
 * El id que le corresponde al evento de una cita en un calendario.
 *
 * Tiene que ser válido para Google: solo caracteres de `base32hex`
 * —`0-9` y `a-v`—, entre 5 y 1024. Los dígitos hexadecimales de un UUID
 * caen todos dentro de ese juego, así que alcanza con quitarle los
 * guiones y ponerle un prefijo legible.
 *
 * Lleva la conexión además de la cita porque la misma cita puede estar
 * en el calendario de más de una persona, y dos eventos distintos no
 * pueden compartir id.
 */
export function idDelEvento(citaId: string, conexionId: string): string {
  return `vet${citaId.replace(/-/g, "")}${conexionId.replace(/-/g, "").slice(0, 8)}`;
}

/**
 * La huella de lo que mandamos, para no reaccionar a nuestro propio
 * cambio.
 *
 * Sin esto, cada escritura nuestra vuelve como un cambio entrante, se
 * aplica, se vuelve a escribir, y la cita sincroniza en círculos. Es el
 * defecto clásico de toda sincronización bidireccional y el motivo de la
 * columna `cal_eventos.huella`.
 */
export function huellaDelEvento(e: EventoAEscribir): string {
  // ES UN RESUMEN, NO EL CONTENIDO. Concatenar título y fechas daba una
  // cadena de más de ochenta caracteres, y la columna es VARCHAR(80): el
  // INSERT fallaba, el mapeo no se guardaba y cada reintento creaba un
  // evento nuevo. Lo encontró `verificar_calendario_05` —ocho eventos
  // para una cita—, no yo leyendo el código.
  return createHash("sha256")
    .update([e.titulo, e.desde.toISOString(), e.hasta.toISOString()].join("|"))
    .digest("hex")
    .slice(0, 40);
}
