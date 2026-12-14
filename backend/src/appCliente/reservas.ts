import { PoolClient } from "pg";
import { huecosLibres, aMinutos } from "../agenda/disponibilidad";
import { crearCita } from "../agenda/citas";
import { fechaHoyEnZona, zonaDeLaClinica } from "../fecha";
import { sumarMinutosHabiles } from "../clinica/horarios";

// ---------------------------------------------------------------------
// RESERVAS EN LÍNEA — fase 3, puntos 2 y 4.
//
// ---------------------------------------------------------------------
// LO QUE ESTE MÓDULO NO HACE
// ---------------------------------------------------------------------
//
// No calcula disponibilidad. Eso lo hace `agenda/disponibilidad.ts`, que
// ya sabe de horarios de la clínica, horarios y turnos del médico,
// feriados, vacaciones, bloqueos, citas con su margen, salas, equipos
// con su cantidad y —lo que más importa acá— los eventos del Google
// Calendar del profesional.
//
// No crea citas. Eso lo hace `agenda/citas.ts: crearCita()`, que valida
// otra vez, hereda los equipos del tipo, deja la interacción en el CRM,
// manda el correo de confirmación y encola la sincronización con el
// calendario externo. Todo eso en la misma transacción.
//
// Lo que este módulo hace es UNA cosa: decidir **qué parte** de esa
// disponibilidad se le muestra a un cliente desde su teléfono. Que el
// médico tenga un hueco a las 3 no quiere decir que cualquiera pueda
// tomarlo.
//
// ---------------------------------------------------------------------
// LAS CUATRO PUERTAS, EN ORDEN
// ---------------------------------------------------------------------
//
//   1. ¿la clínica encendió las reservas en línea? (nace apagado);
//   2. ¿este tipo de cita está abierto, y con qué profesionales?;
//   3. ¿esta hora cae dentro de una franja que la clínica abrió?;
//   4. ¿la agenda la tiene libre? — y esto último es lo único que NO se
//      decide acá.
// ---------------------------------------------------------------------

export interface ConfigDeReservas {
  activo: boolean;
  modo: "automatica" | "solicitud";
  antelacionMinimaHoras: number;
  diasAFuturo: number;
  ventanaCancelacionHoras: number;
  retencionMinutos: number;
  maxPendientesPorCliente: number;
}

const POR_OMISION: ConfigDeReservas = {
  activo: false,
  modo: "solicitud",
  antelacionMinimaHoras: 12,
  diasAFuturo: 30,
  ventanaCancelacionHoras: 24,
  retencionMinutos: 240,
  maxPendientesPorCliente: 3,
};

export async function configuracion(
  db: PoolClient,
  tenantId: string
): Promise<ConfigDeReservas> {
  const r = await db.query<{
    activo: boolean;
    modo: "automatica" | "solicitud";
    antelacion_minima_horas: number;
    dias_a_futuro: number;
    ventana_cancelacion_horas: number;
    retencion_minutos: number;
    max_pendientes_por_cliente: number;
  }>(`SELECT * FROM app_cli_reservas_config WHERE tenant_id = $1`, [tenantId]);
  const f = r.rows[0];
  // SIN FILA, APAGADO. No es lo mismo que «con los valores por
  // omisión y encendido»: una clínica que nunca entró a la pantalla no
  // abrió su agenda.
  if (!f) return POR_OMISION;
  return {
    activo: f.activo,
    modo: f.modo,
    antelacionMinimaHoras: Number(f.antelacion_minima_horas),
    diasAFuturo: Number(f.dias_a_futuro),
    ventanaCancelacionHoras: Number(f.ventana_cancelacion_horas),
    retencionMinutos: Number(f.retencion_minutos),
    maxPendientesPorCliente: Number(f.max_pendientes_por_cliente),
  };
}

export async function guardarConfiguracion(
  db: PoolClient,
  tenantId: string,
  c: Partial<ConfigDeReservas>
): Promise<ConfigDeReservas> {
  const actual = await configuracion(db, tenantId);
  const n = { ...actual, ...c };
  await db.query(
    `INSERT INTO app_cli_reservas_config
       (tenant_id, activo, modo, antelacion_minima_horas, dias_a_futuro,
        ventana_cancelacion_horas, retencion_minutos, max_pendientes_por_cliente)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (tenant_id) DO UPDATE
       SET activo = EXCLUDED.activo, modo = EXCLUDED.modo,
           antelacion_minima_horas = EXCLUDED.antelacion_minima_horas,
           dias_a_futuro = EXCLUDED.dias_a_futuro,
           ventana_cancelacion_horas = EXCLUDED.ventana_cancelacion_horas,
           retencion_minutos = EXCLUDED.retencion_minutos,
           max_pendientes_por_cliente = EXCLUDED.max_pendientes_por_cliente,
           actualizado_en = now()`,
    [
      tenantId,
      n.activo,
      n.modo,
      n.antelacionMinimaHoras,
      n.diasAFuturo,
      n.ventanaCancelacionHoras,
      n.retencionMinutos,
      n.maxPendientesPorCliente,
    ]
  );
  return n;
}

// ---------------------------------------------------------------------
// LOS SERVICIOS RESERVABLES
// ---------------------------------------------------------------------

export interface ServicioReservable {
  id: string;
  tipoCitaId: string;
  etiqueta: string;
  indicaciones: string | null;
  duracionMinutos: number;
  medicos: Array<{ id: string; nombre: string }>;
}

/**
 * Lo que el cliente puede elegir en la pantalla 13.
 *
 * Un servicio SIN médicos no se devuelve. Una lista vacía de
 * profesionales es «todavía no decidieron quién atiende esto», y
 * ofrecerlo igual obligaría a la app a elegir médico por la clínica.
 */
export async function serviciosReservables(
  db: PoolClient,
  tenantId: string
): Promise<ServicioReservable[]> {
  const r = await db.query<{
    id: string;
    tipo_cita_id: string;
    etiqueta: string;
    indicaciones: string | null;
    duracion: number;
    medicos: Array<{ id: string; nombre: string }> | null;
  }>(
    `SELECT s.id, s.tipo_cita_id, s.etiqueta, s.indicaciones,
            COALESCE(s.duracion_minutos, tc.duracion_minutos) AS duracion,
            (SELECT json_agg(json_build_object('id', p.id, 'nombre', p.nombre) ORDER BY p.nombre)
               FROM app_cli_reservas_medicos m
               JOIN personas p ON p.id = m.medico_id
              WHERE m.servicio_id = s.id AND p.estado = 'activo') AS medicos
       FROM app_cli_reservas_servicios s
       JOIN tipos_cita tc ON tc.id = s.tipo_cita_id
      WHERE s.tenant_id = $1 AND s.activo AND tc.activo
      ORDER BY s.orden, s.etiqueta`,
    [tenantId]
  );
  return r.rows
    .filter((f) => (f.medicos ?? []).length > 0)
    .map((f) => ({
      id: f.id,
      tipoCitaId: f.tipo_cita_id,
      etiqueta: f.etiqueta,
      indicaciones: f.indicaciones,
      duracionMinutos: Number(f.duracion),
      medicos: f.medicos ?? [],
    }));
}

/**
 * Las franjas que la clínica abrió para ese servicio y ese médico.
 *
 * Sin ninguna franja, NO hay horas. Es la parte conservadora del
 * diseño y está explicada en la migración: si «sin franjas» quisiera
 * decir «todo el horario», encender el módulo abriría la agenda entera
 * sin que nadie lo decidiera.
 */
async function franjasDelDia(
  db: PoolClient,
  tenantId: string,
  servicioId: string,
  medicoId: string,
  fecha: string
): Promise<Array<{ desde: number; hasta: number }>> {
  const r = await db.query<{ desde: string; hasta: string }>(
    `SELECT desde::text, hasta::text
       FROM app_cli_reservas_franjas
      WHERE tenant_id = $1 AND servicio_id = $2
        AND (medico_id IS NULL OR medico_id = $3)
        AND dia_semana = EXTRACT(DOW FROM $4::date)::int
      ORDER BY desde`,
    [tenantId, servicioId, medicoId, fecha]
  );
  return r.rows.map((f) => ({
    desde: aMinutos(f.desde.slice(0, 5)),
    hasta: aMinutos(f.hasta.slice(0, 5)),
  }));
}

export interface HoraOfrecida {
  hora: string;
  medicoId: string;
}

export type ResultadoHoras =
  | { ok: true; horas: HoraOfrecida[]; duracionMinutos: number }
  | { ok: false; error: string };

/**
 * Las horas que se le muestran al cliente para un día.
 *
 * El orden de las comprobaciones es el que importa: primero lo que
 * depende de la política (¿está encendido? ¿el día está en rango? ¿hay
 * franja?) y al final lo que depende de la agenda, que es lo caro.
 */
export async function horasOfrecidas(
  db: PoolClient,
  tenantId: string,
  datos: { servicioId: string; fecha: string; medicoId?: string | null }
): Promise<ResultadoHoras> {
  const cfg = await configuracion(db, tenantId);
  if (!cfg.activo) {
    return { ok: false, error: "Esta clínica no recibe reservas por la app." };
  }

  const zona = await zonaDeLaClinica(db, tenantId);
  const hoy = fechaHoyEnZona(zona);
  if (datos.fecha < hoy) {
    return { ok: false, error: "Ese día ya pasó." };
  }
  const tope = new Date(`${hoy}T00:00:00Z`);
  tope.setUTCDate(tope.getUTCDate() + cfg.diasAFuturo);
  if (datos.fecha > tope.toISOString().slice(0, 10)) {
    return {
      ok: false,
      error: `Por ahora se puede reservar hasta ${cfg.diasAFuturo} días adelante.`,
    };
  }

  const servicios = await serviciosReservables(db, tenantId);
  const servicio = servicios.find((s) => s.id === datos.servicioId);
  if (!servicio) return { ok: false, error: "Ese servicio no se reserva por la app." };

  const medicos = datos.medicoId
    ? servicio.medicos.filter((m) => m.id === datos.medicoId)
    : servicio.medicos;
  if (medicos.length === 0) return { ok: false, error: "No encontramos a ese profesional." };

  // LA ANTELACIÓN MÍNIMA, en minutos desde ahora. Se compara contra el
  // instante de la hora propuesta en la zona de la clínica.
  const ahora = new Date();
  const minimo = new Date(ahora.getTime() + cfg.antelacionMinimaHoras * 3600_000);

  const horas: HoraOfrecida[] = [];
  for (const m of medicos) {
    const franjas = await franjasDelDia(db, tenantId, servicio.id, m.id, datos.fecha);
    if (franjas.length === 0) continue;

    const libres = await huecosLibres(db, tenantId, {
      fecha: datos.fecha,
      medicoId: m.id,
      duracionMinutos: servicio.duracionMinutos,
      tipoCitaId: servicio.tipoCitaId,
      paso: 30,
    });

    for (const h of libres) {
      const desde = aMinutos(h.horaInicio);
      const hasta = desde + servicio.duracionMinutos;
      // DENTRO DE UNA FRANJA ENTERA, no tocándola: una cita de 60
      // minutos que empieza a las 11:40 de una franja que cierra a las
      // 12:00 se sale de lo que la clínica abrió.
      if (!franjas.some((f) => desde >= f.desde && hasta <= f.hasta)) continue;
      if (instanteDe(datos.fecha, h.horaInicio, zona) < minimo) continue;
      horas.push({ hora: h.horaInicio, medicoId: m.id });
    }
  }

  horas.sort((a, b) => (a.hora < b.hora ? -1 : a.hora > b.hora ? 1 : 0));
  return { ok: true, horas, duracionMinutos: servicio.duracionMinutos };
}

/**
 * El instante real de una fecha y una hora en la zona de la clínica.
 *
 * Con `Date(\`${fecha}T${hora}\`)` se usaría la zona del SERVIDOR, que
 * corre en UTC: una cita de las 8:00 en Costa Rica se compararía como
 * si fueran las 8:00 UTC, seis horas antes, y la antelación mínima
 * dejaría pasar reservas para dentro de un rato.
 */
function instanteDe(fecha: string, hora: string, zona: string): Date {
  const base = new Date(`${fecha}T${hora}:00Z`);
  // Cuánto se corre esa zona respecto de UTC en ese instante.
  const enZona = new Date(base.toLocaleString("en-US", { timeZone: zona }));
  const enUtc = new Date(base.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(base.getTime() + (enUtc.getTime() - enZona.getTime()));
}

// ---------------------------------------------------------------------
// PEDIR LA CITA
// ---------------------------------------------------------------------

export type ResultadoReserva =
  | { ok: true; modo: "automatica"; citaId: string }
  | {
      ok: true;
      modo: "solicitud";
      solicitudId: string;
      retenerHasta: string;
      /**
       * Desde cuando la clinica puede confirmar, cuando la solicitud
       * llego con la clinica cerrada. `null` cuando estaba abierta.
       */
      confirmamosDesde: string | null;
      /** El aviso ya redactado, o `null` si no hace falta ninguno. */
      avisoFueraDeHorario: string | null;
    }
  | { ok: false; error: string };

/**
 * Lo que pasa cuando el cliente toca «Confirmar».
 *
 * En modo `automatica` nace la cita. En modo `solicitud` nace una
 * retención y recepción decide: los dos caminos vuelven a validar la
 * disponibilidad contra la agenda —no alcanza con que la hora
 * estuviera libre cuando se dibujó la pantalla— y los dos respetan el
 * tope de pendientes.
 */
export async function pedirCita(
  db: PoolClient,
  tenantId: string,
  datos: {
    propietarioId: string;
    pacienteId: string;
    servicioId: string;
    medicoId: string;
    fecha: string;
    hora: string;
    nota?: string | null;
  }
): Promise<ResultadoReserva> {
  const cfg = await configuracion(db, tenantId);
  if (!cfg.activo) return { ok: false, error: "Esta clínica no recibe reservas por la app." };

  // LO VENCIDO SE MARCA ACÁ, no se espera al trabajo diario.
  //
  // Dos razones, y las dos importan. La primera es lo que la pantalla ya
  // promete: una hora cuya retención venció vuelve a ofrecerse en el
  // acto. La segunda es que el índice único que impide dos retenciones
  // sobre la misma hora (migración 261) solo puede mirar
  // `estado = 'retenida'` —un índice parcial no puede llamar a `now()`—,
  // así que si lo vencido siguiera diciendo «retenida» bloquearía una
  // hora que está libre.
  await db.query(
    `UPDATE app_cli_solicitudes_cita
        SET estado = 'vencida'
      WHERE tenant_id = $1 AND estado = 'retenida' AND retener_hasta <= now()`,
    [tenantId]
  );

  // LA MASCOTA ES SUYA Y ESTÁ ACTIVA.
  const p = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM pacientes
      WHERE id = $1 AND propietario_id = $2 AND estado = 'activo'`,
    [datos.pacienteId, datos.propietarioId]
  );
  if (p.rows[0].n === "0") return { ok: false, error: "No encontramos esa mascota." };

  // EL TOPE DE PENDIENTES. Cuenta las dos cosas juntas —citas futuras
  // pedidas desde la app y solicitudes vivas— porque las dos ocupan la
  // agenda de la clínica.
  const pend = await db.query<{ n: string }>(
    `SELECT (
       (SELECT count(*) FROM citas c
          JOIN pacientes pa ON pa.id = c.paciente_id
         WHERE pa.propietario_id = $1 AND c.pedida_desde_app
           AND c.estado IN ('programada','confirmada') AND c.fecha >= current_date)
       +
       (SELECT count(*) FROM app_cli_solicitudes_cita s
         WHERE s.propietario_id = $1 AND s.estado = 'retenida' AND s.retener_hasta > now())
     )::text AS n`,
    [datos.propietarioId]
  );
  if (Number(pend.rows[0].n) >= cfg.maxPendientesPorCliente) {
    return {
      ok: false,
      error:
        `Ya tiene ${pend.rows[0].n} citas pedidas sin atender. ` +
        `Cuando pase alguna, o si la cancela, puede pedir otra.`,
    };
  }

  // LA HORA SIGUE SIENDO OFRECIBLE. Se vuelve a preguntar entero —no
  // solo «¿está libre?»— porque entre que se dibujó la pantalla y el
  // dedo tocó el botón pudo cambiar la franja, el servicio o el día.
  const r = await horasOfrecidas(db, tenantId, {
    servicioId: datos.servicioId,
    fecha: datos.fecha,
    medicoId: datos.medicoId,
  });
  if (!r.ok) return r;
  if (!r.horas.some((h) => h.hora === datos.hora && h.medicoId === datos.medicoId)) {
    return {
      ok: false,
      error: "Esa hora ya no está disponible. Elija otra, por favor.",
    };
  }

  const servicio = (await serviciosReservables(db, tenantId)).find(
    (s) => s.id === datos.servicioId
  )!;

  if (cfg.modo === "automatica") {
    const creada = await crearCita(db, tenantId, {
      pacienteId: datos.pacienteId,
      medicoId: datos.medicoId,
      fecha: datos.fecha,
      horaInicio: datos.hora,
      duracionMinutos: servicio.duracionMinutos,
      tipoCitaId: servicio.tipoCitaId,
      motivoConsulta: datos.nota?.trim() || servicio.etiqueta,
    });
    // `crearCita` devuelve `{cita, conflictos}`: los conflictos son los
    // avisos blandos que la agenda muestra, y acá no hay a quién
    // mostrárselos —el cliente no decide sobre la agenda de la
    // clínica—. Lo que importa es que la cita nació.
    const citaId = String((creada.cita as { id: string }).id);
    await db.query(`UPDATE citas SET pedida_desde_app = true WHERE id = $1`, [citaId]);
    return { ok: true, modo: "automatica", citaId };
  }

  // SI DOS PEDIDOS LLEGAN A LA VEZ, uno escribe y el otro choca con el
  // índice único. Perder esa carrera no es un error del sistema: es que
  // alguien tomó la hora un segundo antes, y al cliente se le dice
  // exactamente eso.
  // -------------------------------------------------------------------
  // EL PLAZO CORRE EN HORARIO DE ATENCION, no en horas de reloj
  // -------------------------------------------------------------------
  //
  // Esto decia `now() + ($10 || ' minutes')::interval`, y con los 240
  // minutos de hoy una solicitud de las 22:00 vencia a las 02:00 --de
  // madrugada, sin que nadie la hubiera visto--. A las 06:00 el job la
  // pasaba a «vencida» y la agenda liberaba la hora: al cliente le
  // cancelaban sola la reserva mientras dormia.
  //
  // `sumarMinutosHabiles` salta noches, los dias que la clinica no abre y
  // los feriados configurados, usando el MISMO horario que la agenda. Si
  // la clinica no tiene horario cargado se cae a horas de reloj, igual
  // que antes, y lo avisa con `enHorario: false`.
  const zona = await zonaDeLaClinica(db, tenantId);
  const plazo = await sumarMinutosHabiles(
    db,
    tenantId,
    new Date(),
    cfg.retencionMinutos,
    zona
  );

  let s;
  try {
    s = await db.query<{ id: string; retener_hasta: string }>(
      `INSERT INTO app_cli_solicitudes_cita
         (tenant_id, propietario_id, paciente_id, servicio_id, medico_id,
          fecha, hora_inicio, duracion_minutos, nota_cliente, retener_hasta)
       VALUES ($1,$2,$3,$4,$5,$6::date,$7::time,$8,$9,$10::timestamptz)
       RETURNING id, retener_hasta::text`,
      [
        tenantId,
        datos.propietarioId,
        datos.pacienteId,
        datos.servicioId,
        datos.medicoId,
        datos.fecha,
        datos.hora,
        servicio.duracionMinutos,
        datos.nota?.trim() || null,
        plazo.vence.toISOString(),
      ]
    );
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      return {
        ok: false,
        error: "Esa hora ya no está disponible. Elija otra, por favor.",
      };
    }
    throw err;
  }
  return {
    ok: true,
    modo: "solicitud",
    solicitudId: s.rows[0].id,
    retenerHasta: s.rows[0].retener_hasta,
    // FUERA DE HORARIO SE LO DECIMOS AL INSTANTE. Sin esto, el cliente
    // que pide a las 22:00 se queda esperando una confirmacion que no va
    // a llegar hasta la mañana, sin saberlo. `abreEn` viene en null
    // cuando la clinica ya esta abierta, asi que el aviso sale solo
    // cuando corresponde.
    confirmamosDesde: plazo.abreEn ? plazo.abreEn.toISOString() : null,
    avisoFueraDeHorario: plazo.abreEn
      ? `Recibimos su solicitud. Se la confirmamos a partir de las ${horaEnZona(
          plazo.abreEn,
          zona
        )}.`
      : null,
  };
}

/** La hora de un instante en la zona de la clinica, «08:00». */
function horaEnZona(d: Date, zona: string): string {
  return new Intl.DateTimeFormat("es-CR", {
    timeZone: zona,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}
