// Punto 20 — una clínica que contrata SOLO Vetline Ai conserva todo lo
// que Vetline Ai hacía antes de que existiera Vetline Clinic.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_vetline_ai_solo.ts
//
// SIN --transpile-only. Entra en `antes-del-despliegue`.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// En producción hay clínicas así: **VetGlobal no tiene ningún módulo de
// Clinic habilitado**, y Medicavet tampoco los tenía hasta hace unos
// días. Vetline Clinic se construyó encima del mismo backend y la misma
// base, y cada módulo nuevo —caja, inventario, finanzas, facturación,
// CRM— agregó `requiereModulo(...)` en su router.
//
// El riesgo no es que un módulo nuevo se vea de más: es que algo de
// Vetline Ai **pase a depender** de un módulo que esa clínica no
// contrató. Una llamada que ayer devolvía 200 y hoy devuelve 403
// MODULO_NO_HABILITADO deja a la clínica sin lo que paga, y el síntoma
// aparece en su pantalla, no acá.
//
// ---------------------------------------------------------------------
// CÓMO LO COMPRUEBA
// ---------------------------------------------------------------------
//
// Con una clínica de prueba **sin una sola fila en `tenant_modulos`** y
// dos sesiones reales —un médico y una administradora, con token de
// Keycloak de verdad, igual que `verificar_acceso_por_rol`—:
//
//   1. **lo de Vetline Ai responde**: ningún endpoint suyo contesta 403
//      por módulo. Se mira el `code`, no el número: un 403 por permiso
//      es otra cosa y no se confunde con este;
//   2. **lo de Clinic contesta 403 `MODULO_NO_HABILITADO`**: si un
//      módulo dejara de gatearse, esta mitad lo dice;
//   3. **el menú no ofrece nada de Clinic**: se lee `AppShell.tsx` y se
//      exige que toda opción de un área de Clinic declare su `modulo`.
//      Sin eso, la opción se muestra siempre y la clínica ve una
//      pantalla que su plan no incluye.
//
// La tercera es estática a propósito: el menú es una lista en el código,
// y leerla es más barato y más completo que abrir un navegador.
// ---------------------------------------------------------------------

import { readFileSync } from "fs";
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } from "../keycloakAdmin";
import { MODULOS } from "../tenantModulos";
import { actualizarAccesosMedico } from "../medicoAgente";
import { conAlcanceTenant } from "../alcanceTenant";

const API = process.env.API_URL ?? "http://localhost:4000/api";
const FRONT = "/app/frontend-src";
const PREFIJO = "probe-ai-solo";
const CLAVE = "ProbeAiSolo2026!";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/**
 * Lo que Vetline Ai tiene que seguir contestando sin ningún módulo.
 *
 * Son las siete capacidades que el prompt nombra, con el endpoint real
 * que las sirve. `quien` dice con qué sesión se llama: el médico ve su
 * área de trabajo, la administradora ve el plan y el consumo.
 */
const DE_VETLINE_AI: Array<{ ruta: string; quien: "medico" | "admin"; que: string }> = [
  { ruta: "/auth/me", quien: "medico", que: "la sesión del médico" },
  { ruta: "/auth/me", quien: "admin", que: "la sesión de la administradora" },
  { ruta: "/workspace/agentes", quien: "medico", que: "los agentes asignados al médico" },
  // EL AGENTE VA EN LA RUTA: `{agente}` se reemplaza con el id del
  // agente asignado al médico de prueba. Sin él la ruta contesta 400, y
  // un 400 no demuestra que los casos funcionen.
  { ruta: "/workspace/casos?agenteId={agente}", quien: "medico", que: "los casos del médico" },
  { ruta: "/workspace/consumo", quien: "medico", que: "su consumo de IA" },
  { ruta: "/workspace/pacientes", quien: "medico", que: "sus pacientes en el área de trabajo" },
  { ruta: "/propietarios?buscar=a", quien: "medico", que: "la búsqueda de clientes" },
  { ruta: "/pacientes?buscar=a", quien: "medico", que: "la búsqueda de pacientes" },
  { ruta: "/razas?especie=canina", quien: "medico", que: "el catálogo de razas" },
  { ruta: "/medicamentos?buscar=a", quien: "medico", que: "el vademécum" },
  { ruta: "/notificaciones", quien: "medico", que: "la campana de avisos" },
  { ruta: "/admin/medicos", quien: "admin", que: "los médicos de la clínica" },
  { ruta: "/admin/agentes", quien: "admin", que: "la asignación de agentes" },
  { ruta: "/admin/plan-consumo", quien: "admin", que: "el plan y el consumo de IA" },
  { ruta: "/admin/estado-suscripcion", quien: "admin", que: "el estado de la suscripción" },
  { ruta: "/admin/cupos", quien: "admin", que: "los cupos de médicos del plan" },
  { ruta: "/chat/conversaciones", quien: "medico", que: "el chat del equipo" },
  { ruta: "/planes", quien: "admin", que: "el catálogo de planes" },
  { ruta: "/pagos/metodos", quien: "admin", que: "el medio de pago" },
  { ruta: "/pagos/paquetes-recarga", quien: "admin", que: "los paquetes de recarga" },
  { ruta: "/pagos/recargas", quien: "admin", que: "el historial de recargas" },
];

/**
 * Lo que SÍ tiene que estar cerrado, y con su motivo explícito.
 *
 * Esta mitad no es decorativa: sin ella, el verificador pasaría igual
 * el día que alguien le saque el `requiereModulo` a un router entero.
 */
const DE_CLINIC: Array<{ ruta: string; quien: "medico" | "admin"; que: string }> = [
  { ruta: "/ventas/cuentas", quien: "admin", que: "la caja" },
  { ruta: "/inventario/productos", quien: "admin", que: "el inventario" },
  { ruta: "/finanzas/gastos", quien: "admin", que: "las finanzas" },
  { ruta: "/facturacion/comprobantes", quien: "admin", que: "la facturación electrónica" },
  { ruta: "/crm/bandeja", quien: "admin", que: "la bandeja del CRM" },
];

/** Las áreas del menú que son de Vetline Clinic y necesitan su módulo. */
const AREAS_DE_CLINIC = [
  "/ventas",
  "/inventario",
  "/facturacion",
  "/finanzas",
  "/crm",
  "/compras",
  "/fidelizacion",
];

async function limpiar() {
  for (const quien of ["medico", "admin"]) {
    const id = await buscarUsuarioKeycloakPorEmail(`${PREFIJO}-${quien}@probe.test`);
    if (id) await eliminarUsuarioKeycloak(id);
  }
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function sesion(
  tenantId: string,
  quien: "medico" | "admin",
  rol: string
): Promise<string> {
  const inv = await crearInvitacion(
    pool,
    tenantId,
    `${PREFIJO} clínica`,
    null,
    `${PREFIJO}-${quien}@probe.test`,
    `Prueba ${quien}`,
    [rol]
  );
  if (!inv.ok) throw new Error(`no se pudo invitar a ${quien}: ${inv.motivo}`);
  const aceptar = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      nombre: `Prueba ${quien}`,
      colegiatura: quien === "medico" ? "VET-AI-SOLO" : undefined,
      password: CLAVE,
    }),
  });
  const cuerpo = (await aceptar.json()) as { access_token?: string; error?: string };
  if (!cuerpo.access_token) throw new Error(`sin token para ${quien}: ${cuerpo.error}`);
  return cuerpo.access_token;
}

async function llamar(ruta: string, token: string): Promise<{ estado: number; code: string | null }> {
  const r = await fetch(`${API}${ruta}`, { headers: { Authorization: `Bearer ${token}` } });
  let code: string | null = null;
  try {
    const j = (await r.json()) as { code?: string };
    code = j?.code ?? null;
  } catch {
    code = null;
  }
  return { estado: r.status, code };
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_vetline_ai_solo");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  // LA CLÍNICA TIENE SU SUSCRIPCIÓN, como cualquier clínica de verdad.
  //
  // Se descubrió corriendo esta prueba: sin ella, `/admin/plan-consumo`,
  // `/admin/cupos` y `/workspace/consumo` contestan 404 «no se encontró
  // la suscripción». Eso NO es un defecto del producto —una clínica sin
  // suscripción no existe— pero una prueba que lo acepte como «pasó» no
  // prueba nada.
  const plan = await pool.query<{ id: string }>(
    `SELECT id FROM planes WHERE activo ORDER BY orden LIMIT 1`
  );
  const suscripcionId = (
    await pool.query<{ id: string }>(
      `INSERT INTO suscripciones
         (tenant_id, plan_id, precio_pactado_usd, credito_pactado_usd, medicos_contratados,
          estado, periodo_inicio, periodo_fin)
       VALUES ($1,$2,49,10,2,'activa', date_trunc('month', now()),
               date_trunc('month', now()) + interval '1 month')
       RETURNING id`,
      [tenantId, plan.rows[0].id]
    )
  ).rows[0].id;
  await pool.query(`UPDATE tenants SET suscripcion_id = $2 WHERE id = $1`, [
    tenantId,
    suscripcionId,
  ]);

  // NI UNA FILA EN `tenant_modulos`. Es el estado real de VetGlobal en
  // producción, y es lo que hace de esto una prueba y no un simulacro.
  const cuantos = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM tenant_modulos WHERE tenant_id = $1`,
    [tenantId]
  );
  assert(cuantos.rows[0].n === "0", "la clínica de prueba no tiene ningún módulo de Clinic");

  try {
    const tokens = {
      medico: await sesion(tenantId, "medico", "medico"),
      admin: await sesion(tenantId, "admin", "admin_clinica"),
    };

    // EL AGENTE DEL MÉDICO, por el camino real.
    //
    // La asignación automática existe SOLO para el médico que registra
    // la clínica (`asignarAgenteAlRegistrante`, y está documentado así):
    // al médico que entra por invitación se lo asigna el administrador.
    // La primera versión de esta prueba daba por hecho lo contrario y
    // falló —correctamente— con cero agentes.
    //
    // Así que acá se habilita un agente en la clínica y se le asigna al
    // médico con la misma función que usa la pantalla del administrador.
    const agenteId = (
      await pool.query<{ id: string }>(
        `SELECT id FROM agentes WHERE estado = 'activo' ORDER BY nombre LIMIT 1`
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO tenant_agentes (tenant_id, agente_id, estado)
       VALUES ($1,$2,'habilitado') ON CONFLICT DO NOTHING`,
      [tenantId, agenteId]
    );
    const medicoId = (
      await pool.query<{ id: string }>(
        `SELECT id FROM personas WHERE tenant_id = $1 AND email = $2`,
        [tenantId, `${PREFIJO}-medico@probe.test`]
      )
    ).rows[0].id;
    await conAlcanceTenant(tenantId, (db) =>
      actualizarAccesosMedico(db, medicoId, [{ agenteId, habilitado: true }])
    );
    const asignados = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM medico_agente WHERE persona_id = $1 AND habilitado`,
      [medicoId]
    );
    assert(
      asignados.rows[0].n === "1",
      "el administrador le asigna su agente al médico, sin ningún módulo de Clinic",
      asignados.rows[0].n
    );

    // =================================================================
    console.log("\n1. Vetline Ai responde, sin un solo módulo");
    // =================================================================
    for (const e of DE_VETLINE_AI) {
      const r = await llamar(e.ruta.replace("{agente}", agenteId), tokens[e.quien]);
      // EL CRITERIO ES EL `code`, NO EL NÚMERO. Un 404 de un recurso que
      // no existe en una clínica vacía es correcto; lo que no puede
      // pasar es que el módulo sea el que cierra la puerta.
      assert(
        r.code !== "MODULO_NO_HABILITADO",
        `${e.que} (${e.ruta}) no depende de ningún módulo de Clinic`,
        `${r.estado}${r.code ? " " + r.code : ""}`
      );
      // Y ADEMÁS TIENE QUE EXISTIR Y FUNCIONAR.
      //
      // EL 404 NO PASA, y esto es lo que esta prueba aprendió de sí
      // misma: la primera versión listaba `/admin/consumo`,
      // `/admin/suscripcion`, `/informes` y `/recetas`, que no son rutas
      // de este backend. Las cuatro contestaban 404 «no existe» y las
      // cuatro aserciones daban OK sin haber probado nada. Un endpoint
      // que no está no puede demostrar que Vetline Ai sigue entero.
      assert(
        r.estado >= 200 && r.estado < 400,
        `${e.que} responde de verdad (ni 404 ni 500)`,
        r.estado
      );
    }

    // =================================================================
    console.log("\n2. Y lo de Clinic sigue cerrado, con su motivo");
    // =================================================================
    for (const e of DE_CLINIC) {
      const r = await llamar(e.ruta, tokens[e.quien]);
      assert(
        r.estado === 403 && r.code === "MODULO_NO_HABILITADO",
        `${e.que} (${e.ruta}) contesta 403 MODULO_NO_HABILITADO`,
        `${r.estado} ${r.code ?? "sin code"}`
      );
    }

    // =================================================================
    console.log("\n3. El menú no ofrece nada que la clínica no tenga");
    // =================================================================
    const fuente = readFileSync(`${FRONT}/components/AppShell.tsx`, "utf8");
    const desde = fuente.indexOf("const GRUPOS: Grupo[] = [");
    const hasta = fuente.indexOf("\n];", desde);
    assert(desde !== -1 && hasta !== -1, "se encontró el bloque GRUPOS del menú");
    const bloque = fuente.slice(desde, hasta);

    const opciones = bloque.split(/\bto:\s*"/).slice(1);
    const sinModulo: string[] = [];
    let deClinic = 0;
    for (const parte of opciones) {
      const ruta = parte.slice(0, parte.indexOf('"'));
      if (!AREAS_DE_CLINIC.some((a) => ruta === a || ruta.startsWith(`${a}/`))) continue;
      deClinic += 1;
      if (!/\bmodulo:\s*"/.test(parte)) sinModulo.push(ruta);
    }
    assert(deClinic > 0, "el menú tiene opciones de Vetline Clinic que revisar", deClinic);
    assert(
      sinModulo.length === 0,
      "todas las opciones de Clinic del menú declaran su módulo: sin módulo, no se muestran",
      sinModulo.length === 0 ? "" : sinModulo.join(", ")
    );

    // Y la lista de módulos del backend es la misma que el menú puede
    // pedir: un `modulo:` que no exista se mostraría siempre.
    const pedidos = [...bloque.matchAll(/\bmodulo:\s*"([a-z_]+)"/g)].map((m) => m[1]);
    const inventados = [...new Set(pedidos)].filter(
      (m) => !(MODULOS as readonly string[]).includes(m)
    );
    assert(
      inventados.length === 0,
      "y ningún módulo del menú está inventado: todos existen en el backend",
      inventados.join(", ")
    );

    // =================================================================
    console.log("\n4. La entrada de la clínica sin módulos");
    // =================================================================
    //
    // `pantallasDisponibles` decide a dónde puede entrar cada quien. Con
    // cero módulos no puede ofrecer «Inicio»: esa pantalla resume caja,
    // inventario y agenda, y sin módulos muestra una pantalla de ceros.
    const entrada = readFileSync(`${FRONT}/lib/pantallaDeEntrada.ts`, "utf8");
    assert(
      /if \(quien\.modulos\.length > 0\) lista\.push\(\{ ruta: "\/inicio"/.test(entrada),
      "«Inicio» solo se ofrece cuando hay algún módulo: sin ellos no hay nada que resumir"
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${ok ? "TODO BIEN" : "HAY FALLAS"} (${total} aserciones)`);
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
