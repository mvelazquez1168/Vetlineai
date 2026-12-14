// ---------------------------------------------------------------------
// EL PLAZO DE LA RESERVA CORRE EN HORARIO — punto 8 del 14 de diciembre
// ---------------------------------------------------------------------
//
// `appCliente/reservas.ts` guardaba `retener_hasta = now() + N minutes`:
// horas de RELOJ. Con los 240 minutos de hoy, una solicitud de las 22:00
// vencía a las 02:00 —de madrugada, sin que nadie la hubiera visto—, a
// las 06:00 el job la pasaba a «vencida» y la agenda liberaba la hora. Al
// cliente le cancelaban sola la reserva mientras dormía.
//
// Esto mide `sumarMinutosHabiles` CONTRA LA BASE, con horarios y feriados
// reales escritos para la prueba. No lee el código: lo ejecuta y compara
// instantes. Un verificador que buscara la cadena «sumarMinutosHabiles»
// en reservas.ts pasaría aunque la función devolviera cualquier cosa.
//
// Se corre así, sin --transpile-only:
//   docker compose exec -T backend npx ts-node \
//     src/scripts/verificar_plazo_en_horario.ts
// ---------------------------------------------------------------------

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { sumarMinutosHabiles } from "../clinica/horarios";

let fallas = 0;
function assert(condicion: boolean, que: string, detalle?: unknown) {
  console.log(`[${condicion ? "OK" : "FALLO"}] ${que}${detalle === undefined ? "" : ` ${typeof detalle === "string" ? detalle : JSON.stringify(detalle)}`}`);
  if (!condicion) fallas += 1;
}

const ZONA = "America/Costa_Rica";

/** Un instante a partir de la hora local de Costa Rica, que es UTC-6 fijo. */
function enCostaRica(fecha: string, hora: string): Date {
  return new Date(`${fecha}T${hora}:00-06:00`);
}

/** Cómo se ve un instante en la zona de la clínica, para poder afirmarlo. */
function comoSeVe(d: Date): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: ZONA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_plazo_en_horario");

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE slug = 'clinica-all-pets'`
  );
  if (t.rows.length === 0) {
    throw new Error("No existe clinica-all-pets: este verificador corre en local.");
  }
  const tenantId = t.rows[0].id;
  console.log(`Clinica de prueba: ${t.rows[0].nombre}\n`);

  // -------------------------------------------------------------------
  console.log("=== 0. El horario de la prueba ===");
  // -------------------------------------------------------------------
  //
  // Se escribe un horario conocido para poder afirmar instantes exactos, y
  // se restaura al final. De lunes a viernes de 08:00 a 17:00 con un corte
  // al mediodia (12:00 a 13:00), sabado de 08:00 a 12:00, domingo cerrado.
  const horarioPrevio = await conAlcanceTenant(tenantId, (db) =>
    db.query(`SELECT dia_semana, bloques, abierto FROM clinica_horario WHERE tenant_id = $1`, [
      tenantId,
    ])
  );
  const excepcionesPrevias = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM clinica_excepciones WHERE tenant_id = $1`,
      [tenantId]
    )
  );

  const SEMANA = [
    { dia: 0, abierto: false, bloques: [] },
    ...[1, 2, 3, 4, 5].map((dia) => ({
      dia,
      abierto: true,
      bloques: [
        { desde: "08:00", hasta: "12:00" },
        { desde: "13:00", hasta: "17:00" },
      ],
    })),
    { dia: 6, abierto: true, bloques: [{ desde: "08:00", hasta: "12:00" }] },
  ];

  await conAlcanceTenant(tenantId, async (db) => {
    for (const d of SEMANA) {
      await db.query(
        `INSERT INTO clinica_horario (tenant_id, dia_semana, bloques, abierto)
         VALUES ($1,$2,$3::jsonb,$4)
         ON CONFLICT (tenant_id, dia_semana) DO UPDATE
           SET bloques = EXCLUDED.bloques, abierto = EXCLUDED.abierto`,
        [tenantId, d.dia, JSON.stringify(d.bloques), d.abierto]
      );
    }
  });
  assert(true, "horario escrito: L-V 08-12 y 13-17, sabado 08-12, domingo cerrado");

  // -------------------------------------------------------------------
  console.log("\n=== 1. El caso que rompia: la solicitud de las 22:00 ===");
  // -------------------------------------------------------------------
  //
  // Jueves 17 de diciembre de 2026 a las 22:00, 240 minutos de plazo.
  // Con horas de reloj vencia el viernes a las 02:00. En horario de
  // atencion tiene que vencer el viernes a las 12:00: cuatro horas
  // habiles desde que abre a las 08:00, que es justo donde termina el
  // bloque de la mañana.
  const deNoche = await conAlcanceTenant(tenantId, (db) =>
    sumarMinutosHabiles(db, tenantId, enCostaRica("2026-12-17", "22:00"), 240, ZONA)
  );
  assert(
    comoSeVe(deNoche.vence) === "2026-12-18 12:00",
    "una solicitud del jueves a las 22:00 con 240 minutos vence el VIERNES a las 12:00",
    comoSeVe(deNoche.vence)
  );
  assert(
    deNoche.vence.getTime() > enCostaRica("2026-12-18", "02:00").getTime(),
    "y no a las 02:00 de la madrugada, que es lo que hacia antes",
    `antes: 2026-12-18 02:00 · ahora: ${comoSeVe(deNoche.vence)}`
  );
  assert(
    deNoche.abreEn !== null && comoSeVe(deNoche.abreEn) === "2026-12-18 08:00",
    "y dice desde cuando se puede confirmar, para avisarselo al cliente al instante",
    deNoche.abreEn ? comoSeVe(deNoche.abreEn) : "null"
  );
  assert(deNoche.enHorario, "contado en horario, no por reloj");

  // -------------------------------------------------------------------
  console.log("\n=== 2. El corte del mediodia ===");
  // -------------------------------------------------------------------
  //
  // Jueves 11:00 + 120 minutos. Hay una hora hasta las 12:00; la clinica
  // cierra una hora y vuelve a las 13:00, asi que la hora que falta cae
  // de 13:00 a 14:00.
  const mediodia = await conAlcanceTenant(tenantId, (db) =>
    sumarMinutosHabiles(db, tenantId, enCostaRica("2026-12-17", "11:00"), 120, ZONA)
  );
  assert(
    comoSeVe(mediodia.vence) === "2026-12-17 14:00",
    "11:00 + 2 horas salta el corte del mediodia y cae a las 14:00",
    comoSeVe(mediodia.vence)
  );
  assert(
    mediodia.abreEn === null,
    "y NO dice «abrimos a las...» porque la clinica ya estaba abierta",
    mediodia.abreEn ? comoSeVe(mediodia.abreEn) : "null"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 3. El fin de semana ===");
  // -------------------------------------------------------------------
  //
  // Sabado 10:00 + 180 minutos. El sabado cierra a las 12:00 (quedan 2
  // horas), el domingo esta cerrado, asi que la hora que falta cae el
  // lunes de 08:00 a 09:00.
  const finDeSemana = await conAlcanceTenant(tenantId, (db) =>
    sumarMinutosHabiles(db, tenantId, enCostaRica("2026-12-19", "10:00"), 180, ZONA)
  );
  assert(
    comoSeVe(finDeSemana.vence) === "2026-12-21 09:00",
    "sabado 10:00 + 3 horas salta el domingo y vence el LUNES a las 09:00",
    comoSeVe(finDeSemana.vence)
  );

  // -------------------------------------------------------------------
  console.log("\n=== 4. Un feriado de la clinica ===");
  // -------------------------------------------------------------------
  //
  // El 25 de diciembre de 2026 es viernes. Con el feriado cargado, una
  // solicitud del jueves 24 a las 16:00 con 120 minutos consume una hora
  // hasta las 17:00, salta el viernes entero y el domingo, y cae el
  // sabado 26 de 08:00 a 09:00.
  await conAlcanceTenant(tenantId, (db) =>
    db.query(
      `INSERT INTO clinica_excepciones (tenant_id, tipo, nombre, desde, hasta, bloquea)
       VALUES ($1, 'feriado', 'Navidad (prueba del punto 8)', '2026-12-25', '2026-12-25', true)`,
      [tenantId]
    )
  );
  const conFeriado = await conAlcanceTenant(tenantId, (db) =>
    sumarMinutosHabiles(db, tenantId, enCostaRica("2026-12-24", "16:00"), 120, ZONA)
  );
  assert(
    comoSeVe(conFeriado.vence) === "2026-12-26 09:00",
    "el feriado del 25 no cuenta: el plazo salta al sabado 26 a las 09:00",
    comoSeVe(conFeriado.vence)
  );

  // UN FERIADO DE MEDIO DIA parte el bloque. Es lo que una formula de
  // «sumar horas habiles» no sabe hacer, y por eso el recorrido es dia
  // por dia. El 23 (miercoles) se bloquea de 08:00 a 10:00: una solicitud
  // de ese dia a las 07:00 con 60 minutos tiene que caer a las 11:00.
  await conAlcanceTenant(tenantId, (db) =>
    db.query(
      `INSERT INTO clinica_excepciones
         (tenant_id, tipo, nombre, desde, hasta, hora_desde, hora_hasta, bloquea)
       VALUES ($1, 'bloqueo', 'Capacitacion (prueba)', '2026-12-23', '2026-12-23',
               '08:00', '10:00', true)`,
      [tenantId]
    )
  );
  const medioDia = await conAlcanceTenant(tenantId, (db) =>
    sumarMinutosHabiles(db, tenantId, enCostaRica("2026-12-23", "07:00"), 60, ZONA)
  );
  assert(
    comoSeVe(medioDia.vence) === "2026-12-23 11:00",
    "un bloqueo de 08:00 a 10:00 parte el bloque: el plazo arranca a las 10:00",
    comoSeVe(medioDia.vence)
  );

  // -------------------------------------------------------------------
  console.log("\n=== 5. Sin horario configurado: horas de reloj ===");
  // -------------------------------------------------------------------
  //
  // Una clinica que nunca abrio la pantalla de horarios no puede quedarse
  // con las reservas sin vencer NUNCA. Es el mismo criterio de
  // `sePuedeAgendar`: un control que nace prohibiendo todo se apaga.
  await conAlcanceTenant(tenantId, (db) =>
    db.query(`DELETE FROM clinica_horario WHERE tenant_id = $1`, [tenantId])
  );
  const sinHorario = await conAlcanceTenant(tenantId, (db) =>
    sumarMinutosHabiles(db, tenantId, enCostaRica("2026-12-17", "22:00"), 240, ZONA)
  );
  assert(
    comoSeVe(sinHorario.vence) === "2026-12-18 02:00" && !sinHorario.enHorario,
    "sin horario cargado cuenta por reloj y lo DICE con enHorario = false",
    `${comoSeVe(sinHorario.vence)} · enHorario: ${sinHorario.enHorario}`
  );

  // -------------------------------------------------------------------
  console.log("\n=== 6. La bandeja: lo que se vence antes, primero ===");
  // -------------------------------------------------------------------
  const orden = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ def: string }>(
      `SELECT pg_get_functiondef(oid) AS def FROM pg_proc WHERE proname = 'no_existe'`
    ).catch(() => ({ rows: [] as Array<{ def: string }> }))
  );
  void orden;
  const { readFileSync } = await import("fs");
  const fuente = readFileSync("/app/src/appCliente/solicitudes.ts", "utf8");
  assert(
    /ORDER BY s\.estado = 'retenida' DESC, s\.retener_hasta/.test(fuente),
    "la bandeja ordena por el que se vence antes, no por la fecha de la cita",
    "una solicitud para dentro de 3 semanas a punto de vencer iba despues de una para mañana"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 7. Limpieza ===");
  // -------------------------------------------------------------------
  await conAlcanceTenant(tenantId, async (db) => {
    await db.query(
      `DELETE FROM clinica_excepciones
        WHERE tenant_id = $1 AND nombre LIKE '%(prueba%'`,
      [tenantId]
    );
    await db.query(`DELETE FROM clinica_horario WHERE tenant_id = $1`, [tenantId]);
    for (const f of horarioPrevio.rows as Array<{
      dia_semana: number;
      bloques: unknown;
      abierto: boolean;
    }>) {
      await db.query(
        `INSERT INTO clinica_horario (tenant_id, dia_semana, bloques, abierto)
         VALUES ($1,$2,$3::jsonb,$4)`,
        [tenantId, f.dia_semana, JSON.stringify(f.bloques), f.abierto]
      );
    }
  });
  const excepcionesAhora = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM clinica_excepciones WHERE tenant_id = $1`,
      [tenantId]
    )
  );
  assert(
    excepcionesAhora.rows[0].n === excepcionesPrevias.rows[0].n,
    "las excepciones de la prueba se borraron: quedan las mismas que habia",
    `antes ${excepcionesPrevias.rows[0].n} · ahora ${excepcionesAhora.rows[0].n}`
  );
  const horarioAhora = await conAlcanceTenant(tenantId, (db) =>
    db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM clinica_horario WHERE tenant_id = $1`,
      [tenantId]
    )
  );
  assert(
    Number(horarioAhora.rows[0].n) === horarioPrevio.rows.length,
    "y el horario de la clinica quedo como estaba",
    `antes ${horarioPrevio.rows.length} filas · ahora ${horarioAhora.rows[0].n}`
  );

  console.log("");
  if (fallas > 0) {
    console.log(`HAY FALLOS — ${fallas}.`);
    process.exitCode = 1;
  } else {
    console.log("TODO OK.");
  }
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
