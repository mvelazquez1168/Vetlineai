import { PoolClient } from "pg";
import { cambiarEstadoDeCita, moverCita } from "../agenda/citas";
import { configuracion } from "./reservas";
import { fechaHoyEnZona, zonaDeLaClinica } from "../fecha";

// ---------------------------------------------------------------------
// MIS CITAS — pantalla 12.
//
// Tres listas y nada más: las próximas, las que la clínica sugirió sin
// hora, y las anteriores.
//
// ---------------------------------------------------------------------
// LO QUE EL CLIENTE VE DE UNA CITA, Y LO QUE NO
// ---------------------------------------------------------------------
//
// Ve: el día, la hora, el servicio, su mascota, quién la atiende y si
// está confirmada. NO ve: el motivo de consulta que escribió la
// recepcionista, el caso asociado, la sala, el equipo, ni el estado
// interno `registrada` / `en_consulta`. Son datos de la operación de la
// clínica; el dueño necesita saber cuándo venir y con quién.
//
// LOS ESTADOS SE TRADUCEN A DOS. La agenda tiene siete; en la app hay
// «pendiente de confirmar» y «confirmada», que es lo que el diseño
// muestra y lo único sobre lo que el cliente puede hacer algo.
// ---------------------------------------------------------------------

export interface CitaDelCliente {
  id: string;
  fecha: string;
  hora: string;
  pacienteId: string;
  paciente: string;
  servicio: string | null;
  medico: string | null;
  estado: "pendiente" | "confirmada";
  pedidaDesdeApp: boolean;
  /** Si puede cambiarla o cancelarla sola, según la ventana. */
  puedeCambiar: boolean;
}

export interface CitaAnterior {
  id: string;
  fecha: string;
  paciente: string;
  servicio: string | null;
  /** El informe publicado de esa visita, si lo hay (fase 2). */
  informeId: string | null;
}

export interface SolicitudDelCliente {
  id: string;
  fecha: string;
  hora: string;
  paciente: string;
  servicio: string | null;
  medico: string | null;
  estado: string;
  retenerHasta: string;
  /** Cuando recepción propuso otra hora, acá está. */
  propuestaFecha: string | null;
  propuestaHora: string | null;
  respuesta: string | null;
}

export interface SugeridaDelCliente {
  id: string;
  pacienteId: string;
  paciente: string;
  titulo: string;
  motivo: string | null;
  sugeridaPara: string | null;
  servicioId: string | null;
}

/** Cuántas horas faltan para una cita, en la zona de la clínica. */
function horasHasta(fecha: string, hora: string, ahora: Date): number {
  const cuando = new Date(`${fecha}T${hora.slice(0, 5)}:00Z`).getTime();
  return (cuando - ahora.getTime()) / 3600_000;
}

export async function proximas(
  db: PoolClient,
  tenantId: string,
  propietarioId: string
): Promise<CitaDelCliente[]> {
  const cfg = await configuracion(db, tenantId);
  const zona = await zonaDeLaClinica(db, tenantId);
  const hoy = fechaHoyEnZona(zona);
  const r = await db.query<{
    id: string;
    fecha: string;
    hora: string;
    paciente_id: string;
    paciente: string;
    servicio: string | null;
    medico: string | null;
    estado: string;
    pedida_desde_app: boolean;
  }>(
    `SELECT c.id, c.fecha::text, c.hora_inicio::text AS hora,
            c.paciente_id, pa.nombre AS paciente,
            tc.nombre AS servicio, per.nombre AS medico,
            c.estado, c.pedida_desde_app
       FROM citas c
       JOIN pacientes pa ON pa.id = c.paciente_id
       LEFT JOIN tipos_cita tc ON tc.id = c.tipo_cita_id
       LEFT JOIN personas per ON per.id = c.medico_id
      WHERE pa.propietario_id = $1
        AND c.fecha >= $2::date
        AND c.estado IN ('programada', 'confirmada')
      ORDER BY c.fecha, c.hora_inicio`,
    [propietarioId, hoy]
  );
  const ahora = new Date();
  return r.rows.map((f) => ({
    id: f.id,
    fecha: f.fecha,
    hora: f.hora.slice(0, 5),
    pacienteId: f.paciente_id,
    paciente: f.paciente,
    servicio: f.servicio,
    medico: f.medico,
    estado: f.estado === "confirmada" ? "confirmada" : "pendiente",
    pedidaDesdeApp: f.pedida_desde_app,
    puedeCambiar:
      cfg.activo && horasHasta(f.fecha, f.hora, ahora) >= cfg.ventanaCancelacionHoras,
  }));
}

export async function anteriores(
  db: PoolClient,
  propietarioId: string,
  limite = 20
): Promise<CitaAnterior[]> {
  const r = await db.query<{
    id: string;
    fecha: string;
    paciente: string;
    servicio: string | null;
    informe_id: string | null;
  }>(
    // EL INFORME SOLO SI ESTÁ PUBLICADO. El join con
    // `app_cli_publicaciones` es lo que lo garantiza: sin él se
    // ofrecería el enlace a un informe que el médico todavía no
    // revisó, y la fase 2 entera existe para que eso no pase.
    `SELECT c.id, c.fecha::text, pa.nombre AS paciente, tc.nombre AS servicio,
            (SELECT i.id
               FROM atenciones a
               JOIN app_cli_informes i ON i.atencion_id = a.id
               JOIN app_cli_publicaciones pub
                 ON pub.tipo = 'informe' AND pub.referencia_id = i.id
                AND pub.estado = 'publicado'
              WHERE a.cita_id = c.id
              LIMIT 1) AS informe_id
       FROM citas c
       JOIN pacientes pa ON pa.id = c.paciente_id
       LEFT JOIN tipos_cita tc ON tc.id = c.tipo_cita_id
      WHERE pa.propietario_id = $1
        AND c.estado IN ('completada', 'no_show', 'cancelada')
      ORDER BY c.fecha DESC, c.hora_inicio DESC
      LIMIT $2`,
    [propietarioId, limite]
  );
  return r.rows.map((f) => ({
    id: f.id,
    fecha: f.fecha,
    paciente: f.paciente,
    servicio: f.servicio,
    informeId: f.informe_id,
  }));
}

export async function solicitudesDelCliente(
  db: PoolClient,
  propietarioId: string
): Promise<SolicitudDelCliente[]> {
  const r = await db.query<{
    id: string;
    fecha: string;
    hora: string;
    paciente: string;
    servicio: string | null;
    medico: string | null;
    estado: string;
    retener_hasta: string;
    propuesta_fecha: string | null;
    propuesta_hora: string | null;
    respuesta: string | null;
  }>(
    `SELECT s.id, s.fecha::text, s.hora_inicio::text AS hora, pa.nombre AS paciente,
            srv.etiqueta AS servicio, per.nombre AS medico, s.estado,
            s.retener_hasta::text, s.propuesta_fecha::text, s.propuesta_hora::text,
            s.respuesta
       FROM app_cli_solicitudes_cita s
       JOIN pacientes pa ON pa.id = s.paciente_id
       LEFT JOIN app_cli_reservas_servicios srv ON srv.id = s.servicio_id
       LEFT JOIN personas per ON per.id = s.medico_id
      WHERE s.propietario_id = $1
        AND s.estado IN ('retenida', 'otra_hora')
      ORDER BY s.fecha, s.hora_inicio`,
    [propietarioId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    fecha: f.fecha,
    hora: f.hora.slice(0, 5),
    paciente: f.paciente,
    servicio: f.servicio,
    medico: f.medico,
    estado: f.estado,
    retenerHasta: f.retener_hasta,
    propuestaFecha: f.propuesta_fecha,
    propuestaHora: f.propuesta_hora ? f.propuesta_hora.slice(0, 5) : null,
    respuesta: f.respuesta,
  }));
}

export async function sugeridas(
  db: PoolClient,
  propietarioId: string
): Promise<SugeridaDelCliente[]> {
  const r = await db.query<{
    id: string;
    paciente_id: string;
    paciente: string;
    titulo: string;
    motivo: string | null;
    sugerida_para: string | null;
    servicio_id: string | null;
  }>(
    `SELECT g.id, g.paciente_id, pa.nombre AS paciente, g.titulo, g.motivo,
            g.sugerida_para::text, g.servicio_id
       FROM app_cli_citas_sugeridas g
       JOIN pacientes pa ON pa.id = g.paciente_id
      WHERE g.propietario_id = $1 AND g.estado = 'abierta' AND pa.estado = 'activo'
      ORDER BY g.sugerida_para NULLS LAST, g.creado_en`,
    [propietarioId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    pacienteId: f.paciente_id,
    paciente: f.paciente,
    titulo: f.titulo,
    motivo: f.motivo,
    sugeridaPara: f.sugerida_para,
    servicioId: f.servicio_id,
  }));
}

// ---------------------------------------------------------------------
// CANCELAR Y CAMBIAR
// ---------------------------------------------------------------------

export type ResultadoCambio = { ok: true } | { ok: false; error: string };

/**
 * La cita es suya, está viva y está dentro de la ventana.
 *
 * Devuelve la cita o el motivo por el que no se puede tocar. Las tres
 * comprobaciones van juntas a propósito: separarlas haría que cada
 * llamador eligiera cuáles hacer.
 */
/** Todo lo que `moverCita` necesita para no pisar nada. */
interface CitaCompleta {
  fecha: string;
  hora: string;
  medico_id: string;
  paciente_id: string;
  sala_id: string | null;
  tipo_cita_id: string | null;
  prioridad: "baja" | "normal" | "alta" | "emergencia";
  motivo_consulta: string | null;
  duracion: number;
}

async function citaTocable(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  citaId: string
): Promise<{ ok: true; cita: CitaCompleta } | { ok: false; error: string }> {
  const cfg = await configuracion(db, tenantId);
  // SE TRAE LA CITA ENTERA, y no solo lo que hace falta para decidir.
  // `moverCita` recibe el cuerpo completo y PISA lo que no le mandes:
  // llamarla con fecha, hora y duración dejaría la cita sin sala, sin
  // prioridad y sin el motivo que escribió la recepcionista.
  const r = await db.query<CitaCompleta & { estado: string }>(
    `SELECT c.fecha::text, c.hora_inicio::text AS hora, c.medico_id, c.paciente_id,
            c.sala_id, c.tipo_cita_id, c.prioridad, c.motivo_consulta,
            c.duracion_minutos AS duracion, c.estado
       FROM citas c JOIN pacientes pa ON pa.id = c.paciente_id
      WHERE c.id = $1 AND pa.propietario_id = $2`,
    [citaId, propietarioId]
  );
  const f = r.rows[0];
  // EL MISMO «no encontramos» PARA LA CITA DE OTRO Y PARA LA QUE NO
  // EXISTE: distinguirlas le diría a cualquiera si un id es real.
  if (!f) return { ok: false, error: "No encontramos esa cita." };
  if (!["programada", "confirmada"].includes(f.estado)) {
    return { ok: false, error: "Esa cita ya no se puede cambiar." };
  }
  if (horasHasta(f.fecha, f.hora, new Date()) < cfg.ventanaCancelacionHoras) {
    return {
      ok: false,
      error:
        `Faltan menos de ${cfg.ventanaCancelacionHoras} horas para su cita. ` +
        `Llame a la clínica y lo resolvemos.`,
    };
  }
  return { ok: true, cita: { ...f, duracion: Number(f.duracion) } };
}

export async function cancelar(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  citaId: string,
  motivo?: string | null
): Promise<ResultadoCambio> {
  const v = await citaTocable(db, tenantId, propietarioId, citaId);
  if (!v.ok) return v;
  // Por `cambiarEstadoDeCita` y no por un UPDATE: ahí viven la
  // transición válida, el aviso al dueño y la baja del evento en el
  // calendario externo del médico.
  await cambiarEstadoDeCita(db, tenantId, citaId, "cancelada", {
    motivoCancelacion: motivo?.trim()
      ? `La canceló el dueño desde la app: ${motivo.trim().slice(0, 200)}`
      : "La canceló el dueño desde la app.",
  });
  return { ok: true };
}

export async function cambiarHora(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  citaId: string,
  fecha: string,
  hora: string
): Promise<ResultadoCambio> {
  const v = await citaTocable(db, tenantId, propietarioId, citaId);
  if (!v.ok) return v;
  try {
    await moverCita(
      db,
      tenantId,
      citaId,
      {
        // Todo lo de antes, salvo el día y la hora. Ver `CitaCompleta`.
        pacienteId: v.cita.paciente_id,
        medicoId: v.cita.medico_id,
        salaId: v.cita.sala_id,
        tipoCitaId: v.cita.tipo_cita_id,
        prioridad: v.cita.prioridad,
        motivoConsulta: v.cita.motivo_consulta ?? undefined,
        duracionMinutos: v.cita.duracion,
        fecha,
        horaInicio: hora,
      },
      // `null` y no el id del médico: la movió el DUEÑO. Ver el
      // comentario de `moverCita`.
      null
    );
    return { ok: true };
  } catch (err) {
    // `CitaNoDisponible` trae el veredicto entero —con qué choca, qué
    // huecos quedan—, y nada de eso es para el cliente: son datos de la
    // agenda de la clínica.
    const e = err as { name?: string; message?: string };
    if (e.name === "CitaNoDisponible") {
      return { ok: false, error: "Esa hora ya no está disponible. Elija otra, por favor." };
    }
    throw err;
  }
}
