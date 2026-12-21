import { PoolClient } from "pg";
import { cuentaDesdeComprobanteRecibido } from "../finanzas/cuentasPagar";
import { siguienteNumeroDeOrden } from "../inventario/numeroDeOrden";
import { registrarMovimiento } from "../inventario/movimientos";

// ---------------------------------------------------------------------
// LA COMPRA QUE ENTRA DESDE EL XML DEL PROVEEDOR — prompt 09b, B2.
//
// El proveedor manda su factura electrónica; de ahí sale el costo exacto
// de cada producto, que es la base de todos los márgenes. Hoy ese XML se
// cargaba, se validaba y se respondía, y después alguien tecleaba la
// compra otra vez en inventario.
//
// LO QUE HACE QUE ESTO SIRVA LA SEGUNDA VEZ: la equivalencia. La primera
// compra de un proveedor se vincula a mano línea por línea; la
// equivalencia queda guardada con el CÓDIGO que ese proveedor usa, y la
// próxima factura del mismo proveedor llega con las líneas ya
// reconocidas. Sin eso, cada compra es el mismo trabajo manual y nadie
// lo usa dos veces.
//
// LO QUE NO HACE: adivinar. Una línea sin equivalencia queda sin
// vincular y la pantalla la muestra para resolverla; no se busca «por
// nombre parecido» para entrar un producto equivocado al inventario,
// que es un error que después aparece como un faltante de stock.
// ---------------------------------------------------------------------

export interface LineaDelXml {
  numeroLinea: number;
  codigoProveedor: string | null;
  descripcion: string;
  cantidad: number;
  unidadMedida: string | null;
  precioUnitario: number;
  montoTotal: number;
  /** Lo que ya se reconoció por la equivalencia, si existía. */
  productoId: string | null;
  presentacionId: string | null;
  productoNombre: string | null;
}

/** Lee las líneas de detalle del XML, sin interpretar nada. */
export function lineasDelXml(xml: string): LineaDelXml[] {
  const lineas: LineaDelXml[] = [];
  const bloques = xml.match(/<LineaDetalle>[\s\S]*?<\/LineaDetalle>/g) ?? [];
  for (const b of bloques) {
    const leer = (nombre: string): string | null => {
      const m = new RegExp(`<${nombre}>([^<]*)</${nombre}>`).exec(b);
      return m ? m[1].trim() : null;
    };
    // EL CÓDIGO DEL PROVEEDOR es `CodigoComercial/Codigo` con tipo 01
    // («código del producto del vendedor»), que es exactamente lo que
    // esto necesita. Si no viene, queda la descripción.
    const comercial = /<CodigoComercial>[\s\S]*?<Tipo>01<\/Tipo>[\s\S]*?<Codigo>([^<]+)<\/Codigo>[\s\S]*?<\/CodigoComercial>/.exec(
      b
    );
    lineas.push({
      numeroLinea: Number(leer("NumeroLinea") ?? lineas.length + 1),
      codigoProveedor: comercial ? comercial[1].trim() : null,
      descripcion: leer("Detalle") ?? "(sin detalle)",
      cantidad: Number(leer("Cantidad") ?? 0),
      unidadMedida: leer("UnidadMedida"),
      precioUnitario: Number(leer("PrecioUnitario") ?? 0),
      montoTotal: Number(leer("MontoTotalLinea") ?? leer("SubTotal") ?? 0),
      productoId: null,
      presentacionId: null,
      productoNombre: null,
    });
  }
  return lineas;
}

/**
 * Las líneas del comprobante recibido, con lo que la equivalencia ya
 * sabe de cada una.
 *
 * El proveedor se identifica por su cédula, que viene en el XML: así la
 * equivalencia es del proveedor real y no de quien alguien eligió en una
 * lista.
 */
export async function lineasParaVincular(
  db: PoolClient,
  recibidoId: string
): Promise<{
  lineas: LineaDelXml[];
  proveedorId: string | null;
  proveedorNombre: string | null;
  yaRegistrado: boolean;
}> {
  const r = await db.query<{
    xml_recibido: Buffer | null;
    emisor_identificacion: string | null;
    emisor_nombre: string | null;
    compra_id: string | null;
  }>(
    `SELECT xml_recibido, emisor_identificacion, emisor_nombre, compra_id
       FROM fact_recibidos WHERE id = $1`,
    [recibidoId]
  );
  if (r.rows.length === 0) throw new Error("Ese comprobante recibido no existe.");

  // DE DÓNDE SALEN LAS LÍNEAS: del XML si lo hay, y si no, de las que
  // alguien digitó (migración 326).
  //
  // Esto era un defecto duro: una factura digitada no tiene XML, y acá se
  // llamaba `.toString()` sobre null. O sea que la factura de papel se
  // podía registrar pero NO se podía meter al inventario, que es justo
  // para lo que se registra.
  let lineas: LineaDelXml[];
  if (r.rows[0].xml_recibido) {
    lineas = lineasDelXml(r.rows[0].xml_recibido.toString("utf-8"));
  } else {
    const { lineasDelRecibido } = await import("./recibidos");
    const digitadas = await lineasDelRecibido(db, recibidoId);
    lineas = digitadas
      // SOLO LOS PRODUCTOS ENTRAN AL INVENTARIO. Un servicio --el flete,
      // una reparación-- es gasto y no tiene existencia que mover.
      .filter((l) => l.tipo === "producto")
      .map((l) => ({
        numeroLinea: l.numeroLinea,
        codigoProveedor: l.codigoProveedor,
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        unidadMedida: null,
        precioUnitario: l.precioUnitario,
        montoTotal: Math.round(l.cantidad * l.precioUnitario * 100) / 100,
        // LO QUE QUIEN DIGITÓ YA ELIGIÓ no se vuelve a adivinar.
        productoId: l.productoId,
        presentacionId: l.presentacionId,
        productoNombre: l.productoNombre,
      }));
  }

  // El proveedor del catálogo que tenga esa identificación.
  const prov = await db.query<{ id: string; nombre: string }>(
    // La columna es `numero_identificacion`, verificada contra el
    // esquema. Se comparan solo los dígitos porque una cédula jurídica
    // se escribe con y sin guiones.
    `SELECT id, nombre FROM inv_proveedores
      WHERE regexp_replace(COALESCE(numero_identificacion,''), '[^0-9]', '', 'g') =
            regexp_replace(COALESCE($1,''), '[^0-9]', '', 'g')
        AND $1 IS NOT NULL
      LIMIT 1`,
    [r.rows[0].emisor_identificacion]
  );
  const proveedorId = prov.rows[0]?.id ?? null;

  if (proveedorId) {
    for (const l of lineas) {
      // Si la línea ya viene vinculada --porque quien la digitó eligió el
      // producto-- la equivalencia no la pisa.
      if (l.productoId) continue;
      // Primero por código, que es la llave buena; si el proveedor no
      // manda código, por la descripción exacta que se guardó la vez
      // anterior. NO por parecido.
      const eq = await db.query<{
        producto_id: string;
        presentacion_compra_id: string | null;
        nombre: string;
      }>(
        `SELECT pp.producto_id, pp.presentacion_compra_id, p.nombre
           FROM inv_proveedor_productos pp
           JOIN inv_productos p ON p.id = pp.producto_id
          WHERE pp.proveedor_id = $1
            AND ( ($2::text IS NOT NULL AND pp.codigo_proveedor = $2)
               OR ($2::text IS NULL AND pp.descripcion_proveedor = $3) )
          LIMIT 1`,
        [proveedorId, l.codigoProveedor, l.descripcion]
      );
      if (eq.rows.length > 0) {
        l.productoId = eq.rows[0].producto_id;
        l.presentacionId = eq.rows[0].presentacion_compra_id;
        l.productoNombre = eq.rows[0].nombre;
      }
    }
  }

  return {
    lineas,
    proveedorId,
    proveedorNombre: prov.rows[0]?.nombre ?? r.rows[0].emisor_nombre,
    yaRegistrado: r.rows[0].compra_id !== null,
  };
}

// ---------------------------------------------------------------------
// A QUÉ ORDEN SE PUEDE LIGAR ESTA FACTURA
// ---------------------------------------------------------------------
//
// El defecto que esto cierra: hasta acá `registrarCompraDesdeXml`
// **siempre** creaba una orden nueva. Si la mercadería ya había entrado
// al recibir la orden, registrar su factura la hacía entrar otra vez.
// La única guarda que había impedía registrar el MISMO XML dos veces,
// que no es lo mismo.
//
// Se ofrecen las órdenes de ese proveedor que todavía no tienen
// factura: las abiertas —enviadas o recibidas en parte— y las recibidas
// sin comprobante. Una orden cancelada no, y una que ya tiene su
// factura tampoco.
export interface OrdenParaFactura {
  id: string;
  numero: number;
  estado: string;
  creadoEn: string;
  bodegaId: string;
  bodega: string;
  lineas: number;
  /** Cuánto de lo pedido ya entró, en porcentaje redondeado. */
  recibidoPorCiento: number;
}

export async function ordenesParaFactura(
  db: PoolClient,
  tenantId: string,
  proveedorId: string
): Promise<OrdenParaFactura[]> {
  const r = await db.query<{
    id: string;
    numero: number;
    estado: string;
    creado_en: string;
    bodega_id: string;
    bodega: string;
    lineas: string;
    pedido_base: string;
    recibido_base: string;
  }>(
    `SELECT o.id, o.numero, o.estado, o.creado_en::text, o.bodega_id,
            b.nombre AS bodega,
            count(l.id)::text AS lineas,
            COALESCE(sum(l.cantidad_pedida * pres.factor), 0)::text AS pedido_base,
            COALESCE(sum(l.cantidad_recibida_base), 0)::text AS recibido_base
       FROM inv_ordenes_compra o
       JOIN inv_bodegas b ON b.id = o.bodega_id
       LEFT JOIN inv_orden_compra_lineas l ON l.orden_id = o.id
       LEFT JOIN inv_presentaciones pres ON pres.id = l.presentacion_id
      WHERE o.tenant_id = $1 AND o.proveedor_id = $2
        AND o.estado IN ('aprobada','enviada','recibida_parcial','recibida')
        AND o.recibido_id IS NULL
        AND (o.factura_proveedor IS NULL OR btrim(o.factura_proveedor) = '')
      GROUP BY o.id, b.nombre
      ORDER BY o.numero DESC`,
    [tenantId, proveedorId]
  );
  return r.rows.map((o) => ({
    id: o.id,
    numero: o.numero,
    estado: o.estado,
    creadoEn: o.creado_en,
    bodegaId: o.bodega_id,
    bodega: o.bodega,
    lineas: Number(o.lineas),
    recibidoPorCiento:
      Number(o.pedido_base) > 0
        ? Math.round((Number(o.recibido_base) / Number(o.pedido_base)) * 100)
        : 0,
  }));
}

export interface VinculoDeLinea {
  numeroLinea: number;
  productoId: string;
  presentacionId: string;
  /** Cuántas unidades de esa presentación entran. */
  cantidad: number;
  costoUnitario: number;
  lote?: { numero: string; vencimiento?: string | null };
  /** Guardar la equivalencia para las próximas compras. */
  recordar?: boolean;
}

export interface ResultadoCompra {
  compraId: string;
  movimientos: number;
  equivalenciasGuardadas: number;
  /** `true` si la factura se ligó a una orden que ya existía. */
  ligadaAOrden?: boolean;
  /** La cuenta por pagar que nació con la factura. Nulo si no se pudo. */
  cuentaPorPagarId?: string | null;
  /**
   * Lo que la factura dice y la orden no, para que quede a la vista:
   * cantidades que no coinciden con lo recibido y costos distintos al
   * pedido. No se corrige sola —la clínica decide—, se muestra.
   */
  diferencias?: Array<{
    producto: string;
    cantidadFactura: number;
    cantidadYaRecibida: number;
    entraAhora: number;
    costoFactura: number;
    costoOrden: number | null;
  }>;
}

/**
 * Registra la compra en inventario desde el comprobante recibido.
 *
 * UN COMPROBANTE NO SE REGISTRA DOS VECES: lo impone el índice único de
 * `fact_recibidos.compra_id` y se comprueba acá para poder decirlo en
 * castellano antes de que falle la base.
 *
 * Todo el stock entra por `registrarMovimiento`, que es el único camino
 * que sabe de lotes, de costos y de reservas. Un INSERT a mano en
 * `inv_movimientos` se salta el trigger que exige el lote.
 */
export async function registrarCompraDesdeXml(
  db: PoolClient,
  tenantId: string,
  recibidoId: string,
  datos: {
    proveedorId: string;
    bodegaId: string;
    vinculos: VinculoDeLinea[];
    personaId?: string;
    /**
     * La orden a la que esta factura corresponde, si la hay.
     *
     * Con ella, la factura **se liga** a esa orden en vez de crear una
     * nueva: lo que ya entró al recibirla no vuelve a entrar, y solo
     * entra la diferencia cuando la factura trae más.
     */
    ordenId?: string | null;
  }
): Promise<ResultadoCompra> {
  const r = await db.query<{ compra_id: string | null; clave: string; fecha_emision: Date | null }>(
    `SELECT compra_id, clave, fecha_emision FROM fact_recibidos WHERE id = $1`,
    [recibidoId]
  );
  if (r.rows.length === 0) throw new Error("Ese comprobante recibido no existe.");
  if (r.rows[0].compra_id) {
    throw new Error("Ese comprobante ya se registró en inventario: una compra no entra dos veces.");
  }
  if (datos.vinculos.length === 0) {
    throw new Error("Hay que vincular al menos una línea a un producto del catálogo.");
  }

  // LA COMPRA ES UNA ORDEN DE COMPRA RECIBIDA.
  //
  // No hay una tabla `inv_compras`: `inv_movimientos.compra_id` apunta a
  // `inv_ordenes_compra`, que es donde el 06 modeló la compra.
  //
  // DOS CAMINOS, y la diferencia entre los dos es el defecto que esto
  // cierra:
  //
  //   · SIN orden: la factura llegó con la mercadería y no hubo pedido
  //     previo. Se crea la orden ya recibida, como antes.
  //   · CON orden: la mercadería ya entró cuando alguien recibió la
  //     orden. La factura **se liga** a esa orden y NO crea otra. Lo ya
  //     recibido no vuelve a entrar.
  let compra: { rows: Array<{ id: string }> };
  let ligadaAOrden = false;

  if (datos.ordenId) {
    const o = await db.query<{
      id: string;
      estado: string;
      proveedor_id: string;
      bodega_id: string;
      recibido_id: string | null;
    }>(
      `SELECT id, estado, proveedor_id, bodega_id, recibido_id
         FROM inv_ordenes_compra WHERE id = $1 AND tenant_id = $2`,
      [datos.ordenId, tenantId]
    );
    if (o.rows.length === 0) throw new Error("Esa orden de compra no existe.");
    if (o.rows[0].estado === "cancelada") {
      throw new Error("Esa orden está cancelada: no se le puede ligar una factura.");
    }
    if (o.rows[0].recibido_id) {
      throw new Error("Esa orden ya tiene su factura: una orden no se factura dos veces.");
    }
    if (o.rows[0].proveedor_id !== datos.proveedorId) {
      throw new Error("Esa orden es de otro proveedor.");
    }
    compra = { rows: [{ id: o.rows[0].id }] };
    ligadaAOrden = true;
    await db.query(
      `UPDATE inv_ordenes_compra
          SET recibido_id = $2, factura_proveedor = $3,
              factura_fecha = COALESCE($4::timestamptz::date, factura_fecha)
        WHERE id = $1`,
      [o.rows[0].id, recibidoId, r.rows[0].clave, r.rows[0].fecha_emision]
    );
  } else {
    compra = await db.query<{ id: string }>(
      `INSERT INTO inv_ordenes_compra
         (tenant_id, numero, proveedor_id, bodega_id, estado, factura_proveedor, recibido_id,
          creado_por, recibida_en)
       VALUES ($1,$2,$3,$4,'recibida',$5,$6,$7, COALESCE($8::timestamptz, now()))
       RETURNING id`,
      [
        tenantId,
        await siguienteNumeroDeOrden(db, { tenantId }),
        datos.proveedorId,
        datos.bodegaId,
        r.rows[0].clave,
        recibidoId,
        datos.personaId ?? null,
        r.rows[0].fecha_emision,
      ]
    );
  }

  const compraId = compra.rows[0].id;

  let movimientos = 0;
  let equivalencias = 0;
  const lineasXml = await lineasParaVincular(db, recibidoId);
  const diferencias: NonNullable<ResultadoCompra["diferencias"]> = [];

  // CUÁNTO YA ENTRÓ POR CADA PRODUCTO, cuando la factura se ligó a una
  // orden. Es lo que permite entrar **solo la diferencia** en vez de
  // duplicar la mercadería. Se mira por presentación, que es como la
  // orden pide y como el XML factura.
  const yaRecibido = new Map<string, { base: number; costo: number | null; lineaId: string }>();
  if (ligadaAOrden) {
    const r2 = await db.query<{
      id: string;
      presentacion_id: string;
      cantidad_recibida_base: string;
      costo_unitario: string;
      factor: string;
    }>(
      `SELECT l.id, l.presentacion_id, l.cantidad_recibida_base, l.costo_unitario, pres.factor
         FROM inv_orden_compra_lineas l
         JOIN inv_presentaciones pres ON pres.id = l.presentacion_id
        WHERE l.orden_id = $1`,
      [compraId]
    );
    for (const l of r2.rows) {
      yaRecibido.set(l.presentacion_id, {
        base: Number(l.cantidad_recibida_base) / Number(l.factor || 1),
        costo: Number(l.costo_unitario),
        lineaId: l.id,
      });
    }
  }

  for (const v of datos.vinculos) {
    const delXml = lineasXml.lineas.find((l) => l.numeroLinea === v.numeroLinea);

    // LO QUE YA ESTÁ NO VUELVE A ENTRAR. Si la factura trae más que lo
    // recibido, entra la diferencia; si trae lo mismo o menos, no entra
    // nada. En los dos casos la diferencia queda anotada para que la
    // clínica la vea: el sistema no decide quién tiene razón.
    const previo = yaRecibido.get(v.presentacionId);
    const entraAhora = previo ? Math.max(0, v.cantidad - previo.base) : v.cantidad;
    if (previo) {
      diferencias.push({
        producto: delXml?.descripcion ?? v.productoId,
        cantidadFactura: v.cantidad,
        cantidadYaRecibida: previo.base,
        entraAhora,
        costoFactura: v.costoUnitario,
        costoOrden: previo.costo,
      });
      if (previo.costo !== null && Math.abs(previo.costo - v.costoUnitario) > 0.0001) {
        await db.query(
          `UPDATE inv_orden_compra_lineas SET costo_unitario = $2 WHERE id = $1`,
          [previo.lineaId, v.costoUnitario]
        );
      }
    }
    if (entraAhora <= 0) continue;

    const movs = await registrarMovimiento(db, tenantId, {
      tipo: "compra",
      productoId: v.productoId,
      bodegaId: datos.bodegaId,
      presentacionId: v.presentacionId,
      cantidadPresentacion: entraAhora,
      lote: {
        numero: v.lote?.numero ?? `SIN-LOTE-${r.rows[0].clave.slice(-8)}`,
        vencimiento: v.lote?.vencimiento ?? null,
        costoUnitario: v.costoUnitario,
      },
      // `motivo` es un CÓDIGO del catálogo `inv_motivos` (30
      // caracteres) y no texto libre: el texto va en `motivo_detalle`.
      // Una compra no necesita motivo —el tipo de movimiento ya dice
      // que es una compra—, así que solo va el detalle con la clave del
      // comprobante que la respalda.
      motivoDetalle: `Comprobante ${r.rows[0].clave}`,
      personaId: datos.personaId,
      compraId,
    });
    movimientos += movs.length;

    // LA EQUIVALENCIA, para que la próxima factura del mismo proveedor
    // llegue reconocida.
    if (v.recordar !== false && delXml) {
      await db.query(
        `INSERT INTO inv_proveedor_productos
           (tenant_id, proveedor_id, producto_id, presentacion_compra_id, codigo_proveedor,
            descripcion_proveedor, ultimo_costo)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (tenant_id, proveedor_id, codigo_proveedor)
           WHERE codigo_proveedor IS NOT NULL
           DO UPDATE SET producto_id = EXCLUDED.producto_id,
                         presentacion_compra_id = EXCLUDED.presentacion_compra_id,
                         descripcion_proveedor = EXCLUDED.descripcion_proveedor,
                         ultimo_costo = EXCLUDED.ultimo_costo,
                         actualizado_en = now()`,
        [
          tenantId,
          datos.proveedorId,
          v.productoId,
          v.presentacionId,
          delXml.codigoProveedor,
          delXml.descripcion,
          v.costoUnitario,
        ]
      );
      equivalencias += 1;
    }
  }

  await db.query(
    `UPDATE fact_recibidos
        SET compra_id = $2, registrado_en_inventario = now(), registrado_por = $3
      WHERE id = $1`,
    [recibidoId, compraId, datos.personaId ?? null]
  );

  // LA CUENTA POR PAGAR NACE SOLA (sección 4 del prompt).
  //
  // Toda factura registrada aparece en Por pagar sin que nadie la
  // cargue a mano: lo que se compró ya se debe. `cuentaDesdeComprobante
  // Recibido` es idempotente —si la cuenta ya estaba, la devuelve— así
  // que registrar la compra después de haber cargado la cuenta no la
  // duplica.
  //
  // Si falla, la compra NO se deshace: la mercadería entró de verdad y
  // revertirla por un problema de la cuenta sería peor. Se avisa y
  // queda para cargarla a mano.
  let cuentaPorPagarId: string | null = null;
  try {
    const cuenta = await cuentaDesdeComprobanteRecibido(db, tenantId, {
      recibidoId,
      proveedorId: datos.proveedorId,
      personaId: datos.personaId ?? "",
    });
    cuentaPorPagarId = cuenta.id;
    await db.query(`UPDATE fin_cuentas_pagar SET compra_id = $2 WHERE id = $1`, [
      cuenta.id,
      compraId,
    ]);
  } catch (err) {
    console.error(
      "registrarCompraDesdeXml: la compra entró pero la cuenta por pagar no se pudo crear",
      err
    );
  }

  return {
    compraId,
    movimientos,
    equivalenciasGuardadas: equivalencias,
    ligadaAOrden,
    cuentaPorPagarId,
    diferencias: diferencias.length > 0 ? diferencias : undefined,
  };
}
