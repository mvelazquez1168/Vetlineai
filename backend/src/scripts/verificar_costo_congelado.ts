// EL COSTO SE CONGELA AL VENDER — defecto 5 del 20 de diciembre de 2026
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_costo_congelado.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LO QUE SE REPRODUCE
// ---------------------------------------------------------------------
//
// Hasta hoy el costo de una línea vendida NO se guardaba: se recalculaba
// en cada reporte, y cuando no había movimiento de inventario salía de
// `inv_productos.costo_referencia`, que es **el costo de hoy**. O sea
// que actualizar la lista de costos --lo que va a pasar en enero, con
// las compras-- **reescribía el margen de todas las ventas pasadas**.
//
// La aserción que importa es la 4: se vende, se cambia el costo de
// referencia, y el margen de la venta de ayer tiene que seguir diciendo
// exactamente lo mismo.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { abrirCuenta, agregarCargo } from "../ventas/cuentas";
import { margenDeItems, itemsSinCosto } from "../finanzas/rentabilidad";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-costo-congelado";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}
function igual(obtenido: unknown, esperado: unknown, msg: string) {
  const mismo = JSON.stringify(obtenido) === JSON.stringify(esperado);
  assert(mismo, msg, mismo ? `= ${JSON.stringify(obtenido)}` : { obtenido, esperado });
}

async function limpiar(): Promise<void> {
  const t = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE nombre LIKE $1`, [
    `${PREFIJO}%`,
  ]);
  for (const { id } of t.rows) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(`ALTER TABLE inv_movimientos DISABLE TRIGGER inv_movimientos_inmutables`);
      await c.query(`DELETE FROM inv_movimientos WHERE tenant_id = $1`, [id]);
      await c.query(`ALTER TABLE inv_movimientos ENABLE TRIGGER inv_movimientos_inmutables`);
      await c.query(`DELETE FROM inv_lotes WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM tenants WHERE id = $1`, [id]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
}

/** El costo congelado de un cargo, leído de la base. */
async function congelado(cargoId: string) {
  const r = await pool.query<{ costo: string | null; origen: string | null; cuando: string | null }>(
    `SELECT costo_congelado::text AS costo, costo_congelado_origen AS origen,
            costo_congelado_en::text AS cuando
       FROM vta_cargos WHERE id = $1`,
    [cargoId]
  );
  return r.rows[0];
}

const PERIODO = { desde: "2020-01-01", hasta: "2030-12-31" };

async function main() {
  exigirEntornoDeDesarrollo("verificar_costo_congelado");
  await limpiar();

  // -------------------------------------------------------------------
  console.log("=== 0. La columna existe y no admite un costo sin origen ===");
  const cols = await pool.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_name = 'vta_cargos' AND column_name LIKE 'costo_congelado%'
      ORDER BY 1`
  );
  igual(
    cols.rows.map((c) => c.column_name),
    ["costo_congelado", "costo_congelado_en", "costo_congelado_origen"],
    "están las tres columnas del congelado"
  );
  const checks = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM pg_constraint
      WHERE conname IN ('vta_cargos_costo_congelado_origen','vta_cargos_costo_con_origen')`
  );
  igual(
    checks.rows[0].n,
    "2",
    "y los dos CHECK: el origen es uno de los tres, y un costo sin origen no se puede guardar"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 1. Una clínica con un producto, un servicio y su receta ===");
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, email, pais_codigo, estado_suscripcion)
       VALUES ($1,'probe-congelado@probe.test','CR','activa') RETURNING id`,
      [`${PREFIJO} clinica`]
    )
  ).rows[0].id;
  for (const modulo of ["inventario", "ventas", "expediente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')`,
      [tenantId, modulo]
    );
  }

  const e = await conAlcanceTenant(tenantId, async (db) => {
    const persona = await db.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, estado, es_admin_clinica, es_medico, password_hash)
       VALUES ($1,'Quien cobra',$2,'activo',true,false,'sin-clave') RETURNING id`,
      [tenantId, `${PREFIJO}-persona@probe.test`]
    );
    const bodega = await db.query<{ id: string }>(
      `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default, activo)
       VALUES ($1,'BOD1','Bodega',true,true) RETURNING id`,
      [tenantId]
    );
    // CON COSTO DE REFERENCIA, que es la rama del defecto.
    const conRef = await db.query<{ id: string }>(
      `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base, activo,
                                  costo_referencia, costo_referencia_en)
       VALUES ($1,'P-REF','Antipulgas probe','farmacia','unidad',true,1000,now()) RETURNING id`,
      [tenantId]
    );
    const presRef = await db.query<{ id: string }>(
      `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                       unidad_medida, para_compra, para_venta, activo, precio_venta)
       VALUES ($1,$2,'PR-REF','Unidad',1,'Unid',true,true,true,2500) RETURNING id`,
      [tenantId, conRef.rows[0].id]
    );
    // SIN NINGÚN COSTO: la línea tiene que quedar sin costo, no en cero.
    const sinCosto = await db.query<{ id: string }>(
      `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base, activo)
       VALUES ($1,'P-SIN','Collar probe','pet_shop','unidad',true) RETURNING id`,
      [tenantId]
    );
    const presSin = await db.query<{ id: string }>(
      `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                       unidad_medida, para_compra, para_venta, activo, precio_venta)
       VALUES ($1,$2,'PR-SIN','Unidad',1,'Unid',true,true,true,9000) RETURNING id`,
      [tenantId, sinCosto.rows[0].id]
    );
    // UN SERVICIO CON RECETA: su insumo tiene costo por un movimiento.
    const insumo = await db.query<{ id: string }>(
      `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base, activo)
       VALUES ($1,'P-INS','Jeringa probe','farmacia','unidad',true) RETURNING id`,
      [tenantId]
    );
    const presInsumo = await db.query<{ id: string }>(
      `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                       unidad_medida, para_compra, para_venta, activo)
       VALUES ($1,$2,'PR-INS','Unidad',1,'Unid',true,false,true) RETURNING id`,
      [tenantId, insumo.rows[0].id]
    );
    const lote = await db.query<{ id: string }>(
      `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, cantidad, costo_unitario)
       VALUES ($1,$2,$3,'L-INS',100,150) RETURNING id`,
      [tenantId, insumo.rows[0].id, bodega.rows[0].id]
    );
    await db.query(
      `INSERT INTO inv_movimientos (tenant_id, tipo, producto_id, bodega_id, lote_id,
                                    cantidad_base, costo_unitario, persona_id)
       VALUES ($1,'inventario_inicial',$2,$3,$4,100,150,$5)`,
      [tenantId, insumo.rows[0].id, bodega.rows[0].id, lote.rows[0].id, persona.rows[0].id]
    );
    const servicio = await db.query<{ id: string }>(
      `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, precio, activo)
       VALUES ($1,'S-PROBE','Aplicación probe','consulta',8000,true) RETURNING id`,
      [tenantId]
    );
    await db.query(
      `INSERT INTO inv_servicio_insumos (tenant_id, servicio_id, presentacion_id, cantidad)
       VALUES ($1,$2,$3,2)`,
      [tenantId, servicio.rows[0].id, presInsumo.rows[0].id]
    );
    // Y UN LOTE PARA EL PRODUCTO CON REFERENCIA, para la venta CON
    // movimiento: entra a 800, distinto de su referencia de 1 000.
    const loteRef = await db.query<{ id: string }>(
      `INSERT INTO inv_lotes (tenant_id, producto_id, bodega_id, numero, cantidad, costo_unitario)
       VALUES ($1,$2,$3,'L-REF',50,800) RETURNING id`,
      [tenantId, conRef.rows[0].id, bodega.rows[0].id]
    );
    return {
      personaId: persona.rows[0].id,
      bodegaId: bodega.rows[0].id,
      productoRef: conRef.rows[0].id,
      presRef: presRef.rows[0].id,
      loteRef: loteRef.rows[0].id,
      presSin: presSin.rows[0].id,
      productoSin: sinCosto.rows[0].id,
      servicioId: servicio.rows[0].id,
    };
  });

  // -------------------------------------------------------------------
  console.log("\n=== 2. Con movimiento, el costo congelado es el del movimiento ===");
  const conMovimiento = await conAlcanceTenant(tenantId, async (db) => {
    const cuenta = await abrirCuenta(db, tenantId, {});
    return agregarCargo(db, tenantId, {
      cuentaId: cuenta.id,
      origen: "mostrador",
      presentacionId: e.presRef,
      loteId: e.loteRef,
      bodegaId: e.bodegaId,
      cantidad: 3,
      personaId: e.personaId,
    });
  });
  const c1 = await congelado(conMovimiento.id);
  igual(
    [Number(c1.costo), c1.origen],
    [2400, "movimiento"],
    "3 unidades de un lote que entró a 800 congelan 2 400, con origen «movimiento»"
  );
  assert(c1.cuando !== null, "y queda la marca de cuándo se congeló", c1.cuando);

  // -------------------------------------------------------------------
  console.log("\n=== 3. Sin movimiento, el costo de referencia VIGENTE ESE DÍA ===");
  const sinDescargo = await conAlcanceTenant(tenantId, async (db) => {
    const cuenta = await abrirCuenta(db, tenantId, {});
    return agregarCargo(db, tenantId, {
      cuentaId: cuenta.id,
      origen: "mostrador",
      presentacionId: e.presRef,
      // Sin descargo: es la clínica que todavía no mueve inventario, que
      // es exactamente el caso de Medicavet.
      sinDescargo: true,
      cantidad: 2,
      personaId: e.personaId,
    });
  });
  const c2 = await congelado(sinDescargo.id);
  igual(
    [Number(c2.costo), c2.origen],
    [2000, "referencia"],
    "2 unidades a un costo de referencia de 1 000 congelan 2 000, marcadas como estimación"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 4. CAMBIAR EL COSTO DE REFERENCIA NO MUEVE EL MARGEN DE AYER ===");
  //
  // Es el defecto. Antes de hoy, este UPDATE cambiaba el margen de las
  // dos ventas de arriba.
  const antes = await conAlcanceTenant(tenantId, (db) => margenDeItems(db, tenantId, PERIODO));
  const costoAntes = antes.items.map((i) => [i.nombre, i.costoDirecto]);

  await pool.query(
    `UPDATE inv_productos SET costo_referencia = 4500, costo_referencia_en = now()
      WHERE id = $1`,
    [e.productoRef]
  );

  const despues = await conAlcanceTenant(tenantId, (db) => margenDeItems(db, tenantId, PERIODO));
  const costoDespues = despues.items.map((i) => [i.nombre, i.costoDirecto]);
  igual(
    costoDespues,
    costoAntes,
    "tras subir el costo de referencia de 1 000 a 4 500, el costo de las ventas pasadas NO cambió"
  );
  const antipulgas = despues.items.find((i) => i.nombre.includes("Antipulgas"));
  igual(
    antipulgas?.costoDirecto,
    4400,
    "sigue siendo 2 400 del movimiento + 2 000 de la referencia de ese día"
  );

  // Y UNA VENTA NUEVA SÍ USA EL COSTO NUEVO: congelar el pasado no puede
  // significar que el presente se quede con un costo viejo.
  const despuesDelCambio = await conAlcanceTenant(tenantId, async (db) => {
    const cuenta = await abrirCuenta(db, tenantId, {});
    return agregarCargo(db, tenantId, {
      cuentaId: cuenta.id,
      origen: "mostrador",
      presentacionId: e.presRef,
      sinDescargo: true,
      cantidad: 1,
      personaId: e.personaId,
    });
  });
  igual(
    Number((await congelado(despuesDelCambio.id)).costo),
    4500,
    "la venta de HOY se congela con el costo de hoy (4 500), no con el de ayer"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 5. Un servicio congela el costo de su receta ===");
  const deServicio = await conAlcanceTenant(tenantId, async (db) => {
    const cuenta = await abrirCuenta(db, tenantId, {});
    return agregarCargo(db, tenantId, {
      cuentaId: cuenta.id,
      origen: "mostrador",
      servicioId: e.servicioId,
      cantidad: 1,
      personaId: e.personaId,
    });
  });
  const c5 = await congelado(deServicio.id);
  igual(
    [Number(c5.costo), c5.origen],
    [300, "receta"],
    "dos jeringas a 150 congelan 300, con origen «receta»"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 6. Lo que no tiene costo queda SIN costo, no en cero ===");
  const sinNingunCosto = await conAlcanceTenant(tenantId, async (db) => {
    const cuenta = await abrirCuenta(db, tenantId, {});
    return agregarCargo(db, tenantId, {
      cuentaId: cuenta.id,
      origen: "mostrador",
      presentacionId: e.presSin,
      sinDescargo: true,
      cantidad: 1,
      personaId: e.personaId,
    });
  });
  const c6 = await congelado(sinNingunCosto.id);
  igual(
    [c6.costo, c6.origen],
    [null, null],
    "un producto sin movimiento y sin costo de referencia no congela un cero: queda nulo"
  );
  const faltantes = await conAlcanceTenant(tenantId, (db) => itemsSinCosto(db, tenantId, PERIODO));
  assert(
    faltantes.some((i) => i.nombre.includes("Collar")),
    "y Rentabilidad lo lista para completarlo, en vez de mostrarlo con 100 % de margen",
    faltantes.map((i) => i.nombre)
  );

  // -------------------------------------------------------------------
  console.log("\n=== 7. Lo histórico queda sin costo: NO se carga hacia atrás ===");
  //
  // Se simula una línea anterior a la migración: sin costo congelado.
  const historico = await conAlcanceTenant(tenantId, async (db) => {
    const cuenta = await abrirCuenta(db, tenantId, {});
    const cargo = await agregarCargo(db, tenantId, {
      cuentaId: cuenta.id,
      origen: "mostrador",
      presentacionId: e.presRef,
      sinDescargo: true,
      cantidad: 1,
      personaId: e.personaId,
    });
    await db.query(
      `UPDATE vta_cargos SET costo_congelado = NULL, costo_congelado_origen = NULL,
                             costo_congelado_en = NULL
        WHERE id = $1`,
      [cargo.id]
    );
    return cargo;
  });
  const conHistorico = await conAlcanceTenant(tenantId, (db) =>
    margenDeItems(db, tenantId, PERIODO)
  );
  const antipulgas2 = conHistorico.items.find((i) => i.nombre.includes("Antipulgas"));
  igual(
    antipulgas2?.costoDirecto,
    8900,
    "la línea histórica suma 0 al costo (4 400 + 4 500 de la venta nueva): no se le inventa uno"
  );
  assert(
    conHistorico.sinCosto > 0,
    "y se cuenta entre las líneas sin costo, que es lo que es",
    conHistorico.sinCosto
  );
  assert(
    historico.id !== undefined,
    "la línea histórica existe: queda sin costo, no borrada"
  );

  // -------------------------------------------------------------------
  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones`);
  await limpiar();
  await pool.end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
