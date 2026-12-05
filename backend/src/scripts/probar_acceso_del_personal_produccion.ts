// Punto 18 — la prueba de punta a punta, en producción, con un usuario
// DESECHABLE.
//
//   docker exec ubuntu-backend-1 node dist/scripts/probar_acceso_del_personal_produccion.js
//
// ---------------------------------------------------------------------
// POR QUÉ UN USUARIO DESECHABLE Y NO LA CUENTA DE MIGUEL
// ---------------------------------------------------------------------
//
// Lo que hay que probar es que **el enlace cambia la contraseña** y que
// **«Cambiar contraseña» de Mi perfil funciona**. Las dos cosas
// terminan con una contraseña nueva, y hacerlas sobre una cuenta real
// la deja con una credencial que su dueño no eligió. Es exactamente el
// incidente que ya pasó una vez y la razón de la regla: para probar, se
// crea un usuario propio y se borra.
//
// De la cuenta real se prueba lo único que se puede probar sin tocarla:
// que el correo SALE —con su identificador de Resend— y que el enlace
// que llega es válido. Lo demás lo hace su dueño desde su bandeja.
//
// ---------------------------------------------------------------------
// QUÉ HACE, EN ORDEN
// ---------------------------------------------------------------------
//
//   1. crea una persona de prueba en la clínica de demostración, con su
//      usuario de Keycloak y una contraseña conocida;
//   2. abre un restablecimiento como lo abre la pantalla pública —la
//      misma fila en `restablecimientos_contrasena`— y lo confirma con
//      una contraseña nueva;
//   3. comprueba que con esa contraseña nueva se obtiene un token de
//      Keycloak, que el enlace quedó usado y que no se puede reusar;
//   4. cambia la contraseña otra vez por «Mi perfil», comprobando que
//      con la contraseña equivocada NO deja;
//   5. borra la persona y su usuario de Keycloak.
//
// NO MANDA NINGÚN CORREO A UNA CASILLA QUE NO EXISTE: el token se abre
// por el mismo camino que la pantalla, pero sin el envío, que ya se
// probó con la dirección real.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  crearUsuarioKeycloak,
  eliminarUsuarioKeycloak,
  obtenerTokenParaUsuario,
} from "../keycloakAdmin";
import { confirmarRestablecimiento, validarTokenRestablecimiento } from "../restablecerContrasena";
import { cambiarContrasenaPropia, CambioDeContrasenaInvalido } from "../contrasenaPropia";

const SELLO = Date.now();
const EMAIL = `prueba.acceso.${SELLO}@vetlineai.com`;
const CLAVE_1 = `Prueba-${SELLO}-uno`;
const CLAVE_2 = `Prueba-${SELLO}-dos`;
const CLAVE_3 = `Prueba-${SELLO}-tres`;

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main() {
  const tenant = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE nombre ILIKE '%demo%' ORDER BY creado_en LIMIT 1`
  );
  if (tenant.rowCount === 0) throw new Error("No hay clínica de demostración donde probar.");
  const tenantId = tenant.rows[0].id;
  console.log(`Clínica de prueba: ${tenant.rows[0].nombre}`);
  console.log(`Usuario desechable: ${EMAIL}\n`);

  let personaId: string | null = null;
  let keycloakUserId: string | null = null;

  try {
    keycloakUserId = await crearUsuarioKeycloak({
      email: EMAIL,
      nombreCompleto: "Prueba De Acceso",
      password: CLAVE_1,
      tenantId,
      rol: "VETERINARIO",
    });
    personaId = (
      await conAlcanceTenant(tenantId, (db) =>
        db.query<{ id: string }>(
          `INSERT INTO personas
             (tenant_id, nombre, email, es_medico, es_admin_clinica, colegiatura,
              password_hash, keycloak_user_id, estado)
           VALUES ($1,'Prueba De Acceso',$2,true,false,'VET-PRUEBA-18','x',$3,'activo')
           RETURNING id`,
          [tenantId, EMAIL, keycloakUserId]
        )
      )
    ).rows[0].id;

    // `obtenerTokenParaUsuario` LANZA cuando la contraseña no sirve, así
    // que «¿entra?» se escribe como una función y no como un booleano.
    const entra = async (clave: string): Promise<boolean> => {
      try {
        const t = await obtenerTokenParaUsuario(EMAIL, clave);
        return Boolean(t?.access_token);
      } catch {
        return false;
      }
    };

    assert(await entra(CLAVE_1), "el usuario desechable entra con su contraseña inicial");

    // =================================================================
    console.log("\n1. El enlace del correo cambia la contraseña");
    // =================================================================
    const token = (
      await pool.query<{ token: string }>(
        `INSERT INTO restablecimientos_contrasena (persona_id, expira_en)
         VALUES ($1, now() + interval '60 minutes') RETURNING token`,
        [personaId]
      )
    ).rows[0].token;

    const valido = await validarTokenRestablecimiento(pool, token);
    assert(valido.ok, "el enlace recién abierto es válido", valido);

    const confirmado = await conAlcanceTenant(tenantId, (db) =>
      confirmarRestablecimiento(db, token, CLAVE_2)
    );
    assert(confirmado.ok, "y deja poner una contraseña nueva", confirmado);

    assert(await entra(CLAVE_2), "CON LA CONTRASEÑA NUEVA SE ENTRA: el enlace sirvió de verdad");
    assert(!(await entra(CLAVE_1)), "y con la vieja ya no se entra");

    const reusado = await validarTokenRestablecimiento(pool, token);
    assert(
      !reusado.ok,
      "el mismo enlace no se puede usar dos veces",
      reusado.ok ? "" : reusado.motivo
    );

    // =================================================================
    console.log("\n2. «Cambiar contraseña» de Mi perfil");
    // =================================================================
    let conLaEquivocada = "";
    try {
      await conAlcanceTenant(tenantId, (db) =>
        cambiarContrasenaPropia(db, {
          personaId: personaId!,
          actual: "la-que-no-es",
          nueva: CLAVE_3,
        })
      );
    } catch (err) {
      if (err instanceof CambioDeContrasenaInvalido) conLaEquivocada = err.message;
      else throw err;
    }
    assert(
      conLaEquivocada !== "",
      "con la contraseña actual equivocada NO deja, y lo dice",
      conLaEquivocada
    );

    await conAlcanceTenant(tenantId, (db) =>
      cambiarContrasenaPropia(db, { personaId: personaId!, actual: CLAVE_2, nueva: CLAVE_3 })
    );
    assert(await entra(CLAVE_3), "con la actual correcta, la cambia y se entra con la nueva");

    const avisoDelCambio = await pool.query<{ resultado: string; proveedor_message_id: string }>(
      `SELECT resultado, proveedor_message_id FROM correos_enviados
        WHERE destinatario = $1 AND tipo = 'contrasena_cambiada'
        ORDER BY enviado_en DESC LIMIT 1`,
      [EMAIL]
    );
    assert(
      avisoDelCambio.rows[0]?.resultado === "enviado" &&
        !String(avisoDelCambio.rows[0]?.proveedor_message_id ?? "").startsWith("sim-"),
      "y el aviso de «su contraseña cambió» SALIÓ, con el apagado de correos puesto",
      avisoDelCambio.rows[0]
    );
  } finally {
    // =================================================================
    console.log("\n3. Se borra el usuario desechable");
    // =================================================================
    if (personaId) {
      await pool.query(`DELETE FROM restablecimientos_contrasena WHERE persona_id = $1`, [
        personaId,
      ]);
      await pool.query(`DELETE FROM correos_enviados WHERE destinatario = $1`, [EMAIL]);
      await pool.query(`DELETE FROM personas WHERE id = $1`, [personaId]);
    }
    if (keycloakUserId) await eliminarUsuarioKeycloak(keycloakUserId).catch(() => undefined);
    const quedo = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM personas WHERE email = $1`,
      [EMAIL]
    );
    assert(quedo.rows[0].n === "0", "no queda ninguna persona de prueba en la base", quedo.rows[0]);
    await pool.end();
  }

  console.log(`\n${ok ? "TODO BIEN" : "HAY FALLAS"} (${total} aserciones)`);
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
