// LA FACTURA DE PROVEEDOR DIGITADA, CON SUS LÍNEAS — defecto 3 del 20/12
//
//   docker compose exec -T backend ./node_modules/.bin/ts-node \
//     src/scripts/verificar_factura_proveedor_lineas.ts
//
// SIN --transpile-only.
//
// ---------------------------------------------------------------------
// LO QUE SE REPRODUCE
// ---------------------------------------------------------------------
//
// Hasta el 20/12 digitar una factura de proveedor era teclear un MONTO
// SUELTO: total e IVA a mano, sin decir qué se compró. Consecuencias
// medidas leyendo el código:
//
//   · `lineasParaVincular` leía las líneas del XML y hacía
//     `.toString()` sobre un `xml_recibido` nulo: una digitada **no se
//     podía meter al inventario**, que es el motivo principal para
//     registrarla (existencia y costo);
//   · `fact_recibidos.emisor_id` era NOT NULL contra `fact_emisores`, y
//     en producción **esa tabla está vacía**: Medicavet, con la
//     facturación electrónica apagada, no podía digitar ni una;
//   · todas las rutas de recibidos vivían detrás de
//     `requiereModulo("facturacion")` --apagado en Medicavet--, así que
//     devolvían 403.
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import {
  guardarLineas,
  lineasDelRecibido,
  listarRecibidos,
  registrarComprobanteDigitado,
  conciliarDigitadaConXml,
  digitadaQueConcilia,
} from "../facturacion/recibidos";
import { lineasParaVincular, registrarCompraDesdeXml } from "../facturacion/compraDesdeXml";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";

const PREFIJO = "probe-factura-lineas";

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
      await c.query(`DELETE FROM fin_cuentas_pagar WHERE tenant_id = $1`, [id]);
      // Los movimientos de inventario son de solo agregar: su trigger
      // prohíbe el DELETE y esa es su razón de ser. Se apaga solo para
      // esta limpieza, dentro de la transacción.
      await c.query(`ALTER TABLE inv_movimientos DISABLE TRIGGER inv_movimientos_inmutables`);
      await c.query(`DELETE FROM inv_movimientos WHERE tenant_id = $1`, [id]);
      await c.query(`ALTER TABLE inv_movimientos ENABLE TRIGGER inv_movimientos_inmutables`);
      await c.query(`DELETE FROM inv_lotes WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM inv_orden_compra_lineas WHERE tenant_id = $1`, [id]);
      await c.query(`DELETE FROM inv_ordenes_compra WHERE tenant_id = $1`, [id]);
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

async function existencia(db: import("pg").PoolClient, productoId: string): Promise<number> {
  const r = await db.query<{ n: string }>(
    // La existencia vive en los LOTES: no hay tabla de existencias.
    `SELECT COALESCE(sum(cantidad), 0)::text AS n FROM inv_lotes WHERE producto_id = $1`,
    [productoId]
  );
  return Number(r.rows[0].n);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_factura_proveedor_lineas");
  await limpiar();

  // -------------------------------------------------------------------
  console.log("=== 0. Una clínica SIN facturación electrónica, como Medicavet ===");
  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, email, pais_codigo, estado_suscripcion)
       VALUES ($1,'probe-lineas@probe.test','CR','activa') RETURNING id`,
      [`${PREFIJO} clinica`]
    )
  ).rows[0].id;
  // Inventario SÍ, facturación NO: es la combinación medida en producción
  // el 20/12 para Medicavet y para Medicavet Pruebas.
  for (const [modulo, estado] of [
    ["inventario", "habilitado"],
    ["ventas", "habilitado"],
    ["facturacion", "deshabilitado"],
  ]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,$3)`,
      [tenantId, modulo, estado]
    );
  }
  const emisores = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM fact_emisores WHERE tenant_id = $1`,
    [tenantId]
  );
  igual(emisores.rows[0].n, "0", "la clínica NO tiene emisor de comprobantes, igual que Medicavet");

  const nulable = await pool.query<{ nullable: string }>(
    `SELECT is_nullable AS nullable FROM information_schema.columns
      WHERE table_name = 'fact_recibidos' AND column_name = 'emisor_id'`
  );
  igual(
    nulable.rows[0].nullable,
    "YES",
    "`fact_recibidos.emisor_id` admite nulo: recibir del proveedor no depende de emitir"
  );

  const e = await conAlcanceTenant(tenantId, async (db) => {
    const persona = await db.query<{ id: string }>(
      `INSERT INTO personas (tenant_id, nombre, email, estado, es_admin_clinica, es_medico, password_hash)
       VALUES ($1,'Quien compra',$2,'activo',true,false,'sin-clave') RETURNING id`,
      [tenantId, `${PREFIJO}-persona@probe.test`]
    );
    const bodega = await db.query<{ id: string }>(
      `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default, activo)
       VALUES ($1,'BOD1','Bodega de prueba',true,true) RETURNING id`,
      [tenantId]
    );
    const proveedor = await db.query<{ id: string }>(
      `INSERT INTO inv_proveedores (tenant_id, nombre, numero_identificacion, dias_credito, activo)
       VALUES ($1,'Distribuidora probe','3101999888',15,true) RETURNING id`,
      [tenantId]
    );
    const producto = await db.query<{ id: string }>(
      `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base, activo)
       VALUES ($1,'P-LINEAS','Suero probe','farmacia','unidad',true) RETURNING id`,
      [tenantId]
    );
    const pres = await db.query<{ id: string }>(
      `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                       unidad_medida, para_compra, para_venta, activo)
       VALUES ($1,$2,'PR-LINEAS','Caja',10,'Unid',true,true,true) RETURNING id`,
      [tenantId, producto.rows[0].id]
    );
    return {
      personaId: persona.rows[0].id,
      bodegaId: bodega.rows[0].id,
      proveedorId: proveedor.rows[0].id,
      productoId: producto.rows[0].id,
      presentacionId: pres.rows[0].id,
    };
  });

  // -------------------------------------------------------------------
  console.log("\n=== 1. Se digita con su detalle, y el total SALE de las líneas ===");
  const datos = {
    emisorIdentificacion: "3-101-999888",
    emisorNombre: "DISTRIBUIDORA PROBE",
    tipoComprobante: "08",
    consecutivo: "00100001010000000777",
    fechaEmision: "2026-12-18T10:00:00-06:00",
    moneda: "CRC",
    lineas: [
      {
        tipo: "producto" as const,
        descripcion: "Suero fisiológico 500 ml",
        cantidad: 4,
        precioUnitario: 2500,
        codigoTarifaIva: "08",
        productoId: e.productoId,
        presentacionId: e.presentacionId,
      },
      {
        tipo: "servicio" as const,
        descripcion: "Flete",
        cantidad: 1,
        precioUnitario: 3000,
        codigoTarifaIva: "10",
      },
    ],
    // UN TOTAL EQUIVOCADO A PROPÓSITO: con líneas presentes se ignora.
    totalComprobante: 999999,
    totalImpuesto: 999999,
  };
  const uno = await conAlcanceTenant(tenantId, (db) =>
    // SIN EMISOR, que es lo que antes era imposible.
    registrarComprobanteDigitado(db, tenantId, null, datos)
  );
  assert(!!uno.id && !uno.yaEstaba, "se registra sin emisor de comprobantes", uno.id);

  const fila = await pool.query<{ total: string; impuesto: string; emisor_id: string | null }>(
    `SELECT total_comprobante::text AS total, total_impuesto::text AS impuesto, emisor_id
       FROM fact_recibidos WHERE id = $1`,
    [uno.id]
  );
  // 4 × 2 500 = 10 000 con 13 % = 1 300. El flete, 3 000 exento.
  igual(
    [Number(fila.rows[0].total), Number(fila.rows[0].impuesto)],
    [14300, 1300],
    "el total es la suma de las líneas (13 000 + 1 300) y el IVA solo el de lo gravado"
  );
  assert(fila.rows[0].emisor_id === null, "y queda sin emisor, no con uno inventado");

  const lineas = await conAlcanceTenant(tenantId, (db) => lineasDelRecibido(db, uno.id));
  igual(lineas.length, 2, "quedaron las dos líneas");
  igual(
    lineas.map((l) => l.tipo),
    ["producto", "servicio"],
    "cada una con su tipo: solo el producto entra al inventario"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 2. Sin detalle no se guarda, y se dice por qué ===");
  const sinNada = await conAlcanceTenant(tenantId, (db) =>
    registrarComprobanteDigitado(db, tenantId, null, {
      ...datos,
      consecutivo: "00100001010000000111",
      lineas: [],
      totalComprobante: 0,
    }).then(
      () => null,
      (err: Error) => err.message
    )
  );
  assert(
    (sinNada ?? "").includes("detalle"),
    "una factura sin líneas y sin monto se rechaza nombrando lo que falta",
    sinNada
  );

  // -------------------------------------------------------------------
  console.log("\n=== 3. La digitada SÍ se puede meter al inventario ===");
  //
  // Es el defecto duro: `lineasParaVincular` reventaba con un
  // `xml_recibido` nulo.
  const paraVincular = await conAlcanceTenant(tenantId, (db) => lineasParaVincular(db, uno.id));
  igual(
    paraVincular.lineas.length,
    1,
    "las líneas para vincular son solo las de producto: un flete no tiene existencia"
  );
  igual(
    paraVincular.lineas[0].productoId,
    e.productoId,
    "y conserva el producto que quien digitó ya eligió, sin volver a adivinarlo"
  );
  igual(
    paraVincular.proveedorId,
    e.proveedorId,
    "el proveedor se reconoce por la cédula, escrita con guiones en el papel y sin ellos en el catálogo"
  );

  const antes = await conAlcanceTenant(tenantId, (db) => existencia(db, e.productoId));
  igual(antes, 0, "antes de registrar la compra no hay existencia");

  const compra = await conAlcanceTenant(tenantId, (db) =>
    registrarCompraDesdeXml(db, tenantId, uno.id, {
      proveedorId: e.proveedorId,
      bodegaId: e.bodegaId,
      personaId: e.personaId,
      vinculos: [
        {
          numeroLinea: 1,
          productoId: e.productoId,
          presentacionId: e.presentacionId,
          cantidad: 4,
          costoUnitario: 2500,
          lote: { numero: "L-PROBE-1" },
        },
      ],
    })
  );
  assert(compra.movimientos > 0, "la compra entra al inventario", compra.movimientos);
  const despues = await conAlcanceTenant(tenantId, (db) => existencia(db, e.productoId));
  // La presentación tiene factor 10: 4 cajas son 40 unidades base.
  igual(despues, 40, "la existencia sube por la factura DIGITADA, sin XML de por medio");

  const costo = await pool.query<{ costo: string | null }>(
    `SELECT costo_unitario::text AS costo FROM inv_lotes
      WHERE producto_id = $1 ORDER BY creado_en DESC LIMIT 1`,
    [e.productoId]
  );
  assert(
    Number(costo.rows[0]?.costo) > 0,
    "y el lote queda con su costo, que es la base de todos los márgenes",
    costo.rows[0]?.costo
  );

  // -------------------------------------------------------------------
  console.log("\n=== 4. Cuando llega el XML, sus líneas mandan ===");
  const otra = await conAlcanceTenant(tenantId, (db) =>
    registrarComprobanteDigitado(db, tenantId, null, {
      ...datos,
      consecutivo: "00100001010000000999",
      lineas: [
        {
          tipo: "producto" as const,
          descripcion: "Suero fisiológico 500 ml",
          // LO QUE EL PAPEL DECÍA, mal tecleado: 5 cajas en vez de 4.
          cantidad: 5,
          precioUnitario: 2500,
          codigoTarifaIva: "08",
        },
      ],
    })
  );
  const totalOtra = await pool.query<{ total: string }>(
    `SELECT total_comprobante::text AS total FROM fact_recibidos WHERE id = $1`,
    [otra.id]
  );
  igual(Number(totalOtra.rows[0].total), 14125, "la segunda digitada suma 12 500 + 13 %");

  const encontrada = await conAlcanceTenant(tenantId, (db) =>
    digitadaQueConcilia(db, tenantId, {
      emisorIdentificacion: "3101999888",
      consecutivo: "00100001010000000999",
      total: "14125",
    })
  );
  igual(
    encontrada,
    otra.id,
    "el XML la encuentra por proveedor, número y monto aunque la clínica no tenga emisor"
  );

  const clave = String(1).padStart(50, "7");
  const xml = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<FacturaElectronica xmlns="https://cdn.comprobanteselectronicos.go.cr/xml-schemas/v4.4/facturaElectronica">',
    `<Clave>${clave}</Clave>`,
    "<DetalleServicio><LineaDetalle>",
    "<NumeroLinea>1</NumeroLinea>",
    "<Detalle>Suero fisiologico 500 ml</Detalle>",
    "<Cantidad>4</Cantidad>",
    "<PrecioUnitario>2500</PrecioUnitario>",
    "<MontoTotalLinea>10000</MontoTotalLinea>",
    "</LineaDetalle></DetalleServicio>",
    "</FacturaElectronica>",
  ].join("");
  const conciliada = await conAlcanceTenant(tenantId, (db) =>
    conciliarDigitadaConXml(db, tenantId, otra.id, xml, e.personaId)
  );
  assert(conciliada.conciliada, "se concilia");
  const trasXml = await conAlcanceTenant(tenantId, (db) => lineasDelRecibido(db, otra.id));
  igual(trasXml.length, 1, "queda UNA línea vigente, la del XML");
  igual(
    [trasXml[0].cantidad, trasXml[0].origen],
    [4, "xml"],
    "y es la del XML (4), no la que se digitó (5): el XML manda"
  );
  const digitadasViejas = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM fact_recibidos_lineas
      WHERE recibido_id = $1 AND origen = 'digitado' AND NOT vigente`,
    [otra.id]
  );
  igual(
    digitadasViejas.rows[0].n,
    "1",
    "la digitada NO se borra: con ella se movió el inventario y hace falta para comparar"
  );
  igual(
    conciliada.diferencias?.map((d) => [d.descripcion, d.cantidadDigitada]),
    [["Suero fisiológico 500 ml", 5]],
    "y la respuesta dice qué cambió, en vez de que alguien lo descubra en un faltante de stock"
  );

  // -------------------------------------------------------------------
  console.log("\n=== 5. Corregir el detalle vuelve a calcular el total ===");
  const tercera = await conAlcanceTenant(tenantId, (db) =>
    registrarComprobanteDigitado(db, tenantId, null, {
      ...datos,
      consecutivo: "00100001010000000555",
      lineas: [
        {
          tipo: "otro" as const,
          descripcion: "Alquiler del tanque de oxígeno",
          cantidad: 1,
          precioUnitario: 20000,
          codigoTarifaIva: "08",
        },
      ],
    })
  );
  const corregida = await conAlcanceTenant(tenantId, (db) =>
    guardarLineas(db, tenantId, tercera.id, [
      {
        tipo: "otro",
        descripcion: "Alquiler del tanque de oxígeno",
        cantidad: 1,
        precioUnitario: 25000,
        codigoTarifaIva: "08",
      },
    ])
  );
  igual(
    [corregida.lineas, corregida.total, corregida.impuesto],
    [1, 28250, 3250],
    "al corregir el precio, el total y el IVA se recalculan solos"
  );
  const sinDuplicar = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM fact_recibidos_lineas
      WHERE recibido_id = $1 AND vigente`,
    [tercera.id]
  );
  igual(sinDuplicar.rows[0].n, "1", "y no quedan dos juegos de líneas");

  // -------------------------------------------------------------------
  console.log("\n=== 6. La bandeja las lista sin emisor, y el aislamiento vale ===");
  const bandeja = await conAlcanceTenant(tenantId, (db) => listarRecibidos(db, tenantId));
  igual(
    bandeja.length,
    3,
    "la bandeja lista las tres facturas: antes filtraba por emisor y se veía vacía"
  );

  const otroTenant = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, email, pais_codigo, estado_suscripcion)
       VALUES ($1,'probe-lineas-otra@probe.test','CR','activa') RETURNING id`,
      [`${PREFIJO} otra clinica`]
    )
  ).rows[0].id;
  const desdeAfuera = await conAlcanceTenant(otroTenant, (db) =>
    db.query<{ n: string }>(`SELECT count(*)::text AS n FROM fact_recibidos_lineas`)
  );
  igual(
    desdeAfuera.rows[0].n,
    "0",
    "desde otra clínica no se ve ni una línea: la RLS de la tabla nueva vale"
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
