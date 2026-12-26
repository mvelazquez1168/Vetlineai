/**
 * SERVICIOS COBRABLES Y LÍNEAS EDITABLES EN LA CAJA — ajustes del
 * 2026-11-30, §6.
 *
 *   docker compose exec backend npx ts-node \
 *     src/scripts/verificar_lineas_en_caja.ts
 *
 * SIN --transpile-only.
 *
 * ---------------------------------------------------------------------
 * LO QUE ESTE VERIFICADOR TIENE QUE PROBAR, Y POR QUÉ
 * ---------------------------------------------------------------------
 *
 * El §6 pedía cuatro cosas, y tres son de pantalla —el buscador único,
 * el total abajo, el cobro en un modal—: esas se ven en el navegador y
 * acá no se pueden afirmar. Lo que SÍ es verificable es el fondo:
 *
 *   1. QUE UN SERVICIO SE PUEDA COBRAR. El relevamiento encontró que el
 *      backend acepta `servicioId` desde que existe `agregarCargo`: la
 *      limitación era de la pantalla. La aserción deja escrito que el
 *      camino funciona, para que nadie «arregle» el backend de nuevo.
 *
 *   2. QUE BAJAR EL PRECIO PASE POR EL CONTROL DEL DESCUENTO. Es el
 *      defecto de fondo: `precioUnitario` se aceptaba SIN NINGÚN
 *      control, mientras el descuento tenía tope, motivo, código de
 *      Hacienda y autorizador. Había un camino vigilado y otro al lado
 *      que no. Se prueba de cuatro formas —sin permiso, sin motivo, con
 *      motivo, y por encima del tope—, porque una sola dejaría pasar
 *      tres de los cuatro agujeros.
 *
 *   3. QUE CAMBIAR LA CANTIDAD DE UNA LÍNEA QUE YA MOVIÓ STOCK NO
 *      MIENTA EN EL KARDEX: la línea se devuelve al lote y se vuelve a
 *      cargar, así que quedan tres movimientos y la existencia final es
 *      la que corresponde.
 *
 *   4. QUE LO QUE NO SE PUEDE EDITAR SE RECHACE CON SU MOTIVO: una línea
 *      que un paquete prepagado ya cubrió, y una cuenta ya cobrada.
 */
import { pool } from "../db";
import { conAlcanceTenant } from "../alcanceTenant";
import { exigirEntornoDeDesarrollo } from "./guardaDesarrollo";
import { registrarMovimiento } from "../inventario/movimientos";
import {
  abrirCuenta,
  agregarCargo,
  anularCuenta,
  anularCuentaVacia,
  totalDeCuenta,
} from "../ventas/cuentas";
import { editarLinea, quitarLinea, vistaPreviaDeLinea } from "../ventas/lineas";

const PREFIJO = "probe-lineas";

let ok = true;
let total = 0;
function assert(cond: boolean, msg: string, detalle?: unknown) {
  total += 1;
  console.log(`[${cond ? "OK" : "FALLO"}] ${msg}`, detalle ?? "");
  if (!cond) ok = false;
}

/** Espera que algo falle, y que lo diga por el motivo correcto. */
async function rechaza(
  fn: () => Promise<unknown>,
  fragmento: string,
  msg: string
): Promise<void> {
  total += 1;
  try {
    await fn();
    console.log(`[FALLO] ${msg} — no falló`);
    ok = false;
  } catch (err) {
    const texto = err instanceof Error ? err.message : String(err);
    const bien = texto.toLowerCase().includes(fragmento.toLowerCase());
    console.log(`[${bien ? "OK" : "FALLO"}] ${msg}`, bien ? "" : `dijo: ${texto}`);
    if (!bien) ok = false;
  }
}

async function limpiar() {
  await pool.query(
    `DELETE FROM uso_api WHERE tenant_id IN (SELECT id FROM tenants WHERE nombre LIKE $1)`,
    [`${PREFIJO}%`]
  );
  await pool.query(`DELETE FROM tenants WHERE nombre LIKE $1`, [`${PREFIJO}%`]);
}

async function existencia(tenantId: string, productoId: string): Promise<number> {
  const r = await pool.query<{ n: string }>(
    `SELECT COALESCE(sum(cantidad),0)::text AS n FROM inv_lotes
      WHERE tenant_id = $1 AND producto_id = $2`,
    [tenantId, productoId]
  );
  return Number(r.rows[0].n);
}

async function main() {
  exigirEntornoDeDesarrollo("verificar_lineas_en_caja");
  await limpiar();

  const tenantId = (
    await pool.query<{ id: string }>(
      `INSERT INTO tenants (nombre, estado_suscripcion, email, pais_codigo, zona_horaria)
       VALUES ($1,'activa',$2,'CR','America/Costa_Rica') RETURNING id`,
      [`${PREFIJO}-clinica`, `${PREFIJO}@probe.test`]
    )
  ).rows[0].id;
  for (const m of ["ventas", "inventario", "expediente"]) {
    await pool.query(
      `INSERT INTO tenant_modulos (tenant_id, modulo, estado) VALUES ($1,$2,'habilitado')
       ON CONFLICT DO NOTHING`,
      [tenantId, m]
    );
  }

  try {
    const cajero = (
      await pool.query<{ id: string }>(
        `INSERT INTO personas (tenant_id, nombre, email, password_hash, es_admin_clinica, es_medico)
         VALUES ($1,'Cajero de prueba',$2,'x',false,false) RETURNING id`,
        [tenantId, `${PREFIJO}-cajero@probe.test`]
      )
    ).rows[0].id;
    const bodegaId = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default)
         VALUES ($1,'FARM','Farmacia',true) RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const clienteId = (
      await pool.query<{ id: string }>(
        `INSERT INTO propietarios (tenant_id, nombre, telefono)
         VALUES ($1,'Cliente de la caja','88880000') RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    // EL TOPE DE DESCUENTO DE LA CLÍNICA: 10 %. Es el que tiene que
    // frenar una rebaja de precio demasiado grande.
    await pool.query(
      `INSERT INTO vta_parametros (tenant_id, umbral_diferencia_arqueo, descuento_maximo_pct)
       VALUES ($1, 2000, 10)`,
      [tenantId]
    );

    const productoId = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_productos (tenant_id, codigo, nombre, linea_negocio, unidad_base,
                                    codigo_cabys, codigo_tarifa_iva)
         VALUES ($1,'P-1','Amoxicilina 500 mg','farmacia','tableta','3564012000000','08')
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const presentacionId = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_presentaciones (tenant_id, producto_id, codigo_interno, nombre, factor,
                                         unidad_medida, precio_venta, para_venta)
         VALUES ($1,$2,'C1','Tableta',1,'Unid',1000,true) RETURNING id`,
        [tenantId, productoId]
      )
    ).rows[0].id;
    await conAlcanceTenant(tenantId, (db) =>
      registrarMovimiento(db, tenantId, {
        tipo: "inventario_inicial",
        productoId,
        bodegaId,
        cantidadBase: 100,
        lote: { numero: "L-1", vencimiento: "2028-06-30", costoUnitario: 400 },
      })
    );

    const servicioId = (
      await pool.query<{ id: string }>(
        `INSERT INTO inv_servicios (tenant_id, codigo, nombre, linea_negocio, precio,
                                    codigo_cabys, codigo_tarifa_iva, activo)
         VALUES ($1,'S-1','Baño y corte','grooming',15000,'8511100000000','08',true)
         RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;

    const motivoId = (
      await pool.query<{ id: string }>(
        `SELECT id FROM vta_motivos_descuento WHERE activo ORDER BY orden LIMIT 1`
      )
    ).rows[0]?.id;
    assert(!!motivoId, "hay un motivo de descuento en el catálogo para usar");

    // =================================================================
    console.log("\n=== 1. UN SERVICIO SE PUEDE COBRAR DESDE LA CAJA ===");
    const cuenta = await conAlcanceTenant(tenantId, (db) =>
      abrirCuenta(db, tenantId, { propietarioId: clienteId })
    );
    const lineaServicio = await conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId: cuenta.id,
        origen: "mostrador",
        servicioId,
        cantidad: 1,
        personaId: cajero,
      })
    );
    assert(
      lineaServicio.descripcion === "Baño y corte" && lineaServicio.total === 15000,
      "el servicio entra como una línea más, con su precio del catálogo",
      lineaServicio
    );
    assert(
      (await existencia(tenantId, productoId)) === 100,
      "y NO movió inventario por sí mismo: eso lo hace su receta de insumos, en la atención"
    );

    // =================================================================
    console.log("\n=== 2. Bajar el precio SIN permiso se rechaza ===");
    await rechaza(
      () =>
        conAlcanceTenant(tenantId, (db) =>
          editarLinea(db, tenantId, {
            cuentaId: cuenta.id,
            cargoId: lineaServicio.id,
            precioUnitario: 12000,
            puedeEditarPrecio: false,
            personaId: cajero,
          })
        ),
      "no tiene permiso",
      "sin «caja.precio_editar» no se puede cambiar el precio"
    );

    // =================================================================
    console.log("\n=== 3. Con permiso, pero SIN motivo, tampoco ===");
    // Es la parte del defecto: con el permiso puesto, bajar el precio
    // todavía es dar plata, y eso lleva su motivo y su código.
    await rechaza(
      () =>
        conAlcanceTenant(tenantId, (db) =>
          editarLinea(db, tenantId, {
            cuentaId: cuenta.id,
            cargoId: lineaServicio.id,
            precioUnitario: 14000,
            puedeEditarPrecio: true,
            personaId: cajero,
          })
        ),
      "motivo",
      "bajar el precio sin motivo se rechaza: el comprobante necesita el código"
    );

    // =================================================================
    console.log("\n=== 4. Con permiso y motivo, se registra como descuento ===");
    const bajado = await conAlcanceTenant(tenantId, (db) =>
      editarLinea(db, tenantId, {
        cuentaId: cuenta.id,
        cargoId: lineaServicio.id,
        precioUnitario: 14000,
        motivoDescuentoId: motivoId,
        puedeEditarPrecio: true,
        personaId: cajero,
      })
    );
    assert(!bajado.reemplazada, "la línea se editó en su lugar (no movía stock)");
    const trasBajar = await pool.query<{
      precio_unitario: string;
      descuento: string;
      descuento_codigo: string | null;
      editado_en: Date | null;
      editado_por: string | null;
      editado_antes: Record<string, unknown> | null;
    }>(
      `SELECT precio_unitario::text, descuento::text, descuento_codigo, editado_en, editado_por,
              editado_antes
         FROM vta_cargos WHERE id = $1`,
      [lineaServicio.id]
    );
    assert(
      Number(trasBajar.rows[0].precio_unitario) === 15000 &&
        Number(trasBajar.rows[0].descuento) === 1000,
      "LA LINEA QUEDA AL PRECIO DE LA LISTA y la rebaja va a la columna de descuento: " +
        "el comprobante dice cuanto se le bajo, no un precio mas bajo sin explicacion",
      trasBajar.rows[0]
    );
    assert(
      !!trasBajar.rows[0].descuento_codigo,
      "y la rebaja quedó con su CÓDIGO DE HACIENDA: es lo que el comprobante exige",
      trasBajar.rows[0].descuento_codigo
    );
    assert(
      !!trasBajar.rows[0].editado_en &&
        trasBajar.rows[0].editado_por === cajero &&
        Number(trasBajar.rows[0].editado_antes?.descuento) === 0,
      "y quedó el rastro: cuándo, quién y cómo estaba la línea antes",
      trasBajar.rows[0].editado_antes
    );
    assert(
      bajado.aviso !== undefined && bajado.aviso.toLowerCase().includes("descuento"),
      "y se le dice al usuario que la diferencia es un descuento, no una sorpresa"
    );

    // =================================================================
    console.log("\n=== 5. EL TOPE DE LA CLÍNICA FRENA LA REBAJA ===");
    // 15 000 → 10 000 es un 33 %, muy por encima del 10 % del tope. Si
    // el precio no pasara por el control del descuento, esto pasaría.
    await rechaza(
      () =>
        conAlcanceTenant(tenantId, (db) =>
          editarLinea(db, tenantId, {
            cuentaId: cuenta.id,
            cargoId: lineaServicio.id,
            precioUnitario: 10000,
            motivoDescuentoId: motivoId,
            puedeEditarPrecio: true,
            personaId: cajero,
          })
        ),
      "autoriza",
      "una rebaja de precio del 33 % choca con el tope del 10 %, igual que un descuento"
    );

    // =================================================================
    console.log("\n=== 6. La cantidad de una línea que movió stock ===");
    const lineaProducto = await conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId: cuenta.id,
        origen: "mostrador",
        presentacionId,
        cantidad: 3,
        personaId: cajero,
        bodegaId,
      })
    );
    assert(
      (await existencia(tenantId, productoId)) === 97,
      "cargar 3 tabletas bajó la existencia a 97",
      await existencia(tenantId, productoId)
    );

    const corregida = await conAlcanceTenant(tenantId, (db) =>
      editarLinea(db, tenantId, {
        cuentaId: cuenta.id,
        cargoId: lineaProducto.id,
        cantidad: 2,
        puedeEditarPrecio: false,
        personaId: cajero,
      })
    );
    assert(
      corregida.reemplazada && corregida.cargoId !== lineaProducto.id,
      "la línea se REEMPLAZÓ: devolución al lote y cargo nuevo",
      corregida
    );
    assert(
      (await existencia(tenantId, productoId)) === 98,
      "y la existencia quedó en 98, que es lo que corresponde a 2 tabletas",
      await existencia(tenantId, productoId)
    );
    const movimientos = await pool.query<{ tipo: string; cantidad_base: string }>(
      `SELECT tipo, cantidad_base::text FROM inv_movimientos
        WHERE tenant_id = $1 AND producto_id = $2 ORDER BY creado_en, tipo`,
      [tenantId, productoId]
    );
    assert(
      movimientos.rows.filter((m) => m.tipo === "devolucion_cliente").length === 1 &&
        movimientos.rows.filter((m) => m.tipo === "venta").length === 2,
      "EL KARDEX DICE LA VERDAD: salieron 3, volvieron 3, salieron 2 — no «siempre fueron 2»",
      movimientos.rows.map((m) => `${m.tipo}:${m.cantidad_base}`)
    );
    const vieja = await pool.query<{ anulado_en: Date | null }>(
      `SELECT anulado_en FROM vta_cargos WHERE id = $1`,
      [lineaProducto.id]
    );
    assert(!!vieja.rows[0].anulado_en, "la línea vieja quedó anulada, no borrada");
    const totalesTras = await conAlcanceTenant(tenantId, (db) => totalDeCuenta(db, cuenta.id));
    assert(
      totalesTras.neto === 14000 + 2000,
      "el total de la cuenta cuenta la línea corregida y no la anulada",
      totalesTras
    );

    // =================================================================
    console.log("\n=== 7. Quitar una línea devuelve el producto al lote ===");
    const quitada = await conAlcanceTenant(tenantId, (db) =>
      quitarLinea(db, tenantId, {
        cuentaId: cuenta.id,
        cargoId: corregida.cargoId,
        motivo: "El cliente cambió de opinión",
      })
    );
    assert(
      (await existencia(tenantId, productoId)) === 100,
      "la existencia volvió a 100",
      await existencia(tenantId, productoId)
    );
    assert(!!quitada.cargoAnulado, "y la línea quedó anulada con su motivo");
    await rechaza(
      () =>
        conAlcanceTenant(tenantId, (db) =>
          editarLinea(db, tenantId, {
            cuentaId: cuenta.id,
            cargoId: corregida.cargoId,
            cantidad: 5,
            puedeEditarPrecio: true,
            personaId: cajero,
          })
        ),
      "ya fue quitada",
      "una línea quitada no se puede editar después"
    );

    // =================================================================
    console.log("\n=== 8. Lo que un paquete cubrió no se edita en la caja ===");
    // Se simula el vínculo tal como lo deja el consumo del 15b: lo que
    // importa acá es el RECHAZO, no volver a probar el 15b.
    const plantilla = (
      await pool.query<{ id: string }>(
        `INSERT INTO fid_paquete_plantillas (tenant_id, codigo, nombre, categoria, precio,
                                             alcance, vigencia_dias, activa)
         VALUES ($1,'PQ-1','Plan de baños','grooming',40000,'una_mascota',365,true) RETURNING id`,
        [tenantId]
      )
    ).rows[0].id;
    const paquete = (
      await pool.query<{ id: string }>(
        `INSERT INTO fid_paquetes (tenant_id, plantilla_id, propietario_id, precio_cobrado,
                                   cargo_id, vence_en)
         VALUES ($1,$2,$3,40000,$4, CURRENT_DATE + 365) RETURNING id`,
        [tenantId, plantilla, clienteId, lineaServicio.id]
      )
    ).rows[0].id;
    assert(!!paquete, "hay un paquete vendido apuntando a la línea del servicio");
    await rechaza(
      () =>
        conAlcanceTenant(tenantId, (db) =>
          editarLinea(db, tenantId, {
            cuentaId: cuenta.id,
            cargoId: lineaServicio.id,
            cantidad: 2,
            puedeEditarPrecio: true,
            personaId: cajero,
          })
        ),
      "paquete",
      "una línea ligada a un paquete se rechaza, y dice dónde deshacerlo"
    );

    // =================================================================
    console.log("\n=== 9. Una cuenta que ya no está abierta ===");
    await pool.query(`UPDATE vta_cuentas SET estado = 'cobrada' WHERE id = $1`, [cuenta.id]);
    await pool.query(`DELETE FROM fid_paquetes WHERE id = $1`, [paquete]);
    await rechaza(
      () =>
        conAlcanceTenant(tenantId, (db) =>
          editarLinea(db, tenantId, {
            cuentaId: cuenta.id,
            cargoId: lineaServicio.id,
            cantidad: 2,
            puedeEditarPrecio: true,
            personaId: cajero,
          })
        ),
      "cobrada",
      "una línea de una cuenta ya cobrada no se edita: se anula el cobro"
    );

    // ================================================================
    console.log("\n=== 10. Anular la cuenta entera devuelve la existencia (D-046) ===");
    //
    // El stock sale cuando el producto se CARGA, no cuando se cobra. Hasta
    // el 19/12 «quitar una línea» lo devolvía y «anular la cuenta» no: un
    // `UPDATE anulado_en` y nada más. El lote quedaba descontado para
    // siempre y la diferencia aparecía recién en el conteo físico.
    //
    // CADA PASO EN SU PROPIA TRANSACCIÓN, y hace falta: `existencia()`
    // lee con `pool`, fuera de la transacción, así que dentro de un
    // mismo `conAlcanceTenant` todavía ve el estado anterior. Mi primera
    // versión leía las tres veces adentro y daba 100 -> 100 -> 100, que
    // parecía que el cargo no descontaba nada.
    const antesDeAnular = await existencia(tenantId, productoId);
    const cuentaAAnular = await conAlcanceTenant(tenantId, async (db) => {
      const c = await abrirCuenta(db, tenantId, {});
      await agregarCargo(db, tenantId, {
        cuentaId: c.id,
        origen: "mostrador",
        presentacionId,
        cantidad: 4,
        personaId: cajero,
        // SIN `bodegaId` NO MUEVE INVENTARIO, y no avisa.
        bodegaId,
      });
      return c.id;
    });
    const conCargo = await existencia(tenantId, productoId);
    assert(
      conCargo === antesDeAnular - 4,
      "cargar 4 unidades las saca del lote",
      `${antesDeAnular} -> ${conCargo}`
    );

    await conAlcanceTenant(tenantId, (db) =>
      anularCuenta(db, tenantId, cuentaAAnular, {
        motivo: "El cliente se arrepintió antes de pagar",
        personaId: cajero,
      })
    );
    const despuesDeAnular = await existencia(tenantId, productoId);
    assert(
      despuesDeAnular === antesDeAnular,
      "anular la cuenta SIN COBRAR devuelve las 4 unidades al lote",
      `${conCargo} -> ${despuesDeAnular} (esperado ${antesDeAnular})`
    );
    // =================================================================
    // LA VISTA PREVIA DICE LO QUE VA A PASAR, Y QUÉ LO FRENA
    //
    // Defecto del 2026-12-24 (Medicavet Pruebas): con el permiso de
    // precio recién dado a recepción, bajar el precio por debajo del
    // catálogo **no guardaba y la pantalla no decía por qué**. El modal
    // calculaba la rebaja contra el precio de la LÍNEA y el servidor
    // contra el del CATÁLOGO, y el selector de motivo ni se dibujaba
    // para quien no tenía `caja.descuento`.
    // =================================================================
    console.log("\n=== 10. La vista previa, con la misma cuenta que guarda ===");

    const otraCuenta = await conAlcanceTenant(tenantId, (db) =>
      abrirCuenta(db, tenantId, {})
    );
    const lineaPrevia = await conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId: otraCuenta.id,
        origen: "manual",
        servicioId,
        cantidad: 1,
        personaId: cajero,
      })
    );

    const previaSinMotivo = await conAlcanceTenant(tenantId, (db) =>
      vistaPreviaDeLinea(db, tenantId, {
        cuentaId: otraCuenta.id,
        cargoId: lineaPrevia.id,
        precioUnitario: 14000,
        puedeEditarPrecio: true,
        personaId: cajero,
      })
    );
    assert(
      previaSinMotivo.precioLista === 15000,
      "la referencia es el precio del CATÁLOGO, no el de la línea",
      previaSinMotivo.precioLista
    );
    assert(
      previaSinMotivo.rebajaPorPrecio === 1000 && previaSinMotivo.precioQueQueda === 15000,
      "bajar a 14 000 deja la línea a 15 000 con 1 000 de rebaja",
      previaSinMotivo
    );
    assert(previaSinMotivo.exigeMotivo, "y avisa que el motivo es obligatorio");
    assert(
      previaSinMotivo.bloqueo?.tipo === "falta_motivo",
      "el freno se llama por su nombre: falta el motivo, que se resuelve en el mismo modal",
      previaSinMotivo.bloqueo
    );

    const previaConMotivo = await conAlcanceTenant(tenantId, (db) =>
      vistaPreviaDeLinea(db, tenantId, {
        cuentaId: otraCuenta.id,
        cargoId: lineaPrevia.id,
        precioUnitario: 14000,
        motivoDescuentoId: motivoId,
        puedeEditarPrecio: true,
        personaId: cajero,
      })
    );
    assert(
      previaConMotivo.bloqueo === null,
      "con el motivo elegido no queda nada que lo frene",
      previaConMotivo.bloqueo
    );
    assert(
      previaConMotivo.neto === 14000,
      "y el neto de la vista previa es lo que se va a cobrar",
      previaConMotivo.neto
    );

    // LO QUE LA VISTA PREVIA PROMETE ES LO QUE SE GUARDA. Es la razón de
    // que las dos usen la misma función: antes eran dos cuentas y una
    // mentía.
    await conAlcanceTenant(tenantId, (db) =>
      editarLinea(db, tenantId, {
        cuentaId: otraCuenta.id,
        cargoId: lineaPrevia.id,
        precioUnitario: 14000,
        motivoDescuentoId: motivoId,
        puedeEditarPrecio: true,
        personaId: cajero,
      })
    );
    const guardada = await pool.query<{
      precio_unitario: string;
      descuento: string;
      descuento_codigo: string | null;
    }>(
      `SELECT precio_unitario::text, descuento::text, descuento_codigo
         FROM vta_cargos WHERE id = $1`,
      [lineaPrevia.id]
    );
    assert(
      Number(guardada.rows[0].precio_unitario) === previaConMotivo.precioQueQueda &&
        Number(guardada.rows[0].descuento) === previaConMotivo.descuentoTotal,
      "lo guardado coincide EXACTAMENTE con lo que la vista previa prometió",
      guardada.rows[0]
    );
    assert(
      guardada.rows[0].descuento_codigo !== null,
      "y la rebaja quedó con su código de Hacienda, que es lo que la factura 4.4 necesita",
      guardada.rows[0].descuento_codigo
    );

    // =================================================================
    console.log("\n=== 11. Sobre el tope: se dice, con sus números ===");
    const previaSobreTope = await conAlcanceTenant(tenantId, (db) =>
      vistaPreviaDeLinea(db, tenantId, {
        cuentaId: otraCuenta.id,
        cargoId: lineaPrevia.id,
        // Una rebaja enorme contra el catálogo: 15 000 -> 1 000.
        precioUnitario: 1000,
        motivoDescuentoId: motivoId,
        puedeEditarPrecio: true,
        personaId: cajero,
      })
    );
    assert(
      previaSobreTope.bloqueo?.tipo === "sobre_el_tope",
      "pasarse del tope se informa como tal, no como «no se pudo guardar»",
      previaSobreTope.bloqueo
    );
    if (previaSobreTope.bloqueo?.tipo === "sobre_el_tope") {
      assert(
        previaSobreTope.bloqueo.topePct > 0 &&
          previaSobreTope.bloqueo.pctPedido > previaSobreTope.bloqueo.topePct,
        "y viaja con el tope y lo pedido, que es lo que la pantalla necesita para ofrecer la aprobación",
        previaSobreTope.bloqueo
      );
      assert(
        previaSobreTope.bloqueo.monto > 0,
        "con el monto de la rebaja, para la solicitud de aprobación",
        previaSobreTope.bloqueo.monto
      );
    }

    // =================================================================
    // ANULAR UNA CUENTA VACÍA: sin aprobación y sin motivo escrito
    //
    // Pedido de Miguel del 2026-12-24. Una cuenta en cero no tiene nada
    // que perder: obligaba a recepción a buscar a la administradora para
    // deshacer una cuenta que ella misma había abierto por error.
    // =================================================================
    console.log("\n=== 12. Anular una cuenta vacía ===");

    const vacia = await conAlcanceTenant(tenantId, (db) => abrirCuenta(db, tenantId, {}));
    const anulada = await conAlcanceTenant(tenantId, (db) =>
      anularCuentaVacia(db, tenantId, vacia.id, cajero)
    );
    assert(anulada.numero === vacia.numero, "se anula la cuenta que se pidió", anulada);

    const comoQuedo = await pool.query<{
      estado: string;
      motivo: string | null;
      por: string | null;
      cuando: string | null;
    }>(
      `SELECT estado, anulacion_motivo AS motivo, anulada_por::text AS por,
              anulada_en::text AS cuando
         FROM vta_cuentas WHERE id = $1`,
      [vacia.id]
    );
    assert(comoQuedo.rows[0].estado === "anulada", "queda anulada, no borrada");
    assert(
      comoQuedo.rows[0].por === cajero && comoQuedo.rows[0].cuando !== null,
      "con QUIÉN la anuló y CUÁNDO, que es lo que la diferencia de descartarla",
      { por: comoQuedo.rows[0].por, cuando: comoQuedo.rows[0].cuando }
    );
    assert(
      (comoQuedo.rows[0].motivo ?? "").length >= 5,
      "y con un motivo que lo escribe el sistema: la base lo exige y a nadie se le pide inventarlo",
      comoQuedo.rows[0].motivo
    );

    // LA PUERTA NO EXISTE: una cuenta CON CARGOS no se anula por acá.
    const conCargos = await conAlcanceTenant(tenantId, (db) => abrirCuenta(db, tenantId, {}));
    await conAlcanceTenant(tenantId, (db) =>
      agregarCargo(db, tenantId, {
        cuentaId: conCargos.id,
        origen: "manual",
        servicioId,
        cantidad: 1,
        personaId: cajero,
      })
    );
    await rechaza(
      () =>
        conAlcanceTenant(tenantId, (db) =>
          anularCuentaVacia(db, tenantId, conCargos.id, cajero)
        ),
      "no está vacía",
      "una cuenta CON cargos no se anula por el camino corto: ese sigue pidiendo motivo"
    );
    const siguioAbierta = await pool.query<{ estado: string }>(
      `SELECT estado FROM vta_cuentas WHERE id = $1`,
      [conCargos.id]
    );
    assert(
      siguioAbierta.rows[0].estado === "abierta",
      "y la cuenta con cargos sigue abierta: el rechazo no dejó nada a medias"
    );

    // Y UNA YA ANULADA NO SE VUELVE A ANULAR.
    await rechaza(
      () => conAlcanceTenant(tenantId, (db) => anularCuentaVacia(db, tenantId, vacia.id, cajero)),
      "está anulada",
      "anularla dos veces se rechaza"
    );

  } finally {
    await limpiar();
    await pool.end();
  }

  console.log(`\n${ok ? "TODO OK" : "HAY FALLOS"} — ${total} aserciones.`);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
