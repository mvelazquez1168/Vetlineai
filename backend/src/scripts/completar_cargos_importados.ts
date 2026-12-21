// COMPLETAR LOS CARGOS QUE LA IMPORTACIÓN DEJÓ VACÍOS.
//
//   # en seco (lo que hace sin banderas)
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/completar_cargos_importados.ts --tenant <uuid>
//
//   # de verdad, con respaldo antes:
//   … --tenant <uuid> --escribir
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// QUÉ ARREGLA, Y EL NÚMERO REAL
// ---------------------------------------------------------------------
//
// El informe del 14/12 habló de «5 875 cargos»: eran los de 2026. Medido
// en producción el 16/12, **son 49 109** los cargos importados de Digital
// Vet, y los cuatro campos están en cero:
//
//   tarifa de IVA 0 · CABYS 0 · línea de negocio 0 · paciente 0
//
// Sin la tarifa no se puede reportar el IVA de lo vendido, que en enero
// hay que declarar. Sin la línea de negocio, el Pareto por línea y la
// matriz de volumen y margen no ven ni una venta importada.
//
// ---------------------------------------------------------------------
// EL ORDEN IMPORTA, Y ES EL HALLAZGO DE ESTA MEDICIÓN
// ---------------------------------------------------------------------
//
// Lo que se puede completar HOY desde el catálogo:
//
//   línea de negocio  49 108 de 49 109   (todas menos una)
//   tarifa de IVA     31 669 de 49 109
//   CABYS             22 889 de 49 109
//
// La línea sale casi completa porque el catálogo siempre la tiene. El
// IVA y el CABYS se quedan cortos porque **al catálogo le faltan**: 194
// de 196 servicios y 600 de 1 409 productos no tienen CABYS.
//
// O sea: **esto se corre DESPUÉS de la carga del catálogo de Digital
// Vet**. Al revés, 26 220 cargos quedarían sin CABYS y habría que pasar
// dos veces. Por eso el guion, en seco, dice cuántos quedarían afuera: es
// la forma de ver si el catálogo ya está listo.
//
// ---------------------------------------------------------------------
// EL PACIENTE: SOLO DONDE NO HAY QUE INVENTARLO
// ---------------------------------------------------------------------
//
// La venta importada no dice de qué mascota es. Se completa **solo cuando
// el cliente tiene UNA sola mascota activa**: ahí no hay nada que
// adivinar. Son 6 166 cuentas y 15 199 cargos. Es la misma regla que
// Miguel fijó para las limpiezas dentales importadas, y es a propósito la
// misma: dos reglas distintas para el mismo problema terminan dando dos
// respuestas distintas sobre la misma venta.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";

function arg(nombre: string): string | undefined {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Lo que cada campo puede completarse, por el camino que lo completa. */
const DESDE_EL_CATALOGO = `
  COALESCE(
    (SELECT s.{campo} FROM inv_servicios s WHERE s.id = c.servicio_id),
    (SELECT pr.{campo} FROM inv_presentaciones p
       JOIN inv_productos pr ON pr.id = p.producto_id WHERE p.id = c.presentacion_id))`;

const CAMPOS = ["codigo_tarifa_iva", "codigo_cabys", "linea_negocio"] as const;

async function main() {
  const tenantId = arg("tenant");
  if (!tenantId) {
    console.error("Falta --tenant <uuid>.");
    process.exit(1);
  }
  const escribir = process.argv.includes("--escribir");

  const tenant = await pool.query<{ nombre: string }>(`SELECT nombre FROM tenants WHERE id = $1`, [
    tenantId,
  ]);
  if (tenant.rowCount === 0) {
    console.error("Ese tenant no existe.");
    process.exit(1);
  }
  console.log(`CLÍNICA: ${tenant.rows[0].nombre}`);
  console.log(`MODO:    ${escribir ? "ESCRIBE" : "EN SECO (no escribe nada)"}\n`);

  await conAlcanceTenant(tenantId, async (db) => {
    const total = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM vta_cargos c
         JOIN vta_cuentas u ON u.id = c.cuenta_id
        WHERE c.tenant_id = $1 AND u.origen_sistema = 'digital_vet'`,
      [tenantId]
    );
    console.log(`cargos importados de Digital Vet: ${total.rows[0].n}`);

    for (const campo of CAMPOS) {
      const expr = DESDE_EL_CATALOGO.replace(/\{campo\}/g, campo);
      const cuantos = await db.query<{ vacios: string; completables: string }>(
        `SELECT count(*) FILTER (WHERE c.${campo} IS NULL)::text AS vacios,
                count(*) FILTER (WHERE c.${campo} IS NULL AND (${expr}) IS NOT NULL)::text
                  AS completables
           FROM vta_cargos c
           JOIN vta_cuentas u ON u.id = c.cuenta_id
          WHERE c.tenant_id = $1 AND u.origen_sistema = 'digital_vet'`,
        [tenantId]
      );
      const { vacios, completables } = cuantos.rows[0];
      const quedan = Number(vacios) - Number(completables);
      console.log(
        `  ${campo.padEnd(18)} vacíos ${String(vacios).padStart(6)} · se completan ` +
          `${String(completables).padStart(6)} · QUEDAN ${String(quedan).padStart(6)}`
      );
      if (!escribir) continue;
      const r = await db.query(
        `UPDATE vta_cargos c SET ${campo} = (${expr})
          FROM vta_cuentas u
         WHERE u.id = c.cuenta_id AND c.tenant_id = $1 AND u.origen_sistema = 'digital_vet'
           AND c.${campo} IS NULL AND (${expr}) IS NOT NULL`,
        [tenantId]
      );
      console.log(`     → escritos ${r.rowCount}`);
    }

    // EL PACIENTE, solo donde el cliente tiene UNA sola mascota activa.
    const pac = await db.query<{ vacios: string; completables: string }>(
      `SELECT count(*) FILTER (WHERE c.paciente_id IS NULL)::text AS vacios,
              count(*) FILTER (
                WHERE c.paciente_id IS NULL AND u.propietario_id IS NOT NULL
                  AND (SELECT count(*) FROM pacientes pa
                        WHERE pa.propietario_id = u.propietario_id AND pa.estado = 'activo') = 1
              )::text AS completables
         FROM vta_cargos c
         JOIN vta_cuentas u ON u.id = c.cuenta_id
        WHERE c.tenant_id = $1 AND u.origen_sistema = 'digital_vet'`,
      [tenantId]
    );
    console.log(
      `  paciente_id        vacíos ${String(pac.rows[0].vacios).padStart(6)} · se completan ` +
        `${String(pac.rows[0].completables).padStart(6)} (solo clientes con UNA mascota activa)`
    );
    if (escribir) {
      const r = await db.query(
        `UPDATE vta_cargos c
            SET paciente_id = (
              SELECT pa.id FROM pacientes pa
               WHERE pa.propietario_id = u.propietario_id AND pa.estado = 'activo')
           FROM vta_cuentas u
          WHERE u.id = c.cuenta_id AND c.tenant_id = $1 AND u.origen_sistema = 'digital_vet'
            AND c.paciente_id IS NULL AND u.propietario_id IS NOT NULL
            AND (SELECT count(*) FROM pacientes pa2
                  WHERE pa2.propietario_id = u.propietario_id AND pa2.estado = 'activo') = 1`,
        [tenantId]
      );
      console.log(`     → escritos ${r.rowCount}`);
    }

    if (!escribir) {
      console.log(
        `\nEN SECO: no se escribió nada.\n` +
          `OJO CON EL ORDEN: lo que «QUEDA» en CABYS y en tarifa de IVA es lo que le falta al\n` +
          `CATÁLOGO, no a los cargos. Primero la carga del catálogo de Digital Vet; si no, hay\n` +
          `que pasar dos veces.`
      );
    }
  });

  await pool.end();
}

main().catch((e) => {
  console.error("MURIÓ:", e);
  process.exit(1);
});
