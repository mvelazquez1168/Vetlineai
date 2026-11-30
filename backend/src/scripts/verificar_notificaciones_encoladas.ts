/**
 * UN AVISO RECHAZADO POR LA FRANJA SE ENCOLA, NO SE PIERDE — cierre de
 * D-009.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/verificar_notificaciones_encoladas.ts
 *
 * SIN --transpile-only.
 *
 * ---------------------------------------------------------------------
 * LAS DOS RAMAS QUE MIGUEL PIDIÓ VERIFICAR
 * ---------------------------------------------------------------------
 *
 * Decisión del 2026-11-30: «Encola el recordatorio para la primera hora
 * de la franja permitida, salvo que a esa hora ya no tenga sentido (la
 * cita ya pasó, se canceló o se reprogramó, o el preventivo ya se
 * aplicó). En ese caso no se envía: queda registrado como vencido con su
 * motivo. Verifica las dos ramas con un test».
 *
 *   RAMA 1 — sigue teniendo sentido: a la hora de apertura SALE.
 *   RAMA 2 — ya no: NO sale, y queda «vencida» con el motivo escrito.
 *
 * Y la tercera cosa, que no está en la decisión pero sin ella la decisión
 * no funciona: UN AVISO BLOQUEADO NO CONSUME SU PROPIA VENTANA. Si el
 * intento de las 21:00 gastara el recordatorio de los catorce días
 * siguientes, el encolado llegaría a las 08:00 y se marcaría vencido por
 * «ya se le recordó» — o sea que nunca podría salir. Está en la §5.
 *
 * CÓMO SE SIMULA LA FRANJA CERRADA: se le pone a la clínica una franja
 * de un minuto dos horas en el pasado. No se toca el reloj del
 * contenedor —eso rompería todo lo demás— y la prueba sirve a cualquier
 * hora del día, que es la lección de D-007.
 */
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { guardarPoliticas, registrarConsentimiento } from "../crm/consentimientos";
import { emitirNotificacion } from "../notificaciones";
import {
  despacharEncoladas,
  proximaAperturaDeLaFranja,
  sigueTeniendoSentido,
} from "../notificacionesEncoladas";

const PREFIJO = "probe-encoladas";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/** La franja que NO incluye la hora actual: un minuto, dos horas atrás. */
async function cerrarLaFranja(tenantId: string): Promise<void> {
  const h = await pool.query<{ desde: string; hasta: string }>(
    `SELECT to_char(now() - interval '2 hours', 'HH24:MI') AS desde,
            to_char(now() - interval '2 hours' + interval '1 minute', 'HH24:MI') AS hasta`
  );
  await conAlcanceTenant(tenantId, (db) =>
    guardarPoliticas(db, tenantId, {
      horaDesde: h.rows[0].desde,
      horaHasta: h.rows[0].hasta,
      topePromocionesMes: 4,
      ventanaDuplicadoHoras: 0,
    })
  );
}

async function abrirLaFranja(tenantId: string): Promise<void> {
  await conAlcanceTenant(tenantId, (db) =>
    guardarPoliticas(db, tenantId, {
      horaDesde: "00:00",
      horaHasta: "23:59",
      topePromocionesMes: 4,
      ventanaDuplicadoHoras: 0,
    })
  );
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_notificaciones_encoladas");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["expediente", "crm", "ventas"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  try {
    const medico = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura,
                               estado)
         VALUES ($1,'Doctora Cola',$2,'x',true,'VET-COLA','activo') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      )
    ).rows[0].id;
    const cliente = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono, email)
         VALUES ($1,'Cliente de la cola','88883333',$2) RETURNING id`,
        [tenantId, `${PREFIJO}-cliente@probe.test`]
      )
    ).rows[0].id;
    const paciente = (
      await pool.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Kira','Canino',
                 (SELECT COALESCE(max(numero_expediente),0)+1 FROM pacientes WHERE tenant_id=$1))
         RETURNING id`,
        [tenantId, cliente]
      )
    ).rows[0].id;
    await conAlcanceTenant(tenantId, (db) =>
      registrarConsentimiento(db, tenantId, {
        propietarioId: cliente,
        finalidad: "salud",
        canal: "correo",
        otorgado: true,
        fuente: "recepcion",
        personaId: medico,
      })
    );

    /** Una cita del paciente, dentro de N días. */
    const crearCita = async (enDias: number) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                              duracion_minutos, motivo_consulta, estado)
           VALUES ($1,$2,$3, CURRENT_DATE + $4::int, '09:00','09:30',30,'Control','confirmada')
           RETURNING id`,
          [tenantId, paciente, medico, enDias]
        )
      ).rows[0].id;

    const avisarDeLaCita = async (citaId: string) =>
      conAlcanceTenant(tenantId, (db) =>
        emitirNotificacion(db, {
          tenantId,
          tipo: "recordatorio_cita",
          destinatarioTipo: "propietario",
          destinatarioId: cliente,
          pacienteId: paciente,
          citaId,
          asunto: "Mañana tiene cita",
          contenido: "Le recordamos la cita de Kira.",
          datosCorreo: {
            nombrePaciente: "Kira",
            fecha: "mañana",
            hora: "09:00",
            nombreClinica: "Clínica de prueba",
          } as never,
        })
      );

    // =================================================================
    console.log("\n=== 1. Fuera de la franja, el aviso se ENCOLA (no falla) ===");
    await cerrarLaFranja(tenantId);
    const cita1 = await crearCita(3);
    const aviso1 = await avisarDeLaCita(cita1);
    const f1 = await pool.query<{
      estado: string;
      error: string;
      reintentar_en: Date | null;
      datos_correo: Record<string, unknown> | null;
    }>(
      `SELECT estado, error, reintentar_en, datos_correo FROM notificaciones WHERE id = $1`,
      [aviso1]
    );
    assert(
      f1.rows[0].estado === "encolada",
      "queda ENCOLADA y no «fallida»: la franja es un «todavía no», no un fallo",
      f1.rows[0].estado
    );
    assert(
      f1.rows[0].reintentar_en !== null,
      "con la hora a la que se va a reintentar",
      f1.rows[0].reintentar_en
    );
    assert(
      !!f1.rows[0].datos_correo?.nombrePaciente,
      "Y CON LOS DATOS DE LA PLANTILLA GUARDADOS: sin ellos, el correo saldría con huecos donde " +
        "va el nombre de la mascota",
      f1.rows[0].datos_correo
    );
    const apertura = await conAlcanceTenant(tenantId, (db) =>
      proximaAperturaDeLaFranja(db, tenantId)
    );
    assert(
      apertura.getTime() > Date.now(),
      "la hora de apertura es futura y sale de la ZONA DE LA CLÍNICA, no del reloj del contenedor",
      apertura.toISOString()
    );

    // =================================================================
    console.log("\n=== 2. RAMA 1: si sigue teniendo sentido, a la hora SALE ===");
    // Se abre la franja y se adelanta el reloj de la cola: es la forma
    // de simular «llegaron las 08:00» sin tocar el reloj del sistema.
    await abrirLaFranja(tenantId);
    await pool.query(`UPDATE notificaciones SET reintentar_en = now() WHERE id = $1`, [aviso1]);
    const r1 = await conAlcanceTenant(tenantId, (db) => despacharEncoladas(db, tenantId));
    assert(
      r1.revisadas === 1 && r1.enviadas === 1 && r1.vencidas === 0,
      "se revisó una, se envió una, ninguna vencida",
      r1
    );
    const salio = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notificaciones
        WHERE tenant_id = $1 AND tipo = 'recordatorio_cita'
          AND estado IN ('enviada', 'simulada')`,
      [tenantId]
    );
    assert(salio.rows[0].n === 1, "y existe la notificación que SÍ salió", salio.rows[0].n);

    // =================================================================
    console.log("\n=== 3. RAMA 2: la cita se canceló, así que NO sale ===");
    await cerrarLaFranja(tenantId);
    const cita2 = await crearCita(3);
    const aviso2 = await avisarDeLaCita(cita2);
    // El cliente cancela a las 21:00, después de que el aviso se encoló.
    await pool.query(`UPDATE citas SET estado = 'cancelada' WHERE id = $1`, [cita2]);
    await abrirLaFranja(tenantId);
    await pool.query(`UPDATE notificaciones SET reintentar_en = now() WHERE id = $1`, [aviso2]);
    const r2 = await conAlcanceTenant(tenantId, (db) => despacharEncoladas(db, tenantId));
    assert(
      r2.vencidas === 1 && r2.enviadas === 0,
      "NO se envía: queda vencida",
      r2
    );
    const f2 = await pool.query<{ estado: string; error: string; reintentar_en: Date | null }>(
      `SELECT estado, error, reintentar_en FROM notificaciones WHERE id = $1`,
      [aviso2]
    );
    assert(
      f2.rows[0].estado === "vencida" && /cancel/i.test(f2.rows[0].error),
      "CON SU MOTIVO ESCRITO, y «vencida» y no «fallida»: no se intentó y falló, se dejó de " +
        "intentar a propósito",
      f2.rows[0]
    );
    assert(
      f2.rows[0].reintentar_en === null,
      "y sin hora de reintento: ya no se va a volver a mirar"
    );

    // =================================================================
    console.log("\n=== 4. RAMA 2 bis: la cita ya pasó, y el preventivo ya se aplicó ===");
    const citaPasada = (
      await pool.query<{ id: string }>(
        `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                            duracion_minutos, motivo_consulta, estado)
         VALUES ($1,$2,$3, CURRENT_DATE - 1, '09:00','09:30',30,'Control','confirmada')
         RETURNING id`,
        [tenantId, paciente, medico]
      )
    ).rows[0].id;
    const vPasada = await conAlcanceTenant(tenantId, (db) =>
      sigueTeniendoSentido(db, {
        tipo: "recordatorio_cita",
        citaId: citaPasada,
        cuidadoPreventivoId: null,
        destinatarioId: cliente,
        tenantId,
      })
    );
    assert(
      !vPasada.sigue && /ya pas/i.test(vPasada.motivo ?? ""),
      "una cita que ya pasó no se recuerda: un recordatorio que llega después no es un recordatorio",
      vPasada
    );

    const prev = (
      await pool.query<{ id: string }>(
        `INSERT INTO cuidados_preventivos (tenant_id, paciente_id, tipo, vacuna,
                                           fecha_aplicacion, fecha_proxima_recomendada,
                                           registrado_por)
         VALUES ($1,$2,'vacunacion','Triple', CURRENT_DATE - interval '12 months',
                 CURRENT_DATE + 2, $3) RETURNING id`,
        [tenantId, paciente, medico]
      )
    ).rows[0].id;
    const antesDeAplicar = await conAlcanceTenant(tenantId, (db) =>
      sigueTeniendoSentido(db, {
        tipo: "vacunacion_proxima",
        citaId: null,
        cuidadoPreventivoId: prev,
        destinatarioId: cliente,
        tenantId,
      })
    );
    assert(
      antesDeAplicar.sigue,
      "mientras la vacuna NO se aplicó, el aviso sigue teniendo sentido",
      antesDeAplicar
    );
    // Se aplica la vacuna a primera hora, antes de que salga el aviso.
    await pool.query(
      `INSERT INTO cuidados_preventivos (tenant_id, paciente_id, tipo, vacuna,
                                         fecha_aplicacion, fecha_proxima_recomendada,
                                         registrado_por)
       VALUES ($1,$2,'vacunacion','Triple', CURRENT_DATE,
               CURRENT_DATE + interval '12 months', $3)`,
      [tenantId, paciente, medico]
    );
    const despuesDeAplicar = await conAlcanceTenant(tenantId, (db) =>
      sigueTeniendoSentido(db, {
        tipo: "vacunacion_proxima",
        citaId: null,
        cuidadoPreventivoId: prev,
        destinatarioId: cliente,
        tenantId,
      })
    );
    assert(
      !despuesDeAplicar.sigue && /ya se aplic/i.test(despuesDeAplicar.motivo ?? ""),
      "UNA VEZ APLICADA, NO: recordarla le diría al cliente que la clínica no sabe lo que hizo",
      despuesDeAplicar
    );

    // =================================================================
    console.log("\n=== 5. Un aviso bloqueado NO consume su propia ventana ===");
    // ES LO QUE HACIA IMPOSIBLE LA DECISION. `recordarSaldo` anota su
    // fila aunque el envio quede bloqueado —«la clinica intento»—, y
    // `porQueNoSePuedeRecordar` las contaba TODAS. Resultado: el intento
    // de las 21:00 gastaba el recordatorio de los catorce dias
    // siguientes, asi que el encolado llegaba a las 08:00 y se marcaba
    // vencido por «ya se le recordo»: nunca podia salir.
    //
    // Se prueba sobre la tabla y no montando una factura entera: lo que
    // esta en discusion es QUE CUENTA como «ya se le recordo», y eso se
    // decide con el estado de la notificacion.
    const { porQueNoSePuedeRecordar } = await import("../finanzas/cobranza");

    const anotarRecordatorio = async (estado: string) => {
      const n = (
        await pool.query<{ id: string }>(
          `INSERT INTO notificaciones (tenant_id, tipo, destinatario_tipo, destinatario_id,
                                       asunto, contenido, canal, estado)
           VALUES ($1,'recordatorio_saldo','propietario',$2,'Saldo','...','correo',$3)
           RETURNING id`,
          [tenantId, cliente, estado]
        )
      ).rows[0].id;
      await pool.query(
        `INSERT INTO fin_recordatorios_saldo (tenant_id, propietario_id, saldo, canal,
                                              notificacion_id, enviado_por)
         VALUES ($1,$2,25000,'correo',$3,$4)`,
        [tenantId, cliente, n, medico]
      );
      return n;
    };

    await anotarRecordatorio("encolada");
    const trasEncolado = await conAlcanceTenant(tenantId, (db) =>
      porQueNoSePuedeRecordar(db, tenantId, cliente)
    );
    assert(
      trasEncolado === null,
      "UN RECORDATORIO ENCOLADO NO CONSUME LA VENTANA: si la consumiera, el aviso llegaria a las " +
        "08:00 y se marcaria vencido por «ya se le recordo», o sea que nunca podria salir",
      trasEncolado
    );

    await anotarRecordatorio("enviada");
    const trasEnviado = await conAlcanceTenant(tenantId, (db) =>
      porQueNoSePuedeRecordar(db, tenantId, cliente)
    );
    assert(
      trasEnviado !== null && /ya se le record/i.test(trasEnviado),
      "y UNO QUE SI SALIO si la consume: «ya se le recordo» significa que el mensaje salio",
      trasEnviado
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
