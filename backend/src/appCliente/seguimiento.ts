import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// EL SEGUIMIENTO DE LOS DÍAS DESPUÉS — fase 2, punto 4.
//
// «¿Cómo sigue Toby?» → Mejor / Igual / Peor.
//
// ---------------------------------------------------------------------
// «PEOR» NO ES UN DATO: ES UN AVISO
// ---------------------------------------------------------------------
//
// Lo que distingue esta pantalla de una encuesta es qué pasa con la
// respuesta mala. Un «peor» abre una **tarea de alta prioridad** en
// `crm_tareas` —la bandeja que la recepción ya mira todos los días— y
// no un registro que alguien tiene que acordarse de consultar.
//
// Y al cliente se le muestra el teléfono para llamar AHORA, con el aviso
// de que la app no atiende emergencias. Un animal que empeoró no puede
// quedar esperando a que alguien lea una bandeja.
//
// ---------------------------------------------------------------------
// LA CONFIGURACIÓN ES POR TIPO DE ATENCIÓN
// ---------------------------------------------------------------------
//
// Ya existía `configuracion_notificaciones.seguimiento_posterior_activo`
// con sus días, y es de clínica entera. Esto es lo que el prompt pide
// además: una cirugía se sigue a los 2 días y una consulta de control a
// los 7, y preguntarle lo mismo a los dos es cómo se consigue que nadie
// conteste.
//
// SIN FILA DE CONFIGURACIÓN, NO SE PIDE SEGUIMIENTO. Es lo contrario del
// default de `avisoActivo()` —que ante la falta de fila asume que sí— y
// es deliberado: un recordatorio de vacuna que se manda de más es un
// correo; una pregunta de seguimiento de más, en una clínica que no la
// configuró, es una expectativa de respuesta que nadie va a atender.
// ---------------------------------------------------------------------

export type Respuesta = "mejor" | "igual" | "peor";

export interface ConfigDeSeguimiento {
  tipoConsulta: string;
  activo: boolean;
  dias: number;
}

export async function configuracion(
  db: PoolClient,
  tenantId: string
): Promise<ConfigDeSeguimiento[]> {
  const r = await db.query<{ tipo_consulta: string; activo: boolean; dias: number }>(
    `SELECT tipo_consulta, activo, dias FROM app_cli_seguimiento_config
      WHERE tenant_id = $1 ORDER BY tipo_consulta`,
    [tenantId]
  );
  return r.rows.map((f) => ({ tipoConsulta: f.tipo_consulta, activo: f.activo, dias: f.dias }));
}

export async function guardarConfiguracion(
  db: PoolClient,
  tenantId: string,
  tipoConsulta: string,
  activo: boolean,
  dias: number
): Promise<void> {
  const d = Math.max(1, Math.min(60, Math.round(dias)));
  await db.query(
    `INSERT INTO app_cli_seguimiento_config (tenant_id, tipo_consulta, activo, dias)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (tenant_id, tipo_consulta) DO UPDATE SET activo = $3, dias = $4`,
    [tenantId, tipoConsulta, activo, d]
  );
}

/**
 * Programa el seguimiento de una atención que se acaba de cerrar.
 *
 * La llama `cerrarAtencion`, en su misma transacción. No manda nada: el
 * aviso lo despacha el job el día que toca.
 */
export async function programarSeguimiento(
  db: PoolClient,
  tenantId: string,
  atencionId: string
): Promise<string | null> {
  const a = await db.query<{
    paciente_id: string;
    propietario_id: string | null;
    tipo_consulta: string | null;
    dias: number | null;
    activo: boolean | null;
  }>(
    `SELECT a.paciente_id, pa.propietario_id, a.tipo_consulta, c.dias, c.activo
       FROM atenciones a
       JOIN pacientes pa ON pa.id = a.paciente_id
       LEFT JOIN app_cli_seguimiento_config c
              ON c.tenant_id = a.tenant_id AND c.tipo_consulta = a.tipo_consulta
      WHERE a.id = $1 AND a.tenant_id = $2`,
    [atencionId, tenantId]
  );
  const f = a.rows[0];
  if (!f) return null;
  // Sin configuración o apagada, no se pide. Ver el encabezado.
  if (f.activo !== true) return null;
  if (!f.propietario_id) return null;

  const r = await db.query<{ id: string }>(
    `INSERT INTO app_cli_seguimientos
       (tenant_id, atencion_id, paciente_id, propietario_id, pedir_en)
     VALUES ($1, $2, $3, $4, current_date + ($5 || ' days')::interval)
     ON CONFLICT (atencion_id) DO NOTHING
     RETURNING id`,
    [tenantId, atencionId, f.paciente_id, f.propietario_id, String(f.dias ?? 3)]
  );
  return r.rows[0]?.id ?? null;
}

export interface SeguimientoPendiente {
  id: string;
  pacienteId: string;
  pacienteNombre: string;
  atencionId: string;
  pedirEn: string;
}

/**
 * Lo que el cliente tiene que contestar.
 *
 * Solo lo YA AVISADO: un seguimiento programado para dentro de tres días
 * no se le muestra todavía. Si apareciera antes, el cliente contestaría
 * el mismo día de la visita y la respuesta no diría nada.
 */
export async function pendientesDelCliente(
  db: PoolClient,
  propietarioId: string
): Promise<SeguimientoPendiente[]> {
  const r = await db.query<{
    id: string;
    paciente_id: string;
    paciente: string;
    atencion_id: string;
    pedir_en: string;
  }>(
    `SELECT s.id, s.paciente_id, pa.nombre AS paciente, s.atencion_id, s.pedir_en::text
       FROM app_cli_seguimientos s
       JOIN pacientes pa ON pa.id = s.paciente_id
      WHERE s.propietario_id = $1
        AND s.respondido_en IS NULL
        AND s.pedir_en <= current_date
      ORDER BY s.pedir_en`,
    [propietarioId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    pacienteId: f.paciente_id,
    pacienteNombre: f.paciente,
    atencionId: f.atencion_id,
    pedirEn: f.pedir_en,
  }));
}

export type ResultadoRespuesta =
  | { ok: true; esUrgente: boolean; telefonoClinica: string | null }
  | { ok: false; error: string };

/**
 * Guarda la respuesta del cliente.
 *
 * Con «peor», además:
 *
 *   · abre una **tarea de alta prioridad** en la bandeja de la clínica,
 *     con el nombre de la mascota y lo que el cliente escribió;
 *   · deja el hecho en la línea de tiempo del paciente;
 *   · devuelve el teléfono de la clínica para que la app lo muestre.
 *
 * Las tres cosas en la MISMA transacción que la respuesta: un «peor»
 * registrado sin su tarea es el peor resultado posible de esta pantalla.
 */
export async function responder(
  db: PoolClient,
  tenantId: string,
  propietarioId: string,
  seguimientoId: string,
  respuesta: Respuesta,
  nota: string | null
): Promise<ResultadoRespuesta> {
  const s = await db.query<{
    id: string;
    paciente_id: string;
    paciente: string;
    atencion_id: string;
    medico_id: string | null;
    respondido_en: string | null;
  }>(
    `SELECT s.id, s.paciente_id, pa.nombre AS paciente, s.atencion_id,
            a.medico_id, s.respondido_en::text
       FROM app_cli_seguimientos s
       JOIN pacientes pa ON pa.id = s.paciente_id
       LEFT JOIN atenciones a ON a.id = s.atencion_id
      WHERE s.id = $1 AND s.propietario_id = $2`,
    [seguimientoId, propietarioId]
  );
  const f = s.rows[0];
  if (!f) return { ok: false, error: "No encontramos esa pregunta." };
  if (f.respondido_en) return { ok: false, error: "Ya nos contestó esta pregunta." };

  const limpia = (nota ?? "").trim().slice(0, 2000) || null;
  let tareaId: string | null = null;

  if (respuesta === "peor") {
    const t = await db.query<{ id: string }>(
      `INSERT INTO crm_tareas
         (tenant_id, propietario_id, paciente_id, titulo, detalle, responsable_id,
          vence, estado, origen, creado_por)
       VALUES ($1, $2, $3, $4, $5, $6, current_date, 'abierta', 'seguimiento_app', NULL)
       RETURNING id`,
      [
        tenantId,
        propietarioId,
        f.paciente_id,
        // EL TÍTULO DICE QUÉ PASA Y DE QUIÉN, porque es lo único que se
        // ve en una bandeja con treinta tareas.
        `URGENTE: ${f.paciente} está peor`,
        [
          `El cliente respondió «peor» en el seguimiento de la visita.`,
          limpia ? `Lo que escribió: ${limpia}` : `No escribió ninguna nota.`,
          `Llámelo hoy.`,
        ].join("\n"),
        // AL MÉDICO QUE ATENDIÓ, si se sabe. Si no, queda sin
        // responsable y la ve toda la recepción, que es mejor que
        // asignársela a alguien al azar.
        f.medico_id,
      ]
    );
    tareaId = t.rows[0].id;
  }

  await db.query(
    `UPDATE app_cli_seguimientos
        SET respondido_en = now(), respuesta = $2, nota = $3, tarea_id = $4
      WHERE id = $1`,
    [seguimientoId, respuesta, limpia, tareaId]
  );

  // LA LÍNEA DE TIEMPO DEL PACIENTE. El punto 4 lo pide, y es donde el
  // médico lo va a ver en la próxima visita sin tener que buscarlo.
  const { registrarInteraccion } = await import("../crm/interacciones");
  await registrarInteraccion(db, {
    tenantId,
    tipo: "seguimiento_respondido",
    propietarioId,
    pacienteId: f.paciente_id,
    origenTabla: "app_cli_seguimientos",
    origenId: seguimientoId,
    resumen:
      `Respondió «${respuesta}»` + (limpia ? `: ${limpia.slice(0, 100)}` : "") ,
  });

  const t = await db.query<{ telefono: string | null }>(
    `SELECT telefono FROM tenants WHERE id = $1`,
    [tenantId]
  );
  return {
    ok: true,
    esUrgente: respuesta === "peor",
    telefonoClinica: t.rows[0]?.telefono ?? null,
  };
}

/**
 * Los seguimientos que hay que avisar hoy. Para el job diario.
 *
 * Devuelve los que llegaron a su día y a los que todavía no se les
 * escribió. `avisado_en` evita que el job de mañana vuelva a escribir
 * por el mismo.
 */
export async function porAvisar(
  db: PoolClient,
  tenantId: string
): Promise<Array<{ id: string; propietarioId: string; pacienteId: string; paciente: string }>> {
  const r = await db.query<{
    id: string;
    propietario_id: string;
    paciente_id: string;
    paciente: string;
  }>(
    `SELECT s.id, s.propietario_id, s.paciente_id, pa.nombre AS paciente
       FROM app_cli_seguimientos s
       JOIN pacientes pa ON pa.id = s.paciente_id
      WHERE s.tenant_id = $1
        AND s.respondido_en IS NULL
        AND s.avisado_en IS NULL
        AND s.pedir_en <= current_date
        AND pa.estado = 'activo'
        AND s.propietario_id IS NOT NULL
      ORDER BY s.pedir_en`,
    [tenantId]
  );
  return r.rows.map((f) => ({
    id: f.id,
    propietarioId: f.propietario_id,
    pacienteId: f.paciente_id,
    paciente: f.paciente,
  }));
}

export async function marcarAvisado(db: PoolClient, seguimientoId: string): Promise<void> {
  await db.query(`UPDATE app_cli_seguimientos SET avisado_en = now() WHERE id = $1`, [
    seguimientoId,
  ]);
}
