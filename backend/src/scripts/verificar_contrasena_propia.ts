// CADA PERSONA CAMBIA SU PROPIA CONTRASEÑA — D-013, punto 8 de la cola
// del 2026-12-03.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_contrasena_propia.ts
//
// SIN --transpile-only. Entra al conjunto de antes del despliegue.
//
// POR QUÉ EXISTE. Esto toca contraseñas de verdad contra Keycloak, así
// que las dos mitades tienen que verse funcionando: que la contraseña
// NUEVA sirva, y que la VIEJA deje de servir. Una prueba que solo mire
// el 200 del endpoint pasaría igual si el cambio no llegara a Keycloak.
//
// Y la otra mitad que nadie mira: que la contraseña actual se compruebe
// de verdad. Si ese chequeo se cayera, la pantalla seguiría devolviendo
// 200 y nadie lo notaría hasta que alguien se quedara con la cuenta de
// quien dejó la sesión abierta en el mostrador.
//
// USUARIOS DESCARTABLES, NUNCA LOS DE NADIE. Se crean dos personas de
// prueba por invitación —el mismo camino real— con correos
// @probe.test, y se borran de Keycloak y de la base al terminar. Ya
// hubo un incidente por probar con credenciales de un usuario
// existente: acá no se toca ninguna.

import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import {
  buscarUsuarioKeycloakPorEmail,
  eliminarUsuarioKeycloak,
  obtenerTokenParaUsuario,
} from "../keycloakAdmin";
import {
  cambiarContrasenaPropia,
  CambioDeContrasenaInvalido,
  MINIMO_CARACTERES_CONTRASENA,
} from "../contrasenaPropia";
import { readFileSync } from "fs";
import { join } from "path";

const API = process.env.API_URL ?? "http://localhost:4000/api";
const PREFIJO = "probe-contrasena";

/** Quien cambia la suya. */
const UNO = `${PREFIJO}-uno@probe.test`;
/** La otra persona de la misma clínica: su contraseña no se tiene que mover. */
const OTRA = `${PREFIJO}-otra@probe.test`;

const CLAVE_UNO = "ProbeContra2026Uno!";
const CLAVE_UNO_NUEVA = "ProbeContra2026UnoNueva!";
const CLAVE_OTRA = "ProbeContra2026Otra!";
const CLAVE_OTRA_NUEVA = "ProbeContra2026OtraNueva!";

// LAS FUENTES, COMO LAS VE EL CONTENEDOR. El backend vive en /app y no
// tiene la raíz del repo montada: el frontend entra por su propio volumen
// de solo lectura (`./frontend/src:/app/frontend-src`), que es el mismo
// camino que usa `verificar_caso_desde_expediente`.
const back = (ruta: string) => readFileSync(join(__dirname, "..", ruta), "utf8");
const front = (ruta: string) => readFileSync(join("/app/frontend-src", ruta), "utf8");

let ok = true;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** ¿Esta contraseña entra? Es la única prueba que no se puede simular. */
async function sirve(email: string, clave: string): Promise<boolean> {
  try {
    await obtenerTokenParaUsuario(email, clave);
    return true;
  } catch {
    return false;
  }
}

async function cambiar(
  token: string | null,
  cuerpo: Record<string, unknown>
): Promise<{ estado: number; error?: string }> {
  const resp = await fetch(`${API}/auth/mi-contrasena`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(cuerpo),
  });
  const datos = (await resp.json().catch(() => ({}))) as { error?: string };
  return { estado: resp.status, error: datos.error };
}

async function limpiar() {
  for (const email of [UNO, OTRA]) {
    const id = await buscarUsuarioKeycloakPorEmail(email);
    if (id) await eliminarUsuarioKeycloak(id);
  }
  await pool.query(`DELETE FROM correos_enviados WHERE destinatario LIKE $1`, [`${PREFIJO}%`]);
  // LA BITÁCORA ANTES QUE LA PERSONA: entrar deja rastro en
  // `bitacora_auditoria`, y su FK no es en cascada —a propósito, una
  // auditoría que se borra sola no es auditoría—. Sin esto, la limpieza
  // falla con una violación de llave y deja usuarios de prueba vivos.
  await pool.query(
    `DELETE FROM bitacora_auditoria
      WHERE persona_id IN (SELECT id FROM personas WHERE email LIKE $1)
         OR tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $2)`,
    [`${PREFIJO}%`, `${PREFIJO}%`]
  );
  // Y la invitación por la que entró: su FK a `personas` tampoco es en
  // cascada, porque la invitación cuenta quién invitó a quién.
  await pool.query(
    `DELETE FROM invitaciones_medico
      WHERE persona_id IN (SELECT id FROM personas WHERE email LIKE $1)
         OR tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $2)`,
    [`${PREFIJO}%`, `${PREFIJO}%`]
  );
  await pool.query(
    `DELETE FROM personas WHERE email LIKE $1 OR tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $2)`,
    [`${PREFIJO}%`, `${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function invitar(tenantId: string, email: string, clave: string): Promise<string> {
  const inv = await crearInvitacion(
    pool,
    tenantId,
    `${PREFIJO} clínica`,
    null,
    email,
    "Persona de prueba",
    ["recepcion"]
  );
  if (!inv.ok) throw new Error(`no se pudo invitar a ${email}: ${inv.motivo}`);
  const resp = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nombre: "Persona de prueba", password: clave }),
  });
  const cuerpo = (await resp.json()) as { access_token?: string; error?: string };
  if (!cuerpo.access_token) throw new Error(`sin token para ${email}: ${cuerpo.error}`);
  return cuerpo.access_token;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_contrasena_propia");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    const tokenUno = await invitar(tenantId, UNO, CLAVE_UNO);
    const tokenOtra = await invitar(tenantId, OTRA, CLAVE_OTRA);

    // El punto de partida, porque todo lo de abajo se mide contra esto.
    assert(await sirve(UNO, CLAVE_UNO), "la persona de prueba entra con su contraseña inicial");

    // ---------------------------------------------------------------
    // 1. LA PUERTA
    // ---------------------------------------------------------------
    const sinSesion = await cambiar(null, { actual: CLAVE_UNO, nueva: CLAVE_UNO_NUEVA });
    assert(
      sinSesion.estado === 401,
      "sin sesión no se puede cambiar ninguna contraseña",
      `HTTP ${sinSesion.estado}`
    );

    // ---------------------------------------------------------------
    // 2. LO QUE SE RECHAZA ANTES DE TOCAR KEYCLOAK
    // ---------------------------------------------------------------
    const vacio = await cambiar(tokenUno, {});
    assert(vacio.estado === 400, "sin datos, 400", `HTTP ${vacio.estado}`);

    const corta = await cambiar(tokenUno, { actual: CLAVE_UNO, nueva: "1234567" });
    assert(
      corta.estado === 400 && (corta.error ?? "").includes(String(MINIMO_CARACTERES_CONTRASENA)),
      `una contraseña de 7 caracteres se rechaza diciendo el mínimo (${MINIMO_CARACTERES_CONTRASENA})`,
      `HTTP ${corta.estado} ${corta.error ?? ""}`
    );

    const igual = await cambiar(tokenUno, { actual: CLAVE_UNO, nueva: CLAVE_UNO });
    assert(igual.estado === 400, "la nueva igual a la actual se rechaza", `HTTP ${igual.estado}`);

    // Y DESPUÉS DE LOS TRES RECHAZOS, LA VIEJA SIGUE SIRVIENDO. Sin
    // esto, un rechazo que igual hubiera cambiado la contraseña pasaría
    // por bueno.
    assert(
      await sirve(UNO, CLAVE_UNO),
      "después de los rechazos, la contraseña de siempre sigue entrando"
    );

    // ---------------------------------------------------------------
    // 3. LA ACTUAL SE COMPRUEBA DE VERDAD
    // ---------------------------------------------------------------
    const mala = await cambiar(tokenUno, { actual: "NoEsLaSuya2026!", nueva: CLAVE_UNO_NUEVA });
    assert(
      mala.estado === 401,
      "con la contraseña actual equivocada NO se cambia nada (401)",
      `HTTP ${mala.estado} ${mala.error ?? ""}`
    );
    assert(
      !(await sirve(UNO, CLAVE_UNO_NUEVA)),
      "y la que se intentó poner con la actual equivocada no sirve"
    );
    assert(await sirve(UNO, CLAVE_UNO), "la de siempre sigue sirviendo");

    // ---------------------------------------------------------------
    // 4. EL CAMBIO, CON SUS DOS MITADES
    // ---------------------------------------------------------------
    const bien = await cambiar(tokenUno, { actual: CLAVE_UNO, nueva: CLAVE_UNO_NUEVA });
    assert(bien.estado === 200, "el cambio con la actual correcta devuelve 200", `HTTP ${bien.estado}`);
    assert(await sirve(UNO, CLAVE_UNO_NUEVA), "la contraseña NUEVA entra");
    assert(!(await sirve(UNO, CLAVE_UNO)), "la contraseña VIEJA ya no entra");

    // LA SESIÓN ABIERTA NO SE CAE, que es la decisión documentada en
    // contrasenaPropia.ts: a diferencia de «olvidé mi contraseña», acá
    // no se cierran las sesiones, porque cerrar todas incluiría la que
    // está usando y la aplicación la echaría justo después de cambiarla.
    const yo = await fetch(`${API}/auth/me`, { headers: { Authorization: `Bearer ${tokenUno}` } });
    assert(
      yo.status === 200,
      "después de cambiarla, la sesión que la cambió sigue abierta (decisión documentada)",
      `HTTP ${yo.status}`
    );

    // EL AVISO POR CORREO. Queda la fila con su tipo; el resultado puede
    // ser «fallido» porque @probe.test no existe, y eso está bien: lo que
    // se verifica es que el aviso se dispara, no que un dominio inventado
    // reciba correo.
    const correo = await pool.query<{ tipo: string; resultado: string; tenant_id: string | null }>(
      `SELECT tipo, resultado, tenant_id FROM correos_enviados
       WHERE destinatario = $1 AND tipo = 'contrasena_cambiada'`,
      [UNO]
    );
    assert(
      correo.rows.length === 1,
      "el cambio deja su aviso por correo (contrasena_cambiada)",
      correo.rows[0]?.resultado ?? "sin fila"
    );
    // REGRESIÓN DEL DEFECTO QUE ESTO ENCONTRÓ. La primera corrida mandaba
    // el correo con `tenant_id` nulo desde la conexión de la solicitud,
    // que trae la clínica fijada: la política de RLS de
    // `correos_enviados` lo rechazaba y **abortaba la transacción de la
    // solicitud entera**, que igual respondía 200. No quedaba registro de
    // un correo que sí había salido.
    assert(
      correo.rows[0]?.tenant_id === tenantId,
      "el aviso queda registrado en la clínica de esa persona, no con tenant nulo (si no, RLS lo rechaza y aborta la transacción)",
      correo.rows[0]?.tenant_id ?? "nulo"
    );

    // ---------------------------------------------------------------
    // 5. NO SE PUEDE CAMBIAR LA DE OTRO
    // ---------------------------------------------------------------
    // El cuerpo lleva el id, el correo y la contraseña NUEVA de la otra
    // persona. Si el endpoint leyera cualquiera de los tres, acá se
    // vería: la contraseña de la primera se movería y la de la segunda
    // no.
    const idUno = (
      await pool.query<{ id: string }>(`SELECT id FROM personas WHERE email = $1`, [UNO])
    ).rows[0].id;
    const ajeno = await cambiar(tokenOtra, {
      personaId: idUno,
      email: UNO,
      actual: CLAVE_OTRA,
      nueva: CLAVE_OTRA_NUEVA,
    });
    assert(ajeno.estado === 200, "el cambio de la segunda persona funciona", `HTTP ${ajeno.estado}`);
    assert(
      await sirve(OTRA, CLAVE_OTRA_NUEVA),
      "cambió la de QUIEN LLAMÓ, que es la dueña del token"
    );
    assert(
      await sirve(UNO, CLAVE_UNO_NUEVA),
      "y la de la persona nombrada en el cuerpo quedó intacta: el id sale del token, no del cuerpo"
    );

    // ---------------------------------------------------------------
    // 6. LA PERSONA SIN USUARIO EN KEYCLOAK
    // ---------------------------------------------------------------
    // Pasa de verdad: hay personas creadas antes de la migración a
    // Keycloak. Lo que se verifica es que se lo diga en castellano en vez
    // de fallar con un error del proveedor.
    const sinKeycloak = (
      await pool.query<{ id: string }>(
        // `es_medico` en false a propósito: por defecto es true, y un
        // médico sin colegiatura no pasa el CHECK de `personas`.
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, keycloak_user_id)
         VALUES ($1, 'Sin Keycloak', $2, 'x', false, NULL) RETURNING id`,
        [tenantId, `${PREFIJO}-sin-keycloak@probe.test`]
      )
    ).rows[0].id;
    const cliente = await pool.connect();
    try {
      await cambiarContrasenaPropia(cliente, {
        personaId: sinKeycloak,
        actual: "CualquieraSirve1!",
        nueva: "CualquieraSirve2!",
      });
      assert(false, "una persona sin usuario de acceso tiene que ser rechazada");
    } catch (e) {
      assert(
        e instanceof CambioDeContrasenaInvalido &&
          e.estado === 400 &&
          e.message.includes("administrador"),
        "una persona sin usuario de acceso recibe un mensaje que se entiende, no un error del proveedor",
        e instanceof Error ? e.message : e
      );
    } finally {
      cliente.release();
    }

    // ---------------------------------------------------------------
    // 7. LO QUE SE LEE DE LAS FUENTES
    // ---------------------------------------------------------------
    const ruta = back("routes/auth.routes.ts");
    const trozo = ruta.slice(ruta.indexOf('authRouter.post("/mi-contrasena"'));
    assert(
      !/body\?\.personaId|body\.personaId/.test(trozo.slice(0, 1200)),
      "la ruta no lee ningún personaId del cuerpo (el id sale del token)"
    );

    // EL MÍNIMO, UNA SOLA VEZ POR LADO. El navegador lo dice antes de ir
    // al servidor —es una cortesía—, pero si los dos números se separan,
    // la pantalla promete lo que el backend rechaza.
    const libFront = front("lib/contrasena.ts");
    const minimoFront = Number(
      /MINIMO_CARACTERES_CONTRASENA = (\d+)/.exec(libFront)?.[1] ?? "0"
    );
    assert(
      minimoFront === MINIMO_CARACTERES_CONTRASENA,
      "el mínimo del navegador es el mismo que el del backend",
      `frontend ${minimoFront} / backend ${MINIMO_CARACTERES_CONTRASENA}`
    );
    const copias = ["pages/Registro.tsx", "pages/EstablecerContrasenaNueva.tsx", "pages/MiContrasena.tsx"]
      .filter((f) => /Mínimo 8 caracteres|length >= 8|length < 8/.test(front(f)));
    assert(
      copias.length === 0,
      "ninguna pantalla vuelve a escribir el 8 a mano",
      copias.join(", ") || "ninguna"
    );

    // LA PANTALLA EXISTE SI SE LLEGA A ELLA (§12 de la guía).
    const app = front("App.tsx");
    assert(
      /path="contrasena"/.test(app) && /MiContrasena/.test(app),
      "la pantalla está ruteada en /mi-perfil/contrasena"
    );
    const shell = front("components/AppShell.tsx");
    assert(
      shell.includes('to="/mi-perfil/contrasena"'),
      "el menú lateral tiene la entrada «Cambiar contraseña»"
    );
    const pantalla = front("pages/MiContrasena.tsx");
    assert(
      pantalla.includes('"/auth/mi-contrasena"'),
      "la pantalla llama al endpoint que el backend monta"
    );
    assert(
      (pantalla.match(/type="password"/g) ?? []).length === 3,
      "la pantalla pide las tres: actual, nueva y confirmación"
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(ok ? "\nTodo OK." : "\nHAY FALLOS.");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
