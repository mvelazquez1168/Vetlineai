// Verificador: LA APP DEL CLIENTE, FASE 3 — citas y cuenta.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_app_cliente_fase3.ts
//
// SIN --transpile-only. Entra al conjunto que corre ANTES DE CADA
// DESPLIEGUE.
//
// ---------------------------------------------------------------------
// LAS SIETE COSAS QUE EL PUNTO 5 DEL PROMPT PIDE PROBAR
// ---------------------------------------------------------------------
//
//   1. no se puede reservar una hora no abierta, ocupada o bloqueada
//      por el Google Calendar del profesional;
//   2. dos clientes no pueden tomar la misma hora (concurrencia);
//   3. la retención vence;
//   4. cancelar fuera de ventana se rechaza;
//   5. un cliente no ve ni cambia citas de otro;
//   6. los interruptores cambian el consentimiento REAL del CRM;
//   7. cambiar el correo exige el código.
//
// ---------------------------------------------------------------------
// LA PRUEBA DE CONCURRENCIA ES DE VERDAD
// ---------------------------------------------------------------------
//
// Dos `fetch` disparados a la vez con `Promise.all`, no uno después del
// otro. Secuenciales no probarían nada: el segundo vería la retención
// del primero ya escrita y rechazaría por el camino fácil. Lo que hay
// que saber es qué pasa cuando llegan juntos.

import { createHash } from "crypto";
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { soltarRetencionesVencidas } from "../jobs/appCliente.job";

const API = process.env.API_URL ?? "http://localhost:4000";
const PREFIJO = "probe-appcli3";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

interface Respuesta {
  estado: number;
  cuerpo: unknown;
  texto: string;
}

async function pedir(
  ruta: string,
  opciones: { metodo?: string; token?: string | null; cuerpo?: unknown } = {}
): Promise<Respuesta> {
  const cabeceras: Record<string, string> = {};
  if (opciones.token) cabeceras.Authorization = `Bearer ${opciones.token}`;
  if (opciones.cuerpo !== undefined) cabeceras["Content-Type"] = "application/json";
  const r = await fetch(`${API}${ruta}`, {
    method: opciones.metodo ?? (opciones.cuerpo !== undefined ? "POST" : "GET"),
    headers: cabeceras,
    body: opciones.cuerpo !== undefined ? JSON.stringify(opciones.cuerpo) : undefined,
  });
  const texto = await r.text();
  let cuerpo: unknown = null;
  try {
    cuerpo = texto ? JSON.parse(texto) : null;
  } catch {
    cuerpo = null;
  }
  return { estado: r.status, cuerpo, texto };
}

function horas(r: Respuesta): string[] {
  const c = r.cuerpo as { horas?: Array<{ hora: string }> } | null;
  return (c?.horas ?? []).map((h) => h.hora);
}

// ---------------------------------------------------------------------

async function limpiar() {
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/** El lunes que viene: un día con franja abierta y lejos de hoy. */
function lunesQueViene(): string {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  do {
    d.setUTCDate(d.getUTCDate() + 1);
  } while (d.getUTCDay() !== 1);
  return d.toISOString().slice(0, 10);
}

interface Escenario {
  tenantId: string;
  slug: string;
  medicoId: string;
  servicioId: string;
  ana: { id: string; email: string; token: string; mascota: string };
  beto: { id: string; email: string; token: string; mascota: string };
}

async function entrar(slug: string, tenantId: string, email: string): Promise<string> {
  await pedir(`/api/app-cliente/publico/clinica/${slug}/codigo`, { cuerpo: { email } });
  await pool.query(
    `UPDATE app_cli_codigos SET codigo_hash = $3, intentos = 0, bloqueado_en = NULL
      WHERE id = (SELECT id FROM app_cli_codigos
                   WHERE tenant_id = $1 AND email = $2 AND proposito = 'entrar'
                   ORDER BY creado_en DESC LIMIT 1)`,
    [tenantId, email.toLowerCase(), createHash("sha256").update("123456", "utf8").digest("hex")]
  );
  const r = await pedir(`/api/app-cliente/publico/clinica/${slug}/entrar`, {
    cuerpo: { email, codigo: "123456" },
  });
  return (r.cuerpo as { token?: string } | null)?.token ?? "";
}

async function montar(): Promise<Escenario> {
  const t = await pool.query<{ id: string; slug: string }>(
    `INSERT INTO tenants (nombre, estado_suscripcion, email, telefono, pais_codigo, zona_horaria)
     VALUES ($1,'activa',$2,'2222-3333','CR','America/Costa_Rica') RETURNING id, slug`,
    [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
  );
  const tenantId = t.rows[0].id;
  for (const m of ["expediente", "app_cliente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }
  const medico = await pool.query<{ id: string }>(
    `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_medico, colegiatura, estado)
     VALUES ($1,'Dra. Probe',$2,'n/a',true,'MV-P3','activo') RETURNING id`,
    [tenantId, `${PREFIJO}-medica@probe.test`]
  );
  const medicoId = medico.rows[0].id;

  // LA CLÍNICA ABRE DE 8 A 17, TODOS LOS DÍAS. Sin esto `huecosLibres`
  // no tiene marco y devuelve vacío, y todas las pruebas de abajo
  // darían «no hay horas» por la razón equivocada.
  for (let d = 0; d <= 6; d++) {
    await pool.query(
      `INSERT INTO clinica_horario (tenant_id, dia_semana, bloques, abierto)
       VALUES ($1,$2,'[{"desde":"08:00","hasta":"17:00"}]'::jsonb,true)
       ON CONFLICT (tenant_id, dia_semana) DO UPDATE
         SET bloques = EXCLUDED.bloques, abierto = true`,
      [tenantId, d]
    );
  }

  const tipo = await pool.query<{ id: string }>(
    `INSERT INTO tipos_cita (tenant_id, nombre, duracion_minutos) VALUES ($1,'Consulta',30)
     RETURNING id`,
    [tenantId]
  );
  const srv = await pool.query<{ id: string }>(
    `INSERT INTO app_cli_reservas_servicios (tenant_id, tipo_cita_id, etiqueta, duracion_minutos)
     VALUES ($1,$2,'Consulta',30) RETURNING id`,
    [tenantId, tipo.rows[0].id]
  );
  await pool.query(
    `INSERT INTO app_cli_reservas_medicos (servicio_id, tenant_id, medico_id) VALUES ($1,$2,$3)`,
    [srv.rows[0].id, tenantId, medicoId]
  );
  // UNA SOLA FRANJA, Y ANGOSTA: de 9 a 11 los lunes. Es lo que hace
  // que «fuera de la franja» se pueda probar sin inventar un feriado.
  await pool.query(
    `INSERT INTO app_cli_reservas_franjas (tenant_id, servicio_id, medico_id, dia_semana, desde, hasta)
     VALUES ($1,$2,NULL,1,'09:00','11:00')`,
    [tenantId, srv.rows[0].id]
  );
  await pool.query(
    `INSERT INTO app_cli_reservas_config
       (tenant_id, activo, modo, antelacion_minima_horas, retencion_minutos, ventana_cancelacion_horas)
     VALUES ($1, true, 'solicitud', 1, 60, 24)`,
    [tenantId]
  );

  const clientes: Array<{ id: string; email: string; token: string; mascota: string }> = [];
  for (const nombre of ["Ana", "Beto"]) {
    const email = `${PREFIJO}-${nombre.toLowerCase()}@probe.test`;
    const p = await pool.query<{ id: string }>(
      `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
       VALUES ($1,$2,$3,'8888-8888') RETURNING id`,
      [tenantId, nombre, email]
    );
    const numero = (
      await pool.query<{ n: number }>(
        `UPDATE tenants SET paciente_expediente_ultimo_numero =
           COALESCE(paciente_expediente_ultimo_numero,0)+1
         WHERE id = $1 RETURNING paciente_expediente_ultimo_numero AS n`,
        [tenantId]
      )
    ).rows[0].n;
    const m = await pool.query<{ id: string }>(
      `INSERT INTO pacientes
         (tenant_id, propietario_id, nombre, especie, numero_expediente, estado)
       VALUES ($1,$2,$3,'Canino',$4,'activo') RETURNING id`,
      [tenantId, p.rows[0].id, `Mascota de ${nombre}`, numero]
    );
    clientes.push({
      id: p.rows[0].id,
      email,
      token: await entrar(t.rows[0].slug, tenantId, email),
      mascota: m.rows[0].id,
    });
  }

  return {
    tenantId,
    slug: t.rows[0].slug,
    medicoId,
    servicioId: srv.rows[0].id,
    ana: clientes[0],
    beto: clientes[1],
  };
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_app_cliente_fase3");
  await limpiar();

  const salud = await fetch(`${API}/api/health`).catch(() => null);
  if (!salud || !salud.ok) {
    console.log(`[FALLO] El backend no responde en ${API}: levántelo primero.`);
    process.exit(1);
  }

  // ===================================================================
  // 0. EL ESQUEMA ES EL QUE LA MIGRACIÓN 240 DEJÓ
  // ===================================================================
  //
  // VA PRIMERO Y FALLA FUERTE. El índice único de `crm_consentimientos`
  // tiene que llevar `grupo`: con el viejo —(propietario, canal,
  // finalidad)— no cabe más de una fila por finalidad, así que los
  // cuatro interruptores de «Mi cuenta» son imposibles y el síntoma es
  // un 500 opaco al tocar uno.
  //
  // Esto no es paranoia de más: pasó. En el ambiente de desarrollo, con
  // dos ramas trabajando contra la misma base, el índice viejo volvió
  // —con su nombre pero sin su restricción— y el único aviso fue ese
  // 500. Comprobarlo acá convierte media hora de buscar en una línea.
  const idx = await pool.query<{ indexdef: string }>(
    `SELECT indexdef FROM pg_indexes
      WHERE tablename = 'crm_consentimientos' AND indexname = 'crm_consentimientos_unico'`
  );
  assert(
    idx.rows.length === 1 && idx.rows[0].indexdef.includes("grupo"),
    "el índice único de `crm_consentimientos` incluye `grupo` (migración 244)",
    idx.rows[0]?.indexdef ?? "no existe"
  );
  const viejo = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM pg_indexes
      WHERE tablename = 'crm_consentimientos'
        AND indexname = 'crm_consentimientos_propietario_id_canal_finalidad_key'`
  );
  assert(
    viejo.rows[0].n === "0",
    "y el viejo, que impedía el consentimiento por grupo, ya no está"
  );

  const e = await montar();
  const lunes = lunesQueViene();
  assert(e.ana.token !== "" && e.beto.token !== "", "los dos clientes entran a la app");

  const url = (fecha: string) =>
    `/api/app-cliente/mi/reservas/horas?servicio=${e.servicioId}&fecha=${fecha}`;

  // ===================================================================
  console.log("\n=== 1. Solo las horas que la clínica abrió ===");
  // ===================================================================

  const delLunes = await pedir(url(lunes), { token: e.ana.token });
  const h = horas(delLunes);
  assert(h.length > 0, "el lunes hay horas", h.join(" "));
  assert(
    h.every((x) => x >= "09:00" && x <= "10:30"),
    "y TODAS caen dentro de la franja 09:00–11:00 que se abrió",
    h.join(" ")
  );
  assert(
    !h.includes("08:00") && !h.includes("11:00"),
    "ni las 08:00 —la clínica abre, pero la franja no— ni las 11:00, que se saldría"
  );

  // El martes la clínica abre igual, pero no hay franja.
  const martes = new Date(`${lunes}T12:00:00Z`);
  martes.setUTCDate(martes.getUTCDate() + 1);
  const delMartes = await pedir(url(martes.toISOString().slice(0, 10)), { token: e.ana.token });
  assert(
    horas(delMartes).length === 0,
    "un día sin franja NO ofrece ninguna hora, aunque la clínica abra",
    horas(delMartes).join(" ")
  );

  // --- Una cita de la clínica tapa su hora ---------------------------
  await pool.query(
    `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                        duracion_minutos, estado)
     VALUES ($1,$2,$3,$4::date,'09:30','10:00',30,'programada')`,
    [e.tenantId, e.beto.mascota, e.medicoId, lunes]
  );
  const conCita = horas(await pedir(url(lunes), { token: e.ana.token }));
  assert(
    !conCita.includes("09:30"),
    "una cita ya agendada tapa su hora",
    conCita.join(" ")
  );

  // --- Un evento del Google Calendar del médico también --------------
  //
  // Se escribe en `cal_bloques_ocupados`, que es donde la
  // sincronización deja los eventos externos: probarlo con otra cosa
  // probaría otra cosa.
  const conexion = await pool.query<{ id: string }>(
    `INSERT INTO cal_conexiones (tenant_id, persona_id, proveedor, cuenta, calendario_id, estado)
     VALUES ($1,$2,'simulado',$3,'primary','conectado') RETURNING id`,
    [e.tenantId, e.medicoId, `${PREFIJO}-medica@probe.test`]
  );
  await pool.query(
    `INSERT INTO cal_bloques_ocupados
       (tenant_id, conexion_id, persona_id, evento_id, desde, hasta, todo_el_dia)
     VALUES ($1,$2,$3,'probe-evento',
             ($4::date + time '10:00') AT TIME ZONE 'America/Costa_Rica',
             ($4::date + time '10:30') AT TIME ZONE 'America/Costa_Rica', false)`,
    [e.tenantId, conexion.rows[0].id, e.medicoId, lunes]
  );
  const conCalendario = horas(await pedir(url(lunes), { token: e.ana.token }));
  assert(
    !conCalendario.includes("10:00"),
    "un evento del calendario externo del médico tapa su hora",
    conCalendario.join(" ")
  );

  // --- Y reservar una hora que no se ofrece, se rechaza --------------
  const fuera = await pedir(`/api/app-cliente/mi/reservas`, {
    token: e.ana.token,
    cuerpo: {
      pacienteId: e.ana.mascota,
      servicioId: e.servicioId,
      medicoId: e.medicoId,
      fecha: lunes,
      hora: "08:00",
    },
  });
  assert(fuera.estado === 409, "pedir una hora fuera de la franja se rechaza", fuera.estado);
  const sobreCita = await pedir(`/api/app-cliente/mi/reservas`, {
    token: e.ana.token,
    cuerpo: {
      pacienteId: e.ana.mascota,
      servicioId: e.servicioId,
      medicoId: e.medicoId,
      fecha: lunes,
      hora: "09:30",
    },
  });
  assert(sobreCita.estado === 409, "y sobre una cita que ya existe, también", sobreCita.estado);

  // ===================================================================
  console.log("\n=== 2. Dos clientes no pueden tomar la misma hora ===");
  // ===================================================================

  const cuerpoDe = (c: { mascota: string }) => ({
    pacienteId: c.mascota,
    servicioId: e.servicioId,
    medicoId: e.medicoId,
    fecha: lunes,
    hora: "09:00",
  });
  // A LA VEZ, no uno después del otro. Ver el encabezado.
  const [rA, rB] = await Promise.all([
    pedir(`/api/app-cliente/mi/reservas`, { token: e.ana.token, cuerpo: cuerpoDe(e.ana) }),
    pedir(`/api/app-cliente/mi/reservas`, { token: e.beto.token, cuerpo: cuerpoDe(e.beto) }),
  ]);
  const exitos = [rA, rB].filter((r) => r.estado === 200).length;
  assert(
    exitos === 1,
    "de dos pedidos simultáneos por la misma hora, gana EXACTAMENTE uno",
    `${rA.estado} / ${rB.estado}`
  );
  const retenidas = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM app_cli_solicitudes_cita
      WHERE tenant_id = $1 AND fecha = $2::date AND hora_inicio = '09:00' AND estado = 'retenida'`,
    [e.tenantId, lunes]
  );
  assert(retenidas.rows[0].n === "1", "y en la base queda UNA sola retención", retenidas.rows[0].n);

  const yaNo = horas(await pedir(url(lunes), { token: e.ana.token }));
  assert(!yaNo.includes("09:00"), "la hora retenida deja de ofrecerse en el acto", yaNo.join(" "));

  // ===================================================================
  console.log("\n=== 3. La retención vence ===");
  // ===================================================================

  const laSolicitud = await pool.query<{ id: string }>(
    `SELECT id FROM app_cli_solicitudes_cita
      WHERE tenant_id = $1 AND estado = 'retenida' LIMIT 1`,
    [e.tenantId]
  );
  await pool.query(
    `UPDATE app_cli_solicitudes_cita SET retener_hasta = now() - interval '1 minute'
      WHERE id = $1`,
    [laSolicitud.rows[0].id]
  );
  const vueltaALaVida = horas(await pedir(url(lunes), { token: e.ana.token }));
  assert(
    vueltaALaVida.includes("09:00"),
    "pasada la retención la hora vuelve a ofrecerse, sin esperar al trabajo diario",
    vueltaALaVida.join(" ")
  );

  const sueltas = await soltarRetencionesVencidas(e.tenantId);
  assert(sueltas === 1, "el trabajo diario la marca vencida", sueltas);
  const estadoFinal = await pool.query<{ estado: string }>(
    `SELECT estado FROM app_cli_solicitudes_cita WHERE id = $1`,
    [laSolicitud.rows[0].id]
  );
  assert(estadoFinal.rows[0].estado === "vencida", "y queda registrada como vencida");
  const avisoDeVencida = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM notificaciones
      WHERE tenant_id = $1 AND tipo = 'solicitud_vencida'`,
    [e.tenantId]
  );
  assert(avisoDeVencida.rows[0].n === "1", "y al cliente se le avisa: no se entera por ausencia");

  // ===================================================================
  console.log("\n=== 4. Cancelar fuera de la ventana se rechaza ===");
  // ===================================================================

  // Dos citas de Ana: una para dentro de una semana y otra DENTRO DE
  // TRES HORAS. La ventana son 24 horas.
  //
  // DEFECTO DE ESTA PRUEBA, no del producto: la cita de cerca decía
  // `current_date + 1` a las 09:00. Eso está dentro de las 24 horas
  // solo si el verificador corre después de las 09:00; a las dos de la
  // mañana faltan 31 horas y cancelarla es legítimo, así que la
  // aserción fallaba por la hora del día y no por el código. Pasó tres
  // veces en una misma jornada y se le echó la culpa al servidor sin
  // mirar el reloj.
  //
  // Ahora la hora se calcula desde `now()` EN LA ZONA DE LA CLÍNICA,
  // que es la misma que mira la regla de cancelación.
  const lejos = await pool.query<{ id: string }>(
    `INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                        duracion_minutos, estado, pedida_desde_app)
     VALUES ($1,$2,$3, current_date + 7, '09:00','09:30',30,'confirmada',true) RETURNING id`,
    [e.tenantId, e.ana.mascota, e.medicoId]
  );
  const cerca = await pool.query<{ id: string }>(
    `WITH t AS (
       SELECT (now() AT TIME ZONE 'America/Costa_Rica') + interval '3 hours' AS cuando
     )
     INSERT INTO citas (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
                        duracion_minutos, estado, pedida_desde_app)
     SELECT $1,$2,$3, t.cuando::date, t.cuando::time,
            (t.cuando + interval '30 minutes')::time, 30, 'confirmada', true
       FROM t
     RETURNING id`,
    [e.tenantId, e.ana.mascota, e.medicoId]
  );

  const cancelarCerca = await pedir(
    `/api/app-cliente/mi/citas/${cerca.rows[0].id}/cancelar`,
    { token: e.ana.token, cuerpo: {} }
  );
  assert(
    cancelarCerca.estado === 409,
    "la cita de dentro de tres horas NO se puede cancelar sola: la ventana es de 24",
    cancelarCerca.estado
  );
  assert(
    cancelarCerca.texto.includes("Llame"),
    "y el mensaje le dice qué hacer en vez de dejarlo colgado"
  );
  const cancelarLejos = await pedir(
    `/api/app-cliente/mi/citas/${lejos.rows[0].id}/cancelar`,
    { token: e.ana.token, cuerpo: { motivo: "Me voy de viaje" } }
  );
  assert(cancelarLejos.estado === 200, "la de la semana que viene sí", cancelarLejos.estado);
  const estadoCancelada = await pool.query<{ estado: string; motivo: string | null }>(
    `SELECT estado, motivo_cancelacion AS motivo FROM citas WHERE id = $1`,
    [lejos.rows[0].id]
  );
  assert(estadoCancelada.rows[0].estado === "cancelada", "y queda cancelada en la agenda");
  assert(
    (estadoCancelada.rows[0].motivo ?? "").includes("Me voy de viaje"),
    "con lo que el dueño escribió, y diciendo que la canceló él",
    estadoCancelada.rows[0].motivo
  );

  // ===================================================================
  console.log("\n=== 5. Un cliente no ve ni toca las citas de otro ===");
  // ===================================================================

  const deAna = await pedir(`/api/app-cliente/mi/citas`, { token: e.ana.token });
  const idsDeAna = ((deAna.cuerpo as { proximas: Array<{ id: string }> }).proximas ?? []).map(
    (c) => c.id
  );
  assert(
    !idsDeAna.includes(cerca.rows[0].id) === false,
    "Ana ve sus propias citas",
    idsDeAna.length
  );
  const deBeto = await pedir(`/api/app-cliente/mi/citas`, { token: e.beto.token });
  const idsDeBeto = ((deBeto.cuerpo as { proximas: Array<{ id: string }> }).proximas ?? []).map(
    (c) => c.id
  );
  assert(
    !idsDeBeto.includes(cerca.rows[0].id),
    "y Beto NO ve la de Ana en su lista",
    idsDeBeto.join(",")
  );
  const cancelarAjena = await pedir(
    `/api/app-cliente/mi/citas/${cerca.rows[0].id}/cancelar`,
    { token: e.beto.token, cuerpo: {} }
  );
  assert(
    cancelarAjena.estado === 409 && cancelarAjena.texto.includes("No encontramos"),
    "ni la puede cancelar: contesta lo mismo que para una cita que no existe",
    cancelarAjena.texto.slice(0, 60)
  );
  const moverAjena = await pedir(`/api/app-cliente/mi/citas/${cerca.rows[0].id}/mover`, {
    token: e.beto.token,
    cuerpo: { fecha: lunes, hora: "09:00" },
  });
  assert(moverAjena.estado === 409, "ni cambiarle la hora", moverAjena.estado);
  const siguePie = await pool.query<{ estado: string }>(
    `SELECT estado FROM citas WHERE id = $1`,
    [cerca.rows[0].id]
  );
  assert(siguePie.rows[0].estado === "confirmada", "y la cita de Ana quedó intacta");

  // Y NO PUEDE PEDIR UNA CITA PARA LA MASCOTA DE OTRO.
  const paraOtro = await pedir(`/api/app-cliente/mi/reservas`, {
    token: e.beto.token,
    cuerpo: {
      pacienteId: e.ana.mascota,
      servicioId: e.servicioId,
      medicoId: e.medicoId,
      fecha: lunes,
      hora: "10:30",
    },
  });
  assert(paraOtro.estado === 409, "ni pedir una cita para la mascota de otro", paraOtro.estado);

  // ===================================================================
  console.log("\n=== 6. Los interruptores cambian el consentimiento del CRM ===");
  // ===================================================================

  const antes = await pedir(`/api/app-cliente/mi/cuenta`, { token: e.ana.token });
  const avisos = (antes.cuerpo as { avisos: Array<{ grupo: string; activo: boolean }> }).avisos;
  assert(avisos.length === 4, "la cuenta trae los cuatro interruptores", avisos.length);
  assert(
    avisos.find((a) => a.grupo === "dosis")?.activo === true,
    "los de salud nacen encendidos: son los que la clínica le debe"
  );
  assert(
    avisos.find((a) => a.grupo === "promociones")?.activo === false,
    "y las promociones apagadas: nadie las autorizó"
  );

  const apagar = await pedir(`/api/app-cliente/mi/cuenta/avisos/dosis`, {
    token: e.ana.token,
    metodo: "PUT",
    cuerpo: { activo: false },
  });
  assert(apagar.estado === 200, "el cliente apaga «dosis»", apagar.estado);

  // LO QUE DE VERDAD HAY QUE COMPROBAR: que lo escribió en el CRM.
  const enElCrm = await pool.query<{ canal: string; otorgado: boolean }>(
    `SELECT canal, otorgado FROM crm_consentimientos
      WHERE propietario_id = $1 AND grupo = 'dosis' ORDER BY canal`,
    [e.ana.id]
  );
  assert(
    enElCrm.rows.length === 2 && enElCrm.rows.every((f) => !f.otorgado),
    "y queda en `crm_consentimientos`, en los dos canales",
    enElCrm.rows.map((f) => `${f.canal}=${f.otorgado}`).join(" ")
  );
  const historial = await pool.query<{ fuente: string }>(
    `SELECT fuente FROM crm_consentimiento_historial
      WHERE propietario_id = $1 AND grupo = 'dosis' LIMIT 1`,
    [e.ana.id]
  );
  assert(
    historial.rows[0]?.fuente === "respuesta_cliente",
    "con la fuente correcta: lo decidió él, no la recepción",
    historial.rows[0]?.fuente
  );

  // Y QUE `puedeEnviar()` LO RESPETA, que es la mitad que importa.
  const { puedeEnviar } = await import("../crm/consentimientos");
  const veredictoDosis = await conAlcanceTenant(e.tenantId, (db) =>
    puedeEnviar(db, {
      tenantId: e.tenantId,
      propietarioId: e.ana.id,
      finalidad: "salud",
      tipo: "recordatorio_dosis",
      urgente: true,
    })
  );
  assert(
    !veredictoDosis.puede && veredictoDosis.motivo === "sin_consentimiento",
    "`puedeEnviar` frena el recordatorio de dosis",
    veredictoDosis.motivo
  );
  const veredictoVacuna = await conAlcanceTenant(e.tenantId, (db) =>
    puedeEnviar(db, {
      tenantId: e.tenantId,
      propietarioId: e.ana.id,
      finalidad: "salud",
      tipo: "vacunacion_proxima",
      urgente: true,
    })
  );
  assert(
    veredictoVacuna.puede,
    "y NO frena el de la vacuna: apagar «dosis» no apaga lo demás",
    veredictoVacuna.motivo
  );

  // LO GENERAL MANDA SOBRE LO PARTICULAR.
  await pool.query(
    `INSERT INTO crm_consentimientos (tenant_id, propietario_id, canal, finalidad, otorgado)
     VALUES ($1,$2,'correo','salud',false), ($1,$2,'whatsapp','salud',false)`,
    [e.tenantId, e.beto.id]
  );
  const betoApagado = await conAlcanceTenant(e.tenantId, (db) =>
    puedeEnviar(db, {
      tenantId: e.tenantId,
      propietarioId: e.beto.id,
      finalidad: "salud",
      tipo: "recordatorio_cita",
      urgente: true,
    })
  );
  assert(
    !betoApagado.puede,
    "quien apagó `salud` entero no recibe nada, aunque «citas» esté encendido",
    betoApagado.motivo
  );

  // ===================================================================
  console.log("\n=== 7. Cambiar el correo exige el código ===");
  // ===================================================================

  const nuevo = `${PREFIJO}-ana-nueva@probe.test`;
  const sinCodigo = await pedir(`/api/app-cliente/mi/cuenta/correo/confirmar`, {
    token: e.ana.token,
    cuerpo: { email: nuevo, codigo: "000000" },
  });
  assert(sinCodigo.estado === 400, "con un código inventado no se cambia", sinCodigo.estado);
  const sigueIgual = await pool.query<{ email: string }>(
    `SELECT email FROM propietarios WHERE id = $1`,
    [e.ana.id]
  );
  assert(sigueIgual.rows[0].email === e.ana.email, "y el correo no se movió");

  const pedido = await pedir(`/api/app-cliente/mi/cuenta/correo/codigo`, {
    token: e.ana.token,
    cuerpo: { email: nuevo },
  });
  assert(pedido.estado === 200, "se pide el código a la dirección nueva", pedido.estado);
  const guardado = await pool.query<{ id: string; proposito: string; email: string }>(
    `SELECT id, proposito, email FROM app_cli_codigos
      WHERE propietario_id = $1 AND proposito = 'cambiar_correo' ORDER BY creado_en DESC LIMIT 1`,
    [e.ana.id]
  );
  assert(
    guardado.rows[0]?.email === nuevo,
    "y se guarda contra la dirección NUEVA, que es la que hay que probar",
    guardado.rows[0]?.email
  );

  await pool.query(`UPDATE app_cli_codigos SET codigo_hash = $2 WHERE id = $1`, [
    guardado.rows[0].id,
    createHash("sha256").update("654321", "utf8").digest("hex"),
  ]);

  // UN CÓDIGO DE CAMBIAR CORREO NO ABRE SESIÓN. Es la razón de ser de
  // la columna `proposito`.
  const comoSiFueraDeEntrar = await pedir(
    `/api/app-cliente/publico/clinica/${e.slug}/entrar`,
    { cuerpo: { email: nuevo, codigo: "654321" } }
  );
  assert(
    comoSiFueraDeEntrar.estado !== 200,
    "un código de «cambiar correo» NO sirve para entrar",
    comoSiFueraDeEntrar.estado
  );

  const confirmado = await pedir(`/api/app-cliente/mi/cuenta/correo/confirmar`, {
    token: e.ana.token,
    cuerpo: { email: nuevo, codigo: "654321" },
  });
  assert(confirmado.estado === 200, "con el código bueno sí se cambia", confirmado.estado);
  const cambiado = await pool.query<{ email: string }>(
    `SELECT email FROM propietarios WHERE id = $1`,
    [e.ana.id]
  );
  assert(cambiado.rows[0].email === nuevo, "y el correo quedó cambiado", cambiado.rows[0].email);
  const dejaRastro = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM crm_interacciones
      WHERE propietario_id = $1 AND resumen LIKE '%cambió su correo%'`,
    [e.ana.id]
  );
  assert(dejaRastro.rows[0].n === "1", "y queda en la línea de tiempo del cliente");

  const reusar = await pedir(`/api/app-cliente/mi/cuenta/correo/confirmar`, {
    token: e.ana.token,
    cuerpo: { email: nuevo, codigo: "654321" },
  });
  assert(reusar.estado === 400, "el código no se puede usar dos veces", reusar.estado);

  // --- Y el teléfono, que no pide código pero sí deja rastro ---------
  const tel = await pedir(`/api/app-cliente/mi/cuenta/datos`, {
    token: e.ana.token,
    metodo: "PUT",
    cuerpo: { telefono: "7070-7070" },
  });
  assert(tel.estado === 200, "el teléfono se cambia directo", tel.estado);
  const rastroTel = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM crm_interacciones
      WHERE propietario_id = $1 AND resumen LIKE '%cambió sus datos%'`,
    [e.ana.id]
  );
  assert(rastroTel.rows[0].n === "1", "y también queda registrado quién lo cambió y cuándo");

  // --- Cerrar sesión en todos los dispositivos -----------------------
  const todas = await pedir(`/api/app-cliente/mi/cuenta/salir-de-todo`, {
    token: e.ana.token,
    cuerpo: {},
  });
  assert(todas.estado === 200, "el cliente cierra la sesión en todos sus dispositivos", todas.estado);
  const despues = await pedir(`/api/app-cliente/mi/cuenta`, { token: e.ana.token });
  assert(despues.estado === 401, "y la sesión actual también deja de servir", despues.estado);

  await limpiar();
  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await limpiar().catch(() => undefined);
  await pool.end();
  process.exit(1);
});
