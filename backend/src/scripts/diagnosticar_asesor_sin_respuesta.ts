// DIAGNÓSTICO de un solo caso: la pregunta que no devolvió nada.
//
//   docker compose exec backend npx ts-node --transpile-only \
//     src/scripts/diagnosticar_asesor_sin_respuesta.ts
//
// Prueba en navegador del 2026-12-01: en Reportes › Ventas › Tendencia,
// «explicame en lenguaje sencillo no tecnico la informacion de la
// pantalla» no dio respuesta, ni error, ni aviso.
//
// Esto llama al MISMO endpoint HTTP que llamó el navegador, con un
// usuario desechable, y muestra el JSON tal como lo recibió el panel.
// Lo que importa es si la respuesta trae el campo `tipo`: el panel nuevo
// decide con él, y el backend viejo no lo manda.
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { estadoDelBackend } from "./backendAlDia";
import { crearInvitacion } from "../invitaciones";
import {
  buscarUsuarioKeycloakPorEmail,
  eliminarUsuarioKeycloak,
} from "../keycloakAdmin";

const API = "http://localhost:4000/api";
const PREFIJO = "probe-diag-asesor";
const CLAVE = "DiagAsesor2026!";

const PREGUNTA = "explicame en lenguaje sencillo no tecnico la informacion de la pantalla";
const RUTA = "/reportes/ventas-estacionalidad";

async function limpiar() {
  // `uso_api` NO tiene ON DELETE CASCADE sobre la persona —es el registro
  // de consumo que la plataforma cobra— asi que se desreferencia a mano.
  // Es el mismo caso que en los demas verificadores.
  await pool.query(
    `UPDATE uso_api SET persona_id = NULL
      WHERE persona_id IN (SELECT id FROM personas WHERE email LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(
    `UPDATE bitacora_auditoria SET persona_id = NULL
      WHERE persona_id IN (SELECT id FROM personas WHERE email LIKE $1)`,
    [`${PREFIJO}%`]
  );
  // El orden importa: la invitación apunta a la persona que creó, así
  // que se borra la invitación primero.
  await pool.query(
    `DELETE FROM invitaciones_medico
      WHERE email LIKE $1
         OR persona_id IN (SELECT id FROM personas WHERE email LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM personas WHERE email LIKE $1`, [`${PREFIJO}%`]);
  // Y el usuario de Keycloak, que no vive en la base: sin esto la
  // segunda corrida choca con «Ya existe una cuenta con ese correo».
  const kc = await buscarUsuarioKeycloakPorEmail(`${PREFIJO}@probe.test`);
  if (kc) await eliminarUsuarioKeycloak(kc);
}

async function main() {
  exigirEntornoDeDesarrollo("diagnosticar_asesor_sin_respuesta");
  // NO CORTA: este script existe justamente para diagnosticar, y uno de
  // los diagnosticos posibles es «el backend esta viejo». Lo dice y
  // sigue.
  const estado = await estadoDelBackend();
  console.log(estado.alDia ? `[OK] ${estado.mensaje}` : `[OJO] ${estado.mensaje}`);
  await limpiar();

  // La clínica de demostración, que es la que tiene el módulo y los datos.
  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT t.id, t.nombre FROM tenants t
      JOIN tenant_modulos m ON m.tenant_id = t.id AND m.modulo = 'finanzas' AND m.estado = 'habilitado'
     WHERE t.estado_suscripcion = 'activa'
     ORDER BY (t.nombre ILIKE '%all pets%') DESC, t.creado_en
     LIMIT 1`
  );
  if (t.rowCount === 0) throw new Error("Ninguna clínica activa con el módulo finanzas.");
  const { id: tenantId, nombre } = t.rows[0];
  console.log(`Clínica: ${nombre}`);

  const invitadoPor = (
    await pool.query<{ id: string }>(
      `SELECT id FROM personas WHERE tenant_id = $1 AND es_admin_clinica LIMIT 1`,
      [tenantId]
    )
  ).rows[0]?.id ?? null;

  const inv = await crearInvitacion(
    pool,
    tenantId,
    nombre,
    invitadoPor,
    `${PREFIJO}@probe.test`,
    "QA del diagnóstico",
    ["admin_clinica"]
  );
  if (!inv.ok) throw new Error(`no se pudo invitar: ${inv.motivo}`);

  const alta = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nombre: "QA del diagnóstico", password: CLAVE }),
  });
  const cuerpoAlta = (await alta.json()) as { access_token?: string; error?: string };
  if (!cuerpoAlta.access_token) throw new Error(`sin token: ${JSON.stringify(cuerpoAlta)}`);
  const token = cuerpoAlta.access_token;

  const pedir = async (ruta: string, cuerpo: unknown) => {
    const r = await fetch(`${API}${ruta}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
    });
    return { estado: r.status, datos: await r.json().catch(() => ({})) };
  };

  console.log("\n--- POST /asesor/interpretar, igual que el navegador ---");
  const r = await pedir("/asesor/interpretar", {
    texto: PREGUNTA,
    ruta: RUTA,
    pantalla: { ruta: RUTA, pestana: "Tendencia" },
  });
  console.log("estado:", r.estado);
  console.log("cuerpo:", JSON.stringify(r.datos, null, 2));

  const d = r.datos as Record<string, unknown>;
  console.log("\n--- LO QUE EL PANEL HACE CON ESO ---");
  if (d.tipo === undefined) {
    console.log(
      "`tipo` NO VIENE → el panel evalúa sus tres ramas, todas falsas, y cae en\n" +
        "`setInterpretacion(r)`. El bloque de «Entendí:» solo se dibuja si\n" +
        "`interpretacion.codigo` tiene valor, y acá es " +
        JSON.stringify(d.codigo) +
        ".\nRESULTADO: no se dibuja NADA. Es el defecto del navegador."
    );
  } else {
    console.log(`\`tipo\` = ${JSON.stringify(d.tipo)} → el panel dibuja esa rama.`);
    if (d.tipo === "ninguna") {
      const s = (d.sugerencias ?? []) as unknown[];
      console.log(`sugerencias: ${s.length}`);
    }
  }

  await limpiar();
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => undefined);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
