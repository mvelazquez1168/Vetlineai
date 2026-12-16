// EL CLIENTE DE LA CUENTA, PARA LAS QUE YA ESTÁN CARGADAS.
// Migración 300, decisión de Miguel del 15 de diciembre.
//
//   En seco (no toca nada, cuenta lo que haría):
//     docker compose exec -T backend ./node_modules/.bin/ts-node \
//       src/scripts/enlazar_cuentas_por_nombre.ts
//
//   Escribiendo, con respaldo hecho antes:
//     ... src/scripts/enlazar_cuentas_por_nombre.ts --escribir
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// NO TIENE GUARDA DE AMBIENTE, Y ES A PROPÓSITO
// ---------------------------------------------------------------------
//
// Los guiones que SIEMBRAN datos de demostración la tienen
// (`exigirEntornoDeDesarrollo`), porque inventan clínicas y ventas. Este
// no inventa nada: corrige un enlace que falta sobre registros que ya
// existen, y su destino natural es producción. Lo que lo hace seguro no
// es una guarda sino tres cosas: la corrida en seco por omisión, la
// coincidencia exacta y única, y la tabla de auditoría que permite
// revertir.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { enlazarCuentasPorNombre } from "../operacion/enlazarCuentasPorNombre";

async function main() {
  const escribir = process.argv.includes("--escribir");
  // LA CORRIDA LLEVA LA FECHA PARA PODER REVERTIR UNA SOLA. No se usa
  // `Date.now()` suelto: el nombre tiene que decirle algo a quien lo lea
  // dentro de seis meses.
  const corrida = `enlace-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;

  const clinicas = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants ORDER BY nombre`
  );

  console.log(
    escribir
      ? `=== ESCRIBIENDO · corrida ${corrida} ===\n`
      : "=== EN SECO: no se escribe nada. Agregue --escribir para aplicar ===\n"
  );

  let totalEnlazadas = 0;
  for (const c of clinicas.rows) {
    const r = await conAlcanceTenant(c.id, (db) =>
      enlazarCuentasPorNombre(db, c.id, { escribir, corrida })
    );
    totalEnlazadas += r.enlazadas;
    console.log(
      `${c.nombre.padEnd(24)} candidatas ${String(r.candidatas).padStart(6)}` +
        ` | enlaza ${String(r.enlazadas).padStart(6)}` +
        ` | sin candidato ${String(r.sinCandidato).padStart(6)}` +
        ` | varios ${String(r.variosCandidatos).padStart(5)}`
    );
  }

  console.log(`\nTOTAL a enlazar: ${totalEnlazadas}`);
  if (escribir) {
    console.log(
      `\nPara revertir ESTA corrida:\n` +
        `  UPDATE vta_cuentas c SET propietario_id = NULL\n` +
        `    FROM vta_cuentas_enlace_auditoria a\n` +
        `   WHERE a.cuenta_id = c.id AND a.corrida = '${corrida}';`
    );
  }
  await pool.end();
}

main().catch((e) => {
  console.error("MURIÓ:", e);
  process.exit(1);
});
