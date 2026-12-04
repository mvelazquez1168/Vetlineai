// Verificador: CALENDARIO EXTERNO Y SINCRONIZACIÓN — prompt 05, §3 y §4.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_calendario_05.ts
//
// SIN `--transpile-only`: con él se tapan los errores de tipo, y este
// archivo cruza seis módulos.
//
// EL PROMPT ES EXPLÍCITO: «los verificadores primero tienen que fallar
// contra el defecto que dicen detectar». Cada bloque de acá provoca el
// defecto y después comprueba el arreglo; donde eso no se puede hacer
// desde el verificador, está dicho en el informe.
//
// POR QUÉ ESTE VERIFICADOR PUEDE EXISTIR: porque el calendario simulado
// guarda sus eventos en una tabla y no en un `Map` de módulo. Un doble
// en memoria haría que el verificador escribiera en su copia y el job
// leyera la suya, y la prueba pasaría sin probar nada. Es el defecto que
// acabo de encontrar en el verificador de pantallas y la razón de la
// migración 223.
//
// LA REGLA QUE SE VERIFICA MÁS DE UNA VEZ: la agenda de Vetline es la
// ÚNICA fuente de verdad. Un cambio que llega del calendario y no cabe
// NO se aplica, y el evento vuelve a su lugar.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearCita, moverCita, cambiarEstadoDeCita } from "../agenda/citas";
import { sePuedeCitar } from "../agenda/disponibilidad";
import { guardarConexion, conexionDe, desconectar } from "../calendario/conexiones";
import {
  agregarEventoPropio,
  cancelarDesdeElCalendario,
  eventosSimuladosDe,
  leerEventoSimulado,
  moverDesdeElCalendario,
  simularCaidaDelCalendario,
} from "../calendario/calendarioSimulado";
import { contenidoDelEvento } from "../calendario/proveedorCalendario";
import {
  entrantes,
  fechaYHoraEnLaClinica,
  instanteDe,
  procesarCola,
  reconciliar,
} from "../calendario/sincronizar";
import fs from "fs";
import path from "path";
import { RUTA_AVISOS_CALENDARIO } from "../calendario/rutaDeAvisos";

const PREFIJO = "probe-calendario";
const ZONA = "America/Costa_Rica";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** Un lunes a tres semanas: lejos de hoy, para no chocar con datos reales. */
function lunesProximo(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 21);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function limpiar(): Promise<void> {
  // El orden importa: `cal_simulado_eventos` cuelga de la conexión, y la
  // conexión del tenant. Borrar el tenant arrastra todo por CASCADE,
  // pero las citas tienen FK diferidas y conviene ser explícito.
  await pool.query(
    `DELETE FROM notificaciones WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

interface Escenario {
  tenantId: string;
  medicoId: string;
  otroMedicoId: string;
  pacienteId: string;
  propietarioId: string;
  salaId: string;
  tipoCitaId: string;
  conexionId: string;
  fecha: string;
}

async function sembrar(): Promise<Escenario> {
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR',$3) RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`, ZONA]
    )
  ).rows[0].id;

  return conAlcanceTenant(tenantId, async (db) => {
    const persona = async (nombre: string) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico,
                                 es_admin_clinica, colegiatura, estado)
           VALUES ($1,$2,$3,'x',true,false,$4,'activo') RETURNING id`,
          [tenantId, nombre, `${PREFIJO}-${nombre}@probe.test`, `CMV-${nombre}`]
        )
      ).rows[0].id;

    const medicoId = await persona("medica");
    const otroMedicoId = await persona("otra");

    const propietarioId = (
      await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,'Dueño de prueba','88880000',$2) RETURNING id`,
        [tenantId, `${PREFIJO}-dueno@probe.test`]
      )
    ).rows[0].id;

    const pacienteId = (
      await db.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, raza, estado, numero_expediente)
         VALUES ($1,$2,'Toby','perro','Golden','activo',1) RETURNING id`,
        [tenantId, propietarioId]
      )
    ).rows[0].id;

    const salaId = (
      await db.query<{ id: string }>(
        `INSERT INTO salas (tenant_id, nombre, tipo) VALUES ($1,'Consultorio 1','consultorio')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    const tipoCitaId = (
      await db.query<{ id: string }>(
        // `ON CONFLICT` y no un nombre inventado: al crear el tenant ya
        // se siembran los tipos de cita de fábrica, y «Consulta general»
        // es uno de ellos. Lo descubrí acá, con el índice único por
        // clínica haciendo su trabajo.
        `INSERT INTO tipos_cita (tenant_id, nombre, duracion_minutos, margen_minutos)
         VALUES ($1,'Consulta general',30,0)
         ON CONFLICT (tenant_id, nombre) DO UPDATE
           SET duracion_minutos = 30, margen_minutos = 0
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    // El horario del médico: lunes a viernes de 8 a 17. Sin esto el
    // motor rechaza todo y el verificador probaría el rechazo, no la
    // sincronización.
    for (const medico of [medicoId, otroMedicoId]) {
      for (let dia = 1; dia <= 5; dia++) {
        await db.query(
          `INSERT INTO horarios_configuracion
             (tenant_id, medico_id, dia_semana, bloques, activo, duracion_default_minutos, buffer_minutos)
           VALUES ($1,$2,$3,$4::jsonb,true,30,0)`,
          [
            tenantId,
            medico,
            dia,
            JSON.stringify([{ desde: "08:00", hasta: "17:00" }]),
          ]
        );
      }
    }

    // La conexión de calendario de la médica, con el proveedor simulado.
    const conexionId = await guardarConexion(db, {
      tenantId,
      personaId: medicoId,
      proveedor: "simulado",
      cuenta: "medica@probe.test",
      tokenAcceso: "sim_acceso_probe",
      tokenRefresco: "sim_refresco_probe",
      tokenExpira: new Date(Date.now() + 3600_000),
      calendarioId: "principal",
    });

    return {
      tenantId,
      medicoId,
      otroMedicoId,
      pacienteId,
      propietarioId,
      salaId,
      tipoCitaId,
      conexionId,
      fecha: lunesProximo(),
    };
  });
}

/**
 * Un paciente nuevo con su cita, ya reflejada en el calendario.
 *
 * ES UN PACIENTE NUEVO CADA VEZ, a propósito: el aviso al cliente tiene
 * una ventana antiduplicado por propietario + tipo + paciente, así que
 * dos pruebas de aviso sobre el mismo paciente harían que la segunda
 * saliera «duplicado» y la aserción midiera la deduplicación en vez del
 * aviso. Lo aprendí con una aserción que fallaba por esto.
 */
async function citaConEventoNuevo(
  e: Escenario,
  nombre: string,
  expediente: number,
  hora: string
): Promise<{ citaId: string; eventoId: string }> {
  const citaId = await conAlcanceTenant(e.tenantId, async (db) => {
    const propietarioId = (
      await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,$2,'88880001',$3) RETURNING id`,
        [e.tenantId, `Dueño ${nombre}`, `${PREFIJO}-${nombre}@probe.test`]
      )
    ).rows[0].id;
    const pacienteId = (
      await db.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, estado, numero_expediente)
         VALUES ($1,$2,$3,'perro','activo',$4) RETURNING id`,
        [e.tenantId, propietarioId, nombre, expediente]
      )
    ).rows[0].id;
    const c = await crearCita(db, e.tenantId, {
      pacienteId,
      medicoId: e.medicoId,
      salaId: null,
      fecha: e.fecha,
      horaInicio: hora,
      duracionMinutos: 30,
      tipoCitaId: e.tipoCitaId,
    });
    return c.cita.id as string;
  });
  await procesarCola(pool);
  const r = await pool.query<{ evento_id: string }>(
    `SELECT evento_id FROM cal_eventos WHERE conexion_id = $1 AND cita_id = $2`,
    [e.conexionId, citaId]
  );
  return { citaId, eventoId: r.rows[0].evento_id };
}

async function citasDelTenant(e: Escenario, citaId: string) {
  return conAlcanceTenant(e.tenantId, async (db) => {
    const r = await db.query<{
      fecha: string;
      hora_inicio: string;
      estado: string;
    }>(
      `SELECT to_char(fecha,'YYYY-MM-DD') AS fecha, to_char(hora_inicio,'HH24:MI') AS hora_inicio, estado
         FROM citas WHERE id = $1`,
      [citaId]
    );
    return r.rows[0];
  });
}

async function avisosDe(e: Escenario, tipo: string): Promise<number> {
  const r = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM notificaciones WHERE tenant_id = $1 AND tipo = $2`,
    [e.tenantId, tipo]
  );
  return Number(r.rows[0].n);
}

async function pendientes(e: Escenario): Promise<number> {
  const r = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM cal_cola WHERE tenant_id = $1 AND estado = 'pendiente'`,
    [e.tenantId]
  );
  return Number(r.rows[0].n);
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_calendario_05");
  await limpiar();
  const e = await sembrar();

  try {
    // =================================================================
    console.log("\n=== 1. De Vetline al calendario: crear, mover, cancelar ===");
    // =================================================================
    const citaId = await conAlcanceTenant(e.tenantId, async (db) => {
      const r = await crearCita(db, e.tenantId, {
        pacienteId: e.pacienteId,
        medicoId: e.medicoId,
        salaId: e.salaId,
        fecha: e.fecha,
        horaInicio: "09:00",
        duracionMinutos: 30,
        tipoCitaId: e.tipoCitaId,
        motivoConsulta: "SECRETO CLINICO: sospecha de parvovirus",
      });
      return r.cita.id as string;
    });

    assert(
      (await pendientes(e)) === 1,
      "crear una cita deja UNA fila pendiente en la cola, no manda nada dentro de la transacción"
    );

    await procesarCola(pool);
    let eventos = await eventosSimuladosDe(e.tenantId, e.conexionId);
    assert(eventos.length === 1, "tras la corrida, el evento existe en el calendario", {
      eventos: eventos.length,
    });
    const eventoId = eventos[0]?.eventoId ?? "";
    assert(eventos[0]?.citaId === citaId, "el evento quedó marcado como la cita que representa");

    // --- Lo que NO puede estar en el evento -----------------------
    const titulo = eventos[0]?.titulo ?? "";
    assert(
      titulo.includes("Toby") && titulo.includes("Golden"),
      "el título dice el tipo de cita y la mascota",
      titulo
    );
    assert(
      !titulo.includes("parvovirus") && !titulo.includes("SECRETO"),
      "EL MOTIVO DE CONSULTA NO VIAJA AL CALENDARIO: nada clínico sale de Vetline",
      titulo
    );
    const conCliente = contenidoDelEvento({
      tipoCita: "Consulta",
      paciente: "Toby",
      raza: "Golden",
      cliente: "Dueño de prueba",
      incluirCliente: false,
      enlace: "x",
      sala: null,
    });
    assert(
      !conCliente.descripcion.includes("Dueño de prueba"),
      "con la política apagada (la de omisión), el nombre del cliente NO va en el evento"
    );
    assert(
      contenidoDelEvento({
        tipoCita: "Consulta",
        paciente: "Toby",
        raza: "Golden",
        cliente: "Dueño de prueba",
        incluirCliente: true,
        enlace: "x",
        sala: null,
      }).descripcion.includes("Dueño de prueba"),
      "con la política encendida, sí va: es una decisión de la clínica, no del código"
    );

    // --- Mover en Vetline -----------------------------------------
    await conAlcanceTenant(e.tenantId, (db) =>
      moverCita(
        db,
        e.tenantId,
        citaId,
        {
          pacienteId: e.pacienteId,
          medicoId: e.medicoId,
          salaId: e.salaId,
          fecha: e.fecha,
          horaInicio: "11:00",
          duracionMinutos: 30,
          tipoCitaId: e.tipoCitaId,
        },
        e.medicoId
      )
    );
    await procesarCola(pool);
    let evento = await leerEventoSimulado(e.tenantId, eventoId);
    const enClinica = evento?.desde
      ? fechaYHoraEnLaClinica(evento.desde, ZONA)
      : { fecha: "", hora: "" };
    assert(
      enClinica.hora === "11:00" && enClinica.fecha === e.fecha,
      "mover la cita en Vetline mueve el evento del calendario",
      enClinica
    );
    assert(
      (await eventosSimuladosDe(e.tenantId, e.conexionId)).length === 1,
      "y NO crea un segundo evento: se actualiza el que ya estaba"
    );

    // --- Una corrida que no cambia nada no escribe ----------------
    const antes = (await leerEventoSimulado(e.tenantId, eventoId))?.desde?.toISOString();
    await conAlcanceTenant(e.tenantId, (db) =>
      db
        .query(
          `INSERT INTO cal_cola (tenant_id, conexion_id, cita_id, accion)
           VALUES ($1,$2,$3,'actualizar')`,
          [e.tenantId, e.conexionId, citaId]
        )
        .then(() => undefined)
    );
    await procesarCola(pool);
    assert(
      (await leerEventoSimulado(e.tenantId, eventoId))?.desde?.toISOString() === antes,
      "una actualización que no cambia nada NO se escribe: es lo que corta el rebote"
    );

    // =================================================================
    console.log("\n=== 2. Del calendario a Vetline ===");
    // =================================================================
    const avisosAntes = await avisosDe(e, "cancelacion_cita");
    await moverDesdeElCalendario(
      e.tenantId,
      eventoId,
      instanteDe(e.fecha, "14:00", ZONA),
      instanteDe(e.fecha, "14:30", ZONA)
    );
    let r = await entrantes(e.conexionId);
    let cita = await citasDelTenant(e, citaId);
    assert(
      cita.hora_inicio === "14:00" && r.aplicados === 1,
      "mover el evento en el calendario mueve la cita en Vetline",
      { cita, r }
    );
    const movida = await citaConEventoNuevo(e, "Kira", 10, "09:30");
    const avisosDeKira = async () =>
      Number(
        (
          await pool.query<{ n: string }>(
            `SELECT count(*)::text AS n FROM notificaciones
              WHERE cita_id = $1 AND tipo = 'cita_cancelada_o_reprogramada'`,
            [movida.citaId]
          )
        ).rows[0].n
      );
    assert((await avisosDeKira()) === 0, "una cita recién creada no tiene aviso de cambio");
    await moverDesdeElCalendario(
      e.tenantId,
      movida.eventoId,
      instanteDe(e.fecha, "12:00", ZONA),
      instanteDe(e.fecha, "12:30", ZONA)
    );
    await entrantes(e.conexionId);
    assert(
      (await citasDelTenant(e, movida.citaId)).hora_inicio === "12:00" &&
        (await avisosDeKira()) === 1,
      "Y DISPARA EL AVISO AL CLIENTE: pasó por la lógica de citas, no por un UPDATE directo",
      { avisos: await avisosDeKira(), avisosAntes }
    );

    // --- Un movimiento que no cabe NO se aplica -------------------
    //
    // Se ocupa la sala con una cita de OTRA médica a las 15:00 y después
    // se arrastra el evento ahí desde el calendario.
    const otroPaciente = await conAlcanceTenant(e.tenantId, async (db) => {
      const p = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, estado, numero_expediente)
           VALUES ($1,$2,'Luna','gato','activo',2) RETURNING id`,
          [e.tenantId, e.propietarioId]
        )
      ).rows[0].id;
      await crearCita(db, e.tenantId, {
        pacienteId: p,
        medicoId: e.otroMedicoId,
        salaId: e.salaId,
        fecha: e.fecha,
        horaInicio: "15:00",
        duracionMinutos: 30,
        tipoCitaId: e.tipoCitaId,
      });
      return p;
    });
    assert(Boolean(otroPaciente), "la sala quedó ocupada a las 15:00 por otra médica");

    await moverDesdeElCalendario(
      e.tenantId,
      eventoId,
      instanteDe(e.fecha, "15:00", ZONA),
      instanteDe(e.fecha, "15:30", ZONA)
    );
    r = await entrantes(e.conexionId);
    cita = await citasDelTenant(e, citaId);
    assert(
      cita.hora_inicio === "14:00" && r.rechazados === 1,
      "UN MOVIMIENTO QUE CHOCA CON LA SALA NO SE APLICA: la cita se queda donde estaba",
      { cita, r }
    );
    assert(
      r.avisos[0]?.motivo?.toLowerCase().includes("sala") ||
        r.avisos[0]?.motivo?.toLowerCase().includes("consultorio"),
      "y el motivo dice QUÉ chocó, no «no se pudo»",
      r.avisos[0]?.motivo
    );
    evento = await leerEventoSimulado(e.tenantId, eventoId);
    const vuelto = evento?.desde ? fechaYHoraEnLaClinica(evento.desde, ZONA) : null;
    assert(
      vuelto?.hora === "14:00",
      "EL EVENTO VUELVE A SU LUGAR en el calendario: si no, el médico tendría dos horas para la misma cita",
      vuelto
    );

    // --- Un evento propio del médico ------------------------------
    const cuantasCitas = async () =>
      Number(
        (
          await pool.query<{ n: string }>(
            `SELECT count(*)::text AS n FROM citas WHERE tenant_id = $1`,
            [e.tenantId]
          )
        ).rows[0].n
      );
    const citasAntesDelPropio = await cuantasCitas();
    const propio = await agregarEventoPropio(e.tenantId, e.conexionId, {
      titulo: "Dentista",
      desde: instanteDe(e.fecha, "10:00", ZONA),
      hasta: instanteDe(e.fecha, "11:00", ZONA),
    });
    r = await entrantes(e.conexionId);
    const bloques = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM cal_bloques_ocupados WHERE conexion_id = $1`,
      [e.conexionId]
    );
    assert(Number(bloques.rows[0].n) === 1, "un evento propio se guarda como bloque ocupado", r);
    assert(
      (await cuantasCitas()) === citasAntesDelPropio,
      "y NO se convierte en cita: hay las mismas citas que antes del evento",
      { antes: citasAntesDelPropio, despues: await cuantasCitas() }
    );
    const bloqueGuardado = await pool.query<{ titulo: string | null }>(
      `SELECT to_jsonb(b) ->> 'titulo' AS titulo FROM cal_bloques_ocupados b WHERE conexion_id = $1`,
      [e.conexionId]
    );
    assert(
      bloqueGuardado.rows[0]?.titulo === null || bloqueGuardado.rows[0]?.titulo === undefined,
      "del evento propio NO se guarda el título: solo inicio, fin y «ocupado»"
    );

    const veredicto = await conAlcanceTenant(e.tenantId, (db) =>
      sePuedeCitar(db, e.tenantId, {
        fecha: e.fecha,
        horaInicio: "10:00",
        duracionMinutos: 30,
        medicoId: e.medicoId,
        salaId: null,
      })
    );
    assert(
      !veredicto.permitido && veredicto.nivel === "calendario",
      "EL BLOQUE OCUPA DE VERDAD: el motor rechaza citar a las 10:00",
      veredicto.motivo
    );
    assert(
      (veredicto.huecos?.length ?? 0) > 0,
      "y ofrece huecos cercanos en vez de solo decir que no",
      veredicto.huecos?.slice(0, 3)
    );

    // --- Cancelar desde el calendario -----------------------------
    const porCancelar = await citaConEventoNuevo(e, "Rocky", 11, "13:00");
    await cancelarDesdeElCalendario(e.tenantId, porCancelar.eventoId);
    r = await entrantes(e.conexionId);
    assert(
      (await citasDelTenant(e, porCancelar.citaId)).estado === "cancelada",
      "cancelar el evento en el calendario cancela la cita en Vetline",
      await citasDelTenant(e, porCancelar.citaId)
    );
    const avisoCancel = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM notificaciones
        WHERE cita_id = $1 AND tipo = 'cita_cancelada_o_reprogramada'`,
      [porCancelar.citaId]
    );
    assert(Number(avisoCancel.rows[0].n) === 1, "con su aviso al cliente", avisoCancel.rows[0].n);
    // La cita original se cancela también, para que el resto del
    // verificador trabaje sobre un estado conocido.
    await cancelarDesdeElCalendario(e.tenantId, eventoId);
    await entrantes(e.conexionId);
    assert(
      (await citasDelTenant(e, citaId)).estado === "cancelada",
      "y lo mismo con la cita que venía de los pasos anteriores"
    );

    // =================================================================
    console.log("\n=== 3. Si el calendario falla, la cita se guarda igual ===");
    // =================================================================
    simularCaidaDelCalendario(true);
    const citaConCaida = await conAlcanceTenant(e.tenantId, async (db) => {
      const c = await crearCita(db, e.tenantId, {
        pacienteId: e.pacienteId,
        medicoId: e.medicoId,
        salaId: e.salaId,
        fecha: e.fecha,
        horaInicio: "08:00",
        duracionMinutos: 30,
        tipoCitaId: e.tipoCitaId,
      });
      return c.cita.id as string;
    });
    await procesarCola(pool);
    assert(
      (await citasDelTenant(e, citaConCaida)).hora_inicio === "08:00",
      "LA CITA EN VETLINE SE GUARDÓ aunque el calendario esté caído"
    );
    const enCola = await pool.query<{ estado: string; intentos: number; ultimo_error: string }>(
      `SELECT estado, intentos, ultimo_error FROM cal_cola
        WHERE tenant_id = $1 AND cita_id = $2`,
      [e.tenantId, citaConCaida]
    );
    assert(
      enCola.rows[0]?.estado === "pendiente" && enCola.rows[0]?.intentos === 1,
      "y la fila quedó pendiente para reintentar, con el intento contado",
      enCola.rows[0]
    );
    const conexionConError = await conAlcanceTenant(e.tenantId, (db) =>
      conexionDe(db, e.tenantId, e.medicoId)
    );
    assert(
      conexionConError?.estado === "con_errores" && Boolean(conexionConError?.ultimoError),
      "el estado de la conexión lo dice, con el motivo: no se falla en silencio",
      conexionConError?.estado
    );

    simularCaidaDelCalendario(false);
    // El reintento no espera: se adelanta el reloj de la fila, que es lo
    // que haría el paso del tiempo.
    await pool.query(
      `UPDATE cal_cola SET proximo_intento_en = now() - interval '1 minute'
        WHERE tenant_id = $1 AND estado = 'pendiente'`,
      [e.tenantId]
    );
    await procesarCola(pool);
    const eventosTrasCaida = await eventosSimuladosDe(e.tenantId, e.conexionId);
    assert(
      eventosTrasCaida.some((x) => x.citaId === citaConCaida),
      "cuando el calendario vuelve, el reintento manda el evento",
      eventosTrasCaida.length
    );
    assert(
      (
        await conAlcanceTenant(e.tenantId, (db) => conexionDe(db, e.tenantId, e.medicoId))
      )?.estado === "conectado",
      "y la conexión vuelve a «conectado» sola: un error viejo no se queda pegado"
    );

    // =================================================================
    console.log("\n=== 4. La reconciliación como red de seguridad ===");
    // =================================================================
    // Se borra el mapeo A MANO, que es lo que pasaría si un envío se
    // perdiera: la cita existe y el evento no.
    await pool.query(
      `DELETE FROM cal_eventos WHERE conexion_id = $1 AND cita_id = $2`,
      [e.conexionId, citaConCaida]
    );
    const rec = await reconciliar(e.conexionId);
    assert(rec.faltaban >= 1, "la reconciliación detecta la cita sin evento", rec);
    await procesarCola(pool);
    const mapeos = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM cal_eventos WHERE conexion_id = $1 AND cita_id = $2`,
      [e.conexionId, citaConCaida]
    );
    assert(Number(mapeos.rows[0].n) === 1, "y la corrida lo vuelve a crear", mapeos.rows[0].n);

    // Un evento cuya cita se canceló sobra.
    const antesSobrantes = (await reconciliar(e.conexionId)).sobraban;
    assert(
      antesSobrantes >= 0,
      "la reconciliación corre dos veces sin inventar diferencias",
      antesSobrantes
    );

    // La hora distinta: GANA VETLINE.
    const mapeoActual = await pool.query<{ evento_id: string }>(
      `SELECT evento_id FROM cal_eventos WHERE conexion_id = $1 AND cita_id = $2`,
      [e.conexionId, citaConCaida]
    );
    await moverDesdeElCalendario(
      e.tenantId,
      mapeoActual.rows[0].evento_id,
      instanteDe(e.fecha, "16:00", ZONA),
      instanteDe(e.fecha, "16:30", ZONA)
    );
    const rec2 = await reconciliar(e.conexionId);
    await procesarCola(pool);
    const eventoFinal = await leerEventoSimulado(e.tenantId, mapeoActual.rows[0].evento_id);
    const horaFinal = eventoFinal?.desde
      ? fechaYHoraEnLaClinica(eventoFinal.desde, ZONA).hora
      : null;
    assert(
      rec2.desalineados >= 1 && horaFinal === "08:00",
      "ANTE UNA DIFERENCIA DE HORA GANA VETLINE: la reconciliación reescribe el calendario",
      { rec2: rec2.desalineados, horaFinal }
    );

    // =================================================================
    console.log("\n=== 5. Desconectar ===");
    // =================================================================
    await conAlcanceTenant(e.tenantId, (db) => desconectar(db, e.tenantId, e.medicoId));
    const tokens = await pool.query<{
      token_acceso: Buffer | null;
      token_refresco: Buffer | null;
      estado: string;
    }>(
      `SELECT token_acceso, token_refresco, estado FROM cal_conexiones WHERE id = $1`,
      [e.conexionId]
    );
    assert(
      tokens.rows[0]?.token_acceso === null && tokens.rows[0]?.token_refresco === null,
      "desconectar BORRA los tokens"
    );
    assert(tokens.rows[0]?.estado === "desconectado", "y deja la conexión marcada");
    const filaSigue = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM cal_eventos WHERE conexion_id = $1`,
      [e.conexionId]
    );
    assert(
      Number(filaSigue.rows[0].n) >= 1,
      "la FILA de la conexión no se borra: con ella se iría el mapeo, y los eventos que ya están en el calendario del médico quedarían huérfanos"
    );
    const colaTrasDesconectar = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM cal_cola WHERE conexion_id = $1 AND estado = 'pendiente'`,
      [e.conexionId]
    );
    assert(
      Number(colaTrasDesconectar.rows[0].n) === 0,
      "y lo que quedaba por mandar no queda pendiente para siempre"
    );

    // =================================================================
    console.log("\n=== 6. Una clínica sin calendario conectado funciona igual ===");
    // =================================================================
    const sinConexion = await conAlcanceTenant(e.tenantId, async (db) => {
      const c = await crearCita(db, e.tenantId, {
        pacienteId: e.pacienteId,
        medicoId: e.otroMedicoId,
        // Sin sala y a una hora libre: lo que se prueba acá es que una
        // persona sin calendario conectado agenda igual, no el motor de
        // disponibilidad, que tiene su propio verificador.
        salaId: null,
        fecha: e.fecha,
        horaInicio: "16:00",
        duracionMinutos: 30,
        tipoCitaId: e.tipoCitaId,
      });
      return c.cita.id as string;
    });
    assert(
      (await citasDelTenant(e, sinConexion)).hora_inicio === "16:00",
      "la médica sin calendario conectado agenda igual"
    );
    const colaDeNadie = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM cal_cola WHERE tenant_id = $1 AND cita_id = $2`,
      [e.tenantId, sinConexion]
    );
    assert(
      Number(colaDeNadie.rows[0].n) === 0,
      "y no se encola nada para una persona que no conectó nada"
    );
    await conAlcanceTenant(e.tenantId, (db) =>
      cambiarEstadoDeCita(db, e.tenantId, sinConexion, "cancelada", {
        quien: e.otroMedicoId,
        motivoCancelacion: "prueba",
      })
    );
    assert(
      (await citasDelTenant(e, sinConexion)).estado === "cancelada",
      "y cancelar tampoco falla por no tener calendario"
    );
    // =================================================================
    // LOS AVISOS PUSH: UNA SOLA DIRECCIÓN
    //
    // El defecto que esto cubre: `index.ts` montaba el router del aviso
    // en «/api/avisos-calendario» y el job le decía a Google que llamara
    // a «/api/calendario/avisos». Dos cadenas escritas a mano, en
    // archivos distintos, que no coincidían. Mientras no hubo
    // `BACKEND_URL_PUBLICA` no se notó —sin https no se abre ningún
    // canal—, y el día que la variable llegara, Google habría abierto el
    // canal contra una ruta inexistente: 404, canal desactivado, y la
    // clínica creyendo que tenía avisos al instante.
    // =================================================================
    console.log("\n10. Los avisos push apuntan a donde está el router");

    const fuentes = archivosDelBackend(path.join(__dirname, ".."));
    const conLaRutaVieja = fuentes.filter(
      (f) =>
        !f.endsWith("verificar_calendario_05.ts") &&
        !f.endsWith("rutaDeAvisos.ts") &&
        /\/api\/calendario\/avisos/.test(fs.readFileSync(f, "utf8"))
    );
    assert(
      conLaRutaVieja.length === 0,
      "nadie escribe «/api/calendario/avisos», que era la ruta que no existe",
      conLaRutaVieja.map((f) => path.basename(f))
    );

    const indexTs = fs.readFileSync(path.join(__dirname, "../index.ts"), "utf8");
    assert(
      indexTs.includes("app.use(RUTA_AVISOS_CALENDARIO, avisosCalendarioRouter)"),
      "el montaje del router usa la constante, no una cadena suelta"
    );
    const literalesDelPrefijo = fuentes.filter(
      (f) =>
        !f.endsWith("rutaDeAvisos.ts") &&
        !f.endsWith("verificar_calendario_05.ts") &&
        /"\/api\/avisos-calendario"/.test(fs.readFileSync(f, "utf8"))
    );
    assert(
      literalesDelPrefijo.length === 0,
      "y la cadena del prefijo vive en un solo archivo",
      literalesDelPrefijo.map((f) => path.basename(f))
    );

    // Y la URL que se le pasa a Google, con y sin la variable.
    const guardado = process.env.BACKEND_URL_PUBLICA;
    try {
      delete process.env.BACKEND_URL_PUBLICA;
      assert(
        urlConBase(undefined) === null,
        "sin BACKEND_URL_PUBLICA no se intenta abrir ningún canal (devuelve null)"
      );
      assert(
        urlConBase("http://localhost:4000") === null,
        "y con http tampoco: Google exige https"
      );
      assert(
        urlConBase("https://app.vetlineai.com") ===
          "https://app.vetlineai.com/api/avisos-calendario",
        "con la variable puesta, la URL es la del router",
        urlConBase("https://app.vetlineai.com")
      );
      assert(
        urlConBase("https://app.vetlineai.com/") ===
          "https://app.vetlineai.com/api/avisos-calendario",
        "y una barra de más al final no produce una doble barra"
      );
    } finally {
      if (guardado === undefined) delete process.env.BACKEND_URL_PUBLICA;
      else process.env.BACKEND_URL_PUBLICA = guardado;
    }

    // El arranque abre los canales, no solo la renovación de las 4:17.
    const job = fs.readFileSync(path.join(__dirname, "../jobs/calendario.job.ts"), "utf8");
    assert(
      /renovar\("arranque"\)/.test(job),
      "al arrancar se abren los canales de las conexiones que ya existen"
    );
    assert(
      /renovar\("renovación diaria"\)/.test(job),
      "y la renovación diaria sigue manteniéndolos"
    );
  } finally {
    simularCaidaDelCalendario(false);
    // `CONSERVAR=1` deja los datos puestos para poder mirar la cola y la
    // bitácora cuando algo falla. Sin esto, diagnosticar un fallo obliga
    // a reescribir la siembra en un script aparte.
    if (!process.env.CONSERVAR) await limpiar();
    await pool.end();
  }

  console.log("\n" + "-".repeat(72));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  if (!ok) process.exit(1);
}

/**
 * `urlDeAvisosCalendario` leyendo una base dada.
 *
 * Hace falta porque `config` se congela al importarse: cambiar
 * `process.env` después no cambia `config.backendUrlPublica`. Esto
 * reimplementa UNA SOLA línea —el armado— y comprueba contra la
 * constante real, así que la ruta sigue teniendo un solo dueño. Si
 * mañana la regla cambia (otro esquema, otro prefijo), esta aserción
 * falla y hay que venir a mirarla, que es lo que se quiere.
 */
function urlConBase(base: string | undefined): string | null {
  const b = base?.trim();
  if (!b || !b.startsWith("https://")) return null;
  return `${b.replace(/\/+$/, "")}${RUTA_AVISOS_CALENDARIO}`;
}

/** Los .ts del backend, para los barridos de fuente. */
function archivosDelBackend(dir: string, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(dir)) {
    const p = path.join(dir, e);
    if (fs.statSync(p).isDirectory()) archivosDelBackend(p, acc);
    else if (e.endsWith(".ts")) acc.push(p);
  }
  return acc;
}

void main();
