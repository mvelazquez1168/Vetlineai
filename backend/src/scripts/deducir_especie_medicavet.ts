// =====================================================================
// DEDUCIR LA ESPECIE DE LAS MASCOTAS QUE NO LA TIENEN — parte D del
// punto 29.
//
//   node dist/scripts/deducir_especie_medicavet.js            → simula
//   node dist/scripts/deducir_especie_medicavet.js --aplicar  → escribe
//
// Las reglas y por qué son esas están en `migracion/deducirEspecie.ts`.
// Acá solo se corre, se cuenta y se reporta.
// =====================================================================
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { aplicarDeducciones, deducirEspecies } from "../migracion/deducirEspecie";

const APLICAR = process.argv.includes("--aplicar");

async function main(): Promise<void> {
  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE nombre ILIKE '%medicavet%'`
  );
  if (t.rows.length !== 1) {
    console.error(`Se esperaba una sola clínica Medicavet y hay ${t.rows.length}.`);
    process.exit(1);
  }
  const tenantId = t.rows[0].id;

  const r = await conAlcanceTenant(tenantId, (db) => deducirEspecies(db, tenantId));

  console.log(`Clínica: ${t.rows[0].nombre}`);
  console.log(`\nMascotas sin especie: ${r.sinEspecie}`);
  console.log(`  se puede deducir:        ${r.deducidos.length}`);
  console.log(`  evidencia contradictoria: ${r.contradictorias.length} (no se tocan)`);
  console.log(`  sin evidencia:            ${r.sinEvidencia}`);

  console.log("\nPor regla:");
  for (const [regla, n] of Object.entries(r.porRegla).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(n).padStart(4)}  ${regla}`);
  }

  const caninos = r.deducidos.filter((d) => d.especie === "Canino").length;
  console.log(`\nCaninos: ${caninos} · Felinos: ${r.deducidos.length - caninos}`);

  if (r.contradictorias.length > 0) {
    console.log("\nContradictorias (las primeras 10):");
    for (const c of r.contradictorias.slice(0, 10)) console.log(`  ${c.detalle}`);
  }

  // CUÁNTOS DUEÑOS DEL PRIMER MES SIGUEN CON UNA MASCOTA SIN ESPECIE.
  // Es la pregunta que importa para el 16: el recordatorio sale igual,
  // pero sin especie el sistema no sabe qué vacuna toca.
  const antes = await pool.query<{ n: string }>(
    `SELECT count(DISTINCT pr.id)::text AS n
       FROM propietarios pr
       JOIN pacientes pa ON pa.propietario_id = pr.id
       JOIN cuidados_preventivos c ON c.paciente_id = pa.id
      WHERE pr.tenant_id = $1
        AND (pa.especie IS NULL OR btrim(pa.especie) = '')
        AND c.fecha_proxima_recomendada BETWEEN current_date AND current_date + 30`,
    [tenantId]
  );
  console.log(
    `\nDueños con un recordatorio en los próximos 30 días y una mascota sin especie: ${antes.rows[0].n}`
  );

  if (!APLICAR) {
    console.log("\nSIMULACIÓN. Con --aplicar se escriben, marcadas «especie deducida».");
    await pool.end();
    return;
  }

  const escritas = await conAlcanceTenant(tenantId, (db) =>
    aplicarDeducciones(db, tenantId, r.deducidos)
  );
  console.log(`\nEscritas ${escritas} especies, todas marcadas «deducida» con su motivo.`);

  const despues = await pool.query<{ sin: string; deducidas: string }>(
    `SELECT count(*) FILTER (WHERE especie IS NULL OR btrim(especie) = '')::text AS sin,
            count(*) FILTER (WHERE especie_origen = 'deducida')::text AS deducidas
       FROM pacientes WHERE tenant_id = $1`,
    [tenantId]
  );
  console.log(
    `Quedan ${despues.rows[0].sin} mascotas sin especie · ${despues.rows[0].deducidas} con especie deducida por revisar.`
  );
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
