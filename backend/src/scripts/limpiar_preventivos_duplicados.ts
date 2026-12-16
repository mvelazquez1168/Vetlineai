// LIMPIEZA DE PREVENTIVOS DUPLICADOS — 4f, decisión de Miguel del 15/12.
//
//   # en seco, no escribe nada (es lo que hace sin banderas):
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/limpiar_preventivos_duplicados.ts --tenant <uuid>
//
//   # de verdad, solo con autorización y con respaldo antes:
//   … --tenant <uuid> --escribir [--solo-vigentes]
//
// SIN --transpile-only.
//
// `--solo-vigentes` existe porque son dos alcances distintos y el número
// cambia mucho: lo VIGENTE es la última aplicación de cada serie —lo que
// la ficha y el aviso muestran hoy— y es lo que midió el informe del
// 14/12 (251 grupos). TODO incluye además la historia vieja (516 grupos).
// Son los mismos duplicados; la diferencia es cuánto hacia atrás se
// limpia.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  gruposDeDuplicados,
  limpiarDuplicados,
  completarSubtipoFaltante,
  type Alcance,
} from "../migracion/preventivosDuplicados";

function arg(nombre: string): string | undefined {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const tenantId = arg("tenant");
  if (!tenantId) {
    console.error("Falta --tenant <uuid>.");
    process.exit(1);
  }
  const escribir = process.argv.includes("--escribir");
  const alcance: Alcance = process.argv.includes("--solo-vigentes") ? "solo_vigentes" : "todo";

  const tenant = await pool.query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  if (tenant.rowCount === 0) {
    console.error("Ese tenant no existe.");
    process.exit(1);
  }

  console.log(`CLÍNICA: ${tenant.rows[0].nombre}`);
  console.log(`ALCANCE: ${alcance === "todo" ? "toda la historia" : "solo lo vigente"}`);
  console.log(`MODO:    ${escribir ? "ESCRIBE (borra filas)" : "EN SECO (no escribe nada)"}\n`);

  await conAlcanceTenant(tenantId, async (db) => {
    // LO QUE SE VE ANTES DE TOCAR NADA, siempre, incluso al escribir: es
    // lo que queda en el informe del despliegue.
    const sin = await completarSubtipoFaltante(db, tenantId, { aplicar: false });
    console.log(`Desparasitaciones sin subtipo (pasan a «interna»): ${sin.filas}`);
    for (const f of sin.detalle) console.log(`   ${f.paciente} · aplicada ${f.fecha}`);

    const grupos = await gruposDeDuplicados(db, tenantId, { alcance });
    const filas = grupos.reduce((a, g) => a + g.sobran.length, 0);
    const mascotas = new Set(grupos.map((g) => g.pacienteId));
    const refs = grupos.reduce((a, g) => a + g.sobran.reduce((b, s) => b + s.referencias, 0), 0);
    console.log(`\nGrupos duplicados:        ${grupos.length}`);
    console.log(`Filas que se eliminarían: ${filas}`);
    console.log(`Mascotas afectadas:       ${mascotas.size}`);
    console.log(`Referencias a mover:      ${refs}`);

    console.log(`\nLos 15 grupos más grandes:`);
    for (const g of [...grupos].sort((a, b) => b.copias - a.copias).slice(0, 15)) {
      console.log(
        `   ${g.copias}x  ${g.paciente.padEnd(14)} ${g.tipo.padEnd(16)} ` +
          `${g.serie.slice(0, 36).padEnd(36)} ${g.fechaAplicacion}${g.vigente ? "  (vigente)" : ""}`
      );
    }

    if (!escribir) {
      console.log(`\nEN SECO: no se escribió nada.`);
      return;
    }

    const r = await limpiarDuplicados(db, tenantId, { aplicar: true, alcance });
    console.log(`\nAPLICADO:`);
    console.log(`   subtipos completados: ${r.subtiposCompletados}`);
    console.log(`   filas eliminadas:     ${r.filasEliminadas}`);
    console.log(`   por tipo:             ${JSON.stringify(r.porTipo)}`);
    console.log(`   referencias movidas:  ${JSON.stringify(r.referenciasMovidas)}`);

    const aud = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM preventivos_eliminados WHERE tenant_id = $1`,
      [tenantId]
    );
    console.log(`   en la auditoría:      ${aud.rows[0].n} filas (acumulado)`);
  });

  await pool.end();
}

main().catch((e) => {
  console.error("MURIÓ:", e);
  process.exit(1);
});
