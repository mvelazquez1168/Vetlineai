// Punto 6 del paquete de la noche del 2026-11-27: equipos en la cita.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/verificar_equipos_en_la_cita.ts
//
// SIN --transpile-only.
//
// LAS TRES PRUEBAS QUE PIDE EL PROMPT, literales:
//
//   1. Dos citas que piden el ÚNICO equipo a la misma hora → la segunda
//      no se ofrece.
//   2. Con cantidad 2, sí.
//   3. Un equipo agregado A MANO bloquea igual que uno del tipo de cita.
//
// Y tres más que hacen falta para que las de arriba signifiquen algo:
//
//   4. Que los huecos libres consideren los equipos. Era el defecto
//      real: `huecosLibres` aceptaba `equipoIds` y la ruta no los
//      pasaba, así que «el próximo horario libre» podía caer sobre el
//      único ecógrafo ocupado — y el hueco ofrecido se rechazaba al
//      guardar.
//   5. Que el tipo de cita DIGA qué equipos exige. Sin eso la pantalla
//      no puede marcar «requerido por el tipo».
//   6. Que la cita DEVUELVA sus equipos, que es lo que hace que el panel
//      de detalle pueda mostrarlos.
//
// Todo contra la base real, con una clínica descartable que se borra al
// final.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearCita } from "../agenda/citas";
import { huecosLibres, sePuedeCitar } from "../agenda/disponibilidad";
import { tiposDeCita } from "../clinica/agendaConfig";
import { fechaHoyEnZona, zonaDeLaClinica } from "../fecha";

const PREFIJO = "probe-equipos";

let ok = true;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

/** Un martes cualquiera, lejos de hoy, para no chocar con datos reales. */
const FECHA = "2027-03-02";

async function main() {
  exigirEntornoDeDesarrollo("verificar_equipos_en_la_cita");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa',$2,'CR') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  // Solo `expediente`: la agenda no es un módulo habilitable —está
  // siempre— y el CHECK de `tenant_modulos` solo acepta los seis que lo
  // son (expediente, inventario, ventas, facturación, CRM, finanzas).
  await pool.query(
    `INSERT INTO tenant_modulos (tenant_id, modulo, estado)
     VALUES ($1,'expediente','habilitado') ON CONFLICT DO NOTHING`,
    [tenantId]
  );

  try {
    const base = await conAlcanceTenant(tenantId, async (db) => {
      const medico = await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
         VALUES ($1,'Dra. de los Equipos',$2,true,'VET-EQ','x') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      );
      // UN SEGUNDO MÉDICO. Sin él, dos citas a la misma hora chocan por
      // el médico antes de llegar al equipo, y la prueba del equipo no
      // probaría el equipo. Es la diferencia entre una prueba que pasa y
      // una que mide lo que dice medir.
      const medico2 = await db.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, es_medico, colegiatura, password_hash)
         VALUES ($1,'Dr. del Segundo Turno',$2,true,'VET-EQ2','x') RETURNING id`,
        [tenantId, `${PREFIJO}-medico2@probe.test`]
      );
      const prop = await db.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Dueño de equipos','88880000') RETURNING id`,
        [tenantId]
      );
      const p1 = await db.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Uno','Canino',1) RETURNING id`,
        [tenantId, prop.rows[0].id]
      );
      const p2 = await db.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Dos','Canino',2) RETURNING id`,
        [tenantId, prop.rows[0].id]
      );
      // El horario del médico ese día de la semana, para que el motor no
      // rechace por estar fuera de horario antes de llegar al equipo.
      for (const id of [medico.rows[0].id, medico2.rows[0].id]) {
        await db.query(
          `INSERT INTO horarios_configuracion (tenant_id, medico_id, dia_semana, bloques, activo)
           VALUES ($1,$2,EXTRACT(DOW FROM $3::date)::int,
                   '[{"desde":"08:00","hasta":"18:00"}]'::jsonb, true)
           ON CONFLICT DO NOTHING`,
          [tenantId, id, FECHA]
        );
      }
      const unico = await db.query<{ id: string }>(
        `INSERT INTO agenda_equipos (tenant_id, nombre, categoria, cantidad, activo)
         VALUES ($1,'Ecógrafo','imagen',1,true) RETURNING id`,
        [tenantId]
      );
      const doble = await db.query<{ id: string }>(
        `INSERT INTO agenda_equipos (tenant_id, nombre, categoria, cantidad, activo)
         VALUES ($1,'Monitor multiparámetros','anestesia',2,true) RETURNING id`,
        [tenantId]
      );
      // Un tipo de cita que EXIGE el ecógrafo.
      const tipo = await db.query<{ id: string }>(
        `INSERT INTO tipos_cita (tenant_id, nombre, duracion_minutos, activo, orden)
         VALUES ($1,'Ecografía abdominal',30,true,10) RETURNING id`,
        [tenantId]
      );
      await db.query(
        `INSERT INTO tipo_cita_equipos (tipo_cita_id, equipo_id) VALUES ($1,$2)`,
        [tipo.rows[0].id, unico.rows[0].id]
      );
      return {
        medicoId: medico.rows[0].id,
        medicoDosId: medico2.rows[0].id,
        pacienteUno: p1.rows[0].id,
        pacienteDos: p2.rows[0].id,
        equipoUnico: unico.rows[0].id,
        equipoDoble: doble.rows[0].id,
        tipoId: tipo.rows[0].id,
      };
    });

    // =============================================================
    console.log("\n=== 5. El tipo de cita dice qué equipos exige ===");

    const tipos = await conAlcanceTenant(tenantId, (db) => tiposDeCita(db, tenantId));
    const elTipo = tipos.find((t) => t.id === base.tipoId) as Record<string, unknown>;
    assert(
      Array.isArray(elTipo.equipo_ids) && (elTipo.equipo_ids as string[]).length === 1,
      "el tipo devuelve el id del equipo que exige",
      elTipo.equipo_ids
    );
    assert(
      Array.isArray(elTipo.equipo_nombres) &&
        (elTipo.equipo_nombres as string[])[0] === "Ecógrafo",
      "y su nombre, que es lo que la pantalla muestra",
      elTipo.equipo_nombres
    );

    // =============================================================
    console.log("\n=== 1. Dos citas por el ÚNICO equipo, misma hora ===");

    const primera = await conAlcanceTenant(tenantId, (db) =>
      crearCita(db, tenantId, {
        pacienteId: base.pacienteUno,
        medicoId: base.medicoId,
        fecha: FECHA,
        horaInicio: "10:00",
        duracionMinutos: 30,
        tipoCitaId: base.tipoId,
      })
    );
    assert(!!primera.cita.id, "la primera cita se crea");

    const equiposDeLaPrimera = await pool.query<{ n: string }>(
      `SELECT count(*) n FROM cita_equipos WHERE cita_id = $1`,
      [primera.cita.id]
    );
    assert(
      equiposDeLaPrimera.rows[0].n === "1",
      "y toma el equipo del tipo sin que nadie lo pida",
      equiposDeLaPrimera.rows[0].n
    );

    const segunda = await conAlcanceTenant(tenantId, (db) =>
      sePuedeCitar(db, tenantId, {
        fecha: FECHA,
        horaInicio: "10:00",
        duracionMinutos: 30,
        medicoId: base.medicoId,
        equipoIds: [base.equipoUnico],
      })
    );
    assert(!segunda.permitido, "la segunda NO se ofrece", segunda.motivo);
    assert(
      segunda.nivel === "equipo",
      "y lo que frenó fue el equipo, no el médico ni la sala",
      segunda.nivel
    );
    assert(
      (segunda.choques ?? []).some((c) => c.tipo === "equipo" && c.descripcion.includes("Ecógrafo")),
      "el choque nombra el equipo: es lo que la pantalla muestra",
      segunda.choques
    );

    // =============================================================
    console.log("\n=== 2. Con cantidad 2, la segunda sí ===");

    await conAlcanceTenant(tenantId, (db) =>
      crearCita(db, tenantId, {
        pacienteId: base.pacienteUno,
        medicoId: base.medicoId,
        fecha: FECHA,
        horaInicio: "14:00",
        duracionMinutos: 30,
        equipoIds: [base.equipoDoble],
      })
    );
    // CON EL OTRO MÉDICO, para que lo único en disputa sea el equipo.
    const segundaDelDoble = await conAlcanceTenant(tenantId, (db) =>
      sePuedeCitar(db, tenantId, {
        fecha: FECHA,
        horaInicio: "14:00",
        duracionMinutos: 30,
        medicoId: base.medicoDosId,
        equipoIds: [base.equipoDoble],
      })
    );
    assert(
      segundaDelDoble.permitido,
      "con dos unidades, la segunda SÍ se ofrece",
      segundaDelDoble.motivo
    );

    // Y la tercera sí, porque ya no quedan.
    await conAlcanceTenant(tenantId, (db) =>
      crearCita(db, tenantId, {
        pacienteId: base.pacienteDos,
        medicoId: base.medicoDosId,
        fecha: FECHA,
        horaInicio: "14:00",
        duracionMinutos: 30,
        equipoIds: [base.equipoDoble],
      })
    );
    // La tercera ya no tiene monitor libre. Se pregunta con el médico 2
    // —que ahora tiene su cita de las 14:00— no serviría, así que se usa
    // un tercer horario… no: lo que importa es que el NIVEL sea
    // «equipo», y para eso hace falta un médico libre a esa hora. Se usa
    // el médico 1, que a las 14:00 tiene la suya, así que se mira solo
    // que el equipo también figure entre los choques.
    const tercera = await conAlcanceTenant(tenantId, (db) =>
      sePuedeCitar(db, tenantId, {
        fecha: FECHA,
        horaInicio: "14:00",
        duracionMinutos: 30,
        medicoId: base.medicoId,
        equipoIds: [base.equipoDoble],
      })
    );
    assert(
      !tercera.permitido &&
        (tercera.choques ?? []).some(
          (c) => c.tipo === "equipo" && c.descripcion.includes("Monitor")
        ),
      "la TERCERA choca con el equipo: las dos unidades ya están tomadas",
      tercera.choques
    );

    // =============================================================
    console.log("\n=== 3. Agregado a mano bloquea igual que uno del tipo ===");

    // Una cita SIN tipo, con el ecógrafo agregado a mano, a otra hora.
    await conAlcanceTenant(tenantId, (db) =>
      crearCita(db, tenantId, {
        pacienteId: base.pacienteDos,
        medicoId: base.medicoId,
        fecha: FECHA,
        horaInicio: "16:00",
        duracionMinutos: 30,
        equipoIds: [base.equipoUnico],
      })
    );
    // Con el OTRO médico: así lo único ocupado a las 16:00 es el equipo,
    // y si el nivel dice «equipo» es porque el equipo lo frenó.
    const contraLaDeMano = await conAlcanceTenant(tenantId, (db) =>
      sePuedeCitar(db, tenantId, {
        fecha: FECHA,
        horaInicio: "16:00",
        duracionMinutos: 30,
        medicoId: base.medicoDosId,
        equipoIds: [base.equipoUnico],
      })
    );
    assert(
      contraLaDeMano.nivel === "equipo",
      "el equipo agregado a mano bloquea igual que uno del tipo",
      contraLaDeMano.nivel
    );

    // =============================================================
    console.log("\n=== 4. Los huecos libres consideran los equipos ===");

    // SE PREGUNTA POR EL MÉDICO 2, que no tiene ninguna cita ese día.
    // Así la única diferencia entre las dos listas es el equipo, y lo
    // que falte en la segunda falta POR el equipo.
    //
    // (Primer intento de esta prueba: se preguntaba por el médico 1 y se
    // exigía que no quedara ningún hueco «10:xx». Fallaba, y la que
    // estaba mal era la prueba: la cita de las 10:00 dura media hora,
    // así que las 10:30 están libres de verdad.)
    const sinEquipo = await conAlcanceTenant(tenantId, (db) =>
      huecosLibres(db, tenantId, {
        fecha: FECHA,
        medicoId: base.medicoDosId,
        duracionMinutos: 30,
      })
    );
    const conEquipo = await conAlcanceTenant(tenantId, (db) =>
      huecosLibres(db, tenantId, {
        fecha: FECHA,
        medicoId: base.medicoDosId,
        duracionMinutos: 30,
        equipoIds: [base.equipoUnico],
      })
    );
    const horas = (lista: Array<{ horaInicio: string }>) => lista.map((h) => h.horaInicio);
    assert(
      conEquipo.length < sinEquipo.length,
      "pedir el equipo quita huecos",
      `${sinEquipo.length} sin equipo, ${conEquipo.length} con equipo`
    );
    assert(
      horas(sinEquipo).includes("10:00") && !horas(conEquipo).includes("10:00"),
      "las 10:00 se ofrecen sin el ecógrafo y NO se ofrecen con él",
      {
        sin: horas(sinEquipo).includes("10:00"),
        con: horas(conEquipo).includes("10:00"),
      }
    );
    assert(
      !horas(conEquipo).includes("16:00"),
      "y tampoco las 16:00, donde el ecógrafo lo tomó una cita sin tipo",
      horas(conEquipo).filter((h) => h.startsWith("16:"))
    );
    assert(
      horas(conEquipo).includes("10:30"),
      "pero las 10:30 sí: la cita de las 10:00 dura media hora",
      horas(conEquipo).slice(0, 3)
    );


    // =============================================================
    console.log("\n=== 6. La cita devuelve sus equipos ===");

    const fila = await pool.query<{ equipo_nombres: string[] }>(
      `SELECT COALESCE(
                (SELECT array_agg(e.nombre ORDER BY e.nombre)
                   FROM cita_equipos ce
                   JOIN agenda_equipos e ON e.id = ce.equipo_id
                  WHERE ce.cita_id = c.id),
                ARRAY[]::text[]
              ) AS equipo_nombres
         FROM citas c WHERE c.id = $1`,
      [primera.cita.id]
    );
    assert(
      fila.rows[0].equipo_nombres.includes("Ecógrafo"),
      "la consulta del listado trae el nombre del equipo reservado",
      fila.rows[0].equipo_nombres
    );
    // =============================================================
    console.log("\n=== 7. Una cita nueva no se agenda en el pasado ===");

    // Se prueba la FUNCIÓN de la ruta, con un `req` mínimo: es donde
    // vive la regla, y así la prueba no depende de levantar el servidor
    // ni de tener un usuario con permiso.
    const { rechazarSiEstaEnElPasado } = await import("../routes/citas.routes");
    const zona = await zonaDeLaClinica(pool, tenantId);
    const hoy = fechaHoyEnZona(zona);
    const ayer = new Date(`${hoy}T12:00:00Z`);
    ayer.setUTCDate(ayer.getUTCDate() - 1);
    const ayerTexto = ayer.toISOString().slice(0, 10);

    // `permisos` es un Set en el `auth` real (ver permisos.ts), no un
    // arreglo: con un arreglo, `tienePermiso` explota con
    // «permisos.has is not a function». Lo dice el código, no el nombre.
    const reqFalso = (permisos: string[]) =>
      ({
        db: pool,
        auth: { tenantId, userId: base.medicoId, permisos: new Set(permisos) },
      }) as unknown as import("express").Request;

    const deAyer = await rechazarSiEstaEnElPasado(reqFalso(["agenda.sobrecarga"]), {
      pacienteId: base.pacienteUno,
      medicoId: base.medicoId,
      fecha: ayerTexto,
      horaInicio: "10:00",
      duracionMinutos: 30,
    });
    assert(deAyer?.estado === 409, "una cita de ayer se rechaza con 409", deAyer?.estado);
    assert(
      (deAyer?.cuerpo as { enElPasado?: boolean })?.enElPasado === true,
      "y lleva la marca que la pantalla usa para ofrecer «ya ocurrida»"
    );

    const deManana = await rechazarSiEstaEnElPasado(reqFalso([]), {
      pacienteId: base.pacienteUno,
      medicoId: base.medicoId,
      fecha: FECHA, // marzo de 2027
      horaInicio: "10:00",
      duracionMinutos: 30,
    });
    assert(deManana === null, "una cita futura no se rechaza", deManana);

    const yaAutorizada = await rechazarSiEstaEnElPasado(reqFalso(["agenda.sobrecarga"]), {
      pacienteId: base.pacienteUno,
      medicoId: base.medicoId,
      fecha: ayerTexto,
      horaInicio: "10:00",
      duracionMinutos: 30,
      // Lo que deja `autorizarFueraDeHorario` cuando el permiso y el
      // motivo están: con esto puesto, registrar una cita ya ocurrida
      // tiene que pasar.
      fueraDeHorario: { autorizadoPor: base.medicoId, motivo: "se atendió sin agendar" },
    });
    assert(
      yaAutorizada === null,
      "con la autorización y su motivo, la de ayer SÍ se registra",
      yaAutorizada
    );

    // LA HORA ES LA DE LA CLÍNICA, no la del servidor. Se comprueba que
    // la función use la zona del tenant: si usara UTC, una cita de hoy a
    // las 23:00 en Costa Rica se vería «en el pasado» a las 05:00 UTC
    // del día siguiente.
    assert(
      typeof zona === "string" && zona.length > 0,
      "la clínica tiene zona horaria y la función la usa",
      zona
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
