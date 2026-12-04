import cron from "node-cron";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { clinicasConModulo } from "../tenantModulos";
import { emitirNotificacion } from "../notificaciones";
import { config } from "../config";
import { fechaHoyEnZona, zonaDeLaClinica } from "../fecha";
import { dosisDeHoy } from "../appCliente/dosis";
import { marcarAvisado, porAvisar } from "../appCliente/seguimiento";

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
            tenantId: clinica.id,
            tipo: "recordatorio_dosis",
            destinatarioTipo: "propietario",
            destinatarioId: cliente.propietario_id,
            asunto: pendientes.length === 1 ? "Una dosis para hoy" : "Las dosis de hoy",
            contenido: frases.join("; "),
            datosCorreo: {
              nombreCliente: cliente.nombre.trim().split(/\s+/)[0] || cliente.nombre,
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

export function iniciarJobAppCliente(): void {
  cron.schedule("0 7 * * *", () => {
    void recordarDosisDeHoy()
      .then((n) => {
        if (n > 0) console.log(`[app-cliente] ${n} recordatorio(s) de dosis.`);
      })
      .catch((err) => console.error("[app-cliente] el recordatorio de dosis falló", err));
  });
  cron.schedule("0 10 * * *", () => {
    void preguntarSeguimientos()
      .then((n) => {
        if (n > 0) console.log(`[app-cliente] ${n} pregunta(s) de seguimiento.`);
      })
      .catch((err) => console.error("[app-cliente] el seguimiento falló", err));
  });
  console.log(
    "[app-cliente] job iniciado: recordatorios de dosis a las 7:00, seguimiento a las 10:00."
  );
}
