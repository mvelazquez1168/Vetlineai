import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { emitirNotificacion, enviarNotificacionPorCorreo } from "../notificaciones";
import { enviarTandaDeResumenes } from "../recordatorios/resumenPreventivos";
import { programar } from "./reloj";

// ---------------------------------------------------------------------
// Módulo de Notificaciones — job diario, común a cualquier agente clínico
// y a cualquier tenant (sin lógica GCIS/ICIS). El envío real va por el
// mismo camino que los correos transaccionales (enviarCorreoTransaccional
// → correos_enviados), consolidado en prompt_code_notificaciones — antes
// este job llamaba a enviarEmail() directo, sin registrar nada en
// correos_enviados ni guardar el motivo de un fallo.
//
// prompt_code_notificaciones_pendientes.md — el par insertar-en-
// notificaciones + enviar-por-correo vive ahora en ../notificaciones
// (emitirNotificacion/enviarNotificacionPorCorreo), no acá: es el mismo
// punto único de emisión que usan citas.routes.ts y casos.routes.ts para
// los avisos disparados por hecho (Parte C).
//
// Corre vía `pool` directo (no `req.db`) porque no hay request/tenant
// activo — mismo patrón que jobs/suscripciones.job.ts. El pool se conecta
// como un rol que bypassea RLS, así que cada query filtra tenant
// explícitamente donde corresponde (join a tenants + estado_suscripcion).
// ---------------------------------------------------------------------

// Bug real encontrado al verificar este prompt, no pedido pero corregido
// porque bloquea en producción el disparador de los 10 avisos: la
// migración 024 renombró 'trial' → 'prueba' en tenants.estado_suscripcion
// (y actualizó el CHECK constraint para no aceptar 'trial' nunca más),
// pero este archivo seguía filtrando por el nombre viejo. Desde esa
// migración, NINGÚN tenant en estado de prueba recibía ningún aviso de
// este job — la condición `t.estado_suscripcion = ANY($1)` nunca hacía
// match. usoIa.ts y platform-admin.routes.ts tienen el mismo literal
// stale 'trial' en otro contexto (cálculo de ciclo de uso, conteo para
// platform-admin) — señalado, no corregido acá: es un cambio de
// comportamiento distinto al de este prompt y no está verificado.
const TENANTS_ACTIVOS = ["prueba", "activa"];

// prompt_code_paciente_nacimiento_estado.md, Parte B2 — las 6 consultas de
// este archivo (los 6 avisos que dependen de un job periódico, de los 9
// existentes al momento de este prompt) exigen `p.estado = 'activo'`. Un
// paciente fallecido no puede recibir NINGÚN aviso, no solo el de
// cumpleaños — confirmado explícitamente, incluye los 2 dirigidos al
// médico (seguimiento_faltante, agenda_dia_siguiente). Los otros 3 avisos
// (disparados por hecho, no por este job) llevan el mismo filtro en su
// punto de emisión — ver citas.routes.ts y casos.routes.ts.

/**
 * «12 de diciembre de 2026», para el texto de un aviso.
 *
 * `timeZone: "UTC"` ACÁ ESTÁ BIEN Y NO SE CAMBIA. Parece lo contrario de
 * todo lo demás, pero lo que entra son columnas `date` sin hora
 * (`citas.fecha`, un vencimiento): el controlador de Postgres las trae
 * como medianoche UTC. Formatearlas en la zona de la clínica —seis horas
 * atrás— devolvería el día ANTERIOR, que es justo el error que se quiso
 * evitar. Una fecha sin hora no tiene zona; leerla en UTC es leerla tal
 * como se guardó.
 *
 * Para un instante con hora —`creado_en`, `cobrado_en`— esto NO sirve:
 * ahí va `fechaEnZona` de `fecha.ts`.
 */
function formatoFechaCorta(fecha: Date | string): string {
  const d = typeof fecha === "string" ? new Date(fecha) : fecha;
  return new Intl.DateTimeFormat("es", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

// ---------------------------------------------------------------------
// 1. Recordatorio de cita: citas dentro de las próximas
// horas_aviso_recordatorio_cita horas (por tenant, default 26) en estado
// programada/confirmada. La comparación usa la zona horaria del tenant
// (fecha+hora_inicio son wall-clock local, sin tz) para que la ventana
// sea correcta sin importar dónde esté la clínica. Dedupe real a nivel de
// base vía el índice único parcial sobre (cita_id) — ON CONFLICT DO
// NOTHING, así nunca hay doble recordatorio para la misma cita aunque el
// job corra dos veces.
// ---------------------------------------------------------------------
async function procesarRecordatoriosCita(
  /**
   * Las clinicas que estan en su hora de salida, o `null` para no
   * mirar la hora (ver `ejecutarJobNotificaciones`).
   *
   * SE RECIBE EN VEZ DE CALCULARSE ACA: calcularla en cada disparador
   * serian seis consultas con la misma condicion, y seis criterios el
   * dia que alguien cambie uno.
   */
  enSuHora: string[] | null
) {
  const candidatos = await pool.query(
    `SELECT c.id AS cita_id, c.tenant_id, c.fecha, c.hora_inicio, c.paciente_id,
            p.nombre AS paciente_nombre, p.propietario_id,
            m.nombre AS medico_nombre
     FROM citas c
     JOIN pacientes p ON p.id = c.paciente_id
     JOIN personas m ON m.id = c.medico_id
     JOIN tenants t ON t.id = c.tenant_id
     LEFT JOIN configuracion_notificaciones cn ON cn.tenant_id = c.tenant_id
     WHERE c.estado IN ('programada', 'confirmada')
       AND p.estado = 'activo'
       AND t.estado_suscripcion = ANY($1)
       AND COALESCE(cn.recordatorio_cita_activo, true) = true
       AND (c.fecha + c.hora_inicio) AT TIME ZONE t.zona_horaria
           BETWEEN now() AND now() + (COALESCE(cn.horas_aviso_recordatorio_cita, 26) || ' hours')::interval
       -- SOLO LAS CLINICAS QUE ESTAN EN SU HORA (punto 8 del 16/12).
       AND ($2::uuid[] IS NULL OR c.tenant_id = ANY($2::uuid[]))`,
    [TENANTS_ACTIVOS, enSuHora]
  );

  let creadas = 0;
  for (const c of candidatos.rows) {
    const asunto = `Recordatorio de cita — ${c.paciente_nombre}`;
    const contenido =
      `Le recordamos la cita de ${c.paciente_nombre} el ${formatoFechaCorta(c.fecha)} ` +
      `a las ${String(c.hora_inicio).slice(0, 5)} con ${c.medico_nombre}.`;
    const result = await pool.query(
      `INSERT INTO notificaciones
         (tenant_id, tipo, destinatario_tipo, destinatario_id, paciente_id, cita_id, asunto, contenido)
       VALUES ($1, 'recordatorio_cita', 'propietario', $2, $3, $4, $5, $6)
       ON CONFLICT (cita_id) WHERE tipo = 'recordatorio_cita' AND cita_id IS NOT NULL DO NOTHING
       RETURNING id`,
      [c.tenant_id, c.propietario_id, c.paciente_id, c.cita_id, asunto, contenido]
    );
    if (result.rows.length > 0) {
      creadas++;
      await enviarNotificacionPorCorreo(
        pool,
        c.tenant_id,
        result.rows[0].id,
        "propietario",
        c.propietario_id,
        "recordatorio_cita",
        {
          nombrePaciente: c.paciente_nombre,
          fecha: formatoFechaCorta(c.fecha),
          hora: String(c.hora_inicio).slice(0, 5),
          medicoNombre: c.medico_nombre,
        },
        undefined,
        c.paciente_id
      );
    }
  }
  if (creadas > 0) console.log(`[jobs:notificaciones] ${creadas} recordatorio(s) de cita creado(s).`);
}

// ---------------------------------------------------------------------
// 2. LOS PREVENTIVOS: UN RESUMEN POR DUEÑO, EN TANDAS
// ---------------------------------------------------------------------
//
// ACÁ HABÍA DOS FUNCIONES, una para desparasitaciones y otra para
// vacunas, cada una mandando UN CORREO POR APLICACIÓN. Medido en
// Medicavet con la definición única ya aplicada: 1 569 correos el primer
// día a 429 dueños, 3,7 por persona.
//
// Las dos se reemplazaron por una sola llamada a
// `enviarTandaDeResumenes`, que vive en `recordatorios/`. Las cuatro
// reglas —tope de antigüedad, un correo por dueño, tandas por día,
// enlace de baja— están explicadas ahí, en un solo lugar.
//
// LO QUE QUEDA ACÁ es lo que es propio del job: recorrer los tenants
// activos y no dejar que el fallo de uno frene a los demás.
//
// Los tipos de correo `desparasitacion_proxima` y `vacunacion_proxima`
// siguen existiendo —hay filas históricas que los nombran— pero **ya
// nadie los emite**. El verificador tiene una aserción para eso: si
// alguien los vuelve a mandar, lo dice.
// ---------------------------------------------------------------------
async function procesarResumenPreventivos(enSuHora: string[] | null) {
  const tenants = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants
      WHERE estado_suscripcion = ANY($1)
        -- SOLO LAS QUE ESTAN EN SU HORA (punto 8 del 16/12).
        AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))`,
    [TENANTS_ACTIVOS, enSuHora]
  );
  for (const t of tenants.rows) {
    try {
      const r = await enviarTandaDeResumenes(pool, t.id);
      if (r.enviados > 0) {
        console.log(
          `[jobs:notificaciones] ${t.nombre}: ${r.enviados} resumen(es) de preventivos ` +
            `(${r.primerContacto} de primer contacto), ${r.enCola} en cola, ` +
            `~${r.diasParaTerminar} día(s) para terminar la ronda.`
        );
      }
    } catch (err) {
      console.error(`[jobs:notificaciones] resúmenes de preventivos de ${t.nombre}`, err);
    }
  }
}

// ---------------------------------------------------------------------
// 3. Seguimiento faltante: casos cuyo estado clínico más reciente diga
// empeorando o critico y sin ninguna cita futura programada/confirmada.
// Dedupe: no repetir antes de dias_aviso_seguimiento_faltante días (por
// tenant, default 3) para el mismo caso si la condición sigue vigente —
// es la única noción de "días" que existe hoy en este disparador (el
// trigger en sí es por severidad clínica, no por tiempo de inactividad
// medido).
//
// DE DÓNDE SALE EL ESTADO. Primero de la síntesis (`estado_clinico`), que
// es la fuente única desde el cableado; si no hay, del `dashboard_cache`
// viejo. El COALESCE no es cosmético: este job es el TERCER consumidor de
// dashboard_cache, además de las dos vistas, y la migración 079 solo
// previó las vistas. Sin el respaldo, todo caso que todavía no regeneró su
// síntesis desaparecería de esta consulta y **dejaría de avisar sobre los
// pacientes que peor están** — sin error, sin log y sin nada que falle.
//
// El respaldo se retira junto con la columna, no antes.
//
// Los dos caminos leen el MISMO objeto con distinto nombre de primer
// nivel: proyectarDashboard() solo renombra la clave de arriba
// (`estado_clinico` -> `clinical_state`) y pasa el objeto anidado tal
// cual, así que el `.estado` interno es idéntico en los dos.
// ---------------------------------------------------------------------
async function procesarSeguimientosFaltantes(enSuHora: string[] | null) {
  const candidatos = await pool.query(
    `SELECT c.id AS caso_id, c.tenant_id, c.medico_id, c.paciente_id,
            p.nombre AS paciente_nombre,
            COALESCE(
              c.sintesis->'estado_clinico'->>'estado',
              c.dashboard_cache->'clinical_state'->>'estado'
            ) AS estado_clinico,
            COALESCE(cn.dias_aviso_seguimiento_faltante, 3) AS dias_dedupe
     FROM casos c
     JOIN pacientes p ON p.id = c.paciente_id
     JOIN tenants t ON t.id = c.tenant_id
     LEFT JOIN configuracion_notificaciones cn ON cn.tenant_id = c.tenant_id
     WHERE t.estado_suscripcion = ANY($1)
       AND p.estado = 'activo'
       -- prompt_code_cierre_caso.md, Paso 5 — un caso que el médico ya dio
       -- por cerrado no debe seguir generando avisos de seguimiento.
       AND c.estado <> 'completado'
       AND COALESCE(cn.seguimiento_faltante_activo, true) = true
       AND COALESCE(
             c.sintesis->'estado_clinico'->>'estado',
             c.dashboard_cache->'clinical_state'->>'estado'
           ) IN ('empeorando', 'critico')
       AND NOT EXISTS (
         SELECT 1 FROM citas ci
         WHERE ci.caso_id = c.id AND ci.fecha >= CURRENT_DATE AND ci.estado IN ('programada', 'confirmada')
       )
       -- SOLO LAS CLINICAS QUE ESTAN EN SU HORA (punto 8 del 16/12).
       AND ($2::uuid[] IS NULL OR c.tenant_id = ANY($2::uuid[]))`,
    [TENANTS_ACTIVOS, enSuHora]
  );

  let creadas = 0;
  for (const c of candidatos.rows) {
    const yaAvisado = await pool.query(
      `SELECT 1 FROM notificaciones
       WHERE caso_id = $1 AND tipo = 'seguimiento_faltante'
         AND creado_en >= now() - ($2 || ' days')::interval
       LIMIT 1`,
      [c.caso_id, c.dias_dedupe]
    );
    if (yaAvisado.rows.length > 0) continue;

    await emitirNotificacion(pool, {
      tenantId: c.tenant_id,
      tipo: "seguimiento_faltante",
      destinatarioTipo: "medico",
      destinatarioId: c.medico_id,
      casoId: c.caso_id,
      pacienteId: c.paciente_id,
      asunto: `Seguimiento pendiente — ${c.paciente_nombre}`,
      contenido:
        `El caso de ${c.paciente_nombre} está en estado clínico "${c.estado_clinico}" y no tiene ` +
        `ninguna cita futura agendada — considerá programar un seguimiento.`,
      datosCorreo: { nombrePaciente: c.paciente_nombre, estadoClinico: c.estado_clinico },
    });
    creadas++;
  }
  if (creadas > 0) console.log(`[jobs:notificaciones] ${creadas} alerta(s) de seguimiento faltante creada(s).`);
}

// ---------------------------------------------------------------------
// B2 — Seguimiento posterior a la consulta. Al propietario, de cortesía,
// a partir de dias_seguimiento_posterior días desde la última actividad
// del caso (casos.actualizado_en — se toca en cada mensaje nuevo, ver
// workspace.routes.ts). Distinto de seguimiento_faltante en todo: acá va
// al tutor, no lleva ningún dato clínico, y no depende de severidad.
// Dedupe simple — una sola vez por caso, no se repite (no tiene sentido
// seguir preguntando "¿cómo sigue?" indefinidamente sobre el mismo caso).
// ---------------------------------------------------------------------
async function procesarSeguimientosPosteriores(enSuHora: string[] | null) {
  const candidatos = await pool.query(
    `SELECT c.id AS caso_id, c.tenant_id, c.paciente_id, p.nombre AS paciente_nombre, p.propietario_id
     FROM casos c
     JOIN pacientes p ON p.id = c.paciente_id
     JOIN tenants t ON t.id = c.tenant_id
     LEFT JOIN configuracion_notificaciones cn ON cn.tenant_id = c.tenant_id
     WHERE t.estado_suscripcion = ANY($1)
       AND p.estado = 'activo'
       -- prompt_code_cierre_caso.md, Paso 5 (revisado) — a diferencia de
       -- seguimiento_faltante, este aviso NO excluye los casos cerrados:
       -- se dispara días después de la última actividad, así que excluir
       -- los cerrados dejaría afuera justo a los casos bien llevados
       -- (cerrados a tiempo) y solo llegaría a los que nadie cerró.
       -- Sí se excluye explícitamente el desenlace fallecido — no alcanza
       -- con el filtro p.estado = 'activo' de arriba porque ese es un paso
       -- manual aparte que el médico puede no haber confirmado todavía.
       AND (c.desenlace IS DISTINCT FROM 'fallecido')
       AND COALESCE(cn.seguimiento_posterior_activo, true) = true
       AND c.actualizado_en <= now() - (COALESCE(cn.dias_seguimiento_posterior, 3) || ' days')::interval
       AND NOT EXISTS (
         SELECT 1 FROM notificaciones n WHERE n.caso_id = c.id AND n.tipo = 'seguimiento_posterior_consulta'
       )
       -- SOLO LAS CLINICAS QUE ESTAN EN SU HORA (punto 8 del 16/12).
       AND ($2::uuid[] IS NULL OR c.tenant_id = ANY($2::uuid[]))`,
    [TENANTS_ACTIVOS, enSuHora]
  );

  let creadas = 0;
  for (const c of candidatos.rows) {
    await emitirNotificacion(pool, {
      automatico: true,
      tenantId: c.tenant_id,
      tipo: "seguimiento_posterior_consulta",
      destinatarioTipo: "propietario",
      destinatarioId: c.propietario_id,
      casoId: c.caso_id,
      pacienteId: c.paciente_id,
      asunto: `¿Cómo sigue ${c.paciente_nombre}?`,
      contenido: `Esperamos que ${c.paciente_nombre} esté evolucionando bien. Si notás algo que te preocupe, no dudes en contactarnos.`,
      datosCorreo: { nombrePaciente: c.paciente_nombre },
    });
    creadas++;
  }
  if (creadas > 0) console.log(`[jobs:notificaciones] ${creadas} seguimiento(s) posterior(es) a la consulta creado(s).`);
}

// ---------------------------------------------------------------------
// B3 — Agenda del día siguiente. Al médico, un resumen de sus citas de
// mañana — SOLO si tiene, para no convertirse en ruido (pedido explícito
// del prompt). Se agrupa por médico en JS, no en SQL, porque el contenido
// del correo necesita la lista completa de citas, no una fila por cita.
// ---------------------------------------------------------------------
async function procesarAgendaDiaSiguiente(enSuHora: string[] | null) {
  const candidatos = await pool.query(
    `SELECT c.medico_id, c.tenant_id, c.hora_inicio, c.motivo_consulta, p.nombre AS paciente_nombre
     FROM citas c
     JOIN pacientes p ON p.id = c.paciente_id
     JOIN tenants t ON t.id = c.tenant_id
     LEFT JOIN configuracion_notificaciones cn ON cn.tenant_id = c.tenant_id
     WHERE c.fecha = CURRENT_DATE + 1
       AND c.estado IN ('programada', 'confirmada')
       AND p.estado = 'activo'
       AND t.estado_suscripcion = ANY($1)
       AND COALESCE(cn.agenda_dia_siguiente_activo, true) = true
       -- SOLO LAS CLINICAS QUE ESTAN EN SU HORA (punto 8 del 16/12).
       AND ($2::uuid[] IS NULL OR c.tenant_id = ANY($2::uuid[]))
     ORDER BY c.medico_id, c.hora_inicio`,
    [TENANTS_ACTIVOS, enSuHora]
  );

  const porMedico = new Map<string, { tenantId: string; citas: { hora: string; pacienteNombre: string; motivoConsulta: string | null }[] }>();
  for (const c of candidatos.rows) {
    if (!porMedico.has(c.medico_id)) porMedico.set(c.medico_id, { tenantId: c.tenant_id, citas: [] });
    porMedico.get(c.medico_id)!.citas.push({
      hora: String(c.hora_inicio).slice(0, 5),
      pacienteNombre: c.paciente_nombre,
      motivoConsulta: c.motivo_consulta,
    });
  }

  let creadas = 0;
  const mañana = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const fecha = formatoFechaCorta(mañana);
  for (const [medicoId, datos] of porMedico) {
    const yaAvisado = await pool.query(
      `SELECT 1 FROM notificaciones
       WHERE destinatario_id = $1 AND tipo = 'agenda_dia_siguiente' AND creado_en >= CURRENT_DATE
       LIMIT 1`,
      [medicoId]
    );
    if (yaAvisado.rows.length > 0) continue;

    const textoLista = datos.citas.map((c) => `${c.hora} — ${c.pacienteNombre}`).join(", ");
    await emitirNotificacion(pool, {
      tenantId: datos.tenantId,
      tipo: "agenda_dia_siguiente",
      destinatarioTipo: "medico",
      destinatarioId: medicoId,
      asunto: `Tu agenda de mañana — ${fecha}`,
      contenido: `Tus citas para el ${fecha}: ${textoLista}.`,
      datosCorreo: { fecha, citas: datos.citas },
    });
    creadas++;
  }
  if (creadas > 0) console.log(`[jobs:notificaciones] ${creadas} agenda(s) del día siguiente creada(s).`);
}

// ---------------------------------------------------------------------
// B3 — Cumpleaños del paciente. Al propietario, único aviso puramente
// comercial de los diez (ver correos.ts). Requiere fecha_nacimiento
// (muchos pacientes no la tienen — no hay nada que festejar sin ella) y
// estado='activo' (no felicitar el cumpleaños de un animal fallecido, el
// motivo por el que existe el estado del paciente). Coincidencia de
// mes/día en SQL directo, sin restar años — la edad no importa acá.
// Dedupe: una sola vez por año calendario, comparando contra el mismo
// mes/día del envío anterior (no "hace 365 días", para tolerar que el job
// se salte un día por algún motivo sin perder el aviso del año).
// ---------------------------------------------------------------------
async function procesarAvisoCumpleanos(enSuHora: string[] | null) {
  const candidatos = await pool.query(
    `SELECT p.id AS paciente_id, p.tenant_id, p.nombre AS paciente_nombre, p.propietario_id
     FROM pacientes p
     JOIN tenants t ON t.id = p.tenant_id
     LEFT JOIN configuracion_notificaciones cn ON cn.tenant_id = p.tenant_id
     WHERE p.estado = 'activo'
       AND p.fecha_nacimiento IS NOT NULL
       AND EXTRACT(MONTH FROM p.fecha_nacimiento) = EXTRACT(MONTH FROM CURRENT_DATE)
       AND EXTRACT(DAY FROM p.fecha_nacimiento) = EXTRACT(DAY FROM CURRENT_DATE)
       AND t.estado_suscripcion = ANY($1)
       AND COALESCE(cn.cumpleanos_activo, true) = true
       -- SOLO LAS CLINICAS QUE ESTAN EN SU HORA (punto 8 del 16/12).
       AND ($2::uuid[] IS NULL OR p.tenant_id = ANY($2::uuid[]))`,
    [TENANTS_ACTIVOS, enSuHora]
  );

  let creadas = 0;
  for (const c of candidatos.rows) {
    const yaAvisado = await pool.query(
      `SELECT 1 FROM notificaciones
       WHERE paciente_id = $1 AND tipo = 'cumpleanos'
         AND EXTRACT(YEAR FROM creado_en) = EXTRACT(YEAR FROM CURRENT_DATE)
       LIMIT 1`,
      [c.paciente_id]
    );
    if (yaAvisado.rows.length > 0) continue;

    await emitirNotificacion(pool, {
      automatico: true,
      tenantId: c.tenant_id,
      tipo: "cumpleanos",
      destinatarioTipo: "propietario",
      destinatarioId: c.propietario_id,
      pacienteId: c.paciente_id,
      asunto: `¡Feliz cumpleaños, ${c.paciente_nombre}!`,
      contenido: `¡Feliz cumpleaños, ${c.paciente_nombre}! Todo el equipo te manda un saludo muy cariñoso.`,
      datosCorreo: { nombrePaciente: c.paciente_nombre },
    });
    creadas++;
  }
  if (creadas > 0) console.log(`[jobs:notificaciones] ${creadas} saludo(s) de cumpleaños creado(s).`);
}

/**
 * Los avisos que quedaron esperando la franja horaria (cierre de D-009).
 *
 * Recorre los tenants con el modulo de expediente habilitado —son los
 * que mandan avisos al cliente— y despacha lo que ya se puede mandar.
 * La relevancia la decide `sigueTeniendoSentido`: una cita que ya paso o
 * un preventivo que ya se aplico se marcan VENCIDOS con su motivo.
 */
async function procesarEncolados() {
  const { despacharEncoladas } = await import("../notificacionesEncoladas");
  const tenants = await pool.query<{ id: string; nombre: string }>(
    `SELECT DISTINCT t.id, t.nombre
       FROM tenants t
       JOIN notificaciones n ON n.tenant_id = t.id
      WHERE n.estado = 'encolada' AND n.reintentar_en <= now()`
  );
  for (const t of tenants.rows) {
    try {
      const r = await conAlcanceTenant(t.id, (db) => despacharEncoladas(db, t.id));
      if (r.revisadas > 0) {
        console.log(
          `[jobs:notificaciones] ${t.nombre}: ${r.revisadas} encolado(s) — ` +
            `${r.enviadas} enviado(s), ${r.vencidas} vencido(s), ${r.reencoladas} reencolado(s).`
        );
      }
    } catch (err) {
      console.error(`[jobs:notificaciones] encolados de ${t.nombre}`, err);
    }
  }
}

export async function ejecutarJobNotificaciones(
  /**
   * Para correrlo a mano sin esperar a la hora de cada clinica
   * (`ejecutarJobNotificaciones({ sinMirarLaHora: true })`). Es lo que
   * usan los verificadores y el guion de operacion: si tuvieran que
   * esperar a las 10:00 nadie los correria.
   */
  opciones: { sinMirarLaHora?: boolean } = {}
) {
  try {
    // LO ENCOLADO SE DESPACHA TODAS LAS HORAS, Y VA PRIMERO.
    //
    // No mira la hora de salida de la clinica a proposito: lo encolado ya
    // tiene su propio reloj --la franja de silencio-- y lo que espera es
    // justamente a que esa franja se abra. Pasarle el filtro lo dejaria
    // esperando hasta la hora de salida del dia siguiente.
    //
    // Y ES UNA MEJORA SOBRE LO DE ANTES, no solo un acomodo: con el cron
    // de una vez por dia, un aviso encolado a las 10:00 por estar fuera
    // de la franja se reintentaba al dia siguiente a las 10:00, otra vez
    // fuera de la franja --la cadena que vencio los 24 recordatorios del
    // arranque, documentada mas arriba--. Ahora se reintenta a la hora
    // siguiente, que es cuando la franja puede haberse abierto.
    //
    // VA ANTES DEL CORTE por hora: con el corte adelante, el retorno
    // temprano se lo saltaba, y el comentario decia que no.
    await procesarEncolados();

    // LAS QUE ESTAN EN SU HORA, UNA SOLA VEZ (punto 8 del 16/12).
    //
    // Con la lista vacia no se dispara nada nuevo: es lo que pasa las 23
    // horas del dia en las que ninguna clinica manda.
    const enSuHora = opciones.sinMirarLaHora ? null : await clinicasEnSuHora();
    if (enSuHora !== null && enSuHora.length === 0) return;

    await procesarRecordatoriosCita(enSuHora);
    await procesarResumenPreventivos(enSuHora);
    await procesarSeguimientosFaltantes(enSuHora);
    await procesarSeguimientosPosteriores(enSuHora);
    await procesarAgendaDiaSiguiente(enSuHora);
    await procesarAvisoCumpleanos(enSuHora);
    // LO QUE QUEDO ESPERANDO LA FRANJA (cierre de D-009). Va en este job
    // y no en un cron propio: las dos cosas son «lo que hay que avisar
    // hoy», y dos relojes para lo mismo son dos horarios que un dia no
    // coinciden.
  } catch (err) {
    console.error("[jobs:notificaciones] Error al ejecutar el job de notificaciones", err);
  }
}

/**
 * CUÁNDO SALEN LOS AVISOS AL CLIENTE.
 *
 * ERA LAS 06:00, Y NINGÚN AVISO HABRÍA SALIDO NUNCA.
 *
 * Encontrado el 14 de diciembre, dos días antes del arranque de
 * Medicavet, contestando una pregunta de Miguel. La cadena era esta:
 *
 *  1. el trabajo disparaba a las 06:00 de Costa Rica;
 *  2. la franja de silencio de la clínica es de 08:00 a 20:00, así que
 *     `puedeEnviar` encolaba TODO con «sale más tarde»;
 *  3. lo encolado lo despacha `procesarEncolados`, que vive **en este
 *     mismo trabajo** --a propósito: dos relojes para lo mismo son dos
 *     horarios que un día no coinciden--;
 *  4. o sea que el reintento también caía a las 06:00, otra vez fuera de
 *     la franja;
 *  5. a los dos reintentos (`REINTENTOS_MAXIMOS`) la fila pasaba a
 *     `vencida` con «se reintentó N veces y la franja horaria siguió
 *     cerrada».
 *
 * Nada fallaba, nada avisaba: los 24 recordatorios del arranque se
 * habrían vencido en tres días y la pantalla habría mostrado la cola
 * llena. El informe de la noche anterior decía «se reprograman, no se
 * descartan», y era cierto a medias --nadie comprobó que la
 * reprogramación cayera dentro de la franja--.
 *
 * **10:00, de lunes a viernes**, decisión de Miguel del 15 de diciembre.
 *
 * Antes eran las 09:05 (decisión del 14/12, también suya). El motivo del
 * cambio no es técnico: **Fiorela entra a las 9:00**, y a las 09:05 no
 * alcanzaba a abrir «Lo que se enviaría» antes de que la tanda saliera.
 * Con las 10:00 tiene una hora para revisar la lista y sacar lo que no
 * corresponda. La hora de salida de un aviso es una decisión de la
 * clínica, no del programa.
 *
 * Sigue dentro de la franja permitida (08:00–20:00) y sin fines de
 * semana: un recordatorio que llega un domingo no lo puede atender nadie.
 *
 * SIGUE SIENDO CÓDIGO Y NO CONFIGURACIÓN, y eso está anotado en la cola
 * (punto 4e): la hora por clínica es el paso siguiente, y cuando se
 * construya **Medicavet arranca con las 10:00**. Hoy una sola hora para
 * todas es correcto porque el trabajo recorre todas en una corrida.
 *
 * ---------------------------------------------------------------------
 * NINGÚN OTRO CORTE DEL TRABAJO DEPENDE DE ESTA HORA
 * ---------------------------------------------------------------------
 *
 * Revisado al cambiarla, que es lo que Miguel pidió:
 *
 *   · LA FRANJA PERMITIDA es 08:00–20:00 por clínica
 *     (`crm_preferencias_contacto.hora_desde`/`hora_hasta`, con su valor
 *     por omisión): un rango, no una hora, y las 10:00 caen adentro igual
 *     que las 09:05;
 *   · EL TOPE DIARIO cuenta por DÍA de la clínica
 *     (`duenosPorDia`), no desde una hora;
 *   · EL ANTIRREPETIDO cuenta `now() - N días` desde el momento de la
 *     corrida, sea la que sea;
 *   · «LO QUE SE ENVIARÍA» calcula con `hoyEnLaClinica`, la fecha, no la
 *     hora. Antes y después del cambio muestra lo mismo: lo que saldría
 *     en la próxima corrida.
 *
 * O sea que mover la hora mueve UNA cosa: cuándo sale. Es lo que tiene
 * que pasar.
 */
/**
 * LA HORA Y LOS DÍAS, POR SEPARADO, Y EL CRON ARMADO CON ELLOS.
 *
 * Antes era la cadena «0 10 * * 1-5» y nada más. La pantalla «Lo que se
 * enviaría» necesita saber CUÁNDO es el próximo envío para poder
 * mostrarlo, y la única forma de averiguarlo desde una cadena de cron es
 * volver a interpretarla en otro lado: dos lugares que entienden lo
 * mismo, y el día que alguien cambie uno la pantalla va a mentir.
 */
/**
 * LA HORA DE FABRICA. Lo que cada clinica use de verdad vive en la
 * politica `recordatorios.hora_de_salida` (migracion 319).
 *
 * SIGUE EXPORTADA porque es el valor por omision que la pantalla muestra
 * cuando una clinica no cambio nada, y porque el verificador compara
 * contra ella. Lo que NO hace mas es decidir cuando sale el correo.
 */
export const HORA_DE_SALIDA_DE_FABRICA = 10;
export const POLITICA_HORA_DE_SALIDA = "recordatorios.hora_de_salida";

/** Lunes a viernes. Un recordatorio que llega un domingo no lo atiende nadie. */
export const DIAS_DE_SALIDA = [1, 2, 3, 4, 5];

/**
 * EL TRABAJO CORRE CADA HORA, Y CADA CLINICA ACTUA EN LA SUYA.
 *
 * Un solo cron no puede dispararse a horas distintas para clinicas
 * distintas, asi que la eleccion era esta o un reloj por clinica. Un
 * reloj por clinica serian N horarios que un dia no coinciden, que es
 * exactamente el error que este archivo ya documenta dos veces.
 *
 * CORRER CADA HORA NO MANDA NADA DE MAS: el antirrepetido por dueno, el
 * tope de uno cada 7 dias y el ON CONFLICT de cada disparador siguen
 * ahi. Lo que cambia es cuando se mira, no cuantas veces se escribe.
 */
export const CUANDO_SALEN_LOS_AVISOS = `0 * * * ${DIAS_DE_SALIDA[0]}-${DIAS_DE_SALIDA[DIAS_DE_SALIDA.length - 1]}`;

/**
 * A que hora manda esta clinica, con el valor de fabrica si no cambio
 * nada. Es la fuente unica: la usan el trabajo y la pantalla «Lo que se
 * enviaria».
 */
export async function horaDeSalidaDe(tenantId: string): Promise<number> {
  const r = await pool.query<{ hora: string }>(
    `SELECT COALESCE(
              -- «rol IS NULL» ES LA DE LA CLINICA. (Sin comillas invertidas:
              -- estamos dentro de una plantilla de texto.) La tabla admite
              -- valores por rol, y sin este filtro una politica puesta
              -- para un rol decidiria la hora de todos.
              (SELECT tp.valor FROM tenant_politicas tp
                WHERE tp.tenant_id = $1 AND tp.clave = $2 AND tp.rol IS NULL),
              (SELECT po.valor_por_omision FROM politicas po WHERE po.clave = $2)
            ) AS hora`,
    [tenantId, POLITICA_HORA_DE_SALIDA]
  );
  const hora = Number(r.rows[0]?.hora);
  return Number.isFinite(hora) ? hora : HORA_DE_SALIDA_DE_FABRICA;
}

/**
 * LAS CLINICAS QUE EN ESTE MOMENTO ESTAN EN SU HORA.
 *
 * SE CALCULA UNA VEZ POR CORRIDA y se pasa a los seis disparadores, en
 * vez de repetir la condicion en las seis consultas: una condicion
 * copiada seis veces son seis criterios el dia que alguien cambie uno.
 *
 * La comparacion es sobre la hora LOCAL de la clinica, no la del
 * servidor: una clinica en otra zona tiene que mandar a su hora, no a la
 * nuestra desplazada.
 */
export async function clinicasEnSuHora(): Promise<string[]> {
  const r = await pool.query<{ id: string }>(
    `SELECT t.id
       FROM tenants t
      WHERE t.estado_suscripcion = ANY($1)
        AND extract(hour FROM (now() AT TIME ZONE t.zona_horaria))::int =
            COALESCE(
              (SELECT tp.valor::int FROM tenant_politicas tp
                WHERE tp.tenant_id = t.id AND tp.clave = $2 AND tp.rol IS NULL),
              (SELECT po.valor_por_omision::int FROM politicas po WHERE po.clave = $2)
            )`,
    [TENANTS_ACTIVOS, POLITICA_HORA_DE_SALIDA]
  );
  return r.rows.map((x) => x.id);
}

// No corre al arrancar
// (a diferencia de los jobs de suscripciones.job.ts) porque estos
// disparadores son idempotentes por diseño (dedupe en base), así que no
// hay urgencia de "no esperar el primer intervalo"; correrlo manualmente
// para verificar está disponible vía ejecutarJobNotificaciones().
export function iniciarJobNotificaciones() {
  programar(CUANDO_SALEN_LOS_AVISOS, () => {
    ejecutarJobNotificaciones();
  });
}
