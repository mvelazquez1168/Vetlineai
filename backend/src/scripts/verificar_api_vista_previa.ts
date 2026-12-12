// Verificador: LAS RUTAS DE «LO QUE SE ENVIARÍA», POR HTTP
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_api_vista_previa.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// POR QUÉ POR HTTP Y NO LLAMANDO A LA FUNCIÓN
// ---------------------------------------------------------------------
//
// Porque lo que puede estar mal no es el cálculo —eso lo cubre
// `verificar_tope_y_vista_previa.ts`— sino todo lo que hay entre el
// navegador y el cálculo: que la ruta exista, que no la trague el
// comodín `/:fuente/:id/contenido` que está en el mismo router, que el
// permiso sea el que corresponde, y que el envío de prueba pida
// `clinica.configurar` y no `cliente.ver`.
//
// Es el mismo defecto que costó una corrida el 27 de noviembre: catorce
// routers que dejaban afuera a los seis roles nuevos. Un verificador que
// llama a la función nunca lo habría visto.
//
// USA USUARIOS DESECHABLES DE KEYCLOAK y los borra al final. No toca
// ninguna cuenta existente.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import {
  crearUsuarioKeycloak,
  eliminarUsuarioKeycloak,
  obtenerTokenParaUsuario,
} from "../keycloakAdmin";

const SUFIJO = String(process.pid);
const PASSWORD = "VerifVistaPrevia!2026";
const BASE = process.env.BASE_API ?? "http://localhost:4000/api";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function pedir(
  ruta: string,
  token: string,
  opciones?: { metodo?: string; cuerpo?: unknown }
): Promise<{ estado: number; json: Record<string, unknown> }> {
  const r = await fetch(`${BASE}${ruta}`, {
    method: opciones?.metodo ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(opciones?.cuerpo ? { "Content-Type": "application/json" } : {}),
    },
    body: opciones?.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined,
  });
  const texto = await r.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(texto) as Record<string, unknown>;
  } catch {
    json = { _noEraJson: texto.slice(0, 200) };
  }
  return { estado: r.status, json };
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_api_vista_previa");

  const emailAdmin = `verif.vp.admin.${SUFIJO}@vetlineai-test.com`;
  const emailMedico = `verif.vp.medico.${SUFIJO}@vetlineai-test.com`;
  let tenantId = "";
  let kcAdmin = "";
  let kcMedico = "";
  let propietarioId = "";

  try {
    const t = await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, zona_horaria, email, pais_codigo, telefono)
       VALUES ($1,'activa','America/Costa_Rica',$2,'CR','2222-3333') RETURNING id`,
      [`Clinica Verif VP ${SUFIJO}`, `clinica.vp.${SUFIJO}@vetlineai-test.com`]
    );
    tenantId = t.rows[0].id;
    for (const modulo of ["expediente", "crm"]) {
      await pool.query(
        `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
         ON CONFLICT DO NOTHING`,
        [tenantId, modulo]
      );
    }

    kcAdmin = await crearUsuarioKeycloak({
      email: emailAdmin,
      nombreCompleto: `Admin Verif VP ${SUFIJO}`,
      password: PASSWORD,
      tenantId,
      rol: "ADMIN",
    });
    kcMedico = await crearUsuarioKeycloak({
      email: emailMedico,
      nombreCompleto: `Dr. Verif VP ${SUFIJO}`,
      password: PASSWORD,
      tenantId,
      rol: "VETERINARIO",
    });
    await pool.query(
      `INSERT INTO personas
         (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica, keycloak_user_id)
       VALUES ($1,'Admin Verif VP',$2,'x',false,true,$3)`,
      [tenantId, emailAdmin, kcAdmin]
    );
    await pool.query(
      `INSERT INTO personas
         (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica, keycloak_user_id,
          colegiatura)
       VALUES ($1,'Dr. Verif VP',$2,'x',true,false,$3,$4)`,
      [tenantId, emailMedico, kcMedico, `COL-VP-${SUFIJO}`]
    );

    // UN CLIENTE CON UNA DOSIS PENDIENTE, para que la cola tenga algo.
    await conAlcanceTenant(tenantId, async (db) => {
      const p = await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
         VALUES ($1,'Rosa Jiménez',$2,'8888-0000') RETURNING id`,
        [tenantId, `rosa.${SUFIJO}@vetlineai-test.com`]
      );
      propietarioId = p.rows[0].id;
      const m = await db.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Nube','canino',$3) RETURNING id`,
        [tenantId, propietarioId, 970000 + (process.pid % 10000)]
      );
      // La próxima dosis cae dentro de la ventana de aviso contada desde
      // hoy: así la cola la toma corra cuando corra este arnés.
      await db.query(
        `INSERT INTO cuidados_preventivos
           (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
            vacuna, historico, origen_sistema, confianza)
         VALUES ($1,$2,'vacunacion', current_date - interval '365 days',
                 current_date + interval '2 days','RABIA',true,'probe','confirmada')`,
        [tenantId, m.rows[0].id]
      );
    });

    const tokenAdmin = (await obtenerTokenParaUsuario(emailAdmin, PASSWORD)).access_token;
    const tokenMedico = (await obtenerTokenParaUsuario(emailMedico, PASSWORD)).access_token;

    // =================================================================
    console.log("\n1. La lista responde, y trae al cliente de la cola");
    // =================================================================
    const lista = await pedir("/envios/vista-previa", tokenAdmin);
    assert(lista.estado === 200, "GET /envios/vista-previa responde 200", lista.estado);
    const filas = (lista.json.filas ?? []) as Array<Record<string, unknown>>;
    assert(
      filas.some((f) => f.propietarioId === propietarioId),
      "y Rosa Jiménez está en la lista",
      filas.length
    );
    assert(
      typeof (lista.json.interruptores as Record<string, unknown>)?.vacunacionActivo === "boolean",
      "la respuesta publica los interruptores de Notificaciones"
    );
    assert(
      typeof (lista.json.tope as Record<string, unknown>)?.diasEntreMensajes === "number",
      "y el tope de frecuencia vigente"
    );

    // LA RUTA NO LA TRAGA EL COMODÍN del mismo router. Si
    // `/:fuente/:id/contenido` estuviera declarado antes, «vista-previa»
    // entraría como `fuente` y la respuesta sería otra cosa.
    assert(
      !("motivoSinContenido" in lista.json),
      "la ruta no la atrapó el comodín /:fuente/:id/contenido"
    );

    // =================================================================
    console.log("\n2. El mensaje con las variables puestas");
    // =================================================================
    const msg = await pedir(`/envios/vista-previa/${propietarioId}/mensaje`, tokenAdmin);
    assert(msg.estado === 200, "GET .../mensaje responde 200", msg.estado);
    assert(
      typeof msg.json.html === "string" && (msg.json.html as string).includes("Rosa"),
      "y el correo trae el nombre del cliente"
    );
    assert(
      typeof msg.json.html === "string" && (msg.json.html as string).includes("Nube"),
      "y el de su mascota"
    );

    const inventado = await pedir(
      "/envios/vista-previa/00000000-0000-0000-0000-000000000000/mensaje",
      tokenAdmin
    );
    assert(
      inventado.estado === 404,
      "un cliente que no está en la cola da 404 con su explicación, no un 500",
      inventado.estado
    );

    // =================================================================
    console.log("\n3. Los permisos: ver es una cosa, mandar es otra");
    // =================================================================
    const verComoMedico = await pedir("/envios/vista-previa", tokenMedico);
    assert(
      verComoMedico.estado === 200,
      "el médico puede VER la lista (cliente.ver)",
      verComoMedico.estado
    );

    const pruebaComoMedico = await pedir(
      `/envios/vista-previa/${propietarioId}/prueba`,
      tokenMedico,
      { metodo: "POST", cuerpo: { a: `clinica.vp.${SUFIJO}@vetlineai-test.com` } }
    );
    assert(
      pruebaComoMedico.estado === 403,
      "pero NO puede mandar la prueba: eso pide clinica.configurar",
      pruebaComoMedico.estado
    );

    const pruebaAUnCliente = await pedir(
      `/envios/vista-previa/${propietarioId}/prueba`,
      tokenAdmin,
      { metodo: "POST", cuerpo: { a: "alguien@gmail.com" } }
    );
    assert(
      pruebaAUnCliente.estado === 400 &&
        String(pruebaAUnCliente.json.motivo ?? "").includes("casilla nuestra"),
      "y a una dirección cualquiera el servidor se niega, con el motivo escrito",
      pruebaAUnCliente.json.motivo
    );

    const pruebaALaClinica = await pedir(
      `/envios/vista-previa/${propietarioId}/prueba`,
      tokenAdmin,
      { metodo: "POST", cuerpo: { a: `clinica.vp.${SUFIJO}@vetlineai-test.com` } }
    );
    assert(
      pruebaALaClinica.estado === 200 && pruebaALaClinica.json.enviado === true,
      "al correo de la clínica sí, y en local queda simulado",
      pruebaALaClinica.json
    );

    // =================================================================
    console.log("\n4. La planilla sale como planilla");
    // =================================================================
    const xlsx = await fetch(`${BASE}/envios/vista-previa.xlsx`, {
      headers: { Authorization: `Bearer ${tokenAdmin}` },
    });
    assert(xlsx.status === 200, "GET /envios/vista-previa.xlsx responde 200", xlsx.status);
    assert(
      (xlsx.headers.get("content-type") ?? "").includes("spreadsheetml"),
      "con el tipo de contenido de Excel",
      xlsx.headers.get("content-type")
    );
    const bytes = Buffer.from(await xlsx.arrayBuffer());
    // UN .XLSX ES UN ZIP: empieza con «PK». Comprobar el tamaño no
    // alcanza —una página de error también pesa—.
    assert(
      bytes.length > 1000 && bytes[0] === 0x50 && bytes[1] === 0x4b,
      "y el archivo es un xlsx de verdad, no una página de error",
      `${bytes.length} bytes`
    );

    console.log(`\n${ok ? "TODO BIEN" : "HAY FALLOS"} — ${total} aserciones`);
  } finally {
    if (kcAdmin) await eliminarUsuarioKeycloak(kcAdmin).catch(() => undefined);
    if (kcMedico) await eliminarUsuarioKeycloak(kcMedico).catch(() => undefined);
    if (tenantId) await pool.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
    await pool.end();
  }
  if (!ok) process.exit(1);
}

void main();
