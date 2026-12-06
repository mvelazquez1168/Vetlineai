// =====================================================================
// VERIFICADOR DE COMPRAS COMPLETAS — punto 26 de la cola.
//
//   docker compose exec backend npm run compras-completas
//
// SIN --transpile-only. Entra al conjunto que corre antes de desplegar.
//
// ---------------------------------------------------------------------
// EL CASO QUE NO PUEDE VOLVER A PASAR
// ---------------------------------------------------------------------
//
// «Recibir la orden y después registrar el XML», que hasta hoy metía la
// mercadería **dos veces**: la recepción creaba sus movimientos y el
// registro del comprobante creaba una orden nueva con otros. La única
// guarda que había impedía registrar el mismo XML dos veces, que no es
// lo mismo.
//
// Lo demás que se prueba: la compra de urgencia en un paso, las
// cuentas por pagar que nacen solas, las órdenes que la clínica arma y
// edita, y que una compra de un producto controlado escriba su asiento
// en el libro.
// =====================================================================
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { crearOrden, recibirOrden } from "../inventario/compras";
import { CompraDirectaInvalida, registrarCompraDirecta } from "../inventario/compraDirecta";
import {
  OrdenNoEditable,
  cancelarOrden,
  duplicarOrden,
  editarOrden,
  historialDeOrden,
  moverLineaDeProveedor,
} from "../inventario/ordenesEdicion";
import { ordenesParaFactura, registrarCompraDesdeXml } from "../facturacion/compraDesdeXml";
import { buscarProductosParaComprar } from "../inventario/buscarParaComprar";

/**
 * Cuánto hay del producto, en unidad base y sumando bodegas.
 *
 * Se consulta directo y no con `existenciasDeProducto`: esa función
 * arma lo que la pantalla muestra —presentaciones, redondeos, nombres—
 * y acá lo que se compara es un número.
 */
async function existencia(db: import("pg").PoolClient, productoId: string): Promise<number> {
  const r = await db.query<{ n: string }>(
    // La existencia vive en los LOTES: no hay tabla de existencias. Es
    // la misma fuente que mira `existenciasDeProducto`.
    `SELECT COALESCE(sum(cantidad), 0)::text AS n
       FROM inv_lotes WHERE producto_id = $1`,
    [productoId]
  );
  return Number(r.rows[0].n);
}

const PREFIJO = "probe-compras";
let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

async function limpiar(): Promise<void> {
  const t = await pool.query<{ id: string }>(`SELECT id FROM tenants WHERE nombre LIKE $1`, [
    `${PREFIJO}%`,
  ]);
  for (const { id } of t.rows) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(`ALTER TABLE ctl_libro DISABLE TRIGGER trg_ctl_libro_inmutable`);
      await c.query(`DELETE FROM ctl_libro WHERE tenant_id = $1`, [id]);
      await c.query(`ALTER TABLE ctl_libro ENABLE TRIGGER trg_ctl_libro_inmutable`);
      await c.query(`DELETE FROM fin_cuentas_pagar WHERE tenant_id = $1`, [id]);
      // Los movimientos de inventario son de solo agregar, igual que el
      // libro: su trigger prohíbe el DELETE y es su razón de ser. Se
      // desactiva solo para esta limpieza, dentro de la transacción.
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

interface Escenario {
  tenantId: string;
  proveedorA: string;
  proveedorB: string;
  bodegaId: string;
  productoId: string;
  presentacionId: string;
  /** El emisor de facturación de la clínica: lo exige `fact_recibidos`. */
  emisorId: string;
  /** Un producto con sustancia controlada, para el libro. */
  controladoId: string;
  presentacionControlado: string;
  personaId: string;
}

async function montar(): Promise<Escenario> {
  const t = await pool.query<{ id: string }>(
    `INSERT INTO tenants (nombre, email, pais_codigo, estado_suscripcion)
     VALUES ($1, 'probe-compras@probe.test', 'CR', 'activa') RETURNING id`,
    [`${PREFIJO} clínica`]
  );
  const tenantId = t.rows[0].id;

  return await conAlcanceTenant(tenantId, async (db) => {
    const persona = await db.query<{ id: string }>(
      // `password_hash` es NOT NULL aunque la autenticación sea de
      // Keycloak: la columna quedó de antes. Con un valor imposible, que
      // es lo que hacen los demás verificadores.
      `INSERT INTO personas (tenant_id, nombre, email, estado, es_admin_clinica, es_medico, password_hash)
       VALUES ($1, 'Quien compra', 'probe-compras-persona@probe.test', 'activo', true, false, 'sin-clave')
       RETURNING id`,
      [tenantId]
    );
    const bodega = await db.query<{ id: string }>(
      `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default, activo)
       VALUES ($1,'BOD1','Bodega de prueba', true, true) RETURNING id`,
      [tenantId]
    );
    const prov = async (nombre: string) =>
      (
        await db.query<{ id: string }>(
          `INSERT INTO inv_proveedores (tenant_id, nombre, dias_credito, activo)
           VALUES ($1,$2,15,true) RETURNING id`,
          [tenantId, nombre]
        )
      ).rows[0].id;

    const crearProducto = async (nombre: string, sustanciaId: string | null) => {
      const p = await db.query<{ id: string }>(
        `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base, activo,
                                    sustancia_controlada_id,
                                    concentracion, unidad_control, sustancia_por_unidad_base)
         -- EL PARÁMETRO VA TIPADO EN TODAS SUS APARICIONES: sin el
         -- tipo explícito, Postgres no puede resolverlo dentro de los
         -- CASE y responde 42P08. (Sin comillas invertidas acá: esto
         -- vive dentro de una plantilla de TypeScript.)
         VALUES ($1, 'P-' || substr(md5($2), 1, 8), $2, 'farmacia', 'unidad', true, $3::uuid,
                 CASE WHEN $3::uuid IS NULL THEN NULL ELSE 50 END,
                 CASE WHEN $3::uuid IS NULL THEN NULL ELSE 'mg' END,
                 CASE WHEN $3::uuid IS NULL THEN NULL ELSE 50 END)
         RETURNING id`,
        [tenantId, nombre, sustanciaId]
      );
      const pres = await db.query<{ id: string }>(
        `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                         unidad_medida, para_compra, para_venta, activo)
         VALUES ($1, $2::uuid, 'PR-' || substr(md5($2::text), 1, 8), 'Caja', 10, 'Unid',
                 true, true, true)
         RETURNING id`,
        [tenantId, p.rows[0].id]
      );
      return { productoId: p.rows[0].id, presentacionId: pres.rows[0].id };
    };

    const sustancia = await db.query<{ id: string }>(
      `SELECT id FROM ctl_sustancias WHERE tenant_id IS NULL AND pais_codigo = 'CR' LIMIT 1`
    );
    const normal = await crearProducto(`${PREFIJO} suero`, null);
    const ctl = await crearProducto(`${PREFIJO} ketamina`, sustancia.rows[0]?.id ?? null);

    const emisor = await db.query<{ id: string }>(
      `INSERT INTO fact_emisores
         (tenant_id, tipo_identificacion, numero_identificacion, nombre,
          codigo_actividad_economica, ubicacion_provincia, ubicacion_canton,
          ubicacion_distrito, ubicacion_otras_senas, correo, proveedor_sistemas)
       VALUES ($1,'02','3101999999','Clínica de prueba','862002','1','01','01',
               'De prueba','probe-compras@probe.test','3101999999')
       RETURNING id`,
      [tenantId]
    );

    return {
      tenantId,
      emisorId: emisor.rows[0].id,
      proveedorA: await prov(`${PREFIJO} Proveedor A`),
      proveedorB: await prov(`${PREFIJO} Proveedor B`),
      bodegaId: bodega.rows[0].id,
      productoId: normal.productoId,
      presentacionId: normal.presentacionId,
      controladoId: ctl.productoId,
      presentacionControlado: ctl.presentacionId,
      personaId: persona.rows[0].id,
    };
  });
}

async function main(): Promise<void> {
  exigirEntornoDeDesarrollo("verificar_compras_completas");
  await limpiar();
  const e = await montar();

  // LA CLAVE DE UN COMPROBANTE SON 50 DÍGITOS EXACTOS, y la base lo
  // exige con un CHECK. Acá se fabrica una distinta por cada prueba:
  // un número que crece, rellenado a la izquierda.
  let claves = 0;
  const claveNueva = () => String(++claves).padStart(50, "7");

  try {
    // =================================================================
    console.log("\n1. LA COMPRA DE URGENCIA, EN UN SOLO PASO");
    // =================================================================
    await conAlcanceTenant(e.tenantId, async (db) => {
      const r = await registrarCompraDirecta(db, e.tenantId, {
        proveedorId: e.proveedorA,
        bodegaId: e.bodegaId,
        documento: "TIQUETE-001",
        fecha: "2026-12-06",
        lineas: [
          {
            productoId: e.productoId,
            presentacionId: e.presentacionId,
            cantidad: 2,
            costoUnitario: 5000,
            lote: { numero: "L-1", vencimiento: "2027-12-31" },
          },
        ],
        personaId: e.personaId,
      });
      assert(r.movimientos === 1, "la compra con tiquete de papel entra en un solo paso", r.movimientos);
      assert(r.cuentaPorPagarId !== null, "y crea su cuenta por pagar sin que nadie la cargue");

      const existenciaTras = await existencia(db, e.productoId);
      assert(
        existenciaTras === 20,
        "el stock sube por la presentación de compra (2 cajas × 10)",
        existenciaTras
      );

      const cuenta = await db.query<{ sin_comprobante: boolean; monto: string; documento: string }>(
        `SELECT sin_comprobante, monto::text, documento FROM fin_cuentas_pagar WHERE id = $1`,
        [r.cuentaPorPagarId!]
      );
      assert(
        cuenta.rows[0].sin_comprobante === true,
        "la cuenta queda marcada «sin comprobante»: el electrónico todavía no llegó"
      );
      assert(Number(cuenta.rows[0].monto) === 10000, "con el monto de la compra", cuenta.rows[0].monto);

      // LO QUE ENTRO AL INVENTARIO VALE LO MISMO QUE LO QUE SE DEBE.
      //
      // Es la comprobacion que faltaba: el costo que escribe la persona
      // es el de la CAJA, y el lote guarda el de una unidad base. Sin
      // dividir por el factor, estas dos cifras daban 100 000 contra
      // 10 000 —el inventario valia diez veces la factura— y nada lo
      // decia.
      const valor = await db.query<{ costo: string; valor: string }>(
        `SELECT costo_unitario::text AS costo, (cantidad * costo_unitario)::text AS valor
           FROM inv_lotes WHERE producto_id = $1 AND numero = 'L-1'`,
        [e.productoId]
      );
      assert(
        Number(valor.rows[0].costo) === 500,
        "el lote guarda el costo de UNA UNIDAD BASE (5000 la caja / 10)",
        valor.rows[0].costo
      );
      assert(
        Number(valor.rows[0].valor) === Number(cuenta.rows[0].monto),
        "y el inventario vale exactamente lo que dice la cuenta por pagar",
        `${valor.rows[0].valor} vs ${cuenta.rows[0].monto}`
      );

      // EL MISMO TIQUETE NO ENTRA DOS VECES.
      let repetido = false;
      try {
        await registrarCompraDirecta(db, e.tenantId, {
          proveedorId: e.proveedorA,
          bodegaId: e.bodegaId,
          documento: "TIQUETE-001",
          fecha: "2026-12-06",
          lineas: [
            {
              productoId: e.productoId,
              presentacionId: e.presentacionId,
              cantidad: 2,
              costoUnitario: 5000,
              lote: { numero: "L-1" },
            },
          ],
          personaId: e.personaId,
        });
      } catch (err) {
        repetido = err instanceof CompraDirectaInvalida;
      }
      assert(repetido, "el mismo documento del mismo proveedor NO entra dos veces");
    });

    // =================================================================
    console.log("\n2. UNA COMPRA DE CONTROLADOS ESCRIBE EN EL LIBRO");
    // =================================================================
    //
    // No hay código nuevo para esto y es a propósito: TODO el stock
    // entra por `registrarMovimiento`, que ya escribe el asiento cuando
    // el producto tiene sustancia. La compra directa y la del XML pasan
    // las dos por ahí. Lo que hace falta es afirmarlo.
    await conAlcanceTenant(e.tenantId, async (db) => {
      const antes = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM ctl_libro WHERE tenant_id = $1`,
        [e.tenantId]
      );
      await registrarCompraDirecta(db, e.tenantId, {
        proveedorId: e.proveedorA,
        bodegaId: e.bodegaId,
        documento: "TIQUETE-CTL",
        fecha: "2026-12-06",
        lineas: [
          {
            productoId: e.controladoId,
            presentacionId: e.presentacionControlado,
            cantidad: 1,
            costoUnitario: 30000,
            lote: { numero: "L-CTL", vencimiento: "2027-06-30" },
          },
        ],
        personaId: e.personaId,
      });
      const despues = await db.query<{ tipo: string; cantidad: string }>(
        `SELECT tipo, cantidad::text FROM ctl_libro WHERE tenant_id = $1 ORDER BY creado_en DESC LIMIT 1`,
        [e.tenantId]
      );
      assert(
        Number(antes.rows[0].n) === 0 && despues.rows.length === 1,
        "comprar un controlado escribe su asiento, sin código aparte"
      );
      assert(
        despues.rows[0]?.tipo === "entrada",
        "y lo escribe como ENTRADA",
        despues.rows[0]?.tipo
      );
    });

    // =================================================================
    console.log("\n3. RECIBIR LA ORDEN Y DESPUÉS REGISTRAR EL XML");
    // =================================================================
    //
    // El caso que duplicaba la mercadería.
    await conAlcanceTenant(e.tenantId, async (db) => {
      const orden = await crearOrden(db, e.tenantId, {
        proveedorId: e.proveedorB,
        bodegaId: e.bodegaId,
        lineas: [
          {
            productoId: e.productoId,
            presentacionId: e.presentacionId,
            cantidadPedida: 3,
            costoUnitario: 5000,
          },
        ],
        estado: "aprobada",
        creadoPor: e.personaId,
      });
      const linea = await db.query<{ id: string }>(
        `SELECT id FROM inv_orden_compra_lineas WHERE orden_id = $1`,
        [orden.id]
      );
      await recibirOrden(db, e.tenantId, orden.id, {
        lineas: [
          {
            lineaId: linea.rows[0].id,
            cantidadRecibida: 3,
            lote: { numero: "L-2", vencimiento: "2027-12-31" },
            costoUnitario: 5000,
          },
        ],
        personaId: e.personaId,
      });
      const trasRecibir = await existencia(db, e.productoId);
      assert(
        trasRecibir === 50,
        "recibir la orden suma 3 cajas (20 + 30)",
        trasRecibir
      );

      // LA ORDEN APARECE COMO CANDIDATA para ligarle la factura.
      const candidatas = await ordenesParaFactura(db, e.tenantId, e.proveedorB);
      assert(
        candidatas.some((c) => c.id === orden.id),
        "una orden recibida SIN factura se ofrece para ligarle el comprobante",
        candidatas.map((c) => `${c.numero}/${c.estado}`)
      );

      // Y AHORA EL XML DE ESA MISMA MERCADERÍA.
      const recibido = await db.query<{ id: string }>(
        `INSERT INTO fact_recibidos
           (tenant_id, emisor_id, clave, consecutivo, emisor_identificacion, emisor_nombre,
            fecha_emision, total_comprobante, moneda, tipo_comprobante, xml_recibido)
         VALUES ($1, $4, $2, $3, '3101', 'Proveedor B', '2026-12-06', 33900, 'CRC', '01', '<x/>')
         RETURNING id`,
        [e.tenantId, claveNueva(), "00000001", e.emisorId]
      );
      const r = await registrarCompraDesdeXml(db, e.tenantId, recibido.rows[0].id, {
        proveedorId: e.proveedorB,
        bodegaId: e.bodegaId,
        ordenId: orden.id,
        vinculos: [
          {
            numeroLinea: 1,
            productoId: e.productoId,
            presentacionId: e.presentacionId,
            cantidad: 3,
            costoUnitario: 5000,
            recordar: false,
          },
        ],
        personaId: e.personaId,
      });
      assert(r.ligadaAOrden === true, "la factura se LIGA a la orden, no crea otra");
      assert(r.movimientos === 0, "y NO entra nada: esas 3 cajas ya habían entrado", r.movimientos);

      const trasFactura = await existencia(db, e.productoId);
      assert(
        trasFactura === 50,
        "EL STOCK NO SE DUPLICA: sigue en 50, no 80",
        trasFactura
      );

      const ordenes = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inv_ordenes_compra
          WHERE tenant_id = $1 AND proveedor_id = $2`,
        [e.tenantId, e.proveedorB]
      );
      assert(ordenes.rows[0].n === "1", "y hay UNA orden, no dos", ordenes.rows[0].n);
      assert(r.cuentaPorPagarId != null, "la cuenta por pagar nace con la factura");

      // Y LA MISMA ORDEN NO SE FACTURA DOS VECES.
      const otro = await db.query<{ id: string }>(
        `INSERT INTO fact_recibidos
           (tenant_id, emisor_id, clave, consecutivo, emisor_identificacion, emisor_nombre,
            fecha_emision, total_comprobante, moneda, tipo_comprobante, xml_recibido)
         VALUES ($1, $4, $2, $3, '3101', 'Proveedor B', '2026-12-06', 1000, 'CRC', '01', '<x/>')
         RETURNING id`,
        [e.tenantId, claveNueva(), "00000002", e.emisorId]
      );
      let rechazado = false;
      try {
        await registrarCompraDesdeXml(db, e.tenantId, otro.rows[0].id, {
          proveedorId: e.proveedorB,
          bodegaId: e.bodegaId,
          ordenId: orden.id,
          vinculos: [
            {
              numeroLinea: 1,
              productoId: e.productoId,
              presentacionId: e.presentacionId,
              cantidad: 1,
              costoUnitario: 5000,
              recordar: false,
            },
          ],
          personaId: e.personaId,
        });
      } catch {
        rechazado = true;
      }
      assert(rechazado, "y una orden que ya tiene factura no admite una segunda");
    });

    // =================================================================
    console.log("\n4. LA FACTURA QUE TRAE MÁS QUE LA ORDEN");
    // =================================================================
    await conAlcanceTenant(e.tenantId, async (db) => {
      const orden = await crearOrden(db, e.tenantId, {
        proveedorId: e.proveedorA,
        bodegaId: e.bodegaId,
        lineas: [
          { productoId: e.productoId, presentacionId: e.presentacionId, cantidadPedida: 2, costoUnitario: 5000 },
        ],
        estado: "aprobada",
        creadoPor: e.personaId,
      });
      const linea = await db.query<{ id: string }>(
        `SELECT id FROM inv_orden_compra_lineas WHERE orden_id = $1`,
        [orden.id]
      );
      await recibirOrden(db, e.tenantId, orden.id, {
        lineas: [
          { lineaId: linea.rows[0].id, cantidadRecibida: 2, lote: { numero: "L-3" }, costoUnitario: 5000 },
        ],
        personaId: e.personaId,
      });
      const antes = await existencia(db, e.productoId);

      const recibido = await db.query<{ id: string }>(
        `INSERT INTO fact_recibidos
           (tenant_id, emisor_id, clave, consecutivo, emisor_identificacion, emisor_nombre,
            fecha_emision, total_comprobante, moneda, tipo_comprobante, xml_recibido)
         VALUES ($1, $4, $2, $3, '3101', 'Proveedor A', '2026-12-06', 16950, 'CRC', '01', '<x/>')
         RETURNING id`,
        [e.tenantId, claveNueva(), "00000003", e.emisorId]
      );
      const r = await registrarCompraDesdeXml(db, e.tenantId, recibido.rows[0].id, {
        proveedorId: e.proveedorA,
        bodegaId: e.bodegaId,
        ordenId: orden.id,
        vinculos: [
          {
            numeroLinea: 1,
            productoId: e.productoId,
            presentacionId: e.presentacionId,
            cantidad: 3,
            costoUnitario: 5500,
            recordar: false,
          },
        ],
        personaId: e.personaId,
      });
      const despues = await existencia(db, e.productoId);
      assert(
        despues - antes === 10,
        "si la factura trae 3 y se habían recibido 2, entra SOLO 1 caja",
        { antes, despues }
      );
      assert(
        r.diferencias?.[0]?.cantidadYaRecibida === 2 && r.diferencias?.[0]?.entraAhora === 1,
        "y la diferencia queda a la vista",
        r.diferencias?.[0]
      );
      assert(
        r.diferencias?.[0]?.costoFactura === 5500 && r.diferencias?.[0]?.costoOrden === 5000,
        "también la de costo: la factura cobra más de lo pedido",
        { factura: r.diferencias?.[0]?.costoFactura, orden: r.diferencias?.[0]?.costoOrden }
      );
    });

    // =================================================================
    console.log("\n5. LA ORDEN LA ARMA Y LA EDITA LA CLÍNICA");
    // =================================================================
    await conAlcanceTenant(e.tenantId, async (db) => {
      const orden = await crearOrden(db, e.tenantId, {
        proveedorId: e.proveedorA,
        bodegaId: e.bodegaId,
        lineas: [
          { productoId: e.productoId, presentacionId: e.presentacionId, cantidadPedida: 5, costoUnitario: 5000 },
        ],
        estado: "sugerida",
        creadoPor: e.personaId,
      });
      const linea = await db.query<{ id: string }>(
        `SELECT id FROM inv_orden_compra_lineas WHERE orden_id = $1`,
        [orden.id]
      );

      // Editar una sugerida: todo se puede, y lo sugerido se recuerda.
      await editarOrden(db, e.tenantId, orden.id, {
        lineas: [
          {
            id: linea.rows[0].id,
            productoId: e.productoId,
            presentacionId: e.presentacionId,
            cantidad: 12,
            motivoAjuste: "Viene feria",
          },
        ],
        personaId: e.personaId,
      });
      const editada = await db.query<{ cantidad_pedida: string; cantidad_sugerida: string }>(
        `SELECT cantidad_pedida::text, cantidad_sugerida::text FROM inv_orden_compra_lineas WHERE id = $1`,
        [linea.rows[0].id]
      );
      assert(Number(editada.rows[0].cantidad_pedida) === 12, "subir la cantidad de una sugerida se puede");
      assert(
        Number(editada.rows[0].cantidad_sugerida) === 5,
        "y lo que el sistema sugería queda guardado, para mostrarlo al lado",
        editada.rows[0].cantidad_sugerida
      );

      // Agregar un producto que el sistema no sugirió.
      await editarOrden(db, e.tenantId, orden.id, {
        lineas: [
          { id: linea.rows[0].id, productoId: e.productoId, presentacionId: e.presentacionId, cantidad: 12 },
          {
            productoId: e.controladoId,
            presentacionId: e.presentacionControlado,
            cantidad: 1,
            costoUnitario: 30000,
          },
        ],
        personaId: e.personaId,
      });
      const cuantas = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inv_orden_compra_lineas WHERE orden_id = $1`,
        [orden.id]
      );
      assert(cuantas.rows[0].n === "2", "se agrega un producto que nadie sugirió", cuantas.rows[0].n);

      // Mover una línea a otro proveedor.
      const nueva = await db.query<{ id: string }>(
        `SELECT id FROM inv_orden_compra_lineas WHERE orden_id = $1 AND producto_id = $2`,
        [orden.id, e.controladoId]
      );
      const movida = await moverLineaDeProveedor(db, e.tenantId, {
        lineaId: nueva.rows[0].id,
        proveedorDestinoId: e.proveedorB,
        personaId: e.personaId,
      });
      assert(movida.ordenDestinoId !== orden.id, "la línea pasa a la orden de otro proveedor");
      const quedan = await db.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM inv_orden_compra_lineas WHERE orden_id = $1`,
        [orden.id]
      );
      assert(quedan.rows[0].n === "1", "y sale de la orden original", quedan.rows[0].n);

      // Una orden ENVIADA pide motivo.
      await db.query(`UPDATE inv_ordenes_compra SET estado = 'enviada' WHERE id = $1`, [orden.id]);
      let sinMotivo = false;
      try {
        await editarOrden(db, e.tenantId, orden.id, {
          lineas: [
            { id: linea.rows[0].id, productoId: e.productoId, presentacionId: e.presentacionId, cantidad: 20 },
          ],
          personaId: e.personaId,
        });
      } catch (err) {
        sinMotivo = err instanceof OrdenNoEditable && err.motivo === "sin_motivo";
      }
      assert(sinMotivo, "una orden ya enviada NO se cambia sin decir por qué");

      const conMotivo = await editarOrden(db, e.tenantId, orden.id, {
        lineas: [
          { id: linea.rows[0].id, productoId: e.productoId, presentacionId: e.presentacionId, cantidad: 20 },
        ],
        motivo: "El proveedor ofreció descuento por volumen.",
        personaId: e.personaId,
      });
      assert(conMotivo.volvioAAprobacion, "con motivo sí, y vuelve a aprobación");

      // Una RECIBIDA no se edita.
      await db.query(`UPDATE inv_ordenes_compra SET estado = 'recibida' WHERE id = $1`, [orden.id]);
      let recibidaBloqueada = false;
      try {
        await editarOrden(db, e.tenantId, orden.id, {
          lineas: [
            { id: linea.rows[0].id, productoId: e.productoId, presentacionId: e.presentacionId, cantidad: 30 },
          ],
          motivo: "da igual",
          personaId: e.personaId,
        });
      } catch (err) {
        recibidaBloqueada = err instanceof OrdenNoEditable;
      }
      assert(recibidaBloqueada, "una orden recibida no se edita: eso se arregla en la recepción");

      // El historial cuenta la vida de la orden.
      const h = await historialDeOrden(db, e.tenantId, orden.id);
      assert(h.length >= 4, "el historial tiene lo que pasó", h.map((x) => x.accion));
      assert(
        h.some((x) => x.accion === "editada" && x.motivo?.includes("descuento")),
        "con el motivo de la modificación"
      );
      assert(
        h.every((x) => x.persona !== null),
        "y quién lo hizo, por su nombre",
        h.map((x) => x.persona)
      );
    });

    // =================================================================
    console.log("\n6. CANCELAR Y DUPLICAR");
    // =================================================================
    await conAlcanceTenant(e.tenantId, async (db) => {
      const orden = await crearOrden(db, e.tenantId, {
        proveedorId: e.proveedorA,
        bodegaId: e.bodegaId,
        lineas: [
          { productoId: e.productoId, presentacionId: e.presentacionId, cantidadPedida: 4, costoUnitario: 5000 },
        ],
        estado: "aprobada",
        creadoPor: e.personaId,
      });

      let sinMotivo = false;
      try {
        await cancelarOrden(db, e.tenantId, orden.id, { motivo: "", personaId: e.personaId });
      } catch (err) {
        sinMotivo = err instanceof OrdenNoEditable && err.motivo === "sin_motivo";
      }
      assert(sinMotivo, "cancelar sin motivo no se puede");

      const copia = await duplicarOrden(db, e.tenantId, orden.id, e.personaId);
      assert(copia.lineas === 1, "duplicar copia las líneas", copia.lineas);

      await cancelarOrden(db, e.tenantId, orden.id, {
        motivo: "El proveedor no tiene existencias.",
        personaId: e.personaId,
      });
      const cancelada = await db.query<{ estado: string; cancelada_motivo: string }>(
        `SELECT estado, cancelada_motivo FROM inv_ordenes_compra WHERE id = $1`,
        [orden.id]
      );
      assert(cancelada.rows[0].estado === "cancelada", "la orden queda cancelada");
      assert(
        cancelada.rows[0].cancelada_motivo.includes("existencias"),
        "con su motivo, y sin borrarse",
        cancelada.rows[0].cancelada_motivo
      );
    });

    // =================================================================
    console.log("\n7. EL BUSCADOR DE PRODUCTOS PARA COMPRAR");
    // =================================================================
    // ESTA SECCIÓN EXISTE POR UN DEFECTO QUE EL NAVEGADOR ENCONTRÓ y el
    // verificador no podía ver: la consulta nombraba columnas que no
    // existen (`inv_productos.codigo_interno` y `.codigo_barras`, que
    // son de la presentación), así que la base respondía 42703 y el
    // buscador quedaba SIEMPRE vacío, en silencio, porque el navegador
    // se traga el error para no romper el formulario.
    await conAlcanceTenant(e.tenantId, async (db) => {
      const porNombre = await buscarProductosParaComprar(db, "suero");
      assert(
        porNombre.some((x) => x.productoId === e.productoId),
        "buscar por nombre encuentra el producto",
        porNombre.length
      );
      assert(
        porNombre.every((x) => x.presentacionId.length > 0 && x.presentacion.length > 0),
        "y devuelve la PRESENTACIÓN de compra, que es lo que se compra"
      );

      const codigos = await db.query<{ codigo: string; interno: string }>(
        `SELECT p.codigo, pres.codigo_interno AS interno
           FROM inv_productos p
           JOIN inv_presentaciones pres ON pres.producto_id = p.id
          WHERE p.id = $1 LIMIT 1`,
        [e.productoId]
      );
      const porCodigo = await buscarProductosParaComprar(db, codigos.rows[0].codigo);
      assert(
        porCodigo.some((x) => x.productoId === e.productoId),
        "buscar por el código del catálogo lo encuentra",
        codigos.rows[0].codigo
      );
      const porInterno = await buscarProductosParaComprar(db, codigos.rows[0].interno);
      assert(
        porInterno.some((x) => x.productoId === e.productoId),
        "y por el código interno de la presentación también",
        codigos.rows[0].interno
      );

      assert(
        (await buscarProductosParaComprar(db, "s")).length === 0,
        "con una sola letra no busca: sería el catálogo entero"
      );
      assert(
        (await buscarProductosParaComprar(db, "no-existe-este-producto")).length === 0,
        "y lo que no existe no devuelve nada, sin romperse"
      );

      const conCosto = porNombre.find((x) => x.productoId === e.productoId);
      assert(
        conCosto !== undefined && conCosto.ultimoCosto !== null,
        "trae el último costo, para no buscarlo en una factura vieja",
        conCosto?.ultimoCosto
      );
    });
  } finally {
    await limpiar();
    await pool.end();
  }

  console.log("\n" + "-".repeat(70));
  console.log(ok ? `TODO BIEN (${total}/${total})` : "HAY FALLOS");
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
