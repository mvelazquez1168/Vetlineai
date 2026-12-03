import { conAlcanceTenant } from "../alcanceTenant";
import { pool } from "../db";
import {
  KeycloakUsuarioExistenteError,
  buscarUsuarioKeycloakPorEmail,
  crearUsuarioKeycloak,
  generarPasswordAleatoria,
} from "../keycloakAdmin";

// ---------------------------------------------------------------------
// Crear a mano un usuario dentro de una clínica.
//
//   docker compose run --rm --no-deps backend \
//     node dist/operacion/crearUsuarioDeClinica.js \
//       --tenant <uuid> --email <correo> --nombre "Nombre Apellido" \
//       --roles admin_clinica,medico --colegiatura CMV-1234
//
// POR QUÉ EXISTE, si ya hay invitaciones por correo: porque el arranque
// de una clínica es el momento en que **todavía no se puede mandar
// correo** —los envíos están apagados a propósito— y hace falta la
// primera cuenta para entrar a ver si todo está bien. De ahí en
// adelante, el camino normal es la invitación.
//
// LA CONTRASEÑA SE IMPRIME UNA VEZ Y NO SE GUARDA EN NINGÚN LADO. Es
// temporal: Keycloak obliga a cambiarla en el primer ingreso con su
// propio formulario.
// ---------------------------------------------------------------------

function arg(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

async function main(): Promise<void> {
  const tenantId = arg("tenant");
  const email = (arg("email") ?? "").trim().toLowerCase();
  const nombre = (arg("nombre") ?? "").trim();
  const roles = (arg("roles") ?? "medico")
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean);
  const colegiatura = arg("colegiatura");

  if (!tenantId || !email || !nombre) {
    console.error(
      "Faltan argumentos. Uso:\n" +
        "  node dist/operacion/crearUsuarioDeClinica.js --tenant <uuid> --email <correo> " +
        '--nombre "Nombre Apellido" [--roles admin_clinica,medico] [--colegiatura CMV-1234]'
    );
    process.exit(2);
  }

  const esMedico = roles.includes("medico");
  const esAdmin = roles.includes("admin_clinica");

  // LA COLEGIATURA ES OBLIGATORIA PARA UN MÉDICO y lo impone la base
  // (`colegiatura_medico_obligatoria`, migración 031). Se avisa acá con
  // un mensaje entendible en vez de dejar que reviente el INSERT.
  if (esMedico && !colegiatura) {
    console.error(
      "Un médico necesita su número de colegiatura: lo exige la base, no este script.\n" +
        "Agregue --colegiatura <número>."
    );
    process.exit(2);
  }

  const t = await pool.query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  if (!t.rows[0]) {
    console.error(`No existe la clínica ${tenantId}.`);
    process.exit(2);
  }

  const yaEsta = await pool.query<{ id: string; tenant_id: string }>(
    `SELECT id, tenant_id FROM personas WHERE lower(email) = $1`,
    [email]
  );
  if (yaEsta.rows[0]) {
    console.error(
      `Ya hay una persona con el correo ${email}` +
        (yaEsta.rows[0].tenant_id === tenantId
          ? " en ESTA clínica."
          : " en OTRA clínica. Un correo no puede estar en dos.")
    );
    process.exit(2);
  }

  // Un usuario de Keycloak huérfano —creado antes y sin persona— haría
  // fallar la creación con un 409 sin forma de salir salvo entrando a
  // la consola. Se avisa con el motivo real.
  const huerfano = await buscarUsuarioKeycloakPorEmail(email);
  if (huerfano) {
    console.error(
      `Keycloak ya tiene un usuario con ${email} (id ${huerfano}) y en la base no hay persona.\n` +
        `Es un huérfano de un intento anterior: hay que borrarlo antes de volver a crearlo.`
    );
    process.exit(2);
  }

  const password = generarPasswordAleatoria();

  const personaId = await conAlcanceTenant(tenantId, async (db) => {
    const r = await db.query<{ id: string }>(
      `INSERT INTO personas
         (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica, colegiatura, estado)
       VALUES ($1,$2,$3,'keycloak',$4,$5,$6,'activo')
       RETURNING id`,
      [tenantId, nombre, email, esMedico, esAdmin, colegiatura]
    );
    const personaId = r.rows[0].id;
    for (const rol of roles) {
      await db.query(
        `INSERT INTO persona_roles (persona_id, rol) VALUES ($1,$2)
         ON CONFLICT (persona_id, rol) DO NOTHING`,
        [personaId, rol]
      );
    }
    return personaId;
  });

  let keycloakUserId: string;
  try {
    keycloakUserId = await crearUsuarioKeycloak({
      email,
      nombreCompleto: nombre,
      password,
      tenantId,
      // EL ROL DE KEYCLOAK NO ES EL ROL DE LA CLÍNICA: Keycloak solo
      // distingue ADMIN de VETERINARIO y decide dónde aterriza el
      // frontend. Lo que la persona puede hacer sale de
      // `persona_roles`, que ya quedó escrito arriba con los dos.
      rol: esAdmin ? "ADMIN" : "VETERINARIO",
      exigirCambioDeContrasena: true,
    });
  } catch (err) {
    // Si Keycloak falla, la persona queda sin cuenta: se borra para no
    // dejar media alta hecha.
    await pool.query(`DELETE FROM personas WHERE id = $1`, [personaId]);
    if (err instanceof KeycloakUsuarioExistenteError) {
      console.error(`Keycloak ya tiene ese correo. No se creó nada.`);
      process.exit(2);
    }
    throw err;
  }

  await pool.query(`UPDATE personas SET keycloak_user_id = $1 WHERE id = $2`, [
    keycloakUserId,
    personaId,
  ]);

  console.log("");
  console.log("=== USUARIO CREADO ===");
  console.log(`Clínica:  ${t.rows[0].nombre} (${tenantId})`);
  console.log(`Nombre:   ${nombre}`);
  console.log(`Correo:   ${email}`);
  console.log(`Roles:    ${roles.join(", ")}`);
  console.log(`Persona:  ${personaId}`);
  console.log("");
  console.log(`CONTRASEÑA TEMPORAL: ${password}`);
  console.log("");
  console.log("Keycloak la va a pedir cambiar en el primer ingreso, con su propio formulario.");
  console.log("No queda guardada en ningún archivo: esta línea es la única vez que se muestra.");

  await pool.end();
}

void main();
