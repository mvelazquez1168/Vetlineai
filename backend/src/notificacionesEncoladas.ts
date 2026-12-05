import { PoolClient } from "pg";
import { politicas, puedeEnviar } from "./crm/consentimientos";
import { proximaVezQueSeanLasHoras } from "./fecha";

// ---------------------------------------------------------------------
// LOS AVISOS QUE ESPERAN LA FRANJA — cierre de D-009.
//
// Decisión de Miguel del 2026-11-30: «Encola el recordatorio para la
// primera hora de la franja permitida, salvo que a esa hora ya no tenga
// sentido (la cita ya pasó, se canceló o se reprogramó, o el preventivo
// ya se aplicó). En ese caso no se envía: queda registrado como vencido
// con su motivo».
//
// ---------------------------------------------------------------------
// LAS DOS RAMAS, Y POR QUÉ LA SEGUNDA ES LA IMPORTANTE
// ---------------------------------------------------------------------
//
// La primera es obvia: a las 08:00 se manda lo que quedó esperando.
//
// La segunda es la que evita el ridículo. Un aviso de «mañana tiene cita
// a las 9» disparado a las 20:30 y encolado para las 08:00 del día
// siguiente puede llegar DESPUÉS de la cita, o para una cita que el
// cliente canceló a las 21:00. Un recordatorio de una vacuna que ya se
// aplicó a primera hora es peor que ninguno: le dice al cliente que la
// clínica no sabe lo que hizo.
//
// Así que antes de mandar se vuelve a preguntar si el hecho sigue en
// pie. Y cuando no, NO se marca «fallida»: se marca «vencida» con su
// motivo. Fallida es «se intentó y no se pudo»; vencida es «se dejó de
// intentar a propósito, y acá está por qué».
//
// ---------------------------------------------------------------------
// POR QUÉ LA RELEVANCIA SE PREGUNTA ACÁ Y NO EN CADA DISPARADOR
// ---------------------------------------------------------------------
//
// Porque el disparador ya corrió: cuando el job de las 6 am decidió
// avisar de la cita, la cita existía. Lo que cambia es el MUNDO entre
// ese momento y el envío. Este archivo es el único lugar que vive en ese
// hueco, así que es el único que puede preguntar.
// ---------------------------------------------------------------------

/** Cuántas veces se reintenta antes de abandonar. */
const REINTENTOS_MAXIMOS = 2;

/**
 * Cuándo abre la franja la próxima vez, EN LA ZONA DE LA CLÍNICA.
 *
 * La cuenta la hace Postgres y no Node: la franja está guardada como
 * una hora local («08:00») y la zona es del tenant. Hacer la conversión
 * en TypeScript con `new Date()` daría la hora del contenedor, que es
 * UTC — el mismo error que se arregló en el latido de esta semana.
 */
export async function proximaAperturaDeLaFranja(
  db: PoolClient,
  tenantId: string
): Promise<Date> {
  // EL CALCULO VIVE EN `fecha.ts` (revision de la tarde del 2026-11-30).
  // Estaba aca, y `puedeEnviar` tenia el suyo en la hora del servidor:
  // dos cuentas de lo mismo, y la de alla estaba mal. Ahora las dos
  // llaman al mismo lugar, que es lo que impide que una notificacion se
  // despierte antes de que la franja abra y se reencole para siempre.
  const pol = await politicas(db, tenantId);
  return proximaVezQueSeanLasHoras(db, tenantId, pol.horaDesde);
}

export interface Relevancia {
  sigue: boolean;
  /** Por qué ya no tiene sentido. Va escrito en la fila. */
  motivo?: string;
}

interface FilaEncolada {
  id: string;
  tenant_id: string;
  tipo: string;
  destinatario_tipo: string;
  destinatario_id: string;
  paciente_id: string | null;
  cita_id: string | null;
  cuidado_preventivo_id: string | null;
  asunto: string;
  contenido: string;
  datos_correo: Record<string, unknown> | null;
  reintentos: number;
}

/** Los tipos cuyo sentido depende de una cita. */
const DEPENDEN_DE_LA_CITA = new Set([
  "recordatorio_cita",
  "confirmacion_cita",
  "cita_cancelada_o_reprogramada",
  "agenda_dia_siguiente",
]);

/** Los tipos cuyo sentido depende de un preventivo. */
const DEPENDEN_DEL_PREVENTIVO = new Set([
  "vacunacion_proxima",
  "desparasitacion_proxima",
  "preventivo_por_vencer",
]);

export async function sigueTeniendoSentido(
  db: PoolClient,
  fila: {
    tipo: string;
    citaId: string | null;
    cuidadoPreventivoId: string | null;
    destinatarioId: string;
    tenantId: string;
  }
): Promise<Relevancia> {
  // --- LA CITA ------------------------------------------------------
  if (DEPENDEN_DE_LA_CITA.has(fila.tipo)) {
    if (!fila.citaId) {
      // Un aviso de cita sin cita: no se puede comprobar, y mandarlo a
      // ciegas es peor que no mandarlo.
      return { sigue: false, motivo: "El aviso no quedó ligado a ninguna cita." };
    }
    const r = await db.query<{ estado: string; cuando: Date; paso: boolean }>(
      `SELECT c.estado,
              (c.fecha + c.hora_inicio) AS cuando,
              ((c.fecha + c.hora_inicio) < now()) AS paso
         FROM citas c WHERE c.id = $1 AND c.tenant_id = $2`,
      [fila.citaId, fila.tenantId]
    );
    if (r.rows.length === 0) {
      return { sigue: false, motivo: "La cita ya no existe." };
    }
    const c = r.rows[0];
    if (c.estado === "cancelada") {
      return { sigue: false, motivo: "La cita se canceló después de disparar el aviso." };
    }
    if (c.estado === "no_show") {
      return { sigue: false, motivo: "La cita quedó como no presentada." };
    }
    if (c.paso) {
      return {
        sigue: false,
        motivo: "La cita ya pasó: un recordatorio que llega después no es un recordatorio.",
      };
    }
    return { sigue: true };
  }

  // --- EL PREVENTIVO ------------------------------------------------
  if (DEPENDEN_DEL_PREVENTIVO.has(fila.tipo)) {
    if (!fila.cuidadoPreventivoId) return { sigue: true };
    // ¿SE APLICÓ DESPUÉS? Se busca otro registro del MISMO tipo y la
    // misma vacuna para la misma mascota, con fecha posterior a la que
    // el aviso estaba recordando. Es la misma comparación que usa el
    // detector del CRM para no avisar de un preventivo ya puesto.
    const r = await db.query<{ aplicado: boolean }>(
      `SELECT EXISTS (
                SELECT 1 FROM cuidados_preventivos nuevo
                 WHERE nuevo.tenant_id = viejo.tenant_id
                   AND nuevo.paciente_id = viejo.paciente_id
                   AND nuevo.tipo = viejo.tipo
                   AND COALESCE(nuevo.vacuna, '') = COALESCE(viejo.vacuna, '')
                   AND nuevo.fecha_aplicacion > viejo.fecha_aplicacion
              ) AS aplicado
         FROM cuidados_preventivos viejo
        WHERE viejo.id = $1 AND viejo.tenant_id = $2`,
      [fila.cuidadoPreventivoId, fila.tenantId]
    );
    if (r.rows.length === 0) {
      return { sigue: false, motivo: "El preventivo que se recordaba ya no está en el expediente." };
    }
    if (r.rows[0].aplicado) {
      return {
        sigue: false,
        motivo:
          "El preventivo ya se aplicó: recordarlo ahora le diría al cliente que la clínica no " +
          "sabe lo que hizo.",
      };
    }
    return { sigue: true };
  }

  // --- EL SALDO -----------------------------------------------------
  if (fila.tipo === "recordatorio_saldo") {
    // SE LE PREGUNTA AL DUEÑO DEL DATO. `porQueNoSePuedeRecordar` ya
    // resuelve «tiene saldo», «se le recordó hace poco» y el
    // consentimiento; si contesta algo, ese algo ES el motivo.
    const { porQueNoSePuedeRecordar } = await import("./finanzas/cobranza");
    const bloqueo = await porQueNoSePuedeRecordar(db, fila.tenantId, fila.destinatarioId);
    if (bloqueo) return { sigue: false, motivo: bloqueo };
    return { sigue: true };
  }

  // Los demás no dependen de un hecho que pueda cambiar en unas horas:
  // un comprobante emitido sigue emitido, y un informe sigue disponible.
  return { sigue: true };
}

export interface ResultadoDespacho {
  revisadas: number;
  enviadas: number;
  vencidas: number;
  reencoladas: number;
}

/**
 * Manda lo que quedó esperando, si todavía tiene sentido.
 *
 * SE LLAMA DESDE EL JOB DE NOTIFICACIONES, no desde un cron propio: las
 * dos cosas son «lo que hay que avisar hoy», y dos relojes para lo
 * mismo son dos horarios que un día no coinciden.
 */
export async function despacharEncoladas(
  db: PoolClient,
  tenantId: string
): Promise<ResultadoDespacho> {
  const pendientes = await db.query<FilaEncolada>(
    `SELECT id, tenant_id, tipo, destinatario_tipo, destinatario_id, paciente_id, cita_id,
            cuidado_preventivo_id, asunto, contenido, datos_correo, reintentos
       FROM notificaciones
      WHERE tenant_id = $1 AND estado = 'encolada' AND reintentar_en <= now()
      ORDER BY reintentar_en
      LIMIT 200`,
    [tenantId]
  );

  let enviadas = 0;
  let vencidas = 0;
  let reencoladas = 0;

  for (const f of pendientes.rows) {
    const relevancia = await sigueTeniendoSentido(db, {
      tipo: f.tipo,
      citaId: f.cita_id,
      cuidadoPreventivoId: f.cuidado_preventivo_id,
      destinatarioId: f.destinatario_id,
      tenantId: f.tenant_id,
    });

    if (!relevancia.sigue) {
      await db.query(
        `UPDATE notificaciones
            SET estado = 'vencida', error = $2, reintentar_en = NULL
          WHERE id = $1`,
        [f.id, `No se envió: ${relevancia.motivo ?? "ya no corresponde"}`]
      );
      vencidas++;
      continue;
    }

    if (f.reintentos >= REINTENTOS_MAXIMOS) {
      // DOS VECES Y SE ABANDONA. Un aviso que se vuelve a encolar cada
      // día porque la franja no abre nunca giraría en el vacío para
      // siempre, y la clínica no se enteraría.
      await db.query(
        `UPDATE notificaciones
            SET estado = 'vencida', error = $2, reintentar_en = NULL
          WHERE id = $1`,
        [
          f.id,
          `No se envió: se reintentó ${f.reintentos} vez/veces y la franja horaria siguió ` +
            `cerrada. Revise la franja en Administración.`,
        ]
      );
      vencidas++;
      continue;
    }

    // SE VUELVE A PREGUNTAR SI SE PUEDE MANDAR, con el mismo
    // `puedeEnviar` de siempre: entre que se encoló y ahora el cliente
    // pudo retirar su consentimiento, o la clínica pudo cerrar más la
    // franja. Lo que NO se hace es insertar otra fila.
    //
    // POR QUÉ NO SE REEMITE: el primer intento llamaba otra vez a
    // `emitirNotificacion`, y lo frenó la base.
    // `idx_notificaciones_recordatorio_unico` garantiza UNA sola
    // notificación de `recordatorio_cita` por cita, y el reintento era
    // la segunda. El índice tiene razón, así que lo que estaba mal era
    // el reintento: la fila encolada CAMBIA DE ESTADO, no se duplica.
    const veredicto = await puedeEnviar(db, {
      tenantId: f.tenant_id,
      propietarioId: f.destinatario_id,
      pacienteId: f.paciente_id,
      finalidad: "salud",
      tipo: f.tipo as never,
    });

    if (!veredicto.puede) {
      const motivo = veredicto.explicacion ?? veredicto.motivo ?? "no se puede enviar";
      const otraVezLaFranja = /franja|horario/i.test(motivo);
      if (otraVezLaFranja && f.reintentos + 1 <= REINTENTOS_MAXIMOS) {
        // SE REENCOLA UNA VEZ MÁS, con el contador subido: así un aviso
        // no gira en el vacío si la franja nunca abre.
        const cuando = await proximaAperturaDeLaFranja(db, f.tenant_id);
        await db.query(
          `UPDATE notificaciones
              SET reintentar_en = $2, reintentos = $3, error = $4
            WHERE id = $1`,
          [f.id, cuando, f.reintentos + 1, `Encolado otra vez: ${motivo}`]
        );
        reencoladas++;
        continue;
      }
      await db.query(
        `UPDATE notificaciones
            SET estado = 'vencida', error = $2, reintentar_en = NULL
          WHERE id = $1`,
        [f.id, `No se envió: ${motivo}`]
      );
      vencidas++;
      continue;
    }

    // Y EL DESPACHO, con la MISMA función que usa el envío normal: el
    // canal, la plantilla, la marca de la clínica y el registro en el
    // CRM salen de un solo lugar.
    const { despacharNotificacion } = await import("./notificaciones");
    await db.query(
      `UPDATE notificaciones SET estado = 'simulada', reintentar_en = NULL, error = NULL,
                                 canal = $2
        WHERE id = $1`,
      [f.id, veredicto.canal]
    );
    await despacharNotificacion(db, f.id, {
      tenantId: f.tenant_id,
      tipo: f.tipo as never,
      destinatarioTipo: f.destinatario_tipo as "propietario" | "medico",
      destinatarioId: f.destinatario_id,
      pacienteId: f.paciente_id,
      asunto: f.asunto,
      contenido: f.contenido,
      datosCorreo: f.datos_correo ?? {},
      // NUNCA ES `push` ACÁ: este reintento no pide canal, y
      // `ordenDeCanales` solo prueba WhatsApp y correo. El ternario deja
      // que el compilador lo garantice en vez de un comentario.
      canal: veredicto.canal === "push" ? "correo" : veredicto.canal,
      canalAlternativo: veredicto.canalAlternativo === true,
    });
    enviadas++;
  }

  return { revisadas: pendientes.rows.length, enviadas, vencidas, reencoladas };
}
