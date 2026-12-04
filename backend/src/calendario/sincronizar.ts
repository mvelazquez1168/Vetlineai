import { Pool, PoolClient } from "pg";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  CitaNoDisponible,
  CrearCitaInput,
  cambiarEstadoDeCita,
  moverCita,
} from "../agenda/citas";
import { config } from "../config";
import { desplazamientoDeZona, zonaDeLaClinica } from "../fecha";
import {
  conTokenVigente,
  conexionConTokens,
  marcarError,
} from "./conexiones";
import {
  ConexionDeCalendario,
  ErrorDeCalendario,
  EventoAEscribir,
  EventoExterno,
  contenidoDelEvento,
  huellaDelEvento,
  idDelEvento,
} from "./proveedorCalendario";
import { proveedorCalendarioActivo } from "./proveedorCalendarioActivo";

// ---------------------------------------------------------------------
// LA SINCRONIZACIÓN EN LOS DOS SENTIDOS (prompt 05, §4).
//
// Tres trabajos distintos y por qué son tres:
//
//   1. `procesarCola`      — de Vetline al calendario. Lee `cal_cola`,
//                            que la transacción de la cita ya llenó.
//   2. `entrantes`         — del calendario a Vetline, PASANDO POR
//                            `agenda/citas.ts`. Nunca escribe en `citas`.
//   3. `reconciliar`       — la red de seguridad: compara los dos lados
//                            y corrige, dejando dicho qué corrigió.
//
// LA REGLA QUE NO SE NEGOCIA (del prompt): la agenda de Vetline es la
// ÚNICA fuente de verdad. Por eso los cambios entrantes se aplican con
// `moverCita` y `cambiarEstadoDeCita` —transiciones, disponibilidad y
// avisos al cliente incluidos— y si no caben, **no se aplican**: el
// evento vuelve a su lugar en el calendario y el médico se entera.
//
// NINGUNA LLAMADA AL PROVEEDOR OCURRE DENTRO DE UNA TRANSACCIÓN. Cada
// paso es: transacción corta para leer → llamada de red sin conexión
// tomada → transacción corta para escribir. Es la lección de
// `idle in transaction` que ya costó una migración en este proyecto.
// ---------------------------------------------------------------------

/** Cuántos pendientes por corrida. Mismo criterio que la cola de Hacienda. */
const POR_CORRIDA = 50;

/** Hasta cuántas veces se reintenta antes de dejar la fila en error. */
const INTENTOS_MAXIMOS = 6;

/**
 * La ventana que se mira hacia adelante y hacia atrás.
 *
 * Hacia atrás solo dos días: una cita de la semana pasada que el médico
 * mueva en su calendario no tiene por qué cambiar el expediente. Hacia
 * adelante 90 días, que es donde vive la agenda.
 */
const DIAS_ATRAS = 2;
const DIAS_ADELANTE = 90;

export interface ResultadoCorrida {
  enviados: number;
  conError: number;
  entrantesAplicados: number;
  entrantesRechazados: number;
  bloquesGuardados: number;
}

// =====================================================================
// 1. DE VETLINE AL CALENDARIO
// =====================================================================

interface FilaDeCola {
  id: string;
  tenant_id: string;
  conexion_id: string;
  cita_id: string | null;
  accion: "crear" | "actualizar" | "borrar";
  evento_id: string | null;
  intentos: number;
}

/**
 * Toma pendientes con `FOR UPDATE SKIP LOCKED` y **suelta el bloqueo
 * antes de llamar al proveedor**.
 *
 * El bloqueo sirve para repartir trabajo entre corridas, no para
 * sostenerlo durante una llamada de red. Es textual lo que hace la cola
 * de Hacienda, y por el mismo motivo.
 */
async function tomarDeLaCola(db: Pool): Promise<FilaDeCola[]> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const r = await client.query<FilaDeCola>(
      `SELECT id, tenant_id, conexion_id, cita_id, accion, evento_id, intentos
         FROM cal_cola
        WHERE estado = 'pendiente' AND proximo_intento_en <= now()
        ORDER BY creado_en
        LIMIT $1
        FOR UPDATE SKIP LOCKED`,
      [POR_CORRIDA]
    );
    await client.query("COMMIT");
    return r.rows;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Lo que va escrito en el evento, leído de la cita.
 *
 * Devuelve `null` si la cita ya no existe o quedó cancelada: en ese caso
 * lo que corresponde es borrar el evento, no actualizarlo.
 */
async function eventoDeLaCita(
  db: PoolClient,
  tenantId: string,
  citaId: string,
  conexionId: string,
  incluirCliente: boolean
): Promise<EventoAEscribir | null> {
  const r = await db.query<{
    fecha: string;
    hora_inicio: string;
    hora_fin: string;
    estado: string;
    paciente: string;
    raza: string | null;
    cliente: string | null;
    tipo: string | null;
    sala: string | null;
  }>(
    `SELECT to_char(c.fecha, 'YYYY-MM-DD') AS fecha,
            to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio,
            to_char(c.hora_fin, 'HH24:MI') AS hora_fin,
            c.estado,
            pa.nombre AS paciente, pa.raza,
            pr.nombre AS cliente,
            tc.nombre AS tipo,
            s.nombre AS sala
       FROM citas c
       JOIN pacientes pa ON pa.id = c.paciente_id
       LEFT JOIN propietarios pr ON pr.id = pa.propietario_id
       LEFT JOIN tipos_cita tc ON tc.id = c.tipo_cita_id
       LEFT JOIN salas s ON s.id = c.sala_id
      WHERE c.id = $1`,
    [citaId]
  );
  const f = r.rows[0];
  if (!f) return null;
  if (f.estado === "cancelada") return null;

  const zona = await zonaDeLaClinica(db, tenantId);
  const { titulo, descripcion } = contenidoDelEvento({
    tipoCita: f.tipo,
    paciente: f.paciente,
    raza: f.raza,
    cliente: f.cliente,
    incluirCliente,
    sala: f.sala,
    enlace: `${config.frontendUrl}/agenda?cita=${citaId}`,
  });
  return {
    idPropuesto: idDelEvento(citaId, conexionId),
    titulo,
    descripcion,
    desde: instanteDe(f.fecha, f.hora_inicio, zona),
    hasta: instanteDe(f.fecha, f.hora_fin, zona),
    citaId,
    enlace: `${config.frontendUrl}/agenda?cita=${citaId}`,
  };
}

/**
 * Una fecha y una hora de la clínica, convertidas al instante absoluto.
 *
 * NO se usa `instanteDeHoraLocal` de `fecha.ts`: esa función parte de
 * HOY, y acá la fecha es la de la cita, que puede ser dentro de tres
 * meses. Usarla habría mandado todas las citas al día de hoy, que es el
 * tipo de defecto que no rompe nada visible en el momento.
 */
export function instanteDe(fecha: string, hhmm: string, zona: string): Date {
  const [a, m, d] = fecha.split("-").map(Number);
  const [hh, mi] = hhmm.split(":").map(Number);
  const comoSiFueraUtc = Date.UTC(a, m - 1, d, hh, mi || 0, 0, 0);
  return new Date(
    comoSiFueraUtc - desplazamientoDeZona(zona, new Date(comoSiFueraUtc)) * 60_000
  );
}

/** Al revés: el instante, en la fecha y hora de la clínica. */
export function fechaYHoraEnLaClinica(
  instante: Date,
  zona: string
): { fecha: string; hora: string } {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: zona,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instante);
  const h = new Intl.DateTimeFormat("en-GB", {
    timeZone: zona,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(instante);
  return { fecha: f, hora: h };
}

async function marcarFila(
  db: Pool,
  filaId: string,
  estado: "hecho" | "error" | "pendiente",
  intentos: number,
  error?: string
): Promise<void> {
  // Espera creciente: 1, 2, 4, 8… minutos. Reintentar cada minuto contra
  // un servicio caído es ruido que además consume cuota.
  const minutos = Math.min(60, 2 ** Math.max(0, intentos - 1));
  await db.query(
    `UPDATE cal_cola
        SET estado = $2, intentos = $3, ultimo_error = $4,
            proximo_intento_en = now() + ($5 || ' minutes')::interval,
            actualizado_en = now()
      WHERE id = $1`,
    [filaId, estado, intentos, error?.slice(0, 1000) ?? null, String(minutos)]
  );
}

export async function procesarCola(db: Pool): Promise<{ enviados: number; conError: number }> {
  const proveedor = proveedorCalendarioActivo();
  const filas = await tomarDeLaCola(db);
  let enviados = 0;
  let conError = 0;

  for (const fila of filas) {
    const intentos = fila.intentos + 1;
    try {
      // --- 1. Leer, en una transacción corta ------------------------
      const preparado = await conAlcanceTenant(fila.tenant_id, async (tx) => {
        const conexion = await conexionConTokens(tx, fila.conexion_id);
        if (!conexion) return null;
        const mapeo = fila.cita_id
          ? await tx.query<{ evento_id: string; huella: string | null }>(
              `SELECT evento_id, huella FROM cal_eventos
                WHERE conexion_id = $1 AND cita_id = $2`,
              [fila.conexion_id, fila.cita_id]
            )
          : { rows: [] as Array<{ evento_id: string; huella: string | null }> };
        const evento =
          fila.accion === "borrar" || !fila.cita_id
            ? null
            : await eventoDeLaCita(
                tx,
                fila.tenant_id,
                fila.cita_id,
                fila.conexion_id,
                conexion.incluirCliente
              );
        return { conexion, mapeo: mapeo.rows[0] ?? null, evento };
      });

      if (!preparado) {
        await marcarFila(db, fila.id, "error", intentos, "La conexión ya no existe.");
        conError++;
        continue;
      }
      const { mapeo } = preparado;
      let conexion = preparado.conexion;

      // --- 2. Refrescar el token y llamar al proveedor, SIN transacción
      conexion = await conAlcanceTenant(fila.tenant_id, (tx) => conTokenVigente(tx, conexion));

      const eventoIdConocido = fila.evento_id ?? mapeo?.evento_id ?? null;

      if (fila.accion === "borrar" || preparado.evento === null) {
        // `preparado.evento === null` con acción `actualizar` significa
        // que la cita se canceló o se borró entre el encolado y ahora:
        // lo que corresponde es borrar el evento, y no fallar.
        if (eventoIdConocido) {
          await proveedor.borrarEvento(conexion, eventoIdConocido);
          await conAlcanceTenant(fila.tenant_id, (tx) =>
            tx
              .query(`DELETE FROM cal_eventos WHERE conexion_id = $1 AND evento_id = $2`, [
                fila.conexion_id,
                eventoIdConocido,
              ])
              .then(() => undefined)
          );
        }
      } else if (eventoIdConocido) {
        const evento = preparado.evento;
        // SI NADA CAMBIÓ, NO SE ESCRIBE. Es lo que corta el rebote: una
        // actualización que no cambia nada igual vuelve como cambio
        // entrante, y de ahí a sincronizar en círculos hay un paso.
        if (mapeo?.huella === huellaDelEvento(evento)) {
          await marcarFila(db, fila.id, "hecho", intentos);
          enviados++;
          continue;
        }
        let huella: string;
        try {
          huella = (await proveedor.actualizarEvento(conexion, eventoIdConocido, evento)).huella;
        } catch (e) {
          if (e instanceof ErrorDeCalendario && !e.reintentable && !e.accesoPerdido) {
            // El evento ya no está en el calendario (el médico lo
            // borró). Se crea de nuevo en vez de reintentar para
            // siempre contra un id que no existe.
            const creado = await proveedor.crearEvento(conexion, evento);
            await guardarMapeo(db, fila, creado.eventoId, creado.huella);
            await marcarFila(db, fila.id, "hecho", intentos);
            enviados++;
            continue;
          }
          throw e;
        }
        await guardarMapeo(db, fila, eventoIdConocido, huella);
      } else {
        const creado = await proveedor.crearEvento(conexion, preparado.evento);
        await guardarMapeo(db, fila, creado.eventoId, creado.huella);
      }

      await marcarFila(db, fila.id, "hecho", intentos);
      // UN ERROR VIEJO NO SE QUEDA PEGADO. Sin esto, una conexión que
      // falló una vez seguía diciendo «con errores» para siempre, y el
      // médico no tenía forma de saber si el problema sigue o no.
      await conAlcanceTenant(fila.tenant_id, (tx) =>
        tx
          .query(
            `UPDATE cal_conexiones
                SET estado = CASE WHEN estado = 'con_errores' THEN 'conectado' ELSE estado END,
                    ultimo_error = NULL, ultima_sync_en = now(), actualizado_en = now()
              WHERE id = $1 AND estado <> 'desconectado'`,
            [fila.conexion_id]
          )
          .then(() => undefined)
      );
      enviados++;
    } catch (e) {
      conError++;
      const esDeCalendario = e instanceof ErrorDeCalendario;
      const reintentable = esDeCalendario ? e.reintentable : true;
      const mensaje = e instanceof Error ? e.message : String(e);
      await marcarFila(
        db,
        fila.id,
        reintentable && intentos < INTENTOS_MAXIMOS ? "pendiente" : "error",
        intentos,
        mensaje
      );
      await conAlcanceTenant(fila.tenant_id, async (tx) => {
        await marcarError(
          tx,
          fila.conexion_id,
          mensaje,
          esDeCalendario ? e.accesoPerdido : false
        );
        await tx.query(
          `INSERT INTO cal_bitacora (tenant_id, conexion_id, cita_id, tipo, detalle)
           VALUES ($1, $2, $3, 'envio_fallido', $4)`,
          [fila.tenant_id, fila.conexion_id, fila.cita_id, mensaje.slice(0, 1000)]
        );
      });
    }
  }
  return { enviados, conError };
}

async function guardarMapeo(
  db: Pool,
  fila: FilaDeCola,
  eventoId: string,
  huella: string
): Promise<void> {
  if (!fila.cita_id) return;
  await conAlcanceTenant(fila.tenant_id, (tx) =>
    tx
      .query(
        `INSERT INTO cal_eventos (tenant_id, conexion_id, cita_id, evento_id, huella)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (cita_id, conexion_id) DO UPDATE
           SET evento_id = EXCLUDED.evento_id, huella = EXCLUDED.huella, actualizado_en = now()`,
        [fila.tenant_id, fila.conexion_id, fila.cita_id, eventoId, huella]
      )
      .then(() => undefined)
  );
}

// =====================================================================
// 2. DEL CALENDARIO A VETLINE
// =====================================================================

export interface ResultadoEntrantes {
  aplicados: number;
  rechazados: number;
  bloques: number;
  /** Lo que no se pudo aplicar, con el motivo. Va a la bitácora y a la pantalla. */
  avisos: Array<{ citaId: string | null; motivo: string }>;
}

/**
 * Aplica lo que cambió en el calendario de una persona.
 *
 * TRES CAMINOS, y la diferencia entre ellos es todo el §4:
 *
 *   · el evento es una CITA NUESTRA y se movió  → `moverCita`, que
 *     revisa disponibilidad y avisa al cliente. Si no cabe, se rechaza y
 *     el evento VUELVE A SU LUGAR;
 *   · el evento es una CITA NUESTRA y se canceló → `cambiarEstadoDeCita`
 *     a cancelada, con su aviso;
 *   · el evento es PROPIO del médico → se guarda como bloque ocupado,
 *     solo inicio y fin, y **nunca** se convierte en cita.
 */
export async function entrantes(
  conexionId: string
): Promise<ResultadoEntrantes> {
  const proveedor = proveedorCalendarioActivo();
  const salida: ResultadoEntrantes = { aplicados: 0, rechazados: 0, bloques: 0, avisos: [] };

  const base = await leerConexion(conexionId);
  if (!base) return salida;
  let conexion = base;

  const desde = new Date(Date.now() - DIAS_ATRAS * 86400_000);
  const hasta = new Date(Date.now() + DIAS_ADELANTE * 86400_000);

  conexion = await conAlcanceTenant(conexion.tenantId, (tx) => conTokenVigente(tx, conexion));

  let cambios;
  try {
    cambios = await proveedor.cambios(conexion, { desde, hasta, completo: false });
    if (cambios.reiniciar) {
      // El token caducó: se pide la ventana completa. Creer que «no hubo
      // cambios» sería perder todo lo que pasó mientras el token estuvo
      // vencido, que es justo lo que la reconciliación tendría que venir
      // a arreglar después.
      cambios = await proveedor.cambios(conexion, { desde, hasta, completo: true });
    }
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : String(e);
    await conAlcanceTenant(conexion.tenantId, (tx) =>
      marcarError(tx, conexion.id, mensaje, e instanceof ErrorDeCalendario && e.accesoPerdido)
    );
    return salida;
  }

  for (const evento of cambios.eventos) {
    try {
      const aplicado = await aplicarEvento(conexion, evento);
      if (aplicado.tipo === "cita") salida.aplicados++;
      else if (aplicado.tipo === "bloque") salida.bloques++;
      else if (aplicado.tipo === "rechazado") {
        salida.rechazados++;
        salida.avisos.push({ citaId: aplicado.citaId, motivo: aplicado.motivo });
        // EL EVENTO VUELVE A SU LUGAR. Es lo que el §4 pide y es lo que
        // hace que la regla «Vetline es la fuente de verdad» sea
        // verdadera y no un deseo: si el calendario se quedara con la
        // hora nueva, el médico tendría dos horas distintas para la
        // misma cita y ninguna forma de saber cuál vale.
        await devolverEventoASuLugar(conexion, evento, aplicado.citaId);
      }
    } catch (e) {
      salida.rechazados++;
      salida.avisos.push({
        citaId: evento.citaId,
        motivo: e instanceof Error ? e.message : String(e),
      });
    }
  }

  await conAlcanceTenant(conexion.tenantId, (tx) =>
    tx
      .query(
        `UPDATE cal_conexiones
            SET sync_token = COALESCE($2, sync_token),
                version_vista = COALESCE($3::bigint, version_vista),
                ultima_sync_en = now(),
                estado = CASE WHEN estado = 'con_errores' THEN 'conectado' ELSE estado END,
                ultimo_error = NULL,
                actualizado_en = now()
          WHERE id = $1`,
        [conexion.id, cambios.syncToken, cambios.versionVista]
      )
      .then(() => undefined)
  );
  return salida;
}

type Aplicado =
  | { tipo: "cita" }
  | { tipo: "bloque" }
  | { tipo: "ignorado" }
  | { tipo: "rechazado"; citaId: string | null; motivo: string };

async function aplicarEvento(
  conexion: ConexionDeCalendario,
  evento: EventoExterno
): Promise<Aplicado> {
  return conAlcanceTenant(conexion.tenantId, async (tx) => {
    // ¿Es una cita nuestra? LA MARCA DEL EVENTO NO ALCANZA: se exige el
    // mapeo en `cal_eventos`. Un evento copiado y pegado por el médico
    // arrastra nuestra marca, y sin esta comprobación un duplicado en el
    // calendario movería la cita original.
    const mapeo = await tx.query<{ cita_id: string; huella: string | null }>(
      `SELECT cita_id, huella FROM cal_eventos WHERE conexion_id = $1 AND evento_id = $2`,
      [conexion.id, evento.eventoId]
    );
    let nuestro: { cita_id: string; huella: string | null } | null = mapeo.rows[0] ?? null;

    // EL MAPEO PERDIDO SE REPARA, no se confunde con un evento propio.
    //
    // Si el envío creó el evento y falló al guardar el mapeo, el evento
    // existe y nosotros no lo reconocemos: sin esto, la sincronización
    // entrante lo tomaría por un evento personal del médico y lo
    // guardaría como rato ocupado, bloqueando al médico con su propia
    // cita. El id determinista es lo que permite saber que es nuestro:
    // solo nosotros podemos haber puesto ESE id para ESA cita.
    if (!nuestro && evento.citaId) {
      const esperado = idDelEvento(evento.citaId, conexion.id);
      if (evento.eventoId === esperado) {
        const existe = await tx.query<{ id: string }>(`SELECT id FROM citas WHERE id = $1`, [
          evento.citaId,
        ]);
        if (existe.rows[0]) {
          await tx.query(
            `INSERT INTO cal_eventos (tenant_id, conexion_id, cita_id, evento_id)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (cita_id, conexion_id) DO UPDATE
               SET evento_id = EXCLUDED.evento_id, actualizado_en = now()`,
            [conexion.tenantId, conexion.id, evento.citaId, evento.eventoId]
          );
          await tx.query(
            `INSERT INTO cal_bitacora (tenant_id, conexion_id, cita_id, tipo, detalle)
             VALUES ($1, $2, $3, 'mapeo_reparado', 'El evento existía en el calendario y el mapeo no: se reconoció por su id y se volvió a enlazar.')`,
            [conexion.tenantId, conexion.id, evento.citaId]
          );
          nuestro = { cita_id: evento.citaId, huella: null };
        }
      }
    }

    // --- Evento propio del médico --------------------------------
    if (!nuestro) {
      if (evento.cancelado) {
        await tx.query(
          `DELETE FROM cal_bloques_ocupados WHERE conexion_id = $1 AND evento_id = $2`,
          [conexion.id, evento.eventoId]
        );
        return { tipo: "bloque" };
      }
      // Un evento marcado «disponible» no ocupa. Y uno sin horas
      // tampoco se puede usar.
      if (evento.transparente || !evento.desde || !evento.hasta) return { tipo: "ignorado" };
      await tx.query(
        `INSERT INTO cal_bloques_ocupados
           (tenant_id, conexion_id, persona_id, evento_id, desde, hasta, todo_el_dia)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (conexion_id, evento_id) DO UPDATE
           SET desde = EXCLUDED.desde, hasta = EXCLUDED.hasta,
               todo_el_dia = EXCLUDED.todo_el_dia, actualizado_en = now()`,
        [
          conexion.tenantId,
          conexion.id,
          conexion.personaId,
          evento.eventoId,
          evento.desde,
          evento.hasta,
          evento.todoElDia,
        ]
      );
      return { tipo: "bloque" };
    }

    const citaId = nuestro.cita_id;
    const actual = await tx.query<{
      fecha: string;
      hora_inicio: string;
      duracion_minutos: number;
      estado: string;
      medico_id: string;
      sala_id: string | null;
      paciente_id: string;
      tipo_cita_id: string | null;
      prioridad: string;
      motivo_consulta: string | null;
    }>(
      `SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha,
              to_char(hora_inicio, 'HH24:MI') AS hora_inicio,
              duracion_minutos, estado, medico_id, sala_id, paciente_id,
              tipo_cita_id, prioridad, motivo_consulta
         FROM citas WHERE id = $1`,
      [citaId]
    );
    const cita = actual.rows[0];
    if (!cita) return { tipo: "ignorado" };

    // --- La cita se canceló en el calendario ---------------------
    if (evento.cancelado) {
      if (cita.estado === "cancelada") return { tipo: "ignorado" };
      // PASA POR LA LÓGICA DE CITAS: transiciones y aviso al cliente.
      // Un UPDATE directo acá dejaría al cliente esperando en la puerta.
      await cambiarEstadoDeCita(tx, conexion.tenantId, citaId, "cancelada", {
        quien: conexion.personaId,
        motivoCancelacion: "Cancelada desde el calendario del médico.",
      });
      await tx.query(
        `INSERT INTO cal_bitacora (tenant_id, conexion_id, cita_id, tipo, detalle)
         VALUES ($1, $2, $3, 'entrante_cancelacion', 'El evento se canceló en el calendario y la cita se canceló en Vetline, con su aviso.')`,
        [conexion.tenantId, conexion.id, citaId]
      );
      return { tipo: "cita" };
    }

    if (!evento.desde || !evento.hasta) return { tipo: "ignorado" };

    const zona = await zonaDeLaClinica(tx, conexion.tenantId);
    const nueva = fechaYHoraEnLaClinica(evento.desde, zona);
    const duracion = Math.max(
      5,
      Math.round((evento.hasta.getTime() - evento.desde.getTime()) / 60_000)
    );

    // NUESTRO PROPIO CAMBIO NO SE REAPLICA. Sin esto, cada escritura
    // nuestra vuelve como entrante, se «aplica», se vuelve a escribir, y
    // la cita sincroniza en círculos hasta agotar la cuota.
    if (nueva.fecha === cita.fecha && nueva.hora === cita.hora_inicio) {
      return { tipo: "ignorado" };
    }

    // Una cita ya atendida no se mueve porque alguien arrastre un
    // evento viejo en su calendario.
    if (["atendida", "completada", "no_asistio", "cancelada"].includes(cita.estado)) {
      return {
        tipo: "rechazado",
        citaId,
        motivo: `La cita está «${cita.estado}» y ya no se puede mover.`,
      };
    }

    try {
      await moverCita(
        tx,
        conexion.tenantId,
        citaId,
        {
          pacienteId: cita.paciente_id,
          medicoId: cita.medico_id,
          salaId: cita.sala_id,
          fecha: nueva.fecha,
          horaInicio: nueva.hora,
          duracionMinutos: duracion,
          prioridad: cita.prioridad as CrearCitaInput["prioridad"],
          motivoConsulta: cita.motivo_consulta ?? undefined,
          tipoCitaId: cita.tipo_cita_id,
          // LOS EQUIPOS NO SE PASAN: `moverCita` los lee de la cita
          // cuando no vienen. Pasar una lista vacía liberaría el
          // endoscopio de una cita que lo sigue necesitando.
        },
        conexion.personaId
      );
      await tx.query(
        `INSERT INTO cal_bitacora (tenant_id, conexion_id, cita_id, tipo, detalle)
         VALUES ($1, $2, $3, 'entrante_movimiento', $4)`,
        [
          conexion.tenantId,
          conexion.id,
          citaId,
          `Movida desde el calendario a ${nueva.fecha} ${nueva.hora} (${duracion} min).`,
        ]
      );
      return { tipo: "cita" };
    } catch (e) {
      // EL MOTIVO LLEGA COMPLETO. `CitaNoDisponible` ya trae el veredicto
      // con la explicación y los huecos cercanos: es lo que el médico
      // necesita leer en el aviso, y repetir «no se pudo» sería
      // desperdiciarlo.
      const motivo =
        e instanceof CitaNoDisponible
          ? e.message
          : e instanceof Error
            ? e.message
            : String(e);
      await tx.query(
        `INSERT INTO cal_bitacora (tenant_id, conexion_id, cita_id, tipo, detalle)
         VALUES ($1, $2, $3, 'entrante_rechazado', $4)`,
        [conexion.tenantId, conexion.id, citaId, motivo.slice(0, 1000)]
      );
      return { tipo: "rechazado", citaId, motivo };
    }
  });
}

/**
 * Devuelve el evento a la hora que la cita tiene en Vetline.
 *
 * Se hace FUERA de la transacción que rechazó el cambio, porque es una
 * llamada de red. Si falla, no se pierde nada: la reconciliación lo
 * vuelve a intentar, y la cita en Vetline nunca se movió.
 */
async function devolverEventoASuLugar(
  conexion: ConexionDeCalendario,
  evento: EventoExterno,
  citaId: string | null
): Promise<void> {
  if (!citaId) return;
  const proveedor = proveedorCalendarioActivo();
  const aEscribir = await conAlcanceTenant(conexion.tenantId, (tx) =>
    eventoDeLaCita(tx, conexion.tenantId, citaId, conexion.id, conexion.incluirCliente)
  );
  if (!aEscribir) return;
  try {
    const { huella } = await proveedor.actualizarEvento(conexion, evento.eventoId, aEscribir);
    await conAlcanceTenant(conexion.tenantId, (tx) =>
      tx
        .query(
          `UPDATE cal_eventos SET huella = $3, actualizado_en = now()
            WHERE conexion_id = $1 AND evento_id = $2`,
          [conexion.id, evento.eventoId, huella]
        )
        .then(() => undefined)
    );
  } catch {
    // Queda para la reconciliación.
  }
}

// =====================================================================
// 3. LA RECONCILIACIÓN: la red de seguridad
// =====================================================================

export interface ResultadoReconciliacion {
  faltaban: number;
  sobraban: number;
  desalineados: number;
  detalle: string[];
}

/**
 * Compara los dos lados y corrige, dejando dicho qué corrigió.
 *
 * Es la red de seguridad del §4, y en desarrollo es **el único
 * mecanismo**: los avisos push de Google no pueden llegar a `localhost`,
 * así que acá se enteran los cambios. Eso está escrito en el manual,
 * porque es la diferencia visible entre desarrollo y producción.
 *
 * Tres diferencias posibles:
 *   · una cita de la ventana SIN evento      → se encola para crear;
 *   · un evento nuestro cuya cita ya no está → se borra el evento;
 *   · un evento con otra hora que su cita    → gana Vetline.
 */
export async function reconciliar(conexionId: string): Promise<ResultadoReconciliacion> {
  const salida: ResultadoReconciliacion = {
    faltaban: 0,
    sobraban: 0,
    desalineados: 0,
    detalle: [],
  };
  const conexion = await leerConexion(conexionId);
  if (!conexion) return salida;
  const proveedor = proveedorCalendarioActivo();
  const desde = new Date(Date.now() - DIAS_ATRAS * 86400_000);
  const hasta = new Date(Date.now() + DIAS_ADELANTE * 86400_000);

  const conToken = await conAlcanceTenant(conexion.tenantId, (tx) =>
    conTokenVigente(tx, conexion)
  );

  const { eventos } = await proveedor.cambios(conToken, { desde, hasta, completo: true });
  const porEvento = new Map(eventos.map((e) => [e.eventoId, e]));

  await conAlcanceTenant(conexion.tenantId, async (tx) => {
    const zona = await zonaDeLaClinica(tx, conexion.tenantId);

    // 1. Citas de la ventana que deberían estar en el calendario.
    const citas = await tx.query<{
      id: string;
      fecha: string;
      hora_inicio: string;
      evento_id: string | null;
    }>(
      `SELECT c.id, to_char(c.fecha, 'YYYY-MM-DD') AS fecha,
              to_char(c.hora_inicio, 'HH24:MI') AS hora_inicio,
              e.evento_id
         FROM citas c
         LEFT JOIN cal_eventos e ON e.cita_id = c.id AND e.conexion_id = $2
        WHERE c.tenant_id = $1 AND c.medico_id = $3
          AND c.estado NOT IN ('cancelada')
          AND c.fecha BETWEEN $4::date AND $5::date`,
      [
        conexion.tenantId,
        conexion.id,
        conexion.personaId,
        desde.toISOString().slice(0, 10),
        hasta.toISOString().slice(0, 10),
      ]
    );

    for (const c of citas.rows) {
      const evento = c.evento_id ? porEvento.get(c.evento_id) : undefined;
      if (!c.evento_id || !evento || evento.cancelado) {
        salida.faltaban++;
        salida.detalle.push(`La cita ${c.fecha} ${c.hora_inicio} no estaba en el calendario.`);
        await encolar(tx, conexion, c.id, c.evento_id ? "actualizar" : "crear", null);
        continue;
      }
      if (!evento.desde) continue;
      const enLaClinica = fechaYHoraEnLaClinica(evento.desde, zona);
      if (enLaClinica.fecha !== c.fecha || enLaClinica.hora !== c.hora_inicio) {
        // GANA VETLINE. Es la regla del prompt, y acá es donde se
        // vuelve operativa: la reconciliación no «promedia» ni elige la
        // más reciente, reescribe el calendario con lo que dice la
        // agenda.
        salida.desalineados++;
        salida.detalle.push(
          `El evento de la cita ${c.fecha} ${c.hora_inicio} estaba en ${enLaClinica.fecha} ${enLaClinica.hora}; gana Vetline.`
        );
        // SE BORRA LA HUELLA GUARDADA, y esto no es un detalle: la
        // huella dice «esto es lo último que mandamos», y el envío se
        // saltea cuando coincide. Si el médico movió el evento, lo que
        // hay afuera YA NO es lo que mandamos, aunque la cita no haya
        // cambiado: sin borrarla, la corrida siguiente decidía que no
        // había nada que hacer y el calendario se quedaba con la hora
        // equivocada. Lo encontró el verificador, en el escenario
        // «ante una diferencia de hora gana Vetline».
        await tx.query(
          `UPDATE cal_eventos SET huella = NULL WHERE conexion_id = $1 AND cita_id = $2`,
          [conexion.id, c.id]
        );
        await encolar(tx, conexion, c.id, "actualizar", c.evento_id);
      }
    }

    // 2. Eventos nuestros cuya cita ya no corresponde.
    const mapeos = await tx.query<{ evento_id: string; cita_id: string; estado: string | null }>(
      `SELECT e.evento_id, e.cita_id, c.estado
         FROM cal_eventos e LEFT JOIN citas c ON c.id = e.cita_id
        WHERE e.conexion_id = $1`,
      [conexion.id]
    );
    for (const m of mapeos.rows) {
      if (m.estado === null || m.estado === "cancelada") {
        salida.sobraban++;
        salida.detalle.push(`El evento ${m.evento_id} sobraba en el calendario; se borra.`);
        await encolar(tx, conexion, null, "borrar", m.evento_id);
      }
    }

    await tx.query(
      `UPDATE cal_conexiones SET ultima_reconciliacion_en = now(), actualizado_en = now()
        WHERE id = $1`,
      [conexion.id]
    );
    if (salida.faltaban + salida.sobraban + salida.desalineados > 0) {
      await tx.query(
        `INSERT INTO cal_bitacora (tenant_id, conexion_id, tipo, detalle)
         VALUES ($1, $2, 'reconciliacion', $3)`,
        [conexion.tenantId, conexion.id, salida.detalle.join(" | ").slice(0, 4000)]
      );
    }
  });
  return salida;
}

async function encolar(
  tx: PoolClient,
  conexion: ConexionDeCalendario,
  citaId: string | null,
  accion: "crear" | "actualizar" | "borrar",
  eventoId: string | null
): Promise<void> {
  await tx.query(
    `INSERT INTO cal_cola (tenant_id, conexion_id, cita_id, accion, evento_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [conexion.tenantId, conexion.id, citaId, accion, eventoId]
  );
}

/**
 * Lee la conexión con tokens SIN saber el tenant de antemano.
 *
 * Hace falta porque los avisos push de Google llegan con el id del canal
 * y nada más: no hay sesión ni tenant en esa llamada. Se resuelve con el
 * pool admin, leyendo solo la fila de esa conexión, y todo lo que sigue
 * va por `conAlcanceTenant`.
 */
async function leerConexion(conexionId: string): Promise<ConexionDeCalendario | null> {
  const { pool } = await import("../db");
  const r = await pool.query<{ tenant_id: string }>(
    `SELECT tenant_id FROM cal_conexiones WHERE id = $1 AND estado <> 'desconectado'`,
    [conexionId]
  );
  const tenantId = r.rows[0]?.tenant_id;
  if (!tenantId) return null;
  return conAlcanceTenant(tenantId, (tx) => conexionConTokens(tx, conexionId));
}

/**
 * Deja constancia de que llegó un aviso push para esa conexión.
 *
 * Vive acá, al lado de `conexionDelCanal`, y usa el pool de
 * administración por el mismo motivo que ella: el aviso de Google llega
 * **sin sesión y sin tenant**, así que no hay alcance de clínica que
 * poner. Toca una sola fila, por su id, y escribe una sola columna de
 * fecha: no hay nada de una clínica que otra pueda ver por esta vía.
 */
export async function sellarAvisoPush(conexionId: string): Promise<void> {
  // El `import` dinámico es el mismo patrón de `conexionDelCanal`: este
  // módulo no importa `db` arriba a propósito (ver su comentario).
  const { pool } = await import("../db");
  await pool.query(`UPDATE cal_conexiones SET ultimo_aviso_push_en = now() WHERE id = $1`, [
    conexionId,
  ]);
}

/** La conexión a la que apunta un canal de avisos push. */
export async function conexionDelCanal(canalId: string): Promise<string | null> {
  const { pool } = await import("../db");
  const r = await pool.query<{ id: string }>(
    `SELECT id FROM cal_conexiones WHERE canal_id = $1 AND estado <> 'desconectado'`,
    [canalId]
  );
  return r.rows[0]?.id ?? null;
}

/**
 * Las conexiones que toca sincronizar y reconciliar en esta corrida.
 *
 * Con avisos push, la sincronización entrante la dispara Google y esto
 * solo renueva canales y reconcilia. Sin avisos push —desarrollo, o un
 * canal que no se pudo abrir—, esto ES la sincronización entrante.
 */
export async function conexionesAlDia(db: Pool): Promise<
  Array<{ id: string; tenantId: string; conSync: boolean; conReconciliacion: boolean }>
> {
  const r = await db.query<{
    id: string;
    tenant_id: string;
    con_sync: boolean;
    con_reconciliacion: boolean;
  }>(
    `SELECT id, tenant_id,
            /* Sin canal push, la sincronización entrante depende de
               esta corrida: se hace siempre. */
            (canal_id IS NULL OR ultima_sync_en IS NULL OR ultima_sync_en < now() - interval '10 minutes') AS con_sync,
            (ultima_reconciliacion_en IS NULL OR ultima_reconciliacion_en < now() - interval '6 hours') AS con_reconciliacion
       FROM cal_conexiones
      WHERE estado <> 'desconectado'`
  );
  return r.rows.map((f) => ({
    id: f.id,
    tenantId: f.tenant_id,
    conSync: f.con_sync,
    conReconciliacion: f.con_reconciliacion,
  }));
}

/**
 * Renueva los canales de avisos antes de que venzan.
 *
 * Google los caduca en días. Un canal vencido no avisa y no falla: la
 * sincronización simplemente deja de enterarse, y eso es lo que hay que
 * impedir. Se renueva con un día de margen.
 */
export interface ResultadoCanales {
  abiertos: number;
  fallidos: number;
  /** Los motivos distintos, para el registro y la bitácora. */
  motivos: string[];
}

export async function renovarCanales(
  db: Pool,
  urlCallback: string
): Promise<ResultadoCanales> {
  const proveedor = proveedorCalendarioActivo();
  const r = await db.query<{ id: string; tenant_id: string }>(
    `SELECT id, tenant_id FROM cal_conexiones
      WHERE estado = 'conectado'
        AND (canal_id IS NULL OR canal_expira < now() + interval '1 day')`
  );
  const salida: ResultadoCanales = { abiertos: 0, fallidos: 0, motivos: [] };
  for (const f of r.rows) {
    const conexion = await leerConexion(f.id);
    if (!conexion) continue;
    try {
      const conToken = await conAlcanceTenant(f.tenant_id, (tx) =>
        conTokenVigente(tx, conexion)
      );
      if (conexion.canalId) await proveedor.cerrarCanal(conToken).catch(() => undefined);
      const canal = await proveedor.abrirCanal(conToken, urlCallback);
      await conAlcanceTenant(f.tenant_id, (tx) =>
        tx
          .query(
            `UPDATE cal_conexiones
                SET canal_id = $2, canal_recurso = $3, canal_expira = $4, actualizado_en = now()
              WHERE id = $1`,
            [f.id, canal?.canalId ?? null, canal?.recurso ?? null, canal?.expira ?? null]
          )
          .then(() => undefined)
      );
      if (canal) {
        salida.abiertos++;
        await anotar(f.tenant_id, f.id, "canal_abierto", `Avisos al instante sobre ${urlCallback}.`);
      } else {
        salida.fallidos++;
        anotarMotivo(salida, "el proveedor no devolvió ningún canal");
      }
    } catch (e) {
      // ---------------------------------------------------------------
      // UN CANAL QUE NO SE ABRE NO ROMPE NADA —la corrida de dos
      // minutos cubre el hueco— PERO TIENE QUE DECIR POR QUÉ.
      //
      // Antes esto era un `catch {}` vacío, con el argumento de que la
      // reconciliación cubre el hueco. El argumento es correcto y la
      // conclusión no: el motivo más probable es que Google rechace la
      // dirección porque **el dominio no está verificado**, y eso no se
      // arregla desde el código. Sin el motivo escrito, el síntoma es
      // «los avisos no llegan» y no hay por dónde empezar.
      //
      // Y NO SE TOCA EL ESTADO DE LA CONEXIÓN. Google contesta 401 a un
      // webhook no autorizado, el mismo código que a un token vencido;
      // marcar la conexión como perdida acá desconectaría al médico por
      // un problema de configuración del dominio.
      // ---------------------------------------------------------------
      salida.fallidos++;
      const motivo = e instanceof Error ? e.message : String(e);
      anotarMotivo(salida, motivo);
      await anotar(f.tenant_id, f.id, "canal_sin_abrir", motivo.slice(0, 500));
    }
  }
  return salida;
}

function anotarMotivo(salida: ResultadoCanales, motivo: string): void {
  const corto = motivo.slice(0, 200);
  if (!salida.motivos.includes(corto)) salida.motivos.push(corto);
}

/**
 * La línea en la bitácora de la clínica.
 *
 * Va con `conAlcanceTenant` porque `cal_bitacora` tiene RLS, y nunca
 * hace fallar a quien la llama: un registro que no se pudo escribir no
 * puede ser el motivo de que un canal no se abra.
 */
async function anotar(
  tenantId: string,
  conexionId: string,
  tipo: string,
  detalle: string
): Promise<void> {
  try {
    await conAlcanceTenant(tenantId, (tx) =>
      tx
        .query(
          `INSERT INTO cal_bitacora (tenant_id, conexion_id, tipo, detalle)
           VALUES ($1,$2,$3,$4)`,
          [tenantId, conexionId, tipo, detalle]
        )
        .then(() => undefined)
    );
  } catch {
    // Ver el comentario de arriba.
  }
}

/** Una corrida completa: cola, entrantes y reconciliación. */
export async function corridaDeCalendario(db: Pool): Promise<ResultadoCorrida> {
  const salida: ResultadoCorrida = {
    enviados: 0,
    conError: 0,
    entrantesAplicados: 0,
    entrantesRechazados: 0,
    bloquesGuardados: 0,
  };
  const cola = await procesarCola(db);
  salida.enviados = cola.enviados;
  salida.conError = cola.conError;

  for (const c of await conexionesAlDia(db)) {
    if (c.conSync) {
      const r = await entrantes(c.id);
      salida.entrantesAplicados += r.aplicados;
      salida.entrantesRechazados += r.rechazados;
      salida.bloquesGuardados += r.bloques;
    }
    if (c.conReconciliacion) await reconciliar(c.id);
  }
  return salida;
}
