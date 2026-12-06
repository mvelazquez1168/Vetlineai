import { PoolClient } from "pg";
import { registrarMovimiento } from "./movimientos";
import { siguienteNumeroDeOrden } from "./numeroDeOrden";
import { crearCuentaPorPagar } from "../finanzas/cuentasPagar";

// ---------------------------------------------------------------------
// LA COMPRA QUE NO TUVO ORDEN NI COMPROBANTE ELECTRÓNICO
//
// Sección 2 del prompt del 1 de diciembre, y el primero de los dos
// casos que Miguel anotó el 5: **comprar de urgencia con un tiquete de
// papel**.
//
// Pasa de verdad y pasa seguido: se acabó el suero un sábado, alguien
// va a la agroveterinaria de la esquina y vuelve con una caja y un
// tiquete. No hubo pedido, no hay XML, y la clínica debe esa plata.
//
// ---------------------------------------------------------------------
// EN UN SOLO PASO, Y NO COMO UN AJUSTE POSITIVO
// ---------------------------------------------------------------------
//
// Las dos cosas importan y las dos las dice el prompt.
//
// **Un solo paso**: la persona no arma una orden para después
// recibirla. Por dentro sí se crea su orden ya recibida —es como el
// sistema modela una compra, igual que hace el camino del XML— pero eso
// es cosa del modelo, no del mostrador.
//
// **No es un ajuste positivo.** Un ajuste dice «había más de lo que yo
// creía» y no tiene proveedor, ni costo de compra, ni cuenta por pagar.
// Registrar una compra como ajuste pierde las tres cosas: el kardex no
// sabe a quién se le compró, el costo promedio no se mueve con el costo
// real y la plata que se debe no aparece en ningún lado.
// ---------------------------------------------------------------------

export interface LineaCompraDirecta {
  productoId: string;
  presentacionId: string;
  /** Unidades de la presentación de compra. */
  cantidad: number;
  costoUnitario: number;
  lote: { numero?: string | null; vencimiento?: string | null };
}

export interface ResultadoCompraDirecta {
  compraId: string;
  numero: number;
  movimientos: number;
  cuentaPorPagarId: string | null;
}

export class CompraDirectaInvalida extends Error {}

export async function registrarCompraDirecta(
  db: PoolClient,
  tenantId: string,
  datos: {
    proveedorId: string;
    bodegaId: string;
    /** El número del tiquete o de la factura de papel. */
    documento: string;
    fecha: string;
    lineas: LineaCompraDirecta[];
    /** La foto del tiquete, si la sacaron. */
    adjuntoId?: string | null;
    /**
     * Cuándo se paga. Si no se dice, lo calcula `crearCuentaPorPagar`
     * con los días de crédito del proveedor, que es donde vive esa
     * condición: repetirla acá sería tenerla en dos lugares.
     */
    vencimiento?: string | null;
    moneda?: "CRC" | "USD";
    personaId?: string | null;
  }
): Promise<ResultadoCompraDirecta> {
  if (datos.lineas.length === 0) {
    throw new CompraDirectaInvalida("Una compra sin líneas no compró nada.");
  }
  if (!datos.documento?.trim()) {
    throw new CompraDirectaInvalida(
      "Falta el número del documento del proveedor: es con lo que él va a buscar este pago."
    );
  }

  // EL MISMO DOCUMENTO DEL MISMO PROVEEDOR NO ENTRA DOS VECES. Es el
  // error de dedo más común —registrar el tiquete, dudar, registrarlo
  // otra vez— y es exactamente la mercadería duplicada que este punto
  // vino a cerrar.
  const ya = await db.query<{ numero: number }>(
    `SELECT numero FROM inv_ordenes_compra
      WHERE tenant_id = $1 AND proveedor_id = $2
        AND lower(btrim(factura_proveedor)) = lower(btrim($3))
        AND estado <> 'cancelada'`,
    [tenantId, datos.proveedorId, datos.documento]
  );
  if (ya.rows.length > 0) {
    throw new CompraDirectaInvalida(
      `Ese documento ya se registró de este proveedor, en la compra n.º ${ya.rows[0].numero}.`
    );
  }

  const numero = await siguienteNumeroDeOrden(db, { tenantId });
  const compra = await db.query<{ id: string }>(
    `INSERT INTO inv_ordenes_compra
       (tenant_id, numero, proveedor_id, bodega_id, estado, factura_proveedor,
        factura_fecha, factura_adjunto_id, creado_por, recibida_en)
     VALUES ($1,$2,$3,$4,'recibida',$5,$6::date,$7,$8,$6::date::timestamptz)
     RETURNING id`,
    [
      tenantId,
      numero,
      datos.proveedorId,
      datos.bodegaId,
      datos.documento.trim(),
      datos.fecha,
      datos.adjuntoId ?? null,
      datos.personaId ?? null,
    ]
  );
  const compraId = compra.rows[0].id;

  let movimientos = 0;
  let total = 0;
  for (const l of datos.lineas) {
    if (l.cantidad <= 0) continue;

    // La línea de la orden existe aunque nadie la haya pedido: es lo
    // que permite ver después qué traía esta compra, y lo que la
    // recepción ya sabe leer.
    const linea = await db.query<{ id: string; factor: string }>(
      `INSERT INTO inv_orden_compra_lineas
         (tenant_id, orden_id, producto_id, presentacion_id, cantidad_pedida,
          cantidad_recibida_base, costo_unitario)
       SELECT $1,$2,$3,$4,$5, $5 * pres.factor, $6
         FROM inv_presentaciones pres WHERE pres.id = $4
       RETURNING id, (SELECT factor FROM inv_presentaciones WHERE id = $4)::text AS factor`,
      [tenantId, compraId, l.productoId, l.presentacionId, l.cantidad, l.costoUnitario]
    );
    if (linea.rows.length === 0) {
      throw new CompraDirectaInvalida("Esa presentación de compra no existe.");
    }

    const movs = await registrarMovimiento(db, tenantId, {
      tipo: "compra",
      productoId: l.productoId,
      bodegaId: datos.bodegaId,
      presentacionId: l.presentacionId,
      cantidadPresentacion: l.cantidad,
      lote: {
        // SIN LOTE NO HAY COMPRA: el trigger lo exige y tiene razón. Si
        // el tiquete no lo trae, el lote lleva el número del documento,
        // que es lo que permite rastrearlo después.
        numero: l.lote?.numero?.trim() || `SIN-LOTE-${datos.documento.trim()}`,
        vencimiento: l.lote?.vencimiento ?? null,
        costoUnitario: l.costoUnitario,
      },
      motivoDetalle: `Compra directa ${datos.documento.trim()}`,
      personaId: datos.personaId ?? undefined,
      compraId,
    });
    movimientos += movs.length;
    total += l.cantidad * l.costoUnitario;
  }

  if (movimientos === 0) {
    throw new CompraDirectaInvalida("Ninguna línea tenía cantidad: no entró nada.");
  }

  // LA CUENTA POR PAGAR, marcada «sin comprobante».
  //
  // Nace con la compra y no después: lo que se compró ya se debe. Queda
  // marcada para que, cuando el proveedor mande el electrónico, se
  // concilie contra ESTA y no se deba dos veces (eso ya lo sabe hacer
  // `conciliarComprobanteConCuenta`).
  let cuentaPorPagarId: string | null = null;
  if (total > 0) {
    const cuenta = await crearCuentaPorPagar(db, tenantId, {
      proveedorId: datos.proveedorId,
      documento: datos.documento.trim(),
      fecha: datos.fecha,
      moneda: datos.moneda ?? "CRC",
      monto: Math.round(total * 100) / 100,
      compraId,
      sinComprobante: true,
      vencimiento: datos.vencimiento ?? null,
      personaId: datos.personaId ?? "",
    });
    cuentaPorPagarId = cuenta.id;
  }

  return { compraId, numero, movimientos, cuentaPorPagarId };
}
