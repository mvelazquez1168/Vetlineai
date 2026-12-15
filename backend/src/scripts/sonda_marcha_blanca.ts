// SONDA DEL RELEVAMIENTO (15/12/2026). No es un verificador: recorre el
// flujo de caja en una clinica como Medicavet —SIN emisor y con la
// emision bloqueada— y anota en que paso se traba cada cosa.
//
//   docker compose exec -T backend npx ts-node src/scripts/sonda_marcha_blanca.ts
//
// Solo local. No toca produccion.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { registrarMovimiento } from "../inventario/movimientos";
import { abrirSesion, cerrarSesion, esperadoDeSesion, registrarTipoCambio } from "../ventas/caja";
import { abrirCuenta, agregarCargo, totalDeCuenta } from "../ventas/cuentas";
import { cobrar, datosDeTiquete } from "../ventas/cobros";
import { bloquearEmision } from "../facturacion/bloqueoEmision";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "sonda-marcha-blanca";

async function paso(titulo: string, fn: () => Promise<unknown>) {
  try {
    const r = await fn();
    const cola = r === undefined ? "" : " -> " + JSON.stringify(r).slice(0, 180);
    console.log("[PASA ] " + titulo + cola);
    return { ok: true as const, r };
  } catch (e) {
    console.log("[TRABA] " + titulo + "\n         " + (e as Error).message.slice(0, 230));
    return { ok: false as const, e: e as Error };
  }
}

async function main() {
  exigirEntornoDeDesarrollo("sonda_marcha_blanca");
  await pool.query("DELETE FROM tenants WHERE nombre LIKE $1", [PREFIJO + "%"]);

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo)
       VALUES ($1,'activa','sonda@marcha.test','CR') RETURNING id`,
      [PREFIJO + "-clinica"]
    )
  ).rows[0].id;

  // IGUAL QUE MEDICAVET: sin fila en fact_emisores y con la emision bloqueada.
  await bloquearEmision(pool as unknown as never, tenantId,
    "Marcha blanca: la clinica factura en Digital Vet.", null);

  // UNA BODEGA SIN es_default, que es lo que Medicavet tiene hoy.
  const bodegaId = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default)
       VALUES ($1,'FARM','Farmaciaa',false) RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;

  const cajero = (
    await pool.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_admin_clinica, es_medico)
       VALUES ($1,'Recepcion',$2,'x',false,false) RETURNING id`,
      [tenantId, PREFIJO + "-cajero@probe.test"]
    )
  ).rows[0].id;
  const clienteId = (
    await pool.query<{ id: string }>(
      `INSERT INTO propietarios (tenant_id, nombre, telefono)
       VALUES ($1,'Cliente de sonda','88880000') RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;

  // DOS SERVICIOS: uno sin CABYS (194 de los 196 de Medicavet) y uno con.
  const servSinCabys = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_servicios (tenant_id, codigo, nombre, precio, linea_negocio)
       VALUES ($1,'S-1','Consulta general',20000,'consulta') RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;
  const servConCabys = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_servicios (tenant_id, codigo, nombre, precio, linea_negocio,
                                  codigo_cabys, codigo_tarifa_iva)
       VALUES ($1,'S-2','Vacunacion',15000,'consulta','8511000000000','08') RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;

  // UN PRODUCTO CON CABYS Y EXISTENCIA, para ver el descargo de inventario.
  const productoId = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base,
                                  codigo_cabys, codigo_tarifa_iva)
       VALUES ($1,'P-1','Amoxicilina 500 mg','farmacia','tableta','3564012000000','08')
       RETURNING id`,
      [tenantId]
    )
  ).rows[0].id;
  const presId = (
    await pool.query<{ id: string }>(
      `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                       unidad_medida, precio_venta, para_venta)
       VALUES ($1,$2,'C1','Caja de 20',20,'Unid',9000,true) RETURNING id`,
      [tenantId, productoId]
    )
  ).rows[0].id;
  await conAlcanceTenant(tenantId, (db) =>
    registrarMovimiento(db, tenantId, {
      tipo: "inventario_inicial",
      productoId,
      bodegaId,
      cantidadBase: 500,
      lote: { numero: "L-1", vencimiento: "2028-06-30", costoUnitario: 300 },
    })
  );

  // LA CAJA LLEVA BODEGA A LA FUERZA: `vta_cajas.bodega_id` es NOT NULL.
  // Por eso el respaldo por `es_default` de `agregarCargo` solo se usa
  // cuando la cuenta NO tiene sesion de caja —el cargo que nace en una
  // atencion—, y ahi es donde a Medicavet le falta la bodega por omision.
  const cajaId = (
    await pool.query<{ id: string }>(
      `INSERT INTO vta_cajas (tenant_id, nombre, terminal, bodega_id)
       VALUES ($1,'Caja principal','00001',$2) RETURNING id`,
      [tenantId, bodegaId]
    )
  ).rows[0].id;
  await pool.query(
    `INSERT INTO vta_parametros (tenant_id, umbral_diferencia_arqueo, descuento_maximo_pct)
     VALUES ($1, 2000, 10)`,
    [tenantId]
  );

  console.log("=== CLINICA COMO MEDICAVET: 0 emisores, emision bloqueada, bodega sin es_default ===\n");

  console.log("--- 1. Abrir la caja ---");
  const ses = await paso("abrirSesion con fondo de 50 000", () =>
    conAlcanceTenant(tenantId, async (db) => {
      await registrarTipoCambio(db, tenantId, { valor: 520, fuente: "manual", personaId: cajero });
      return abrirSesion(db, tenantId, { cajaId, fondoCrc: 50000, personaId: cajero });
    })
  );
  const sesionId = (ses.r as { id?: string } | undefined)?.id ?? (ses.r as string);

  console.log("\n--- 2. Abrir la cuenta y cargarle cosas ---");
  const cta = await paso("abrirCuenta", () =>
    conAlcanceTenant(tenantId, (db) =>
      abrirCuenta(db, tenantId, { propietarioId: clienteId, sesionId })
    )
  );
  const cuentaId = (cta.r as { id?: string } | undefined)?.id ?? (cta.r as string);

  await paso("agregarCargo de un SERVICIO SIN CABYS (el caso de 194 de los 196)", () =>
    conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId, origen: "mostrador", servicioId: servSinCabys, cantidad: 1, personaId: cajero,
      })
    )
  );

  await paso("agregarCargo de un SERVICIO CON CABYS", () =>
    conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId, origen: "mostrador", servicioId: servConCabys, cantidad: 1, personaId: cajero,
      })
    )
  );

  await paso("agregarCargo de un PRODUCTO (es donde descarga inventario)", () =>
    conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId, origen: "mostrador", presentacionId: presId, cantidad: 1, personaId: cajero,
      })
    )
  );

  await paso("agregarCargo del producto CON sinDescargo (cobrar sin mover inventario)", () =>
    conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId, origen: "mostrador", presentacionId: presId, cantidad: 1, personaId: cajero,
        sinDescargo: true,
      })
    )
  );

  console.log("\n--- 2b. El cargo que nace SIN sesion de caja (desde la atencion) ---");
  const ctaSinSesion = await paso("abrirCuenta sin sesion", () =>
    conAlcanceTenant(tenantId, (db) => abrirCuenta(db, tenantId, { propietarioId: clienteId }))
  );
  const cuentaSinSesion =
    (ctaSinSesion.r as { id?: string } | undefined)?.id ?? (ctaSinSesion.r as string);
  await paso("agregarCargo de un PRODUCTO sin sesion (cae al respaldo es_default)", () =>
    conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId: cuentaSinSesion, origen: "mostrador", presentacionId: presId, cantidad: 1,
        personaId: cajero,
      })
    )
  );

  const tot = await paso("totalDeCuenta", () =>
    conAlcanceTenant(tenantId, (db) => totalDeCuenta(db, cuentaId))
  );

  console.log("\n--- 3. Cobrar: efectivo, tarjeta, SINPE y mixto ---");
  const total = Number((tot.r as { total?: number } | undefined)?.total ?? 0) || 15000;
  await paso("cobrar EN EFECTIVO " + total, () =>
    conAlcanceTenant(tenantId, (db) =>
      cobrar(db, tenantId, { cuentaId, sesionId, personaId: cajero, medios: [{ medio: "01", monto: total }] })
    )
  );
  await paso("cobrar con TARJETA", () =>
    conAlcanceTenant(tenantId, (db) =>
      cobrar(db, tenantId, { cuentaId, sesionId, personaId: cajero, medios: [{ medio: "02", monto: total }] })
    )
  );
  await paso("cobrar con SINPE", () =>
    conAlcanceTenant(tenantId, (db) =>
      cobrar(db, tenantId, { cuentaId, sesionId, personaId: cajero, medios: [{ medio: "04", monto: total }] })
    )
  );
  await paso("cobrar MIXTO (efectivo + tarjeta)", () =>
    conAlcanceTenant(tenantId, (db) =>
      cobrar(db, tenantId, {
        cuentaId, sesionId, personaId: cajero,
        medios: [
          { medio: "01", monto: Math.round(total / 2) },
          { medio: "02", monto: total - Math.round(total / 2) },
        ],
      })
    )
  );

  console.log("\n--- 4. El documento que queda ---");
  await paso("datosDeTiquete de la cuenta", () =>
    conAlcanceTenant(tenantId, (db) => datosDeTiquete(db, cuentaId))
  );
  const cobros = await pool.query(
    `SELECT count(*)::int AS n, count(comprobante_id)::int AS con_comprobante
       FROM vta_cobros WHERE tenant_id = $1`,
    [tenantId]
  );
  console.log("         vta_cobros: " + JSON.stringify(cobros.rows[0]));

  console.log("\n--- 5. Cerrar la caja y arquear ---");
  await paso("esperadoDeSesion", () =>
    conAlcanceTenant(tenantId, (db) => esperadoDeSesion(db, sesionId))
  );
  await paso("cerrarSesion con conteo", () =>
    conAlcanceTenant(tenantId, (db) =>
      cerrarSesion(db, tenantId, sesionId, {
        lineas: [{ medio: "efectivo", moneda: "CRC", declarado: 50000 }],
        personaId: cajero,
      })
    )
  );

  console.log("\n--- 6. Que quedo en inventario ---");
  const mov = await pool.query(
    `SELECT tipo, count(*)::int AS n, sum(cantidad_base)::text AS base
       FROM inv_movimientos WHERE tenant_id = $1 GROUP BY 1`,
    [tenantId]
  );
  console.log("         inv_movimientos: " + JSON.stringify(mov.rows));

  await pool.query("DELETE FROM tenants WHERE id = $1", [tenantId]);
  await pool.end();
}

main().catch((e) => {
  console.error("LA SONDA MURIO:", e);
  process.exit(1);
});
