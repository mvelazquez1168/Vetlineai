/**
 * Cuánta retención anual muestra hoy cada clínica de demostración.
 *
 *   docker compose exec backend npx ts-node src/scripts/medir_retencion_demo.ts
 *
 * Es la MISMA cuenta de `fidelizacion/tablero.ts` («retencion_anual»),
 * escrita acá para poder mirarla sin abrir la pantalla. Solo lee.
 */
import { pool } from "../db";

async function main() {
  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE es_demostracion ORDER BY creado_en`
  );
  for (const row of t.rows) {
    const r = await pool.query<{ antes: number; siguen: number }>(
      `WITH antes AS (
         SELECT DISTINCT pa.propietario_id AS id
           FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
          WHERE a.tenant_id = $1 AND a.estado = 'cerrada'
            AND a.cerrada_en::date BETWEEN CURRENT_DATE - interval '24 months'
                                       AND CURRENT_DATE - interval '12 months'
       ),
       sigue AS (
         SELECT DISTINCT pa.propietario_id AS id
           FROM atenciones a JOIN pacientes pa ON pa.id = a.paciente_id
          WHERE a.tenant_id = $1 AND a.estado = 'cerrada'
            AND a.cerrada_en::date > CURRENT_DATE - interval '12 months'
       )
       SELECT (SELECT count(*) FROM antes)::int AS antes,
              (SELECT count(*) FROM antes WHERE id IN (SELECT id FROM sigue))::int AS siguen`,
      [row.id]
    );
    const { antes, siguen } = r.rows[0];
    const pct = antes > 0 ? ((siguen / antes) * 100).toFixed(1) : "sin datos";
    console.log(
      `${row.nombre}: cohorte de ${antes} cliente(s), volvieron ${siguen} → retención ${pct}%`
    );
  }
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
