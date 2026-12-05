// Verificador de los AGENTES DE IA POR MÉDICO (regresión del 2026-12-01).
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_agentes_por_medico.ts
//
// SIN --transpile-only. VA POR LA RED, con un administrador real de
// Keycloak y los mismos endpoints que usa la pantalla.
//
// QUÉ PASÓ, con el dato comprobado en la base antes de escribir nada:
// en All Pets hay tres agentes activos y la Dra. Demo tiene CERO filas
// en `medico_agente`. Vetline Ai le quedaba inutilizable, con un
// mensaje que la mandaba a «Gestión de Médicos», una pantalla que el
// prompt 04 reemplazó.
//
// LA FUNCIÓN NO SE HABÍA PERDIDO: estaba en la pestaña «Invitaciones»,
// dentro de una columna «Especialidades», detrás de un texto que decía
// «Gestionar accesos» solo cuando el médico no tenía ninguno. Nadie la
// iba a encontrar ahí.
//
// LO QUE SE PRUEBA:
//
//   1. El personal trae `es_medico`, que es lo que decide a quién se le
//      pueden asignar agentes. No estaba en la respuesta.
//   2. Habilitar un agente por HTTP y que el ÁREA DE TRABAJO del médico
//      lo vea —con SU token, no con el del administrador—.
//   3. Quitarlo y que desaparezca, sin volver a iniciar sesión.
//   4. La tarjeta del agente dice a QUIÉNES está asignado, y el conteo
//      no cuenta los deshabilitados.
//   5. EL PLAN DE CUPOS ILIMITADOS (5 de diciembre). Medicavet no podía
//      habilitar NINGÚN agente: la pantalla decía «0 de ∞ agentes en
//      uso» y no dibujaba ni el botón ni una tarjeta para agregar,
//      porque las tarjetas salían de
//      `Array.from({ length: cupos.agentesDisponibles })` y con cupos
//      ilimitados ese valor es `null`, no un número.
//
//      Se prueba de los dos lados: que el backend DEJE habilitar sin
//      tope, y que la pantalla no vuelva a depender de que el cupo sea
//      un número.

import { readFileSync } from "fs";
import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearInvitacion } from "../invitaciones";
import { buscarUsuarioKeycloakPorEmail, eliminarUsuarioKeycloak } from "../keycloakAdmin";

const API = process.env.API_URL ?? "http://localhost:4000/api";
const PREFIJO = "probe-agentes-medico";
const ADMIN = `${PREFIJO}-admin@probe.test`;
const MEDICA = `${PREFIJO}-medica@probe.test`;

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total++;
  console.log(`  ${cond ? "OK   " : "FALLO"}  ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function pedir(
  token: string,
  ruta: string,
  opciones: { metodo?: string; cuerpo?: unknown } = {}
): Promise<{ estado: number; cuerpo: Record<string, unknown> }> {
  const r = await fetch(`${API}${ruta}`, {
    method: opciones.metodo ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(opciones.cuerpo ? { "Content-Type": "application/json" } : {}),
    },
    body: opciones.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined,
  });
  let cuerpo: Record<string, unknown> = {};
  try {
    cuerpo = (await r.json()) as Record<string, unknown>;
  } catch {
    cuerpo = {};
  }
  return { estado: r.status, cuerpo };
}

async function limpiar() {
  for (const correo of [ADMIN, MEDICA]) {
    const u = await buscarUsuarioKeycloakPorEmail(correo).catch(() => null);
    if (u) await eliminarUsuarioKeycloak(u).catch(() => {});
  }
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function invitarYAceptar(
  tenantId: string,
  correo: string,
  nombre: string,
  roles: string[]
): Promise<string> {
  const inv = await crearInvitacion(pool, tenantId, `${PREFIJO} clínica`, null, correo, nombre, roles);
  if (!inv.ok) throw new Error(`no se pudo invitar a ${correo}: ${inv.motivo}`);
  const r = await fetch(`${API}/invitaciones/${inv.invitacion.token}/aceptar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      nombre,
      password: "PruebaAgentes123!",
      // La colegiatura es obligatoria para un médico: es la regla de la
      // base (`colegiatura_medico_obligatoria`), no de la pantalla.
      ...(roles.includes("medico") ? { colegiatura: "VET-PROBE-1" } : {}),
    }),
  });
  const cuerpo = (await r.json()) as { access_token?: string; error?: string };
  if (!cuerpo.access_token) throw new Error(`sin token para ${correo}: ${cuerpo.error}`);
  return cuerpo.access_token;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_agentes_por_medico");

  try {
    await fetch(`${API}/salud`);
  } catch {
    console.error(`No hay servidor en ${API}: fetch failed`);
    console.error("Esta prueba va POR LA RED a propósito. Levantá el backend y volvé a correrla.");
    process.exit(1);
  }

  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    // UN AGENTE HABILITADO EN LA CLÍNICA. Los agentes son del catálogo
    // de la plataforma; lo que es por clínica es si está habilitado.
    const agente = (
      await pool.query<{ id: string; nombre: string }>(
        `SELECT id, nombre FROM agentes WHERE estado = 'activo' ORDER BY nombre LIMIT 1`
      )
    ).rows[0];
    if (!agente) throw new Error("no hay ningún agente activo en el catálogo de la plataforma");
    await pool.query(
      `INSERT INTO tenant_agentes (tenant_id, agente_id, estado, habilitado_en)
       VALUES ($1,$2,'habilitado', now()) ON CONFLICT DO NOTHING`,
      [tenantId, agente.id]
    );

    const tokenAdmin = await invitarYAceptar(tenantId, ADMIN, "Admin de agentes", [
      "admin_clinica",
    ]);
    // LA MÉDICA ES TAMBIÉN ADMINISTRADORA, que es el caso que fallaba en
    const tokenMedica = await invitarYAceptar(tenantId, MEDICA, "Dra. de prueba", [
      "medico",
      "admin_clinica",
    ]);

    const medicaId = (
      await pool.query<{ id: string }>(
        `SELECT id FROM personas WHERE tenant_id = $1 AND email = $2`,
        [tenantId, MEDICA]
      )
    ).rows[0].id;

    // =================================================================
    console.log("\n=== 1. El personal dice quién es médico ===");

    const personal = await pedir(tokenAdmin, "/clinica/personas");
    const lista = (personal.cuerpo.personas ?? []) as Array<{
      id: string;
      nombre: string;
      es_medico?: boolean;
    }>;
    const laMedica = lista.find((p) => p.id === medicaId);
    assert(
      laMedica?.es_medico === true,
      "`es_medico` viaja en el personal: sin eso la pantalla no sabe a quién ofrecerle agentes",
      laMedica
    );
    assert(
      lista.some((p) => p.es_medico === false),
      "y distingue: el administrador que no atiende no es médico",
      lista.map((p) => `${p.nombre}:${p.es_medico}`)
    );

    assert(
      laMedica?.es_medico === true,
      "LA MÉDICA ES TAMBIÉN ADMINISTRADORA y sigue siendo médica: es el caso de All Pets",
      laMedica
    );
    const dobleRol = await pool.query<{ es_medico: boolean; es_admin_clinica: boolean }>(
      `SELECT es_medico, es_admin_clinica FROM personas WHERE id = $1`,
      [medicaId]
    );
    assert(
      dobleRol.rows[0].es_medico && dobleRol.rows[0].es_admin_clinica,
      "y en la base tiene los dos roles, que es lo que rompía el endpoint",
      dobleRol.rows[0]
    );

    console.log("\n=== 2. La médica arranca sin agentes, y lo ve ===");

    const antes = await pedir(tokenMedica, "/workspace/agentes");
    assert(
      ((antes.cuerpo.agentes ?? []) as unknown[]).length === 0,
      "ARRANCA SIN NINGUNO: es el estado en que estaba la Dra. Demo",
      antes.cuerpo.agentes
    );

    // CON EL ID QUE MANDA LA PANTALLA, no con uno que la prueba ya tenía.
    const idDeLaPantalla = laMedica!.id;
    assert(
      idDeLaPantalla === medicaId,
      "el id que trae el personal ES el de la persona: no hay dos identificadores",
      { pantalla: idDeLaPantalla, base: medicaId }
    );
    const accesos = await pedir(tokenAdmin, `/admin/medicos/${idDeLaPantalla}/accesos`);
    assert(
      accesos.estado === 200,
      "Y EL ENDPOINT CONTESTA 200 CON ESE ID: antes daba 404 «Médico no encontrado»",
      { estado: accesos.estado, cuerpo: accesos.cuerpo }
    );
    const deLaClinica = (accesos.cuerpo.accesos ?? []) as Array<{
      agenteId: string;
      agenteNombre: string;
      habilitado: boolean;
    }>;
    assert(
      deLaClinica.length > 0 && deLaClinica.every((a) => !a.habilitado),
      "el administrador ve los agentes de la clínica, todos sin acceso todavía",
      deLaClinica.map((a) => `${a.agenteNombre}:${a.habilitado}`)
    );

    // =================================================================
    console.log("\n=== 3. Habilitar uno, y que el área de trabajo lo vea ===");

    const habilitado = await pedir(tokenAdmin, `/admin/medicos/${medicaId}/accesos`, {
      metodo: "PUT",
      cuerpo: {
        accesos: deLaClinica.map((a) => ({
          agenteId: a.agenteId,
          habilitado: a.agenteId === agente.id,
        })),
      },
    });
    assert(habilitado.estado === 200, "el acceso se guarda", habilitado.cuerpo);

    // CON EL TOKEN DE LA MÉDICA, EL MISMO DE ANTES. Es la mitad que
    // importa: si hiciera falta volver a iniciar sesión, el permiso
    // viviría en el token y no en la base.
    const despues = await pedir(tokenMedica, "/workspace/agentes");
    const suyos = (despues.cuerpo.agentes ?? []) as Array<{ id: string; nombre: string }>;
    assert(
      suyos.some((a) => a.id === agente.id),
      `LO VE SIN VOLVER A INICIAR SESIÓN: «${agente.nombre}» aparece con el token viejo`,
      suyos.map((a) => a.nombre)
    );

    // =================================================================
    console.log("\n=== 4. La tarjeta del agente dice a quiénes ===");

    const agentes = await pedir(tokenAdmin, "/admin/agentes");
    const tarjeta = ((agentes.cuerpo.agentes ?? []) as Array<{
      id: string;
      medicos?: string[];
      medicos_asignados: string | number;
    }>).find((a) => a.id === agente.id);
    assert(
      (tarjeta?.medicos ?? []).includes("Dra. de prueba"),
      "la tarjeta nombra a los médicos con acceso: un contador no alcanzaba para ver el vacío",
      tarjeta?.medicos
    );
    assert(
      Number(tarjeta?.medicos_asignados) === 1,
      "y el conteo es uno",
      tarjeta?.medicos_asignados
    );

    // =================================================================
    console.log("\n=== 5. Quitarlo, y que desaparezca ===");

    await pedir(tokenAdmin, `/admin/medicos/${medicaId}/accesos`, {
      metodo: "PUT",
      cuerpo: {
        accesos: deLaClinica.map((a) => ({ agenteId: a.agenteId, habilitado: false })),
      },
    });
    const sinAcceso = await pedir(tokenMedica, "/workspace/agentes");
    assert(
      ((sinAcceso.cuerpo.agentes ?? []) as unknown[]).length === 0,
      "DESAPARECE, también sin volver a iniciar sesión",
      sinAcceso.cuerpo.agentes
    );

    const trasQuitar = await pedir(tokenAdmin, "/admin/agentes");
    const tarjeta2 = ((trasQuitar.cuerpo.agentes ?? []) as Array<{
      id: string;
      medicos?: string[];
      medicos_asignados: string | number;
    }>).find((a) => a.id === agente.id);
    assert(
      (tarjeta2?.medicos ?? []).length === 0 && Number(tarjeta2?.medicos_asignados) === 0,
      "y la tarjeta vuelve a decir que nadie lo tiene: antes el conteo incluía los deshabilitados",
      { medicos: tarjeta2?.medicos, n: tarjeta2?.medicos_asignados }
    );
    // =================================================================
    console.log("\n=== 5. El plan de cupos ILIMITADOS ===");
    // =================================================================
    //
    // El plan interno no se cobra y no tiene tope: `agentes_contratados`
    // en NULL es el ilimitado (ver `cupos.ts`). Lo que sigue prueba que
    // con ese plan se puede habilitar, y que con un tope alcanzado no.
    const { obtenerConteoCupos, habilitarAgente } = await import("../cupos");

    const suscripcion = await pool.query<{ id: string }>(
      `INSERT INTO suscripciones (tenant_id, plan_id, estado, periodicidad, periodo_inicio,
                                  periodo_fin, agentes_contratados, medicos_contratados,
                                  precio_pactado_usd, credito_pactado_usd)
       VALUES ($1, (SELECT id FROM planes ORDER BY nombre LIMIT 1), 'activa', 'mensual',
               now() - interval '1 day', now() + interval '29 days', NULL, 5, 0, 0)
       RETURNING id`,
      [tenantId]
    );
    // LA SUSCRIPCIÓN SE RESUELVE POR `tenants.suscripcion_id`, no
    // buscándola por tenant: sin este UPDATE, `obtenerConteoCupos`
    // devuelve null y la prueba no mide nada.
    await pool.query(`UPDATE tenants SET suscripcion_id = $2 WHERE id = $1`, [
      tenantId,
      suscripcion.rows[0].id,
    ]);

    const conIlimitado = await obtenerConteoCupos(pool, tenantId);
    assert(
      conIlimitado !== null && conIlimitado.agentesContratados === null &&
        conIlimitado.agentesDisponibles === null,
      "con el plan interno, los cupos de agentes llegan en null: eso ES el ilimitado",
      conIlimitado
    );

    // El segundo agente del catálogo, para habilitarlo con el plan
    // ilimitado y ver que el backend lo permite.
    const otro = (
      await pool.query<{ id: string }>(
        `SELECT id FROM agentes WHERE estado = 'activo' AND id <> $1 ORDER BY nombre LIMIT 1`,
        [agente.id]
      )
    ).rows[0];
    if (otro) {
      const r = await habilitarAgente(pool, tenantId, otro.id);
      assert(
        r.permitido === true,
        "y habilitar un agente más NO se frena: el plan interno no tiene tope",
        r
      );
    } else {
      assert(false, "hace falta un segundo agente activo en el catálogo para esta prueba");
    }

    // Y EL TOPE SIGUE MORDIENDO cuando el plan lo tiene: se pone en 1,
    // con dos habilitados, y habilitar otro tiene que negarse.
    await pool.query(
      `UPDATE suscripciones SET agentes_contratados = 1 WHERE tenant_id = $1`,
      [tenantId]
    );
    const conTope = await obtenerConteoCupos(pool, tenantId);
    const tercero = (
      await pool.query<{ id: string }>(
        `SELECT id FROM agentes WHERE estado = 'activo'
           AND id NOT IN (SELECT agente_id FROM tenant_agentes WHERE tenant_id = $1)
         ORDER BY nombre LIMIT 1`,
        [tenantId]
      )
    ).rows[0];
    if (tercero) {
      const r = await habilitarAgente(pool, tenantId, tercero.id);
      assert(
        r.permitido === false && r.motivo === "sin_cupo_agentes",
        "con el tope alcanzado SÍ se frena: la guarda sigue ahí",
        { disponibles: conTope?.agentesDisponibles, r }
      );
    }

    // LA PANTALLA. Lo que rompía era el `length` de un `null`, y eso no
    // se ve por HTTP: se lee el archivo.
    //
    // SE MIRAN LAS LÍNEAS DE CÓDIGO, no los comentarios: el comentario
    // que explica el defecto nombra el patrón viejo a propósito, y una
    // búsqueda sobre el archivo entero se encontraría a sí misma.
    const pantalla = readFileSync("/app/frontend-src/pages/admin/Agentes.tsx", "utf8");
    const lineas = pantalla.split(String.fromCharCode(10));
    const soloCodigo = lineas
      .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
      .join(String.fromCharCode(10));
    assert(
      !/Array\.from\(\{\s*length:\s*cupos[?.]*\.agentesDisponibles/.test(soloCodigo),
      "la pantalla ya NO dibuja las tarjetas con el cupo como largo: con ilimitado era cero"
    );
    assert(
      /const ilimitado = /.test(pantalla) && /tarjetasParaAgregar/.test(pantalla),
      "y resuelve el ilimitado en un solo lugar, con nombre propio"
    );
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log("\n" + (ok ? `TODO OK — ${total} aserciones.` : `HAY FALLOS — ${total} aserciones.`));
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e);
  await limpiar().catch(() => {});
  process.exit(1);
});
