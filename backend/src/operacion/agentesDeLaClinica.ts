import { pool } from "../db";

// ---------------------------------------------------------------------
// TODOS LOS AGENTES CLÍNICOS, PARA UNA CLÍNICA Y SUS MÉDICOS
//
//   docker compose run --rm --no-deps backend \
//     node dist/operacion/agentesDeLaClinica.js --tenant <uuid> [--aplicar]
//
// Sin `--aplicar` dice qué haría y no escribe nada.
//
// ---------------------------------------------------------------------
// POR QUÉ EXISTE
// ---------------------------------------------------------------------
//
// En la clínica de demostración, la Dra. Demo no podía abrir ninguna
// área de trabajo y la columna «Agentes de IA» de Personas decía «sin
// agentes». No era un permiso: faltaban las filas. **Son dos puertas, y
// hacían falta las dos**:
//
//   1. `tenant_agentes` — qué agentes tiene encendidos la clínica. La
//      demo tenía UNO de nueve.
//   2. `medico_agente` — cuáles de esos puede usar cada médico. Estaba
//      vacía.
//
// Abrir solo la primera no cambia nada en pantalla, que es lo que hace
// perder la tarde: la clínica «tiene» los agentes y el médico sigue sin
// ver ninguno.
//
// ---------------------------------------------------------------------
// ES UNA FUNCIÓN, NO SOLO UN GUION
// ---------------------------------------------------------------------
//
// `habilitarTodosLosAgentes` la llama también el seed de datos de
// demostración cada vez que crea un médico. Si fuera solo un comando,
// habría que acordarse de correrlo después de cada seed, y el día que
// alguien se olvide la demo vuelve a verse vacía.
//
// NO SE USA EN UNA CLÍNICA QUE PAGA. Habilitar agentes consume cupos y
// eso tiene precio; acá se encienden todos sin mirar el plan, que es lo
// correcto para una clínica interna y no para un cliente.
// ---------------------------------------------------------------------

export interface ResultadoAgentes {
  agentesDeLaClinica: number;
  accesosDeMedicos: number;
  medicos: Array<{ nombre: string; agentes: number }>;
}

type Ejecutor = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount: number | null }>;
};

/**
 * Enciende todos los agentes disponibles para la clínica y se los da a
 * cada médico suyo. Idempotente: correrlo dos veces no cambia nada.
 */
export async function habilitarTodosLosAgentes(
  db: Ejecutor,
  tenantId: string
): Promise<ResultadoAgentes> {
  // SOLO LOS QUE EL CATÁLOGO OFRECE HOY. Un agente discontinuado o en
  // mantenimiento no se enciende: la pantalla lo mostraría apagado y la
  // demostración se vería peor, no mejor.
  const clinica = await db.query(
    `INSERT INTO tenant_agentes (tenant_id, agente_id, estado)
     SELECT $1, a.id, 'habilitado' FROM agentes a
      WHERE a.estado = 'activo' AND a.estado_catalogo = 'disponible'
     ON CONFLICT (tenant_id, agente_id) DO UPDATE SET estado = 'habilitado'
     RETURNING agente_id`,
    [tenantId]
  );

  const medicos = await db.query(
    `INSERT INTO medico_agente (persona_id, agente_id, rol, habilitado)
     SELECT pe.id, ta.agente_id, 'general', true
       FROM personas pe
       JOIN tenant_agentes ta ON ta.tenant_id = pe.tenant_id AND ta.estado = 'habilitado'
      WHERE pe.tenant_id = $1 AND pe.es_medico
     ON CONFLICT (persona_id, agente_id) DO UPDATE SET habilitado = true
     RETURNING persona_id`,
    [tenantId]
  );

  const porMedico = await db.query(
    `SELECT pe.nombre, count(*)::int AS agentes
       FROM medico_agente ma JOIN personas pe ON pe.id = ma.persona_id
      WHERE pe.tenant_id = $1 AND ma.habilitado
      GROUP BY pe.nombre ORDER BY pe.nombre`,
    [tenantId]
  );

  return {
    agentesDeLaClinica: clinica.rowCount ?? 0,
    accesosDeMedicos: medicos.rowCount ?? 0,
    medicos: porMedico.rows,
  };
}

// --- El comando -------------------------------------------------------

function argumento(nombre: string): string | null {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : "";
}

async function main(): Promise<void> {
  const tenantId = argumento("tenant");
  const aplicar = argumento("aplicar") !== null;
  if (!tenantId) {
    console.log("Falta --tenant <uuid>.");
    process.exit(1);
  }

  const t = await pool.query<{ nombre: string; slug: string; interno: boolean | null }>(
    `SELECT t.nombre, t.slug, pl.interno
       FROM tenants t LEFT JOIN planes pl ON pl.id = t.plan_id
      WHERE t.id = $1`,
    [tenantId]
  );
  if (t.rows.length === 0) {
    console.log("No existe esa clínica.");
    process.exit(1);
  }
  console.log(`Clínica: ${t.rows[0].nombre} (${t.rows[0].slug})`);
  if (!t.rows[0].interno) {
    // NO ES UN CAPRICHO: encender nueve agentes en una clínica que paga
    // le consume los cupos que compró.
    console.log(
      "ABORTA: esta clínica no está en el plan interno. Encender todos los agentes\n" +
        "        le consumiría los cupos que paga. Si de verdad corresponde, primero\n" +
        "        se la pasa al plan interno con planInterno.js."
    );
    process.exit(1);
  }

  if (!aplicar) {
    const disponibles = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM agentes WHERE estado='activo' AND estado_catalogo='disponible'`
    );
    const medicos = await pool.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM personas WHERE tenant_id=$1 AND es_medico`,
      [tenantId]
    );
    console.log(
      `Encendería ${disponibles.rows[0].n} agente(s) y se los daría a ${medicos.rows[0].n} médico(s).`
    );
    console.log("Nada se escribió. Para aplicarlo: agregar --aplicar.");
    await pool.end();
    return;
  }

  const r = await habilitarTodosLosAgentes(pool, tenantId);
  console.log(`Agentes de la clínica: ${r.agentesDeLaClinica}`);
  console.log(`Accesos de médicos:    ${r.accesosDeMedicos}`);
  r.medicos.forEach((m) => console.log(`   ${m.nombre}: ${m.agentes}`));
  await pool.end();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
