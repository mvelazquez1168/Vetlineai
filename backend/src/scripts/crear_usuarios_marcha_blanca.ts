// LOS DOS USUARIOS DE LA MARCHA BLANCA — 20 de diciembre de 2026.
//
//   docker compose exec backend ./node_modules/.bin/ts-node \
//     src/scripts/crear_usuarios_marcha_blanca.ts
//
// SIN --transpile-only.
//
// Crea el usuario de **recepción y caja** (para Fiorela) y el de
// **médica**, por el camino real de la invitación: queda su persona en
// la base y su usuario en Keycloak, con la contraseña que Miguel indicó.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE GUION PUEDE CORRER EN PRODUCCIÓN Y `usuario_para_navegador`
// NO
// ---------------------------------------------------------------------
//
// Aquel es para pruebas y por eso lleva `exigirEntornoDeDesarrollo`.
// Este tiene que crear usuarios en la clínica de marcha blanca, que vive
// en producción. La guarda es otra, y es más estrecha: **solo escribe en
// una clínica marcada `es_demostracion`**. Si el tenant que recibe es
// una clínica de verdad --Medicavet, por ejemplo-- aborta sin tocar
// nada.
//
// LA CONTRASEÑA NO ESTÁ ACÁ: llega por `CLAVE_MARCHA_BLANCA`. Una
// contraseña escrita en el repo es una contraseña publicada.

import { pool } from "../db";
import { crearInvitacion } from "../invitaciones";

const API = process.env.API_INTERNA ?? "http://localhost:4000/api";
const SLUG = "medicavet-pruebas";

// SIN PARENTESIS NI ACENTOS EN EL NOMBRE: Keycloak valida el apellido con
// `error-person-name-invalid-character` y rechaza «Recepción (marcha
// blanca)» con un 400 que, desde afuera, se ve como «No se pudo completar
// el alta».
const USUARIOS = [
  {
    correo: "recepcion.pruebas@vetlineai.com",
    nombre: "Recepcion Marcha Blanca",
    roles: ["admin_clinica"],
    colegiatura: undefined as string | undefined,
    paraQue:
      "Es el usuario de Fiorela: cobra en la caja. Va como admin_clinica porque " +
      "no existe un rol «recepción»: `personas` tiene es_medico y es_admin_clinica, " +
      "y el personal no médico de la clínica es hoy admin_clinica.",
  },
  {
    correo: "medica.pruebas@vetlineai.com",
    nombre: "Medica Marcha Blanca",
    roles: ["medico"],
    colegiatura: "MV-MARCHA-BLANCA",
    paraQue:
      "Existe para probar permisos, no para registrar consultas: en la marcha " +
      "blanca no hay atenciones ni expedientes.",
  },
];

async function main() {
  const clave = process.env.CLAVE_MARCHA_BLANCA;
  if (!clave) {
    throw new Error(
      "Falta CLAVE_MARCHA_BLANCA. La contraseña no se escribe en el repo: se pasa por el entorno."
    );
  }

  const t = (
    await pool.query<{ id: string; nombre: string; es_demostracion: boolean }>(
      `SELECT id, nombre, es_demostracion FROM tenants WHERE slug = $1`,
      [SLUG]
    )
  ).rows[0];
  if (!t) throw new Error(`No existe la clínica con slug "${SLUG}".`);

  // LA GUARDA. No se crean usuarios en una clínica de verdad.
  if (t.es_demostracion !== true) {
    throw new Error(
      `"${t.nombre}" NO está marcada como interna (es_demostracion = false). ` +
        `Este guion solo escribe en clínicas internas. Abortado.`
    );
  }

  const invitadoPor =
    (
      await pool.query<{ id: string }>(
        `SELECT id FROM personas WHERE tenant_id = $1 AND es_admin_clinica LIMIT 1`,
        [t.id]
      )
    ).rows[0]?.id ?? null;

  for (const u of USUARIOS) {
    // RE-CORRIBLE: si la persona ya existe se informa y se sigue. No se
    // le toca la contraseña a nadie --esa es la regla de la casa, y ya
    // costó caro una vez--.
    const ya = await pool.query<{ id: string }>(
      `SELECT id FROM personas WHERE tenant_id = $1 AND email = $2`,
      [t.id, u.correo]
    );
    if (ya.rows.length) {
      console.log(`YA EXISTE  ${u.correo} — no se toca.`);
      continue;
    }

    const inv = await crearInvitacion(pool, t.id, t.nombre, invitadoPor, u.correo, u.nombre, u.roles);
    if (!inv.ok) throw new Error(`no se pudo invitar a ${u.correo}: ${inv.motivo}`);

    const alta = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: u.nombre, colegiatura: u.colegiatura, password: clave }),
    });
    const cuerpo = (await alta.json()) as { access_token?: string; error?: string };
    if (!cuerpo.access_token) {
      throw new Error(`${u.correo} sin token: ${JSON.stringify(cuerpo)}`);
    }
    console.log(`CREADO     ${u.correo} (${u.roles.join(", ")})`);
  }

  const personas = await pool.query<{ nombre: string; email: string; es_medico: boolean }>(
    `SELECT nombre, email, es_medico FROM personas WHERE tenant_id = $1 ORDER BY email`,
    [t.id]
  );
  console.log("\n--- PERSONAS EN LA CLÍNICA ---");
  console.table(personas.rows);
  await pool.end();
}

void main();
