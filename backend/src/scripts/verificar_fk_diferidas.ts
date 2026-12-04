// Punto 17 de la cola — ninguna clave foránea de la familia del tenant
// puede quedar sin diferir.
//
//   docker compose exec backend npx ts-node src/scripts/verificar_fk_diferidas.ts
//
// SIN --transpile-only: con él se tapan los errores de tipo.
//
// ---------------------------------------------------------------------
// POR QUÉ ESTE VERIFICADOR EXISTE
// ---------------------------------------------------------------------
//
// Es la TERCERA vez que el mismo defecto vuelve:
//
//   · la migración **092** difirió 42 claves foráneas porque la purga de
//     una clínica se trababa (D-006);
//   · la **177** difirió diez más «que habían vuelto»;
//   · la **246** difirió 34 más, todas en tablas creadas después.
//
// Vuelve porque es una regla del esquema que no estaba escrita en
// ninguna parte que se ejecute: quien agrega una tabla nueva con una
// clave foránea a `personas` no tiene cómo saber que tiene que diferirla,
// y el síntoma aparece meses después, en una purga que se traba en
// silencio.
//
// ---------------------------------------------------------------------
// QUÉ COMPRUEBA, EXACTAMENTE
// ---------------------------------------------------------------------
//
// Recorre la familia de tablas que `DELETE FROM tenants` borra en
// cascada —calculada del esquema, no de una lista— y falla si encuentra
// una clave foránea **entre dos tablas de esa familia** que no sea
// `ON DELETE CASCADE` ni `DEFERRABLE`.
//
// `DELETE FROM tenants` no es una sentencia: cada rama de la cascada la
// ejecuta un trigger interno como su propia sentencia, y una clave
// `NO ACTION` sin diferir se verifica al final de ESA, cuando la otra
// rama todavía no borró sus filas. Por eso el orden entre ramas decide
// si la purga pasa, y por eso falla de forma intermitente.
//
// LO QUE **NO** EXIGE: diferir una clave cuyo origen NO se borra con el
// tenant. Ahí diferir no serviría —la fila sobrevive al COMMIT y
// quedaría apuntando a un padre eliminado— y el camino correcto es
// borrarla a mano en `purga.ts`. Por eso la condición pide que **las dos
// puntas** estén en la familia.
//
// ---------------------------------------------------------------------
// Y COMPRUEBA QUE LA REGLA SIGUE MORDIENDO
// ---------------------------------------------------------------------
//
// Diferir no es aflojar: es mover cuándo se verifica. Para que eso no
// quede como una afirmación, el verificador **borra una persona que
// firmó algo** dentro de una transacción y comprueba que el COMMIT
// falla. Si alguien un día cambiara `DEFERRABLE` por `ON DELETE SET
// NULL` para «simplificar», esta aserción es la que lo encuentra.
// ---------------------------------------------------------------------

import { pool } from "../db";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-fk-diferidas";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/**
 * La familia de tablas que se borra con el tenant, y las claves foráneas
 * de esa familia que no están diferidas.
 *
 * SE CALCULA DEL ESQUEMA y no de una lista: una lista paralela es
 * exactamente lo que se desactualiza con la tabla número 35.
 */
const CONSULTA_SIN_DIFERIR = `
  WITH RECURSIVE cascada AS (
    SELECT 'tenants'::regclass AS tabla
    UNION
    SELECT con.conrelid
      FROM pg_constraint con
      JOIN cascada c ON c.tabla = con.confrelid
     WHERE con.contype = 'f' AND con.confdeltype = 'c'
  )
  SELECT con.conrelid::regclass::text AS tabla,
         con.conname AS clave,
         con.confrelid::regclass::text AS apunta_a
    FROM pg_constraint con
    JOIN pg_class cl ON cl.oid = con.conrelid
    JOIN pg_namespace ns ON ns.oid = cl.relnamespace
   WHERE con.contype = 'f'
     AND ns.nspname = 'public'
     AND con.confdeltype <> 'c'
     AND NOT con.condeferrable
     AND con.conrelid IN (SELECT tabla FROM cascada)
     AND con.confrelid IN (SELECT tabla FROM cascada)
   ORDER BY 1, 2
`;

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_fk_diferidas");
  await limpiar();

  try {
    // =================================================================
    console.log("\n1. Ninguna clave foránea de la familia del tenant sin diferir");
    // =================================================================
    const sinDiferir = await pool.query<{ tabla: string; clave: string; apunta_a: string }>(
      CONSULTA_SIN_DIFERIR
    );
    assert(
      sinDiferir.rows.length === 0,
      "cero claves foráneas sin diferir entre tablas que la purga borra",
      sinDiferir.rows.length === 0
        ? ""
        : `\n     ${sinDiferir.rows
            .map((f) => `${f.tabla}.${f.clave} -> ${f.apunta_a}`)
            .join("\n     ")}\n` +
            `     Diferilas con una migración nueva:\n` +
            `       ALTER TABLE <tabla> ALTER CONSTRAINT <clave> DEFERRABLE INITIALLY DEFERRED;\n` +
            `     Es el defecto D-006: la purga de una clínica se traba sin decirlo.`
    );

    // =================================================================
    console.log("\n2. Una clínica con actividad se puede purgar");
    // =================================================================
    //
    // ES LA PRUEBA DE VERDAD: no «las claves están diferidas» sino «el
    // DELETE pasa». Se siembra una clínica con lo que antes trababa la
    // purga —una persona que firmó cosas, controlados, migración,
    // paquetes— y se borra.
    const tenantId = (
      await pool.query<{ id: string }>(
        `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
         VALUES ($1,'activa',$2,'CR') RETURNING id`,
        [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
      )
    ).rows[0].id;

    const persona = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas
           (tenant_id, nombre, email, es_medico, es_admin_clinica, colegiatura, password_hash)
         VALUES ($1,'Dra. de la Purga',$2,true,true,'VET-17','x') RETURNING id`,
        [tenantId, `${PREFIJO}-medica@probe.test`]
      )
    ).rows[0].id;

    // `tenants.envios_liberados_por` -> personas: una de las 34.
    await pool.query(
      `UPDATE tenants SET envios_liberados_por = $2, envios_liberados_en = now() WHERE id = $1`,
      [tenantId, persona]
    );

    const propietario = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Dueño de la purga','70009001') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const paciente = (
      await pool.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Purga','Canino',1) RETURNING id`,
        [tenantId, propietario]
      )
    ).rows[0].id;

    // `cuidados_preventivos.confirmada_por` -> personas: otra de las 34,
    // y de las peores, porque se llena en la operación normal.
    await pool.query(
      `INSERT INTO cuidados_preventivos
         (tenant_id, paciente_id, tipo, fecha_aplicacion, fecha_proxima_recomendada,
          registrado_por, confirmada_por, confirmada_en)
       VALUES ($1,$2,'vacunacion',CURRENT_DATE,CURRENT_DATE + 365,$3,$3,now())`,
      [tenantId, paciente, persona]
    );

    // `inv_servicios.reemplazado_por_id` -> inv_servicios: una clave a
    // la MISMA tabla, que es el caso que más fácil se olvida.
    const viejoServicio = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, linea_negocio, especialidad, precio, duracion_min)
         VALUES ($1,'VIEJO','Servicio viejo','consulta','medicina_general',1000,10) RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const nuevoServicio = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_servicios
           (tenant_id, codigo, nombre, linea_negocio, especialidad, precio, duracion_min)
         VALUES ($1,'NUEVO','Servicio nuevo','consulta','medicina_general',1000,10) RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    await pool.query(
      `UPDATE inv_servicios SET reemplazado_por_id = $2, activo = false WHERE id = $1`,
      [viejoServicio, nuevoServicio]
    );

    // `mig_lotes` y `mig_pendientes`: dos más.
    const lote = (
      await pool.query<{ id: string }>(
        `INSERT INTO mig_lotes (tenant_id, etapa, modo, corrido_por)
         VALUES ($1,'etapa1','aplicado',$2) RETURNING id`,
        [tenantId, persona]
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO mig_pendientes
         (tenant_id, lote_id, cola, entidad, detalle, estado, resuelto_por, resuelto_en)
       VALUES ($1,$2,'paciente_sin_dueno','paciente','Probe','resuelto',$3,now())`,
      [tenantId, lote, persona]
    );

    const cuantas = await pool.query<{ n: string }>(
      `SELECT (SELECT count(*) FROM cuidados_preventivos WHERE tenant_id = $1)
            + (SELECT count(*) FROM mig_pendientes WHERE tenant_id = $1)
            + (SELECT count(*) FROM inv_servicios WHERE tenant_id = $1
                 AND reemplazado_por_id IS NOT NULL) AS n`,
      [tenantId]
    );
    assert(
      Number(cuantas.rows[0].n) === 3,
      "la clínica quedó sembrada en las tablas que traían las claves nuevas",
      { filas: cuantas.rows[0].n }
    );

    const borrado = await pool.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
    assert(
      borrado.rowCount === 1,
      "DELETE FROM tenants pasa: la purga de una clínica con actividad no se traba",
      borrado.rowCount
    );

    // =================================================================
    console.log("\n3. Diferir no aflojó la regla: solo movió cuándo se verifica");
    // =================================================================
    //
    // SE PRUEBA CON UNA CLAVE `NO ACTION`, y la elección importa.
    //
    // Medido sobre el esquema real: de las claves diferidas de esta
    // familia, **320 son `ON DELETE SET NULL`** —columnas de auditoría,
    // «quién lo confirmó», «quién lo corrió»— y para esas borrar al
    // padre no falla nunca: la referencia se pone en nulo. Las que de
    // verdad protegen algo son las **69 `NO ACTION`** y las 33
    // `RESTRICT`.
    //
    // La primera versión de esta prueba usaba `mig_lotes.corrido_por`,
    // que es SET NULL, y por eso «el COMMIT falla» no se cumplía: no
    // había nada que violar. La aserción estaba mal escrita, no el
    // esquema. Queda dicho porque es justo el error que una prueba
    // verde habría escondido.
    const otro = (
      await pool.query<{ id: string }>(
        `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
         VALUES ($1,'activa',$2,'CR') RETURNING id`,
        [`${PREFIJO}-segunda`, `${PREFIJO}-2@probe.test`]
      )
    ).rows[0].id;
    const medica = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas
           (tenant_id, nombre, email, es_medico, es_admin_clinica, colegiatura, password_hash)
         VALUES ($1,'Dra. que atendió',$2,true,true,'VET-17B','x') RETURNING id`,
        [otro, `${PREFIJO}-medica2@probe.test`]
      )
    ).rows[0].id;
    const dueno2 = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Dueño de la cita','70009002') RETURNING id`,
        [otro]
      )
    ).rows[0].id;
    const paciente2 = (
      await pool.query<{ id: string }>(
        `INSERT INTO pacientes (tenant_id, propietario_id, nombre, especie, numero_expediente)
         VALUES ($1,$2,'Citado','Canino',1) RETURNING id`,
        [otro, dueno2]
      )
    ).rows[0].id;
    // `citas.medico_id` -> personas es NO ACTION y está diferida desde la
    // migración 092: es exactamente la clase de clave que la purga
    // necesita diferida y que la operación necesita que siga mordiendo.
    await pool.query(
      `INSERT INTO citas
         (tenant_id, paciente_id, medico_id, fecha, hora_inicio, hora_fin, duracion_minutos,
          prioridad, estado, motivo_consulta)
       VALUES ($1,$2,$3, CURRENT_DATE + 1, '09:00', '09:30', 30, 'normal', 'programada','Control')`,
      [otro, paciente2, medica]
    );

    const cliente = await pool.connect();
    let mensaje = "";
    try {
      await cliente.query("BEGIN");
      // BORRAR SOLO LA PERSONA, dejando la cita que la apunta. La
      // sentencia pasa —la clave está diferida— y el COMMIT tiene que
      // fallar.
      const r = await cliente.query(`DELETE FROM personas WHERE id = $1`, [medica]);
      assert(
        r.rowCount === 1,
        "borrar a la médica no falla en la sentencia: el chequeo está diferido al COMMIT",
        r.rowCount
      );
      await cliente.query("COMMIT");
    } catch (err) {
      mensaje = (err as Error).message;
      await cliente.query("ROLLBACK").catch(() => undefined);
    } finally {
      cliente.release();
    }
    assert(
      mensaje.includes("citas") &&
        (mensaje.includes("viola la llave") || mensaje.toLowerCase().includes("foreign key")),
      "y el COMMIT FALLA por la cita: la regla sigue mordiendo, solo que al confirmar",
      mensaje.slice(0, 160)
    );

    const sigueAhi = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM personas WHERE id = $1`,
      [medica]
    );
    assert(
      sigueAhi.rows[0].n === "1",
      "la médica NO se borró: la transacción se abortó entera",
      sigueAhi.rows[0].n
    );

    // Y LA CLÍNICA ENTERA SÍ SE BORRA, con la cita adentro: es la purga.
    const purgada = await pool.query(`DELETE FROM tenants WHERE id = $1`, [otro]);
    assert(
      purgada.rowCount === 1,
      "pero borrar la clínica entera pasa, con su cita y su médica adentro",
      purgada.rowCount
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
