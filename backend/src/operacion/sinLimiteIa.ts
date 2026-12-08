import { pool } from "../db";

// ---------------------------------------------------------------------
// MARCAR UNA CLÍNICA COMO «SIN LÍMITE DE IA»
//
//   docker compose run --rm --no-deps backend \
//     node dist/operacion/sinLimiteIa.js --slug <slug> [--quitar] [--aplicar]
//
// Sin `--aplicar` dice qué haría y no escribe nada.
//
// ---------------------------------------------------------------------
// POR QUÉ HAY UN GUION SI YA HAY UNA PANTALLA
// ---------------------------------------------------------------------
//
// La pantalla es la forma normal y es la que queda. El guion existe
// para el arranque: hay que dejar marcadas la clínica de demostración y
// Medicavet en producción y en local, y hacerlo a mano en cuatro bases
// es la manera de que una quede distinta.
//
// Arregla además dos cosas que acompañan a la marca:
//
//   · suelta el colchón del ciclo (`saldos_ia.colchon_usado_usd`), que
//     si no queda marcado como agotado para siempre;
//   · completa `tenants.plan_id` desde la suscripción cuando está en
//     NULL. Es el mismo dato en dos lugares y media aplicación lee el de
//     `tenants` —entre ella la pantalla «Plan y consumo», que por eso
//     decía «esta clínica no tiene un plan asignado» mientras «Mis
//     agentes» mostraba el plan sin problema—.
// ---------------------------------------------------------------------

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

async function main(): Promise<void> {
  const slug = argumento("slug");
  const quitar = argumento("quitar") !== null;
  const aplicar = argumento("aplicar") !== null;
  if (!slug) {
    console.log("Falta --slug <slug de la clínica>.");
    process.exit(1);
  }

  const t = await pool.query<{
    id: string;
    nombre: string;
    sin_limite_ia: boolean;
    plan_id: string | null;
    colchon: string | null;
    plan_suscripcion: string | null;
  }>(
    `SELECT t.id, t.nombre, t.sin_limite_ia, t.plan_id,
            sa.colchon_usado_usd::text AS colchon,
            s.plan_id AS plan_suscripcion
       FROM tenants t
       LEFT JOIN saldos_ia sa ON sa.tenant_id = t.id
       LEFT JOIN suscripciones s ON s.id = t.suscripcion_id
      WHERE t.slug = $1`,
    [slug]
  );
  if (t.rows.length !== 1) {
    console.log(`ABORTA: ${t.rows.length} clínicas con el slug «${slug}».`);
    process.exit(1);
  }
  const c = t.rows[0];
  console.log(`Clínica: ${c.nombre} (${slug})`);
  console.log(`   sin_limite_ia ahora: ${c.sin_limite_ia}`);
  console.log(`   colchón usado:       ${c.colchon ?? "(sin fila de saldo)"}`);
  console.log(`   plan_id en tenants:  ${c.plan_id ?? "NULL"}`);
  console.log(`   plan_id en suscrip.: ${c.plan_suscripcion ?? "NULL"}`);
  console.log(`   acción:              ${quitar ? "QUITAR la marca" : "PONER la marca"}`);

  if (!aplicar) {
    console.log("Nada se escribió. Para aplicarlo: agregar --aplicar.");
    await pool.end();
    return;
  }

  const cliente = await pool.connect();
  try {
    await cliente.query("BEGIN");
    await cliente.query(
      `UPDATE tenants
          SET sin_limite_ia = $2,
              sin_limite_ia_desde = CASE WHEN $2 THEN now() END,
              sin_limite_ia_por = CASE WHEN $2 THEN 'operacion/sinLimiteIa' END
        WHERE id = $1`,
      [c.id, !quitar]
    );

    if (!quitar) {
      await cliente.query(
        `INSERT INTO saldos_ia (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`,
        [c.id]
      );
      await cliente.query(
        `UPDATE saldos_ia SET colchon_usado_usd = 0, actualizado_en = now()
          WHERE tenant_id = $1 AND colchon_usado_usd <> 0`,
        [c.id]
      );
      // Los avisos que hayan quedado de cuando sí se frenaba.
      await cliente.query(
        `UPDATE notificaciones_uso SET leida = true
          WHERE tenant_id = $1 AND leida = false`,
        [c.id]
      );
    }

    if (c.plan_id === null && c.plan_suscripcion !== null) {
      await cliente.query(`UPDATE tenants SET plan_id = $2 WHERE id = $1`, [c.id, c.plan_suscripcion]);
      console.log("   plan_id completado desde la suscripción.");
    }

    await cliente.query("COMMIT");
  } catch (err) {
    await cliente.query("ROLLBACK");
    throw err;
  } finally {
    cliente.release();
  }

  const d = await pool.query<{ sin_limite_ia: boolean; colchon: string | null; plan_id: string | null }>(
    `SELECT t.sin_limite_ia, t.plan_id, sa.colchon_usado_usd::text AS colchon
       FROM tenants t LEFT JOIN saldos_ia sa ON sa.tenant_id = t.id WHERE t.id = $1`,
    [c.id]
  );
  console.log("");
  console.log(`QUEDÓ: sin_limite_ia=${d.rows[0].sin_limite_ia} · colchón=${d.rows[0].colchon} · plan_id=${d.rows[0].plan_id ?? "NULL"}`);
  await pool.end();
}

void main();
