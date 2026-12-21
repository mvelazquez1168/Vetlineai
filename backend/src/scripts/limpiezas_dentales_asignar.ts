// ASIGNAR LAS LIMPIEZAS DENTALES IMPORTADAS — punto 27.
//
//   # en seco, no escribe nada (es lo que hace sin banderas):
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/limpiezas_dentales_asignar.ts --tenant <uuid>
//
//   # de verdad, con respaldo antes:
//   … --tenant <uuid> --escribir
//
//   # y para volver atrás:
//   … --tenant <uuid> --deshacer
//
// SIN --transpile-only.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  asignarLimpiezas,
  ultimaLimpiezaPorCliente,
  deshacerAsignacion,
} from "../migracion/limpiezasDentales";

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
  const deshacer = process.argv.includes("--deshacer");

  const t = await pool.query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  if (t.rowCount === 0) {
    console.error("Ese tenant no existe.");
    process.exit(1);
  }
  console.log(`CLÍNICA: ${t.rows[0].nombre}`);

  await conAlcanceTenant(tenantId, async (db) => {
    if (deshacer) {
      const r = await deshacerAsignacion(db, tenantId);
      console.log(`DESHECHO: ${r.borradas} limpiezas borradas y la auditoría vacía.`);
      return;
    }

    console.log(`MODO:    ${escribir ? "ESCRIBE" : "EN SECO (no escribe nada)"}\n`);

    // LO QUE SE VE ANTES DE TOCAR NADA, también al escribir: es lo que
    // queda en el informe del despliegue.
    const seco = await asignarLimpiezas(db, tenantId, { aplicar: false });
    console.log(`Intervalo configurado:     ${seco.mesesIntervalo} meses`);
    console.log(`Cargos de limpieza:        ${seco.cargos}`);
    console.log(`La última de cada cliente: ${seco.candidatas}`);
    console.log(`  · con UNA mascota activa (se asignan): ${seco.asignables}`);
    console.log(`  · con dos o más (van a la cola):       ${seco.aLaCola}`);
    console.log(`  · sin ninguna mascota activa:          ${seco.sinMascota}`);

    const candidatas = await ultimaLimpiezaPorCliente(db, tenantId);
    console.log(`\nLas 10 más recientes que se asignarían:`);
    for (const c of candidatas.filter((x) => x.mascotas.length === 1).slice(0, 10)) {
      console.log(
        `   ${c.fecha}  ${c.cliente.slice(0, 28).padEnd(28)} → ${c.mascotas[0].nombre.padEnd(14)} ` +
          `${c.descripcion.slice(0, 34)}`
      );
    }

    if (!escribir) {
      console.log(`\nEN SECO: no se escribió nada.`);
      return;
    }

    const r = await asignarLimpiezas(db, tenantId, { aplicar: true });
    console.log(`\nAPLICADO:`);
    console.log(`   limpiezas registradas: ${r.asignadas}`);
    console.log(`   enviadas a la cola:    ${r.encoladas}`);
    const aud = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM limpiezas_dentales_asignadas WHERE tenant_id = $1`,
      [tenantId]
    );
    console.log(`   en la auditoría:       ${aud.rows[0].n} filas`);
  });

  await pool.end();
}

main().catch((e) => {
  console.error("MURIÓ:", e);
  process.exit(1);
});
