import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { clinicasConModulo } from "../tenantModulos";
import { emitirNotificacion } from "../notificaciones";
import { config } from "../config";
import { fechaHoyEnZona, zonaDeLaClinica } from "../fecha";
import { dosisDeHoy } from "../appCliente/dosis";
import { marcarAvisado, porAvisar } from "../appCliente/seguimiento";
import { marcarVencida, vencidas } from "../appCliente/solicitudes";
import { programar } from "./reloj";
import { nombreDePila } from "../nombreDePila";

// ---------------------------------------------------------------------
// EL TRABAJO DIARIO DE LA APP DEL CLIENTE — fase 2.
//
// Dos cosas, y ninguna manda nada por su cuenta: las dos pasan por
// `emitirNotificacion`, que es el punto único donde se consulta el
// consentimiento del cliente, la franja horaria, el modo de arranque de
// la clínica y —desde la fase 1— el bloqueo de las clínicas de
// demostración.
//
//   1. LOS RECORDATORIOS DE DOSIS, a las 7:00. Un correo por cliente con
//      todas las dosis del día, no uno por dosis: el resumen de
//      preventivos ya enseñó lo que pasa al revés (1 571 correos el
//      primer día, 3,7 por persona).
//   2. LA PREGUNTA DE SEGUIMIENTO, a las 10:00. Más tarde a propósito:
//      «¿cómo sigue?» a las siete de la mañana es una pregunta que nadie
//      contesta.
//
// SOLO PARA LAS CLÍNICAS CON EL MÓDULO ENCENDIDO. `clinicasConModulo`
// además excluye las suscripciones finalizadas o en ventana de purga,
// que es el mismo filtro que usan los otros trabajos nocturnos.
//
// ---------------------------------------------------------------------
// EL RECORDATORIO DE DOSIS SE MANDA UNA VEZ POR DÍA, Y ANTES
// ---------------------------------------------------------------------
//
// A las 7:00 está pendiente el día entero. Mandarlo al mediodía dejaría
// afuera la dosis de la mañana, que es la que más se olvida.
//
// NO se manda si no queda ninguna dosis pendiente: un correo que dice
// «no tiene nada que dar hoy» es un correo de más.
// ---------------------------------------------------------------------

/** El día de hoy en el reloj de cada clínica, no en el del servidor. */
async function hoyDe(tenantId: string): Promise<string> {
  return conAlcanceTenant(tenantId, async (db) =>
    fechaHoyEnZona(await zonaDeLaClinica(db, tenantId))
  );
}

/**
 * Solo estas clinicas, o todas.
 *
 * EXISTE PARA EL VERIFICADOR, y la razon merece quedar escrita: estos
 * dos trabajos recorren TODAS las clinicas con el modulo encendido, y
 * el verificador de la fase 2 los llama de verdad para comprobar que el
 * consentimiento y el bloqueo de demostracion se respetan. Sin este
 * filtro, cada corrida escribiria avisos en el registro de
 * notificaciones de clinicas reales que no tienen nada que ver con la
 * prueba. Nadie lo pasa en produccion: el cron llama sin argumento.
 */
function soloEstas<T extends { id: string }>(clinicas: T[], soloTenantId?: string | null): T[] {
  return soloTenantId ? clinicas.filter((c) => c.id === soloTenantId) : clinicas;
}

export async function recordarDosisDeHoy(soloTenantId?: string | null): Promise<number> {
  const clinicas = soloEstas(await clinicasConModulo(pool, "app_cliente"), soloTenantId);
  let mandados = 0;

  for (const clinica of clinicas) {
    try {
      const hoy = await hoyDe(clinica.id);
      const slug = await slugDe(clinica.id);
      // LOS CLIENTES CON RECETA Y RECORDATORIO ENCENDIDO. El interruptor
      // es por receta (`recetas.recordar_dosis`) y nace apagado: un
      // tratamiento no empieza a escribirle a nadie sin que alguien lo
      // pida.
      const clientes = await conAlcanceTenant(clinica.id, async (db) => {
        const r = await db.query<{ propietario_id: string; nombre: string }>(
          `SELECT DISTINCT pa.propietario_id, pr.nombre
             FROM recetas r
             JOIN pacientes pa ON pa.id = r.paciente_id
             JOIN propietarios pr ON pr.id = pa.propietario_id
            WHERE r.tenant_id = $1 AND r.estado = 'emitida' AND r.recordar_dosis
              AND pa.estado = 'activo'`,
          [clinica.id]
        );
        return r.rows;
      });

      for (const cliente of clientes) {
        const dosis = await conAlcanceTenant(clinica.id, (db) =>
          dosisDeHoy(db, cliente.propietario_id, hoy)
        );
        const pendientes = dosis.filter((d) => !d.dada);
        if (pendientes.length === 0) continue;

        // LAS FRASES SE ARMAN ACÁ, no en la plantilla. Quién sabe cómo
        // se dice una pauta es el módulo que conoce la receta; una
        // plantilla que lo reconstruya sería el segundo lugar donde
        // vive esa regla.
        const frases = pendientes.map((d) =>
          [
            d.medicamento,
            d.dosis ? `(${d.dosis})` : null,
            `a las ${d.hora}`,
            `— ${d.pacienteNombre}`,
          ]
            .filter(Boolean)
            .join(" ")
        );

        await conAlcanceTenant(clinica.id, (db) =>
          emitirNotificacion(db, {
            automatico: true,
            tenantId: clinica.id,
            tipo: "recordatorio_dosis",
            destinatarioTipo: "propietario",
            destinatarioId: cliente.propietario_id,
            asunto: pendientes.length === 1 ? "Una dosis para hoy" : "Las dosis de hoy",
            contenido: frases.join("; "),
            datosCorreo: {
              nombreCliente: nombreDePila(cliente.nombre) || cliente.nombre,
              dosis: frases,
              enlace: `${config.frontendUrl}/c/${slug}/inicio`,
            },
          })
        );
        mandados += 1;
      }
    } catch (err) {
      // UNA CLÍNICA QUE FALLA NO DETIENE A LAS DEMÁS. Es el mismo
      // criterio de los otros trabajos nocturnos: el error se registra
      // y el recorrido sigue.
      console.error(`[app-cliente] recordatorio de dosis falló en ${clinica.nombre}`, err);
    }
  }
  return mandados;
}

export async function preguntarSeguimientos(soloTenantId?: string | null): Promise<number> {
  const clinicas = soloEstas(await clinicasConModulo(pool, "app_cliente"), soloTenantId);
  let mandados = 0;

  for (const clinica of clinicas) {
    try {
      const slug = await slugDe(clinica.id);
      const pendientes = await conAlcanceTenant(clinica.id, (db) => porAvisar(db, clinica.id));
      for (const s of pendientes) {
        await conAlcanceTenant(clinica.id, async (db) => {
          const dias = await db.query<{ d: number }>(
            `SELECT (current_date - pedir_en)::int + COALESCE(
                      (SELECT c.dias FROM app_cli_seguimiento_config c
                         JOIN atenciones a ON a.tipo_consulta = c.tipo_consulta
                        WHERE a.id = s.atencion_id AND c.tenant_id = s.tenant_id), 3) AS d
               FROM app_cli_seguimientos s WHERE s.id = $1`,
            [s.id]
          );
          await emitirNotificacion(db, {
            automatico: true,
            tenantId: clinica.id,
            tipo: "seguimiento_app",
            destinatarioTipo: "propietario",
            destinatarioId: s.propietarioId,
            pacienteId: s.pacienteId,
            asunto: `¿Cómo sigue ${s.paciente}?`,
            contenido: `Le preguntamos cómo sigue ${s.paciente} después de la visita.`,
            datosCorreo: {
              nombrePaciente: s.paciente,
              diasDesdeLaVisita: Math.max(1, dias.rows[0]?.d ?? 3),
              enlace: `${config.frontendUrl}/c/${slug}/seguimiento`,
            },
          });
          // SE MARCA AVISADO AUNQUE EL ENVÍO QUEDE BLOQUEADO por
          // consentimiento o por la franja horaria. `emitirNotificacion`
          // ya dejó el registro interno con su motivo, y volver a
          // intentarlo mañana escribiría dos veces por la misma visita.
          await marcarAvisado(db, s.id);
        });
        mandados += 1;
      }
    } catch (err) {
      console.error(`[app-cliente] seguimiento falló en ${clinica.nombre}`, err);
    }
  }
  return mandados;
}

const slugs = new Map<string, string>();
async function slugDe(tenantId: string): Promise<string> {
  const guardado = slugs.get(tenantId);
  if (guardado) return guardado;
  const r = await pool.query<{ slug: string | null }>(`SELECT slug FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  const slug = r.rows[0]?.slug ?? "";
  slugs.set(tenantId, slug);
  return slug;
}

// ---------------------------------------------------------------------
// FASE 3 · LAS SOLICITUDES QUE SE PASARON, Y LAS CITAS QUE SUGERIR
// ---------------------------------------------------------------------

/**
 * Suelta las horas retenidas que nadie contestó a tiempo.
 *
 * CADA QUINCE MINUTOS, no una vez al día: la retención por omisión son
 * cuatro horas, y una que vence a las 9:05 tiene que soltarse a las
 * 9:15, no a las 7:00 de mañana. Mientras tanto esa hora figura
 * ocupada para todo el mundo.
 *
 * Nota de implementación: `ocupacionDelDia` ya ignora las vencidas
 * —filtra por `retener_hasta > now()`— así que la hora vuelve a estar
 * libre en el acto aunque este trabajo todavía no haya corrido. Lo que
 * el trabajo agrega es cerrar la solicitud y avisarle al cliente, que
 * es lo que el cliente está esperando.
 */
export async function soltarRetencionesVencidas(soloTenantId?: string | null): Promise<number> {
  const clinicas = soloEstas(await clinicasConModulo(pool, "app_cliente"), soloTenantId);
  let sueltas = 0;
  for (const clinica of clinicas) {
    try {
      const ids = await conAlcanceTenant(clinica.id, (db) => vencidas(db, clinica.id));
      for (const { id } of ids) {
        await conAlcanceTenant(clinica.id, (db) => marcarVencida(db, clinica.id, id));
        sueltas += 1;
      }
    } catch (err) {
      console.error(`[app-cliente] no se pudieron soltar las retenciones de ${clinica.nombre}`, err);
    }
  }
  return sueltas;
}

/**
 * Las citas que la clínica sugiere sin hora.
 *
 * DE DÓNDE SALEN, y por qué de ahí y no de otro lado:
 *
 *   · de `preventivos_vigentes` — la vista que ya define cuál es el
 *     preventivo que cuenta (migración 234). Recalcularlo acá sería la
 *     segunda definición de «vencido», y la primera que se olvidaría
 *     de actualizar;
 *   · del `control_fecha` de una atención cerrada — el control que el
 *     médico indicó y que todavía no tiene cita.
 *
 * UNA SUGERENCIA POR MOTIVO, nunca dos: el `UNIQUE (tenant, paciente,
 * origen, origen_id)` lo impone en la base, así que correr esto todos
 * los días no llena la pantalla del cliente.
 *
 * Y NO MANDA NINGÚN CORREO. Las sugerencias aparecen en la app cuando
 * el cliente entra; avisarle por correo de cada una sería el correo de
 * preventivos que ya existe, otra vez.
 */
export async function sugerirCitas(soloTenantId?: string | null): Promise<number> {
  const clinicas = soloEstas(await clinicasConModulo(pool, "app_cliente"), soloTenantId);
  let nuevas = 0;
  for (const clinica of clinicas) {
    try {
      nuevas += await conAlcanceTenant(clinica.id, async (db) => {
        // 1. Los preventivos vencidos o por vencer en 30 días.
        const prev = await db.query(
          `INSERT INTO app_cli_citas_sugeridas
             (tenant_id, propietario_id, paciente_id, titulo, motivo, sugerida_para,
              origen, origen_id)
           SELECT $1, pa.propietario_id, pa.id,
                  CASE WHEN v.tipo = 'vacunacion'
                       THEN 'Vacuna ' || COALESCE(v.vacuna, '')
                       ELSE 'Desparasitación' END,
                  CASE WHEN v.fecha_proxima_recomendada < current_date
                       THEN 'Está vencida desde el ' || v.fecha_proxima_recomendada::text
                       ELSE 'Toca el ' || v.fecha_proxima_recomendada::text END,
                  v.fecha_proxima_recomendada,
                  'preventivo', v.id
             FROM preventivos_vigentes v
             JOIN pacientes pa ON pa.id = v.paciente_id
            WHERE v.tenant_id = $1
              AND pa.estado = 'activo'
              AND pa.propietario_id IS NOT NULL
              AND v.fecha_proxima_recomendada IS NOT NULL
              AND v.fecha_proxima_recomendada <= current_date + 30
              -- Si ya tiene una cita futura, no hay nada que sugerir.
              AND NOT EXISTS (
                SELECT 1 FROM citas c
                 WHERE c.paciente_id = pa.id AND c.fecha >= current_date
                   AND c.estado IN ('programada', 'confirmada'))
           ON CONFLICT (tenant_id, paciente_id, origen, origen_id) DO NOTHING`,
          [clinica.id]
        );

        // 2. Los controles indicados que no se agendaron.
        const ctrl = await db.query(
          `INSERT INTO app_cli_citas_sugeridas
             (tenant_id, propietario_id, paciente_id, titulo, motivo, sugerida_para,
              origen, origen_id)
           SELECT $1, pa.propietario_id, pa.id,
                  COALESCE(NULLIF(btrim(a.control_motivo), ''), 'Control'),
                  'Su veterinaria indicó un control para el ' || a.control_fecha::text,
                  a.control_fecha, 'control', a.id
             FROM atenciones a
             JOIN pacientes pa ON pa.id = a.paciente_id
            WHERE a.tenant_id = $1 AND a.estado = 'cerrada'
              AND pa.estado = 'activo' AND pa.propietario_id IS NOT NULL
              AND a.control_fecha IS NOT NULL
              AND a.control_fecha BETWEEN current_date - 30 AND current_date + 30
              AND NOT EXISTS (
                SELECT 1 FROM citas c
                 WHERE c.paciente_id = pa.id AND c.fecha >= current_date
                   AND c.estado IN ('programada', 'confirmada'))
           ON CONFLICT (tenant_id, paciente_id, origen, origen_id) DO NOTHING`,
          [clinica.id]
        );
        return (prev.rowCount ?? 0) + (ctrl.rowCount ?? 0);
      });
    } catch (err) {
      console.error(`[app-cliente] no se pudieron sugerir citas en ${clinica.nombre}`, err);
    }
  }
  return nuevas;
}

export function iniciarJobAppCliente(): void {
  programar("0 7 * * *", () => {
    void recordarDosisDeHoy()
      .then((n) => {
        if (n > 0) console.log(`[app-cliente] ${n} recordatorio(s) de dosis.`);
      })
      .catch((err) => console.error("[app-cliente] el recordatorio de dosis falló", err));
  });
  programar("0 10 * * *", () => {
    void preguntarSeguimientos()
      .then((n) => {
        if (n > 0) console.log(`[app-cliente] ${n} pregunta(s) de seguimiento.`);
      })
      .catch((err) => console.error("[app-cliente] el seguimiento falló", err));
  });
  // CADA QUINCE MINUTOS, no una vez al día: ver el comentario de
  // `soltarRetencionesVencidas`.
  programar("*/15 * * * *", () => {
    void soltarRetencionesVencidas()
      .then((n) => {
        if (n > 0) console.log(`[app-cliente] ${n} solicitud(es) vencida(s).`);
      })
      .catch((err) => console.error("[app-cliente] soltar retenciones falló", err));
  });
  // Las sugerencias, con el resto del trabajo de la mañana.
  programar("30 6 * * *", () => {
    void sugerirCitas()
      .then((n) => {
        if (n > 0) console.log(`[app-cliente] ${n} cita(s) sugerida(s).`);
      })
      .catch((err) => console.error("[app-cliente] sugerir citas falló", err));
  });
  console.log(
    "[app-cliente] job iniciado: sugerencias a las 6:30, recordatorios de dosis a las 7:00, " +
      "seguimiento a las 10:00, retenciones vencidas cada 15 minutos."
  );
}
