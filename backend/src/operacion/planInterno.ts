import { pool } from "../db";

// ---------------------------------------------------------------------
// PONER UNA CLÍNICA EN EL PLAN INTERNO — punto 8 del 2026-12-03.
//
//   docker compose run --rm --no-deps backend \
//     node dist/operacion/planInterno.js --tenant <uuid> [--aplicar]
//
// Sin `--aplicar` dice qué haría y no escribe nada.
//
// ---------------------------------------------------------------------
// POR QUÉ ES UN GUION Y NO UNA MIGRACIÓN
// ---------------------------------------------------------------------
//
// Crear el plan es un cambio de esquema y va en la migración 229.
// Decidir que **esta** clínica no paga es una decisión comercial, y
// meterla en una migración significaría que cualquier base que corra
// las migraciones —la de desarrollo, la de un futuro cliente— se
// encuentre con una clínica exenta que nadie decidió.
//
// ---------------------------------------------------------------------
// QUÉ HACE CON EL PERÍODO
// ---------------------------------------------------------------------
//
// `suscripciones.periodo_fin` es NOT NULL, así que no se puede dejar
// vacío para decir «no vence». Se pone en el año 2999 y hay que ser
// claro sobre qué significa: **no es ahí cuando vence**. Nada mira esa
// fecha para esta clínica, porque los cinco procesos que la mirarían
// preguntan antes si el plan es interno y se van. La fecha está porque
// la columna la exige; la promesa la cumple `planes.interno`.
// ---------------------------------------------------------------------

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

const SIN_VENCIMIENTO = "2999-12-31T00:00:00Z";

async function main(): Promise<void> {
  const tenantId = argumento("tenant");
  const aplicar = process.argv.includes("--aplicar");

  if (!tenantId) {
    console.error(
      "Falta el tenant. Uso:\n" +
        "  node dist/operacion/planInterno.js --tenant <uuid> [--aplicar]"
    );
    process.exit(2);
  }

  const plan = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM planes WHERE codigo = 'interno' AND interno = true`
  );
  if (!plan.rows[0]) {
    console.error(
      "No existe el plan interno. Falta correr la migración 229 en esta base."
    );
    process.exit(2);
  }

  const t = await pool.query<{
    nombre: string;
    suscripcion_id: string | null;
    estado: string | null;
    plan_nombre: string | null;
    plan_interno: boolean | null;
  }>(
    `SELECT t.nombre, t.suscripcion_id, s.estado, p.nombre AS plan_nombre, p.interno AS plan_interno
       FROM tenants t
       LEFT JOIN suscripciones s ON s.id = t.suscripcion_id
       LEFT JOIN planes p ON p.id = s.plan_id
      WHERE t.id = $1`,
    [tenantId]
  );
  const clinica = t.rows[0];
  if (!clinica) {
    console.error(`No existe la clínica ${tenantId}.`);
    process.exit(2);
  }

  console.log(`Clínica: ${clinica.nombre} (${tenantId})`);
  console.log(
    `Hoy: ${
      clinica.suscripcion_id
        ? `plan «${clinica.plan_nombre}», estado «${clinica.estado}»${clinica.plan_interno ? " (ya es interno)" : ""}`
        : "SIN suscripción (modo de arranque)"
    }`
  );
  console.log(`Destino: plan «${plan.rows[0].nombre}», estado «activa», sin vencimiento.`);
  console.log(aplicar ? "Modo: APLICAR" : "Modo: ENSAYO (no escribe nada)");
  console.log("");

  if (clinica.plan_interno) {
    console.log("Ya estaba en el plan interno. No hay nada que hacer.");
    await pool.end();
    return;
  }

  if (!aplicar) {
    console.log("Nada se escribió. Para aplicarlo: agregar --aplicar.");
    await pool.end();
    return;
  }

  const cliente = await pool.connect();
  try {
    await cliente.query("BEGIN");

    if (clinica.suscripcion_id) {
      // YA TENÍA SUSCRIPCIÓN: se mueve de plan, no se crea otra. Dos
      // suscripciones para el mismo tenant romperían todo lo que hace
      // `JOIN suscripciones s ON s.id = t.suscripcion_id`.
      await cliente.query(
        `UPDATE suscripciones
            SET plan_id = $2, estado = 'activa', periodicidad = 'mensual',
                precio_pactado_usd = 0, credito_pactado_usd = 0,
                periodo_fin = $3, proximo_cobro_en = NULL,
                cobro_intento_desde = NULL, periodos_suspendida_consecutivos = 0,
                suspendida_manualmente = false, estado_antes_bloqueo = NULL,
                finalizada_en = NULL
          WHERE id = $1`,
        [clinica.suscripcion_id, plan.rows[0].id, SIN_VENCIMIENTO]
      );
      console.log("Suscripción existente movida al plan interno.");
    } else {
      const nueva = await cliente.query<{ id: string }>(
        `INSERT INTO suscripciones
           (tenant_id, plan_id, periodicidad, precio_pactado_usd, credito_pactado_usd,
            medicos_contratados, estado, periodo_inicio, periodo_fin)
         VALUES ($1, $2, 'mensual', 0, 0, 99, 'activa', now(), $3)
         RETURNING id`,
        [tenantId, plan.rows[0].id, SIN_VENCIMIENTO]
      );
      await cliente.query(`UPDATE tenants SET suscripcion_id = $2 WHERE id = $1`, [
        tenantId,
        nueva.rows[0].id,
      ]);
      console.log("Suscripción interna creada.");
    }

    // `tenants.estado_suscripcion` es una copia del estado que leen
    // varias pantallas. Si no se actualiza acá, la clínica diría una
    // cosa en el panel y otra en su propio inicio.
    await cliente.query(`UPDATE tenants SET estado_suscripcion = 'activa' WHERE id = $1`, [
      tenantId,
    ]);

    // EL PLAN TAMBIÉN VA EN `tenants.plan_id`, Y FALTABA.
    //
    // Este guion dejaba el plan solo en `suscripciones`, pero media
    // aplicación —entre ella `GET /admin/plan`, que es la pantalla «Plan
    // y consumo»— lo lee de `tenants.plan_id`. Resultado medido el 7 de
    // diciembre en la clínica de demostración: tenía su suscripción
    // interna desde el día 3 y la pantalla igual decía «Esta clínica no
    // tiene un plan asignado», y por eso no se le podían asignar agentes
    // de IA a nadie.
    //
    // Es el mismo dato en dos lugares, que es un defecto aunque hoy
    // coincidan. Mientras las dos columnas existan, este guion escribe
    // las dos.
    await cliente.query(`UPDATE tenants SET plan_id = $2 WHERE id = $1`, [
      tenantId,
      plan.rows[0].id,
    ]);

    // La ventana de purga que pudiera haber quedado abierta: si la
    // clínica es interna, no se borra nunca.
    await cliente.query(
      `UPDATE tenants
          SET purga_programada_para = NULL, purga_aviso_en = NULL, ventana_purga_origen = NULL
        WHERE id = $1`,
      [tenantId]
    );

    // La fila de saldo tiene que existir: el motor de crédito la busca
    // con FOR UPDATE y revienta si no está.
    await cliente.query(
      `INSERT INTO saldos_ia (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId]
    );

    await cliente.query("COMMIT");
  } catch (err) {
    await cliente.query("ROLLBACK");
    throw err;
  } finally {
    cliente.release();
  }

  console.log("");
  console.log("LISTO. Esta clínica ya no vence, no se cobra, no se suspende y no se bloquea.");
  console.log("Su consumo de IA se sigue registrando: lo que no pasa es que la frene.");

  await pool.end();
}

void main();
