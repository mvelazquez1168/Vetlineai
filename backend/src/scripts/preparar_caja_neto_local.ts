// PREPARA LA CAJA LOCAL PARA LA PRUEBA EN EL NAVEGADOR del neteo del
// vuelto. **Solo desarrollo**: `exigirEntornoDeDesarrollo` lo frena en
// cualquier otro lado.
//
//   docker compose exec backend ./node_modules/.bin/ts-node \
//     src/scripts/preparar_caja_neto_local.ts
//
// Cierra la sesión abierta --sin conteo, que es lo que corresponde
// cuando nadie contó--, abre una nueva con ₡50 000 de fondo y deja dos
// cuentas con un cargo de ₡1 200 cada una: con el 13 % de IVA dan los
// ₡1 356 exactos del caso de Miguel.
//
// Imprime los ids para pasárselos al guion del navegador.

import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { abrirSesion, cerrarSesion, esperadoDeSesion } from "../ventas/caja";
import { agregarCargo, totalDeCuenta } from "../ventas/cuentas";

const TENANT = "6fe3d9f0-7823-4cd3-b48a-8a232ddff83b"; // Clínica All Pets (local)

async function main() {
  exigirEntornoDeDesarrollo("preparar_caja_neto_local");

  const persona = (
    await pool.query<{ id: string }>(
      `SELECT id FROM personas WHERE tenant_id = $1 AND es_admin_clinica
        ORDER BY creado_en LIMIT 1`,
      [TENANT]
    )
  ).rows[0];
  if (!persona) throw new Error("No hay administradora en la clínica local.");

  await conAlcanceTenant(TENANT, async (db) => {
    const abierta = await db.query<{ id: string }>(
      `SELECT s.id FROM vta_sesiones_caja s WHERE s.tenant_id = $1 AND s.estado = 'abierta'`,
      [TENANT]
    );
    for (const s of abierta.rows) {
      const esperado = await esperadoDeSesion(db, s.id);
      await cerrarSesion(db, TENANT, s.id, {
        lineas: esperado.map((e) => ({
          medio: e.medio,
          moneda: e.moneda,
          declarado: e.esperado ?? 0,
        })),
        personaId: persona.id,
        sinConteo: true,
      });
      console.log("sesión cerrada:", s.id);
    }

    const caja = (
      await pool.query<{ id: string }>(
        `SELECT id FROM vta_cajas WHERE tenant_id = $1 ORDER BY creado_en LIMIT 1`,
        [TENANT]
      )
    ).rows[0];
    const nueva = await abrirSesion(db, TENANT, {
      cajaId: caja.id,
      fondoCrc: 50000,
      personaId: persona.id,
    });
    console.log("sesión nueva:", nueva.id, "con fondo ₡50 000");

    const ids: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const numero = (
        await db.query<{ n: number }>(
          `SELECT COALESCE(max(numero), 0) + 1 AS n FROM vta_cuentas WHERE tenant_id = $1`,
          [TENANT]
        )
      ).rows[0].n;
      const cuentaId = (
        await db.query<{ id: string }>(
          `INSERT INTO vta_cuentas (tenant_id, numero, estado) VALUES ($1,$2,'abierta')
           RETURNING id`,
          [TENANT, numero]
        )
      ).rows[0].id;
      await agregarCargo(db, TENANT, {
        cuentaId,
        origen: "mostrador",
        descripcion: `Prueba del vuelto ${i + 1}`,
        cantidad: 1,
        precioUnitario: 1200,
        lineaNegocio: "consulta",
        personaId: persona.id,
      });
      const t = await totalDeCuenta(db, cuentaId);
      console.log(`cuenta #${numero}: ${cuentaId} — total ₡${t.total}`);
      ids.push(cuentaId);
    }
    console.log("\nCUENTAS=" + ids.join(","));
  });

  await pool.end();
}

void main();
