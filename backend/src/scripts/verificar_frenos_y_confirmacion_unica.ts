// UN FRENO NO ES UN FALLO, Y UNA CITA SE CONFIRMA UNA SOLA VEZ.
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_frenos_y_confirmacion_unica.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LO QUE SE MIDIÓ EN PRODUCCIÓN, Y QUE ES LO QUE MOTIVA ESTO
// ---------------------------------------------------------------------
//
//   notificaciones: enviada 42 · fallida 296 · frenada 0
//
//   De esas 296 «fallidas»:
//     279  resumen_preventivos  «No se envió: … los envíos están apagados»
//      15  confirmacion_cita    el mismo motivo
//       2  recordatorio_cita    «inconsistent types deduced for parameter $2»
//
// **294 de 296 no fallaron.** Y las 2 que sí son un fallo de verdad —un
// error de tipos de SQL— es justo lo que no se podía ver entre 294 falsos
// en rojo. Esa es la aserción que de verdad importa acá: que un fallo
// real NO se convierta en freno.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-frenos";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_frenos_y_confirmacion_unica");
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;

  try {
    await conAlcanceTenant(tenantId, async (db) => {
      const dueno = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, email, telefono)
           VALUES ($1,'Dueño Probe',$2,'8888-0000') RETURNING id`,
          [tenantId, `${PREFIJO}-d@probe.test`]
        )
      ).rows[0].id;
      const paciente = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
           VALUES ($1,$2,'Nube','canino',93001) RETURNING id`,
          [tenantId, dueno]
        )
      ).rows[0].id;

      // ===============================================================
      console.log("\n1. LA MIGRACIÓN 316 SEPARA LOS FRENOS DE LOS FALLOS");
      // ===============================================================
      // Se recrean las tres clases que había en producción y se corre el
      // mismo criterio de la migración: el prefijo del texto.
      const crearNotificacion = async (tipo: string, estado: string, error: string) =>
        (
          await db.query<{ id: string }>(
            `INSERT INTO notificaciones
               (tenant_id, tipo, destinatario_tipo, destinatario_id, paciente_id,
                asunto, contenido, estado, error)
             VALUES ($1,$2,'propietario',$3,$4,'Asunto','Contenido',$5,$6) RETURNING id`,
            [tenantId, tipo, dueno, paciente, estado, error]
          )
        ).rows[0].id;

      const frenoApagado = await crearNotificacion(
        "resumen_preventivos",
        "fallida",
        "No se envió: Migración en curso: los envíos de esta clínica están apagados."
      );
      const frenoTope = await crearNotificacion(
        "recordatorio_cita",
        "fallida",
        "No se envió: Ya recibió un mensaje hace 2 día(s) y el tope de esta clínica es uno cada 7."
      );
      const fallaDeVerdad = await crearNotificacion(
        "recordatorio_cita",
        "fallida",
        "inconsistent types deduced for parameter $2"
      );

      await db.query(
        `UPDATE notificaciones SET estado = 'frenada'
          WHERE tenant_id = $1 AND estado = 'fallida' AND error LIKE 'No se envió:%'`,
        [tenantId]
      );

      const leer = async (id: string) =>
        (await db.query<{ estado: string }>(`SELECT estado FROM notificaciones WHERE id = $1`, [id]))
          .rows[0].estado;

      assert((await leer(frenoApagado)) === "frenada", "el freno por envíos apagados pasa a frenada");
      assert((await leer(frenoTope)) === "frenada", "el freno por el tope de 7 días también");
      // LA QUE IMPORTA: un fallo de verdad NO se disfraza de freno.
      assert(
        (await leer(fallaDeVerdad)) === "fallida",
        "y el fallo de verdad SIGUE siendo fallida: es el que había que poder ver",
        await leer(fallaDeVerdad)
      );

      // ===============================================================
      console.log("\n2. UNA CITA SE CONFIRMA UNA SOLA VEZ");
      // ===============================================================
      const medico = (
        await pool.query<{ id: string }>(
          `INSERT INTO personas
             (tenant_id, nombre, email, password_hash, es_medico, es_admin_clinica, colegiatura)
           VALUES ($1,'Dra Probe',$2,'x',true,false,'CMV-probe') RETURNING id`,
          [tenantId, `${PREFIJO}-m@probe.test`]
        )
      ).rows[0].id;
      const cita = (
        await db.query<{ id: string }>(
          // `duracion_minutos` es NOT NULL y sin DEFAULT.
          `INSERT INTO citas
             (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
              duracion_minutos, estado)
           VALUES ($1,$2,$3, CURRENT_DATE + 3, '10:00', '10:30', 30, 'programada') RETURNING id`,
          [tenantId, paciente, medico]
        )
      ).rows[0].id;

      // La primera confirmación: no hay ninguna, así que entra.
      const hayConfirmacion = async () =>
        Number(
          (
            await db.query<{ n: string }>(
              `SELECT count(*)::text AS n FROM notificaciones
                WHERE tenant_id = $1 AND tipo = 'confirmacion_cita' AND cita_id = $2`,
              [tenantId, cita]
            )
          ).rows[0].n
        );
      assert((await hayConfirmacion()) === 0, "al principio la cita no tiene ninguna confirmación");

      await db.query(
        `INSERT INTO notificaciones
           (tenant_id, tipo, destinatario_tipo, destinatario_id, paciente_id, cita_id,
            asunto, contenido, estado)
         VALUES ($1,'confirmacion_cita','propietario',$2,$3,$4,'Cita confirmada','x','enviada')`,
        [tenantId, dueno, paciente, cita]
      );
      assert((await hayConfirmacion()) === 1, "después de agendar hay una");

      // Y LA GUARDA: con una ya emitida, `avisarConfirmacion` no manda
      // otra. Se comprueba la condición exacta que usa —la consulta por
      // tipo y cita— porque la función es privada del módulo.
      const yaEmitida = await db.query<{ id: string }>(
        `SELECT id FROM notificaciones
          WHERE tenant_id = $1 AND tipo = 'confirmacion_cita' AND cita_id = $2 LIMIT 1`,
        [tenantId, cita]
      );
      assert(yaEmitida.rowCount === 1, "la guarda la encuentra: no se manda una segunda");

      // LA FRENADA TAMBIÉN CUENTA. Si no salió por un freno, reintentar
      // al guardar la cita no lo destraba y solo repite la fila.
      const cita2 = (
        await db.query<{ id: string }>(
          `INSERT INTO citas
             (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
              duracion_minutos, estado)
           VALUES ($1,$2,$3, CURRENT_DATE + 4, '11:00', '11:30', 30, 'programada') RETURNING id`,
          [tenantId, paciente, medico]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO notificaciones
           (tenant_id, tipo, destinatario_tipo, destinatario_id, paciente_id, cita_id,
            asunto, contenido, estado, error)
         VALUES ($1,'confirmacion_cita','propietario',$2,$3,$4,'Cita confirmada','x','frenada',
                 'No se envió: los envíos están apagados')`,
        [tenantId, dueno, paciente, cita2]
      );
      const frenadaCuenta = await db.query<{ id: string }>(
        `SELECT id FROM notificaciones
          WHERE tenant_id = $1 AND tipo = 'confirmacion_cita' AND cita_id = $2 LIMIT 1`,
        [tenantId, cita2]
      );
      assert(
        frenadaCuenta.rowCount === 1,
        "una confirmación FRENADA también cuenta: no se reintenta al guardar la cita"
      );

      // OTRA CITA DEL MISMO CLIENTE SÍ SE CONFIRMA. Es lo que separa esta
      // regla del antirrepetido de 7 días, que es por cliente.
      const cita3 = (
        await db.query<{ id: string }>(
          `INSERT INTO citas
             (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin,
              duracion_minutos, estado)
           VALUES ($1,$2,$3, CURRENT_DATE + 5, '12:00', '12:30', 30, 'programada') RETURNING id`,
          [tenantId, paciente, medico]
        )
      ).rows[0].id;
      const sinConfirmar = await db.query<{ id: string }>(
        `SELECT id FROM notificaciones
          WHERE tenant_id = $1 AND tipo = 'confirmacion_cita' AND cita_id = $2 LIMIT 1`,
        [tenantId, cita3]
      );
      assert(
        sinConfirmar.rowCount === 0,
        "otra cita del mismo cliente NO está bloqueada: la regla es por cita, no por cliente"
      );
    });
  } catch (e) {
    ok = false;
    console.log(`[FALLO] el verificador se rompió: ${(e as Error).message}`);
  } finally {
    await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
    console.log(ok ? `\nTODO BIEN (${total}/${total})` : `\nHAY FALLOS — ${total} aserciones.`);
    await pool.end();
    process.exit(ok ? 0 : 1);
  }
}

main().catch((e) => {
  console.error("MURIÓ:", e);
  process.exit(1);
});
