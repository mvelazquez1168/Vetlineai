// Punto 18 — la prueba de punta a punta del acceso del personal, con un
// usuario DESECHABLE.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/probar_acceso_del_personal_produccion.ts
//
// Con `BASE_API` apunta a donde se le diga; por omisión, al backend
// local. En producción se corrió esta misma secuencia contra
// `https://app.vetlineai.com/api` (ver el informe del punto 18): la
// imagen de producción no trae `src/scripts` —`tsconfig.build.json` los
// excluye— así que allá se ejecutó el equivalente en JS contra los
// módulos de `dist/`.
//
// ---------------------------------------------------------------------
// POR QUÉ UN USUARIO DESECHABLE Y NO UNA CUENTA REAL
// ---------------------------------------------------------------------
//
// Lo que hay que probar es que **el enlace cambia la contraseña** y que
// **«Cambiar contraseña» de Mi perfil funciona**. Las dos cosas terminan
// con una contraseña nueva, y hacerlas sobre una cuenta real la deja con
// una credencial que su dueño no eligió. De una cuenta real se prueba lo
// único que se puede probar sin tocarla: que el correo sale —con su
// identificador del proveedor— y que el enlace que llega es válido.
//
// ---------------------------------------------------------------------
// Y POR QUÉ POR HTTP
// ---------------------------------------------------------------------
//
// La primera versión llamaba a los módulos directamente y envolvía
// `confirmarRestablecimiento` en `conAlcanceTenant`. La ruta real lo
// llama con el `pool`, sin alcance de clínica —la tabla de
// restablecimientos no es de ninguna—, así que esa prueba estaba
// probando un camino que no existe, y «el enlace no se puede usar dos
// veces» falló por eso. Se hace por HTTP, que es el camino de la
// pantalla.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  crearUsuarioKeycloak,
  eliminarUsuarioKeycloak,
  obtenerTokenParaUsuario,
} from "../keycloakAdmin";

const BASE = process.env.BASE_API ?? "http://localhost:3000/api";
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

async function pedir(
  metodo: string,
  ruta: string,
  cuerpo?: unknown,
  bearer?: string | null
): Promise<{ estado: number; json: Record<string, unknown> | null }> {
  const r = await fetch(BASE + ruta, {
    method: metodo,
    headers: {
      "content-type": "application/json",
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  let json: Record<string, unknown> | null = null;
  try {
    json = (await r.json()) as Record<string, unknown>;
  } catch {
    json = null;
  }
  return { estado: r.status, json };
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
    const entra = async (clave: string): Promise<string | null> => {
      try {
        const t = await obtenerTokenParaUsuario(EMAIL, clave);
        return t?.access_token ?? null;
      } catch {
        return null;
      }
    };

    assert(Boolean(await entra(CLAVE_1)), "el usuario desechable entra con su contraseña inicial");

    // =================================================================
    console.log("\n1. «¿Olvidó su contraseña?», por la API pública");
    // =================================================================
    const pedido = await pedir("POST", "/restablecer-contrasena", { email: EMAIL });
    assert(pedido.estado === 200, "el pedido de restablecimiento responde 200", pedido.estado);

    const correo = await pool.query<{ resultado: string; proveedor_message_id: string }>(
      `SELECT resultado, proveedor_message_id FROM correos_enviados
        WHERE destinatario = $1 AND tipo = 'restablecimiento_contrasena'
        ORDER BY enviado_en DESC LIMIT 1`,
      [EMAIL]
    );
    const filaCorreo = correo.rows[0];
    assert(
      filaCorreo?.resultado === "enviado" &&
        !String(filaCorreo?.proveedor_message_id ?? "").startsWith("sim-"),
      "y el correo SALE de verdad con el apagado puesto: su id es del proveedor, no simulado",
      filaCorreo
    );

    const token = (
      await pool.query<{ token: string }>(
        `SELECT token FROM restablecimientos_contrasena
          WHERE persona_id = $1 ORDER BY creado_en DESC LIMIT 1`,
        [personaId]
      )
    ).rows[0].token;

    const valido = await pedir("GET", `/restablecer-contrasena/${token}`);
    assert(valido.estado === 200, "el enlace del correo es válido", valido.estado);

    const confirmado = await pedir("POST", `/restablecer-contrasena/${token}/confirmar`, {
      password: CLAVE_2,
    });
    assert(confirmado.estado === 200, "y deja poner una contraseña nueva", confirmado.json);

    assert(Boolean(await entra(CLAVE_2)), "CON LA NUEVA SE ENTRA: el enlace sirvió de verdad");
    assert(!(await entra(CLAVE_1)), "y con la vieja ya no se entra");

    const reusado = await pedir("GET", `/restablecer-contrasena/${token}`);
    assert(reusado.estado !== 200, "el mismo enlace no se puede usar dos veces", reusado.json);

    // =================================================================
    console.log("\n2. «Cambiar contraseña» de Mi perfil, por la API");
    // =================================================================
    const sesion = await entra(CLAVE_2);
    const conLaEquivocada = await pedir(
      "POST",
      "/auth/mi-contrasena",
      { actual: "la-que-no-es", nueva: CLAVE_3 },
      sesion
    );
    // 401 ES EL CÓDIGO CORRECTO y lo dice el propio tipo del error: «400
    // cuando el dato está mal; 401 cuando la actual no es la que es». La
    // primera versión de esta aserción pedía 400 o 403 y falló con el
    // comportamiento bueno.
    assert(
      conLaEquivocada.estado === 401 &&
        String(conLaEquivocada.json?.error ?? "").includes("no es correcta"),
      "con la contraseña actual equivocada NO deja: 401 y lo dice",
      conLaEquivocada.json
    );

    const cambio = await pedir(
      "POST",
      "/auth/mi-contrasena",
      { actual: CLAVE_2, nueva: CLAVE_3 },
      sesion
    );
    assert(cambio.estado === 200, "con la actual correcta, la cambia", cambio.json);
    assert(Boolean(await entra(CLAVE_3)), "y se entra con la nueva");

    const aviso = await pool.query<{ resultado: string; proveedor_message_id: string }>(
      `SELECT resultado, proveedor_message_id FROM correos_enviados
        WHERE destinatario = $1 AND tipo = 'contrasena_cambiada'
        ORDER BY enviado_en DESC LIMIT 1`,
      [EMAIL]
    );
    const filaAviso = aviso.rows[0];
    assert(
      filaAviso?.resultado === "enviado" &&
        !String(filaAviso?.proveedor_message_id ?? "").startsWith("sim-"),
      "y el aviso de «su contraseña cambió» también SALE",
      filaAviso
    );
  } finally {
    // =================================================================
    console.log("\n3. Se borra el usuario desechable");
    // =================================================================
    if (personaId) {
      // LA BITÁCORA REFERENCIA A LA PERSONA: el cambio de contraseña deja
      // su rastro de auditoría, y por eso se borra antes. Lo encontró
      // esta misma prueba, fallando al limpiar.
      await pool.query(`DELETE FROM bitacora_auditoria WHERE persona_id = $1`, [personaId]);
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
