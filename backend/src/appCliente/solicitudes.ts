import { PoolClient } from "pg";
import { cambiarEstadoDeCita, crearCita } from "../agenda/citas";
import { emitirNotificacion } from "../notificaciones";
import { config } from "../config";
import { formatoFechaCorta } from "../agenda/citas";
import { nombreDePila } from "../nombreDePila";

// ---------------------------------------------------------------------
// LA BANDEJA DE RECEPCIÓN — fase 3, punto 4.
//
// Tres botones y nada más: **Confirmar**, **Proponer otra hora** y
// **Rechazar**. Los tres le avisan al cliente, y ese «los tres» es el
// punto: una solicitud contestada sin aviso es una solicitud que el
// cliente sigue esperando.
//
// ---------------------------------------------------------------------
// POR QUÉ «PROPONER OTRA HORA» NO MUEVE NADA
// ---------------------------------------------------------------------
//
// Proponer deja la propuesta escrita y **mantiene la solicitud viva**:
// la hora original le sigue guardada al cliente hasta que conteste. Si
// proponer soltara la hora, un cliente que abre el correo cinco minutos
// después se encontraría sin ninguna de las dos.
//
// La hora propuesta NO se retiene: nadie dijo todavía que la quiere, y
// bloquear dos horas por un cliente sería cobrarle a la agenda una
// decisión que no tomó.
// ---------------------------------------------------------------------

export interface SolicitudEnBandeja {
  id: string;
  propietarioId: string;
  cliente: string;
  pacienteId: string;
  paciente: string;
  servicio: string | null;
  medico: string | null;
  fecha: string;
  hora: string;
  duracionMinutos: number;
  notaCliente: string | null;
  estado: string;
  retenerHasta: string;
  creadoEn: string;
}

export async function bandeja(
  db: PoolClient,
  tenantId: string,
  opciones: { incluirCerradas?: boolean } = {}
): Promise<SolicitudEnBandeja[]> {
  const r = await db.query<{
    id: string;
    propietario_id: string;
    cliente: string;
    paciente_id: string;
    paciente: string;
    servicio: string | null;
    medico: string | null;
    fecha: string;
    hora: string;
    duracion_minutos: number;
    nota_cliente: string | null;
    estado: string;
    retener_hasta: string;
    creado_en: string;
  }>(
    `SELECT s.id, s.propietario_id, pr.nombre AS cliente, s.paciente_id,
            pa.nombre AS paciente, srv.etiqueta AS servicio, per.nombre AS medico,
            s.fecha::text, s.hora_inicio::text AS hora, s.duracion_minutos,
            s.nota_cliente, s.estado, s.retener_hasta::text, s.creado_en::text
       FROM app_cli_solicitudes_cita s
       JOIN propietarios pr ON pr.id = s.propietario_id
       JOIN pacientes pa ON pa.id = s.paciente_id
       LEFT JOIN app_cli_reservas_servicios srv ON srv.id = s.servicio_id
       LEFT JOIN personas per ON per.id = s.medico_id
      WHERE s.tenant_id = $1
        AND ($2::boolean OR s.estado IN ('retenida', 'otra_hora'))
      -- LAS PENDIENTES PRIMERO, Y ENTRE ELLAS LA QUE SE VENCE ANTES.
      --
      -- Ordenaba por la fecha de la CITA, que es otra cosa: una solicitud
      -- para dentro de tres semanas con el plazo por vencerse salia
      -- despues de una para mañana recien llegada. Lo que recepcion tiene
      -- que atender primero es lo que se le va a vencer, no lo que esta
      -- mas cerca en el calendario. Pedido del 14/12: «al abrir, las
      -- pendientes aparecen primero».
      ORDER BY s.estado = 'retenida' DESC, s.retener_hasta, s.fecha, s.hora_inicio`,
    [tenantId, opciones.incluirCerradas === true]
  );
  return r.rows.map((f) => ({
    id: f.id,
    propietarioId: f.propietario_id,
    cliente: f.cliente,
    pacienteId: f.paciente_id,
    paciente: f.paciente,
    servicio: f.servicio,
    medico: f.medico,
    fecha: f.fecha,
    hora: f.hora.slice(0, 5),
    duracionMinutos: Number(f.duracion_minutos),
    notaCliente: f.nota_cliente,
    estado: f.estado,
    retenerHasta: f.retener_hasta,
    creadoEn: f.creado_en,
  }));
}

export type ResultadoRespuesta = { ok: true } | { ok: false; error: string };

interface Viva {
  id: string;
  propietario_id: string;
  paciente_id: string;
  paciente: string;
  servicio_id: string | null;
  servicio: string | null;
  tipo_cita_id: string | null;
  medico_id: string;
  fecha: string;
  hora: string;
  duracion_minutos: number;
  nota_cliente: string | null;
}

/** La solicitud, si todavía se puede contestar. */
async function viva(
  db: PoolClient,
  tenantId: string,
  solicitudId: string
): Promise<Viva | null> {
  const r = await db.query<Viva>(
    `SELECT s.id, s.propietario_id, s.paciente_id, pa.nombre AS paciente,
            s.servicio_id, srv.etiqueta AS servicio, srv.tipo_cita_id,
            s.medico_id, s.fecha::text, s.hora_inicio::text AS hora,
            s.duracion_minutos, s.nota_cliente
       FROM app_cli_solicitudes_cita s
       JOIN pacientes pa ON pa.id = s.paciente_id
       LEFT JOIN app_cli_reservas_servicios srv ON srv.id = s.servicio_id
      WHERE s.id = $1 AND s.tenant_id = $2 AND s.estado IN ('retenida', 'otra_hora')`,
    [solicitudId, tenantId]
  );
  return r.rows[0] ?? null;
}

/** El aviso al cliente. Uno por cada final posible. */
async function avisar(
  db: PoolClient,
  tenantId: string,
  s: Viva,
  tipo: "cita_confirmada_app" | "cita_rechazada_app" | "cita_otra_hora" | "solicitud_vencida",
  extra: Record<string, unknown>
) {
  const t = await db.query<{ slug: string | null; nombre: string }>(
    `SELECT slug, nombre FROM tenants WHERE id = $1`,
    [tenantId]
  );
  const slug = t.rows[0]?.slug ?? "";
  const cliente = await db.query<{ nombre: string }>(
    `SELECT nombre FROM propietarios WHERE id = $1`,
    [s.propietario_id]
  );
  const nombre = cliente.rows[0]?.nombre ?? "";
  await emitirNotificacion(db, {
    tenantId,
    tipo,
    destinatarioTipo: "propietario",
    destinatarioId: s.propietario_id,
    pacienteId: s.paciente_id,
    asunto: `Su cita de ${s.paciente}`,
    contenido: `${s.fecha} a las ${s.hora.slice(0, 5)}`,
    datosCorreo: {
      nombreCliente: nombreDePila(nombre) || nombre,
      nombrePaciente: s.paciente,
      fecha: formatoFechaCorta(s.fecha),
      hora: s.hora.slice(0, 5),
      enlace: `${config.frontendUrl}/c/${slug}/citas`,
      ...extra,
    },
  });
}

export async function confirmar(
  db: PoolClient,
  tenantId: string,
  solicitudId: string,
  personaId: string | null
): Promise<ResultadoRespuesta> {
  const s = await viva(db, tenantId, solicitudId);
  if (!s) return { ok: false, error: "Esa solicitud ya no está pendiente." };

  // LA SOLICITUD SE CIERRA ANTES DE CREAR LA CITA, y no es un detalle
  // de orden: su propia hora está retenida, así que `ocupacionDelDia`
  // la cuenta como ocupada y `crearCita` rechazaría la cita por chocar
  // CONSIGO MISMA. Pasó en la primera prueba: confirmar contestaba
  // «esa hora se ocupó mientras la solicitud estaba pendiente».
  //
  // No abre una ventana para que otro tome la hora: el cambio vive en
  // esta transacción y nadie más lo ve hasta que termine. Si `crearCita`
  // falla, se restituye antes de contestar —el que llama atrapa el
  // error y devuelve 409 sin deshacer la transacción—.
  await db.query(`UPDATE app_cli_solicitudes_cita SET estado = 'confirmada' WHERE id = $1`, [
    solicitudId,
  ]);

  // LA CITA NACE ACÁ, por el camino de siempre. `crearCita` vuelve a
  // validar la disponibilidad: entre que el cliente pidió y recepción
  // confirmó pudo entrar una urgencia encima.
  let citaId: string;
  try {
    const creada = await crearCita(db, tenantId, {
      pacienteId: s.paciente_id,
      medicoId: s.medico_id,
      fecha: s.fecha,
      horaInicio: s.hora.slice(0, 5),
      duracionMinutos: Number(s.duracion_minutos),
      tipoCitaId: s.tipo_cita_id,
      motivoConsulta: s.nota_cliente ?? s.servicio ?? undefined,
    });
    citaId = String((creada.cita as { id: string }).id);
  } catch (err) {
    await db.query(`UPDATE app_cli_solicitudes_cita SET estado = 'retenida' WHERE id = $1`, [
      solicitudId,
    ]);
    const e = err as { name?: string };
    if (e.name === "CitaNoDisponible") {
      return {
        ok: false,
        error:
          "Esa hora se ocupó mientras la solicitud estaba pendiente. " +
          "Proponga otra hora o recháncela explicando qué pasó.",
      };
    }
    throw err;
  }

  await db.query(`UPDATE citas SET pedida_desde_app = true WHERE id = $1`, [citaId]);

  // Y QUEDA CONFIRMADA, no «programada». `crearCita` la deja
  // programada, que es lo correcto para una cita que la clínica
  // agenda por teléfono —todavía falta que el dueño diga que viene—.
  // Acá es al revés: el dueño ya dijo que quiere venir y la clínica
  // acaba de decir que sí. Sin esto el correo decía «su cita quedó
  // confirmada» y la app mostraba «pendiente de confirmar».
  //
  // Por `cambiarEstadoDeCita` y no por un UPDATE: ahí viven la
  // transición válida, la interacción del CRM y la actualización del
  // evento en el calendario externo. No manda otro correo: el de
  // 'confirmada' no tiene aviso propio.
  await cambiarEstadoDeCita(db, tenantId, citaId, "confirmada", { quien: personaId });
  await db.query(
    `UPDATE app_cli_solicitudes_cita
        SET cita_id = $2, respondido_por = $3, respondido_en = now()
      WHERE id = $1`,
    [solicitudId, citaId, personaId]
  );

  // EL AVISO DE LA APP Y EL DE SIEMPRE NO SE PISAN. `crearCita` ya
  // mandó `confirmacion_cita` —el de la clínica, el que recibe
  // cualquier cita— y este dice otra cosa: «le contestamos lo que
  // pidió». El cliente está esperando justamente este.
  const medico = await db.query<{ nombre: string }>(
    `SELECT nombre FROM personas WHERE id = $1`,
    [s.medico_id]
  );
  await avisar(db, tenantId, s, "cita_confirmada_app", {
    medico: medico.rows[0]?.nombre ?? null,
  });
  return { ok: true };
}

export async function rechazar(
  db: PoolClient,
  tenantId: string,
  solicitudId: string,
  personaId: string | null,
  motivo?: string | null
): Promise<ResultadoRespuesta> {
  const s = await viva(db, tenantId, solicitudId);
  if (!s) return { ok: false, error: "Esa solicitud ya no está pendiente." };
  const limpio = (motivo ?? "").trim().slice(0, 500) || null;
  await db.query(
    `UPDATE app_cli_solicitudes_cita
        SET estado = 'rechazada', respuesta = $2, respondido_por = $3, respondido_en = now()
      WHERE id = $1`,
    [solicitudId, limpio, personaId]
  );
  await avisar(db, tenantId, s, "cita_rechazada_app", { motivo: limpio });
  return { ok: true };
}

export async function proponerOtraHora(
  db: PoolClient,
  tenantId: string,
  solicitudId: string,
  personaId: string | null,
  fecha: string,
  hora: string,
  nota?: string | null
): Promise<ResultadoRespuesta> {
  const s = await viva(db, tenantId, solicitudId);
  if (!s) return { ok: false, error: "Esa solicitud ya no está pendiente." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !/^\d{2}:\d{2}$/.test(hora)) {
    return { ok: false, error: "Esa fecha o esa hora no son válidas." };
  }
  await db.query(
    `UPDATE app_cli_solicitudes_cita
        SET estado = 'otra_hora', propuesta_fecha = $2::date, propuesta_hora = $3::time,
            respuesta = $4, respondido_por = $5, respondido_en = now()
      WHERE id = $1`,
    [solicitudId, fecha, hora, (nota ?? "").trim().slice(0, 500) || null, personaId]
  );
  await avisar(db, tenantId, s, "cita_otra_hora", {
    fechaPedida: formatoFechaCorta(s.fecha),
    horaPedida: s.hora.slice(0, 5),
    fechaPropuesta: formatoFechaCorta(fecha),
    horaPropuesta: hora,
  });
  return { ok: true };
}

/**
 * El cliente acepta la hora que le propusieron.
 *
 * Es el único camino en que la cita nace sin que recepción toque nada,
 * y está bien: la hora la eligió la clínica.
 */
export async function aceptarPropuesta(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  solicitudId: string
): Promise<ResultadoRespuesta> {
  const r = await db.query<{
    propuesta_fecha: string | null;
    propuesta_hora: string | null;
  }>(
    `SELECT propuesta_fecha::text, propuesta_hora::text
       FROM app_cli_solicitudes_cita
      WHERE id = $1 AND tenant_id = $2 AND propietario_id = $3 AND estado = 'otra_hora'`,
    [solicitudId, tenantId, propietarioId]
  );
  const f = r.rows[0];
  if (!f?.propuesta_fecha || !f.propuesta_hora) {
    return { ok: false, error: "No hay ninguna hora propuesta para aceptar." };
  }
  // Se mueve la solicitud a la hora propuesta y se confirma por el
  // mismo camino: así la cita nace con todas las validaciones.
  await db.query(
    `UPDATE app_cli_solicitudes_cita
        SET fecha = propuesta_fecha, hora_inicio = propuesta_hora, estado = 'retenida'
      WHERE id = $1`,
    [solicitudId]
  );
  return confirmar(db, tenantId, solicitudId, null);
}

/**
 * Las solicitudes que se pasaron de su retención.
 *
 * Para el trabajo diario. Soltar la hora no es un castigo al cliente:
 * es no tenerle bloqueada una hora que nadie le confirmó.
 */
export async function vencidas(
  db: PoolClient,
  tenantId: string
): Promise<Array<{ id: string }>> {
  const r = await db.query<{ id: string }>(
    `SELECT id FROM app_cli_solicitudes_cita
      WHERE tenant_id = $1 AND estado = 'retenida' AND retener_hasta <= now()`,
    [tenantId]
  );
  return r.rows;
}

export async function marcarVencida(
  db: PoolClient,
  tenantId: string,
  solicitudId: string
): Promise<void> {
  const s = await viva(db, tenantId, solicitudId);
  await db.query(
    `UPDATE app_cli_solicitudes_cita SET estado = 'vencida' WHERE id = $1`,
    [solicitudId]
  );
  if (s) await avisar(db, tenantId, s, "solicitud_vencida", {});
}
