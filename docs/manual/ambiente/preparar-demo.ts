/**
 * PREPARA «Clinica Demo Vetline» EN LA BASE DE ESTA SESION.
 *
 * No es codigo de la aplicacion: es la herramienta con la que la sesion
 * del manual deja su ambiente listo para capturar pantallas. Corre solo
 * contra la base `vetplatform_manual` (se niega si no), y se copia al
 * contenedor para correrla:
 *
 *   docker exec -i vetplatform-manual-backend-1 sh -c \
 *     'cat > /tmp/preparar-demo.ts' < docs/manual/ambiente/preparar-demo.ts
 *   docker exec vetplatform-manual-backend-1 npx ts-node --transpile-only /tmp/preparar-demo.ts
 *
 * Se copia a /tmp y no a /app porque /app es el repositorio montado: un
 * .ts ahi adentro seria un archivo nuevo en `backend/`, y esta sesion no
 * toca el codigo de la aplicacion.
 *
 * QUE HACE, y es re-corrible (correrlo dos veces deja lo mismo):
 *
 *   1. Renombra la clinica de demostracion a «Clinica Demo Vetline».
 *      Es la que ya trae cuatro anos de historial inventado por
 *      `npm run demo:historial` (70 duenos, 104 pacientes, 3 209 citas),
 *      y `tenants.es_demostracion` ya esta en true. El nombre importa
 *      porque sale en cada captura del manual.
 *   2. Deja los siete modulos habilitados.
 *   3. Crea UNA PERSONA POR ROL con el camino real del sistema —la
 *      invitacion por correo y su aceptacion— para que el usuario de
 *      Keycloak, la persona, sus roles y sus agentes queden como quedan
 *      los de una clinica de verdad. Ninguna credencial de un usuario
 *      que ya existia se toca.
 */
const { pool } = require("/app/src/db");
const { crearInvitacion } = require("/app/src/invitaciones");
const { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } = require("/app/src/keycloakAdmin");

const NOMBRE_CLINICA = "Clinica Demo Vetline";
const API = process.env.API_URL ?? "http://localhost:4000/api";
export const CLAVE = "ManualDemo2026!";

/**
 * EL EQUIPO DE LA CLINICA DE DEMOSTRACION. Nombres costarricenses
 * inventados —ninguno sale de Medicavet ni de ningun cliente— y un
 * correo del dominio de demostracion, que es el que el prompt 21c deja
 * reservado para esto.
 */
const EQUIPO: Array<{
  rol: string;
  nombre: string;
  correo: string;
  colegiatura?: string;
}> = [
  { rol: "admin_clinica", nombre: "Marcela Soto Quesada", correo: "manual.admin@demo.vetlineai.com" },
  { rol: "medico", nombre: "Dra. Lucia Ramirez Mora", correo: "manual.medico@demo.vetlineai.com", colegiatura: "VET-4821" },
  { rol: "recepcion", nombre: "Karla Jimenez Alfaro", correo: "manual.recepcion@demo.vetlineai.com" },
  { rol: "caja", nombre: "Esteban Vargas Leon", correo: "manual.caja@demo.vetlineai.com" },
  { rol: "farmacia", nombre: "Natalia Brenes Umana", correo: "manual.farmacia@demo.vetlineai.com" },
  { rol: "asistente", nombre: "Diego Chaves Rojas", correo: "manual.asistente@demo.vetlineai.com" },
  { rol: "estetica", nombre: "Paola Mendez Solis", correo: "manual.estetica@demo.vetlineai.com" },
  { rol: "contador", nombre: "Rodolfo Arias Castro", correo: "manual.contador@demo.vetlineai.com" },
];

const MODULOS = ["expediente", "inventario", "ventas", "facturacion", "crm", "finanzas", "app_cliente"];

async function main() {
  // LA GUARDA. Esta herramienta escribe sobre una clinica entera; si
  // apuntara a la base de otra sesion, la cambiaria sin avisar.
  const base = (await pool.query("SELECT current_database() AS d")).rows[0].d;
  if (base !== "vetplatform_manual") {
    throw new Error(`esta herramienta solo corre contra vetplatform_manual, no contra ${base}`);
  }

  const demo = await pool.query(
    "SELECT id, nombre FROM tenants WHERE es_demostracion ORDER BY creado_en LIMIT 1"
  );
  if (demo.rowCount === 0) {
    throw new Error("ninguna clinica esta marcada como de demostracion (tenants.es_demostracion)");
  }
  const tenantId: string = demo.rows[0].id;
  console.log(`clinica de demostracion: ${demo.rows[0].nombre} (${tenantId})`);

  if (demo.rows[0].nombre !== NOMBRE_CLINICA) {
    await pool.query("UPDATE tenants SET nombre = $1 WHERE id = $2", [NOMBRE_CLINICA, tenantId]);
    console.log(`renombrada a «${NOMBRE_CLINICA}»`);
  } else {
    console.log("el nombre ya era el correcto");
  }

  // LA SUSCRIPCION DE LA CLINICA DE DEMOSTRACION. Venia en «suspendida»
  // y con cinco cupos de medico, los cinco ocupados: por eso la
  // invitacion de la medica del manual no entraba («sin_cupo»). Se pasa
  // al plan interno —99 medicos, sin vencimiento, el que existe
  // justamente para las clinicas de la casa— con un periodo que no se
  // vence durante la escritura del manual.
  const planInterno = await pool.query("SELECT id FROM planes WHERE codigo = 'interno'");
  if (planInterno.rowCount === 0) throw new Error("no existe el plan 'interno' en esta base");
  await pool.query(
    `UPDATE suscripciones
        SET plan_id = $2, estado = 'activa',
            medicos_contratados = 99, agentes_contratados = 10,
            periodo_inicio = date_trunc('month', now()),
            periodo_fin = date_trunc('month', now()) + interval '10 years',
            proximo_cobro_en = date_trunc('month', now()) + interval '10 years',
            cobro_intento_desde = NULL, periodos_suspendida_consecutivos = 0
      WHERE tenant_id = $1 AND estado NOT IN ('cancelada','finalizada')`,
    [tenantId, planInterno.rows[0].id]
  );
  await pool.query("UPDATE tenants SET estado_suscripcion = 'activa' WHERE id = $1", [tenantId]);
  // Una invitacion pendiente tambien consume cupo; las que quedaron de
  // corridas anteriores de esta misma herramienta se cancelan.
  await pool.query(
    `UPDATE invitaciones_medico SET estado = 'cancelada'
      WHERE tenant_id = $1 AND estado = 'pendiente' AND email LIKE 'manual.%@demo.vetlineai.com'`,
    [tenantId]
  );
  console.log("suscripcion: plan interno, activa, 99 cupos de medico");

  for (const m of MODULOS) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1, $2, 'habilitado')
       ON CONFLICT (tenant_id, modulo) DO UPDATE SET estado = 'habilitado'`,
      [tenantId, m]
    );
  }
  console.log(`modulos habilitados: ${MODULOS.join(", ")}`);

  for (const p of EQUIPO) {
    const ya = await pool.query(
      "SELECT id, keycloak_user_id FROM personas WHERE email = $1",
      [p.correo]
    );
    if (ya.rowCount! > 0 && ya.rows[0].keycloak_user_id) {
      console.log(`[ya estaba] ${p.rol.padEnd(14)} ${p.correo}`);
      continue;
    }
    // Un resto a medias (persona sin usuario, o usuario sin persona) se
    // limpia antes de volver a invitar: son SOLO las personas de esta
    // herramienta, nunca las que ya vivian en la clinica.
    if (ya.rowCount! > 0) await pool.query("DELETE FROM personas WHERE id = $1", [ya.rows[0].id]);
    const kcSuelto = await buscarUsuarioKeycloakPorEmail(p.correo);
    if (kcSuelto) await eliminarUsuarioKeycloak(kcSuelto);

    const inv = await crearInvitacion(pool, tenantId, NOMBRE_CLINICA, null, p.correo, p.nombre, [p.rol]);
    if (!inv.ok) {
      console.log(`[FALLO] ${p.rol}: no se pudo invitar (${inv.motivo})`);
      continue;
    }
    const resp = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: p.nombre, colegiatura: p.colegiatura, password: CLAVE }),
    });
    const cuerpo: any = await resp.json();
    if (!cuerpo.access_token) {
      console.log(`[FALLO] ${p.rol}: la invitacion no se pudo aceptar (${cuerpo.error ?? resp.status})`);
      continue;
    }
    console.log(`[creada ] ${p.rol.padEnd(14)} ${p.correo}`);
  }

  // EL CORREO, DADO POR VERIFICADO. Una persona recien invitada tiene
  // el correo sin confirmar, y mientras lo esta el marco pinta una
  // banda azul arriba de TODAS las pantallas («Verifique su correo. Le
  // mandamos un enlace a…»). Esa banda saldria en cada captura del
  // manual y no es parte de ninguna de las pantallas que se explican.
  // Es el mismo estado al que llega una persona que abre el enlace del
  // correo, solo que sin correo: en esta base no sale ninguno.
  const verificados = await pool.query(
    `UPDATE personas SET correo_verificado_en = now(), token_verificacion_correo = NULL
      WHERE email LIKE 'manual.%@demo.vetlineai.com' AND correo_verificado_en IS NULL`
  );
  console.log(`correos dados por verificados: ${verificados.rowCount}`);

  // LOS AGENTES DE LA MEDICA. Un medico nace sin agentes asignados —la
  // pantalla se los da desde Administracion › Personas › Agentes de IA—
  // y sin ellos el area de trabajo clinica queda con el aviso de
  // «Todavia no tiene agentes asignados», que no sirve para capturar.
  // Se le asignan todos los que la clinica tiene habilitados.
  const asignados = await pool.query(
    `INSERT INTO medico_agente (persona_id, agente_id)
     SELECT p.id, ta.agente_id
       FROM personas p
       JOIN tenant_agentes ta ON ta.tenant_id = p.tenant_id AND ta.estado = 'habilitado'
      WHERE p.email = 'manual.medico@demo.vetlineai.com'
     ON CONFLICT (persona_id, agente_id) DO NOTHING`
  );
  console.log(`agentes asignados a la medica del manual: ${asignados.rowCount} nuevos`);

  const equipo = await pool.query(
    `SELECT p.nombre, p.email, (SELECT string_agg(pr.rol, ',') FROM persona_roles pr WHERE pr.persona_id = p.id) AS roles
       FROM personas p WHERE p.tenant_id = $1 AND p.email LIKE 'manual.%@demo.vetlineai.com' ORDER BY p.email`,
    [tenantId]
  );
  console.log("\nEquipo del manual:");
  for (const r of equipo.rows) console.log(`  ${r.email.padEnd(42)} ${String(r.roles).padEnd(14)} ${r.nombre}`);
  console.log(`\nClave de todos: ${CLAVE}`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
