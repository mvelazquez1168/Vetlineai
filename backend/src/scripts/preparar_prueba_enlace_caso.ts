// Prepara la prueba en navegador del enlace a un caso (fix 2026-12-02).
//
//   docker compose exec backend npx ts-node --transpile-only \
//     src/scripts/preparar_prueba_enlace_caso.ts
//   ... --borrar
//
// Crea DOS usuarios desechables en la clínica de demostración —uno con
// doble rol que es el médico tratante, y uno que solo administra— y un
// caso de prueba a nombre del primero.
//
// POR QUÉ NO SE USA UN USUARIO QUE YA EXISTE: la regla de la casa es no
// tocar las credenciales de nadie. El caso real de Toby es de
// `demo.medico`, que tiene el doble rol exacto del defecto, pero no se
// le cambia la contraseña para probar: se arma uno igual.
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } from "../keycloakAdmin";

const API = "http://localhost:4000/api";
const PREFIJO = "probe-enlace-caso";
const CLAVE = "EnlaceCaso2026!";
const MOTIVO = "PRUEBA del enlace al caso (fix 2026-12-02)";

const QUIENES = [
  { sufijo: "medico", nombre: "QA Médica Tratante", roles: ["medico", "admin_clinica"] },
  { sufijo: "admin", nombre: "QA Solo Administra", roles: ["admin_clinica"] },
];

const correoDe = (sufijo: string) => `${PREFIJO}-${sufijo}@probe.test`;

async function limpiar() {
  // EL CASO DE PRUEBA Y SU EVENTO NO SE BORRAN, y no es un olvido: la
  // linea de tiempo tiene un trigger que prohibe DELETE —«una
  // interaccion es un hecho que paso»— y es una decision del CRM que
  // esta bien. Borrar el caso dejaria el evento huerfano, que se ve
  // peor: un renglon sin caso detras.
  //
  // El caso queda en la clinica de DEMOSTRACION con el motivo «PRUEBA
  // del enlace al caso», que no se confunde con uno real. Lo que si se
  // borra son los dos usuarios desechables.
  // Y COMO EL CASO SE QUEDA, SU MEDICO NO PUEDE SER EL USUARIO QUE SE
  // BORRA: se reasigna al medico del caso del que se copio, que es un
  // medico real de la demostracion. Sin esto, la clave foranea impide
  // borrar la persona y quedan dos usuarios de prueba en el equipo.
  await pool.query(
    `UPDATE casos c
        SET medico_id = (
              SELECT c2.medico_id FROM casos c2
               WHERE c2.tenant_id = c.tenant_id AND c2.motivo <> $1
               ORDER BY c2.creado_en DESC LIMIT 1
            )
      WHERE c.motivo = $1`,
    [MOTIVO]
  );
  const quedan = await pool.query(`SELECT count(*)::int AS n FROM casos WHERE motivo = $1`, [MOTIVO]);
  if (quedan.rows[0].n > 0) {
    console.log(
      `OJO: quedan ${quedan.rows[0].n} caso(s) de prueba en la clinica de demostracion. ` +
        "No se borran: la linea de tiempo no admite borrado."
    );
  }
  for (const q of QUIENES) {
    const correo = correoDe(q.sufijo);
    await pool.query(
      `UPDATE uso_api SET persona_id = NULL
        WHERE persona_id IN (SELECT id FROM personas WHERE email = $1)`,
      [correo]
    );
    await pool.query(
      `UPDATE bitacora_auditoria SET persona_id = NULL
        WHERE persona_id IN (SELECT id FROM personas WHERE email = $1)`,
      [correo]
    );
    await pool.query(
      `DELETE FROM invitaciones_medico
        WHERE email = $1 OR persona_id IN (SELECT id FROM personas WHERE email = $1)`,
      [correo]
    );
    await pool.query(`DELETE FROM personas WHERE email = $1`, [correo]);
    const kc = await buscarUsuarioKeycloakPorEmail(correo);
    if (kc) await eliminarUsuarioKeycloak(kc);
  }
}

async function main() {
  exigirEntornoDeDesarrollo("preparar_prueba_enlace_caso");
  await limpiar();
  if (process.argv.includes("--borrar")) {
    console.log("Borrado.");
    await pool.end();
    return;
  }

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE nombre ILIKE '%all pets%' LIMIT 1`
  );
  if (t.rowCount === 0) throw new Error("No está la clínica de demostración.");
  const tenantId = t.rows[0].id;

  const invitadoPor =
    (
      await pool.query<{ id: string }>(
        `SELECT id FROM personas WHERE tenant_id = $1 AND es_admin_clinica LIMIT 1`,
        [tenantId]
      )
    ).rows[0]?.id ?? null;

  const ids: Record<string, string> = {};
  for (const q of QUIENES) {
    const inv = await crearInvitacion(
      pool,
      tenantId,
      t.rows[0].nombre,
      invitadoPor,
      correoDe(q.sufijo),
      q.nombre,
      q.roles
    );
    if (!inv.ok) throw new Error(`no se pudo invitar a ${q.sufijo}: ${inv.motivo}`);
    const alta = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: q.nombre,
        colegiatura: q.roles.includes("medico") ? `VET-QA-${q.sufijo.toUpperCase()}` : undefined,
        password: CLAVE,
      }),
    });
    const cuerpo = (await alta.json()) as { access_token?: string; error?: string };
    if (!cuerpo.access_token) throw new Error(`sin token para ${q.sufijo}: ${JSON.stringify(cuerpo)}`);
    ids[q.sufijo] = (
      await pool.query<{ id: string }>(`SELECT id FROM personas WHERE email = $1`, [
        correoDe(q.sufijo),
      ])
    ).rows[0].id;
  }

  // EL CASO DE PRUEBA, copiando el agente y el paciente de uno real: lo
  // que cambia es el médico tratante, que es el usuario desechable.
  const modelo = await pool.query<{ paciente_id: string; agente_id: string }>(
    `SELECT paciente_id, agente_id FROM casos
      WHERE tenant_id = $1 ORDER BY creado_en DESC LIMIT 1`,
    [tenantId]
  );
  if (modelo.rowCount === 0) throw new Error("No hay ningún caso del que copiar paciente y agente.");
  const { paciente_id, agente_id } = modelo.rows[0];

  // El número de expediente es obligatorio y lo asigna la clínica: acá
  // se toma el siguiente libre, igual que al abrir un caso de verdad.
  const caso = await pool.query<{ id: string }>(
    `INSERT INTO casos (tenant_id, paciente_id, agente_id, medico_id, motivo, estado, numero_expediente)
     VALUES ($1,$2,$3,$4,$5,'en_curso',
             (SELECT COALESCE(max(numero_expediente), 0) + 1 FROM casos WHERE tenant_id = $1))
     RETURNING id`,
    [tenantId, paciente_id, agente_id, ids.medico, MOTIVO]
  );

  // Y SU EVENTO EN LA LINEA DE TIEMPO, que es de donde sale la pestaña
  // «Casos de Vetline Ai». Sin esto el caso existe y no se ve: la
  // pestaña no lee `casos`, lee `crm_interacciones`. Es el mismo INSERT
  // que usa la reconstruccion del CRM.
  await pool.query(
    `INSERT INTO crm_interacciones
       (tenant_id, propietario_id, paciente_id, tipo, ocurrido_en, origen_tabla, origen_id,
        persona_id, resumen)
     SELECT c.tenant_id, pa.propietario_id, c.paciente_id, 'caso_abierto', c.creado_en,
            'casos', c.id, c.medico_id, left(c.motivo, 120)
       FROM casos c JOIN pacientes pa ON pa.id = c.paciente_id
      WHERE c.id = $1
     ON CONFLICT DO NOTHING`,
    [caso.rows[0].id]
  );

  console.log(
    JSON.stringify(
      {
        pacienteId: paciente_id,
        casoId: caso.rows[0].id,
        agenteId: agente_id,
        clave: CLAVE,
        medicoTratante: correoDe("medico"),
        soloAdministra: correoDe("admin"),
      },
      null,
      2
    )
  );
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
