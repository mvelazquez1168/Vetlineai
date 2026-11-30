import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { cobrar } from "../ventas/cobros";
import { abrirSesion } from "../ventas/caja";
import { totalDeCuenta } from "../ventas/cuentas";

// ---------------------------------------------------------------------
// LIMPIAR LA CLÍNICA DE DEMOSTRACIÓN — pedido de Miguel, 2026-11-30.
//
//   npm run demo:limpiar-cuentas
//   npm run demo:limpiar-cuentas -- <tenantId>
//
// LO QUE ARREGLA, Y CÓMO SE DESCUBRIÓ. Al sembrar los paquetes del 15b,
// vender uno falló con «La línea 1 no tiene código CABYS»: `abrirCuenta`
// —con razón— reutiliza la cuenta abierta del cliente, el paquete cayó en
// una cuenta vieja y el facturador rechazó el comprobante entero por un
// cargo ajeno. Mirando la base:
//
//   · **276 cuentas abiertas** de 2 696, con fechas desde 2022: 23 vacías
//     y 253 con cargos que nadie cobró nunca. Una clínica real tiene unas
//     pocas abiertas —las del día—, no 276 repartidas en cuatro años;
//   · **4 895 cargos sin código CABYS**, todos del historial de
//     demostración del 12: su `INSERT` pasaba `codigo_tarifa_iva` y NO
//     `codigo_cabys`;
//   · y la raíz de eso: **10 de los 13 servicios y 82 de los 897
//     productos del catálogo de demostración no tienen CABYS**. Hoy
//     `agregarCargo` lo exige y no los dejaría cobrar; esas filas son
//     anteriores a esa validación.
//
// ESTO NO ES UN DEFECTO DEL CÓDIGO DE PRODUCCIÓN: es dato de
// demostración. Pero sí es un defecto del dato, y de los que importan,
// porque hace fallar justo lo que la demostración existe para mostrar.
//
// ---------------------------------------------------------------------
// LAS DECISIONES DE ESTA LIMPIEZA
// ---------------------------------------------------------------------
//
// 1. EL CATÁLOGO SE COMPLETA CON CÓDIGOS REALES, no con un relleno:
//    8512200000000 es «servicios veterinarios» y 3564012000000
//    «medicamentos de uso veterinario» —los dos ya se usan en este
//    repositorio—. SON CÓDIGOS PLAUSIBLES PARA UNA CLÍNICA DE
//    DEMOSTRACIÓN, no la clasificación real de cada producto: el script
//    lo dice en voz alta al terminar, porque una clínica de verdad tiene
//    que cargar el suyo producto por producto.
// 2. LOS CARGOS VIEJOS HEREDAN EL CABYS DE SU CATÁLOGO. No se invent a
//    nada: si el cargo apunta a un servicio o a una presentación, el
//    código sale de ahí.
// 3. LAS CUENTAS VACÍAS SE BORRAN. Una cuenta abierta sin un solo cargo
//    no es información: es ruido que ensucia «pendiente de cobro».
// 4. LAS VIEJAS CON CARGOS SE COBRAN POR EL CAMINO REAL (`cobrar`), no
//    con un `UPDATE … SET estado = 'cobrada'`. Pasa por el facturador,
//    emite su comprobante y queda con su medio de pago, igual que las
//    2 418 que el historial dejó bien. Lo contrario dejaría una cuenta
//    «cobrada» sin cobro, que es un dato peor que el que había.
// 5. LAS DE LOS ÚLTIMOS SIETE DÍAS NO SE TOCAN: esas sí son las cuentas
//    del día, y una clínica las tiene abiertas de verdad.
//
// ES RE-CORRIBLE y pide `tenants.es_demostracion`.
// ---------------------------------------------------------------------

const CABYS_SERVICIO_VETERINARIO = "8512200000000";
const CABYS_MEDICAMENTO_VETERINARIO = "3564012000000";
const TARIFA_IVA_POR_OMISION = "08";

async function main() {
  exigirEntornoDeDesarrollo("limpiar_demo_cuentas");
  const argumento = process.argv[2];

  const r = argumento
    ? await pool.query<{ id: string; nombre: string; es_demostracion: boolean }>(
        `SELECT id, nombre, es_demostracion FROM tenants WHERE id = $1`,
        [argumento]
      )
    : await pool.query<{ id: string; nombre: string; es_demostracion: boolean }>(
        `SELECT id, nombre, es_demostracion FROM tenants WHERE es_demostracion ORDER BY nombre LIMIT 1`
      );
  if (r.rows.length === 0) {
    console.error("No se encontró la clínica.");
    process.exit(1);
  }
  const { id: tenantId, nombre, es_demostracion } = r.rows[0];
  if (!es_demostracion) {
    console.error(
      `«${nombre}» NO está marcada como clínica de demostración. No se toca nada.\n` +
        `Esto BORRA cuentas y COBRA otras: en una clínica real eso no se hace con un script.`
    );
    process.exit(1);
  }

  console.log(`Limpiando «${nombre}»…\n`);
  const resumen = {
    serviciosConCabys: 0,
    productosConCabys: 0,
    cargosConCabys: 0,
    cuentasVaciasBorradas: 0,
    cuentasCobradas: 0,
    cuentasQueNoSePudieron: 0,
    cuentasDelDiaIntactas: 0,
  };

  // --- 1. El catálogo ------------------------------------------------
  const svc = await pool.query(
    `UPDATE inv_servicios
        SET codigo_cabys = $2,
            codigo_tarifa_iva = COALESCE(codigo_tarifa_iva, $3)
      WHERE tenant_id = $1 AND codigo_cabys IS NULL`,
    [tenantId, CABYS_SERVICIO_VETERINARIO, TARIFA_IVA_POR_OMISION]
  );
  resumen.serviciosConCabys = svc.rowCount ?? 0;

  const prod = await pool.query(
    `UPDATE inv_productos
        SET codigo_cabys = $2,
            codigo_tarifa_iva = COALESCE(codigo_tarifa_iva, $3)
      WHERE tenant_id = $1 AND codigo_cabys IS NULL`,
    [tenantId, CABYS_MEDICAMENTO_VETERINARIO, TARIFA_IVA_POR_OMISION]
  );
  resumen.productosConCabys = prod.rowCount ?? 0;

  // --- 2. Los cargos heredan el código de su catálogo ----------------
  const porServicio = await pool.query(
    `UPDATE vta_cargos g
        SET codigo_cabys = s.codigo_cabys,
            codigo_tarifa_iva = COALESCE(g.codigo_tarifa_iva, s.codigo_tarifa_iva, $2)
       FROM inv_servicios s
      WHERE s.id = g.servicio_id AND g.codigo_cabys IS NULL
        AND EXISTS (SELECT 1 FROM vta_cuentas c WHERE c.id = g.cuenta_id AND c.tenant_id = $1)`,
    [tenantId, TARIFA_IVA_POR_OMISION]
  );
  const porPresentacion = await pool.query(
    `UPDATE vta_cargos g
        SET codigo_cabys = p.codigo_cabys,
            codigo_tarifa_iva = COALESCE(g.codigo_tarifa_iva, p.codigo_tarifa_iva, $2)
       FROM inv_presentaciones pr
       JOIN inv_productos p ON p.id = pr.producto_id
      WHERE pr.id = g.presentacion_id AND g.codigo_cabys IS NULL
        AND EXISTS (SELECT 1 FROM vta_cuentas c WHERE c.id = g.cuenta_id AND c.tenant_id = $1)`,
    [tenantId, TARIFA_IVA_POR_OMISION]
  );
  resumen.cargosConCabys = (porServicio.rowCount ?? 0) + (porPresentacion.rowCount ?? 0);

  // Los que no pudieron: un cargo manual sin código, que nadie puede
  // deducir. Se reportan y no se inventan.
  const sinRemedio = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM vta_cargos g
       JOIN vta_cuentas c ON c.id = g.cuenta_id
      WHERE c.tenant_id = $1 AND g.codigo_cabys IS NULL`,
    [tenantId]
  );

  // --- 3. Las cuentas vacías ----------------------------------------
  const vacias = await pool.query(
    `DELETE FROM vta_cuentas c
      WHERE c.tenant_id = $1 AND c.estado = 'abierta'
        AND NOT EXISTS (SELECT 1 FROM vta_cargos g WHERE g.cuenta_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM vta_cobros b WHERE b.cuenta_id = c.id)`,
    [tenantId]
  );
  resumen.cuentasVaciasBorradas = vacias.rowCount ?? 0;

  // --- 4. Las viejas con cargos, cobradas por el camino real ---------
  const viejas = await pool.query<{ id: string; numero: number }>(
    `SELECT id, numero FROM vta_cuentas
      WHERE tenant_id = $1 AND estado = 'abierta'
        AND abierta_en < now() - interval '7 days'
        AND NOT EXISTS (SELECT 1 FROM vta_cobros b WHERE b.cuenta_id = vta_cuentas.id)
      ORDER BY abierta_en`,
    [tenantId]
  );
  const delDia = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM vta_cuentas
      WHERE tenant_id = $1 AND estado = 'abierta'
        AND abierta_en >= now() - interval '7 days'`,
    [tenantId]
  );
  resumen.cuentasDelDiaIntactas = Number(delDia.rows[0].n);

  if (viejas.rowCount && viejas.rowCount > 0) {
    const persona = await pool.query<{ id: string }>(
      `SELECT id FROM personas WHERE tenant_id = $1 AND es_medico ORDER BY creado_en LIMIT 1`,
      [tenantId]
    );
    const personaId = persona.rows[0]?.id;
    if (!personaId) {
      console.error("La clínica no tiene ninguna persona: no hay quién cobre.");
      process.exit(1);
    }

    // UNA SOLA SESIÓN DE CAJA para todas: abrir una por cuenta dejaría
    // 242 sesiones abiertas, que es cambiar un desorden por otro.
    const sesionId = await conAlcanceTenant(tenantId, async (db) => {
      const abierta = await db.query<{ id: string }>(
        `SELECT s.id FROM vta_sesiones_caja s
           JOIN vta_cajas c ON c.id = s.caja_id
          WHERE c.tenant_id = $1 AND s.estado = 'abierta' LIMIT 1`,
        [tenantId]
      );
      if (abierta.rows.length > 0) return abierta.rows[0].id;
      const caja = await db.query<{ id: string }>(
        `SELECT id FROM vta_cajas WHERE tenant_id = $1 ORDER BY creado_en LIMIT 1`,
        [tenantId]
      );
      if (caja.rows.length === 0) throw new Error("La clínica no tiene caja.");
      const s = await abrirSesion(db, tenantId, {
        cajaId: caja.rows[0].id,
        fondoCrc: 50000,
        personaId,
      });
      return s.id;
    });

    console.log(`Cobrando ${viejas.rowCount} cuentas viejas por el camino real…`);
    for (const cuenta of viejas.rows) {
      try {
        await conAlcanceTenant(
          tenantId,
          async (db) => {
            const t = await totalDeCuenta(db, cuenta.id);
            if (t.saldo <= 0) {
              // Sin saldo no hay nada que cobrar: se marca y se sigue.
              await db.query(`UPDATE vta_cuentas SET estado = 'cobrada' WHERE id = $1`, [cuenta.id]);
              return;
            }
            await cobrar(db, tenantId, {
              cuentaId: cuenta.id,
              sesionId,
              medios: [{ medio: "01", monto: t.saldo }],
              personaId,
              tipoComprobante: "04",
            });
          },
          personaId
        );
        resumen.cuentasCobradas++;
      } catch (err) {
        resumen.cuentasQueNoSePudieron++;
        if (resumen.cuentasQueNoSePudieron <= 5) {
          console.log(
            `  · cuenta ${cuenta.numero}: ${(err as Error).message.slice(0, 160)}`
          );
        }
      }
    }
  }

  console.log("\nResumen:");
  for (const [k, v] of Object.entries(resumen)) console.log(`  ${k}: ${v}`);
  console.log(`  cargosQueSiguenSinCabys: ${sinRemedio.rows[0].n}`);
  console.log(
    "\nAVISO: el CABYS que se le cargó al catálogo de demostración es un código PLAUSIBLE " +
      "(servicios veterinarios y medicamentos de uso veterinario), no la clasificación real de " +
      "cada ítem. Una clínica de verdad lo carga producto por producto desde el catálogo del BCCR."
  );
  await pool.end();
}

void main();
