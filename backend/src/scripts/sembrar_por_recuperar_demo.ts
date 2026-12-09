// CLIENTES «POR RECUPERAR» PARA LA DEMO LOCAL — cola C, punto 22.
//
//   docker compose exec backend npx ts-node \
//     src/scripts/sembrar_por_recuperar_demo.ts
//
// ---------------------------------------------------------------------
// PARA QUÉ
// ---------------------------------------------------------------------
//
// «Por recuperar» no tiene una sola fila en la base local: para entrar
// hay que deber TODO vencido por fuera del tope de antigüedad y no haber
// pisado la clínica en los últimos meses, y la demo no tiene a nadie
// así. Una pantalla vacía no se puede revisar: no se ve si el filtro
// filtra, si la casilla marca, ni si el segmento guarda a los elegidos.
//
// Así que siembra cinco clientes con perfiles distintos —dos caninos,
// dos felinos, uno de gasto alto y uno de gasto bajo— con nombres que
// se reconocen a simple vista como inventados.
//
// ---------------------------------------------------------------------
// DÓNDE Y DÓNDE NO
// ---------------------------------------------------------------------
//
// SOLO en «Clínica All Pets», que es la clínica de demostración de la
// base local, y comprobando el nombre antes de escribir: si el id
// apunta a otra clínica, no escribe nada. Los datos de demo no entran
// en la clínica de un cliente real.
//
// Es re-corrible: borra lo que sembró antes de volver a sembrar.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

/** El nombre que la clínica tiene que tener para que esto escriba. */
const CLINICA = "Clínica  All Pets";
/** El prefijo de los nombres sembrados: así se reconocen y se borran. */
const PREFIJO = "Demo Recuperar";

async function main() {
  exigirEntornoDeDesarrollo("sembrar_por_recuperar_demo");

  const t = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM tenants WHERE nombre = $1`,
    [CLINICA]
  );
  if (t.rows.length !== 1) {
    throw new Error(
      `No hay exactamente una clínica llamada «${CLINICA}» en esta base: ` +
        `no siembro datos de demo sin saber dónde caen.`
    );
  }
  const tenantId = t.rows[0].id;
  console.log(`Clínica: ${t.rows[0].nombre} (${tenantId})`);

  const hoy = (
    await pool.query<{ d: string }>(
      `SELECT (now() AT TIME ZONE COALESCE(
                 (SELECT zona_horaria FROM tenants WHERE id = $1), 'America/Costa_Rica'
               ))::date::text AS d`,
      [tenantId]
    )
  ).rows[0].d;

  await conAlcanceTenant(tenantId, async (db) => {
    // LO DE LA CORRIDA ANTERIOR SE VA. Los pacientes y las cuentas caen
    // con el propietario por las claves foráneas en cascada.
    const borrados = await db.query(
      `DELETE FROM propietarios WHERE tenant_id = $1 AND nombre LIKE $2`,
      [tenantId, `${PREFIJO}%`]
    );
    console.log(`Borrados de la corrida anterior: ${borrados.rowCount ?? 0}`);

    const VACUNAS = ["Rabia", "Triple felina", "Leptospirosis", "Tos de las perreras"];
    let n = 0;

    const sembrar = async (p: {
      nombre: string;
      especie: string;
      pendientes: number;
      vencidaHaceMeses: number;
      gasto: number;
    }) => {
      n += 1;
      const propietarioId = (
        await db.query<{ id: string }>(
          `INSERT INTO propietarios (tenant_id, nombre, telefono)
           VALUES ($1,$2,$3) RETURNING id`,
          [tenantId, `${PREFIJO} ${p.nombre}`, `60${String(100000 + n)}`]
        )
      ).rows[0].id;
      const numero = (
        await db.query<{ n: number }>(
          `SELECT COALESCE(max(numero_expediente), 0) + 1 AS n
             FROM pacientes WHERE tenant_id = $1`,
          [tenantId]
        )
      ).rows[0].n;
      const pacienteId = (
        await db.query<{ id: string }>(
          `INSERT INTO pacientes
             (tenant_id, propietario_id, numero_expediente, nombre, especie, estado)
           VALUES ($1,$2,$3,$4,$5,'activo') RETURNING id`,
          [tenantId, propietarioId, numero, `${PREFIJO} mascota ${n}`, p.especie]
        )
      ).rows[0].id;
      for (let i = 0; i < p.pendientes; i += 1) {
        await db.query(
          `INSERT INTO cuidados_preventivos
             (tenant_id, paciente_id, tipo, vacuna, origen_sistema,
              fecha_aplicacion, fecha_proxima_recomendada)
           VALUES ($1,$2,'vacunacion',$3,'demo_punto_22',
                   $4::date - ($5::int || ' months')::interval - interval '12 months',
                   $4::date - ($5::int || ' months')::interval)`,
          [tenantId, pacienteId, VACUNAS[i % VACUNAS.length], hoy, p.vencidaHaceMeses]
        );
      }
      if (p.gasto > 0) {
        const numeroCuenta = (
          await db.query<{ n: number }>(
            `SELECT COALESCE(max(numero), 0) + 1 AS n FROM vta_cuentas WHERE tenant_id = $1`,
            [tenantId]
          )
        ).rows[0].n;
        const cuentaId = (
          await db.query<{ id: string }>(
            `INSERT INTO vta_cuentas
               (tenant_id, propietario_id, numero, estado, abierta_en, cerrada_en)
             VALUES ($1,$2,$3,'cobrada',
                     $4::date - interval '30 months', $4::date - interval '30 months')
             RETURNING id`,
            [tenantId, propietarioId, numeroCuenta, hoy]
          )
        ).rows[0].id;
        await db.query(
          `INSERT INTO vta_cargos
             (tenant_id, cuenta_id, origen, descripcion, cantidad, precio_unitario, linea_negocio)
           VALUES ($1,$2,'manual','Consulta (dato de demostración)',1,$3,'consulta')`,
          [tenantId, cuentaId, p.gasto]
        );
      }
      console.log(`  · ${PREFIJO} ${p.nombre} — ${p.especie}, ${p.pendientes} pendiente(s), ₡${p.gasto}`);
    };

    await sembrar({ nombre: "Ana", especie: "canino", pendientes: 3, vencidaHaceMeses: 30, gasto: 450000 });
    await sembrar({ nombre: "Beto", especie: "canino", pendientes: 1, vencidaHaceMeses: 20, gasto: 8000 });
    await sembrar({ nombre: "Carla", especie: "felino", pendientes: 2, vencidaHaceMeses: 40, gasto: 900000 });
    await sembrar({ nombre: "Dora", especie: "felino", pendientes: 1, vencidaHaceMeses: 26, gasto: 30000 });
    await sembrar({ nombre: "Elena", especie: "canino", pendientes: 2, vencidaHaceMeses: 18, gasto: 120000 });
  });

  console.log("\nListo. La pantalla está en CRM → Por recuperar.");
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
