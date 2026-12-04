// Un usuario desechable para probar en el NAVEGADOR.
//
//   docker compose exec backend npx ts-node --transpile-only \
//     src/scripts/usuario_para_navegador.ts
//
// Imprime el correo y la clave de un admin de la clínica de
// demostración, creado por el camino real de la invitación.
//
// POR QUÉ EXISTE: la regla de la casa es NO TOCAR las credenciales de
// los usuarios que ya están —pasó una vez y costó caro—. Cada prueba de
// navegador crea el suyo y lo borra al final con
// `--borrar`.
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } from "../keycloakAdmin";

const API = "http://localhost:4000/api";
const PREFIJO = "probe-navegador";
// CON `--medico` SE CREA UN MÉDICO Y NO UN ADMIN, con su propio correo
// para que los dos puedan convivir. Hizo falta al mirar el panel de la
// app del cliente: publicar un informe pide `expediente.escribir`, que un
// admin de clínica no tiene —y está bien que no lo tenga: quien decide
// qué ve el dueño sobre la salud de su mascota es quien la atendió—.
const ES_MEDICO = process.argv.includes("--medico");
const CORREO = `${PREFIJO}${ES_MEDICO ? "-medico" : ""}@probe.test`;
const CLAVE = "Navegador2026!";

async function limpiar() {
  await pool.query(
    `UPDATE uso_api SET persona_id = NULL
      WHERE persona_id IN (SELECT id FROM personas WHERE email = $1)`,
    [CORREO]
  );
  await pool.query(
    `UPDATE bitacora_auditoria SET persona_id = NULL
      WHERE persona_id IN (SELECT id FROM personas WHERE email = $1)`,
    [CORREO]
  );
  await pool.query(
    `DELETE FROM invitaciones_medico
      WHERE email = $1 OR persona_id IN (SELECT id FROM personas WHERE email = $1)`,
    [CORREO]
  );
  await pool.query(`DELETE FROM personas WHERE email = $1`, [CORREO]);
  const kc = await buscarUsuarioKeycloakPorEmail(CORREO);
  if (kc) await eliminarUsuarioKeycloak(kc);
}

async function main() {
  exigirEntornoDeDesarrollo("usuario_para_navegador");
  await limpiar();
  if (process.argv.includes("--borrar")) {
    console.log("Borrado.");
    await pool.end();
    return;
  }

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT t.id, t.nombre FROM tenants t
      JOIN tenant_modulos m ON m.tenant_id = t.id AND m.modulo = 'finanzas' AND m.estado = 'habilitado'
     WHERE t.estado_suscripcion = 'activa'
     ORDER BY (t.nombre ILIKE '%all pets%') DESC, t.creado_en
     LIMIT 1`
  );
  if (t.rowCount === 0) throw new Error("Ninguna clínica activa con el módulo finanzas.");
  const invitadoPor =
    (
      await pool.query<{ id: string }>(
        `SELECT id FROM personas WHERE tenant_id = $1 AND es_admin_clinica LIMIT 1`,
        [t.rows[0].id]
      )
    ).rows[0]?.id ?? null;

  const inv = await crearInvitacion(
    pool,
    t.rows[0].id,
    t.rows[0].nombre,
    invitadoPor,
    CORREO,
    ES_MEDICO ? "QA médica del navegador" : "QA del navegador",
    [ES_MEDICO ? "medico" : "admin_clinica"]
  );
  if (!inv.ok) throw new Error(`no se pudo invitar: ${inv.motivo}`);
  const alta = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      nombre: ES_MEDICO ? "QA médica del navegador" : "QA del navegador",
      // La colegiatura es obligatoria para un médico desde el prompt de
      // la invitación: sin ella el alta se rechaza.
      colegiatura: ES_MEDICO ? "MV-PROBE-NAV" : undefined,
      password: CLAVE,
    }),
  });
  const cuerpo = (await alta.json()) as { access_token?: string; error?: string };
  if (!cuerpo.access_token) throw new Error(`sin token: ${JSON.stringify(cuerpo)}`);

  console.log(JSON.stringify({ clinica: t.rows[0].nombre, correo: CORREO, clave: CLAVE }));
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
