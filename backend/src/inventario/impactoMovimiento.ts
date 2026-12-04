import { PoolClient } from "pg";
import { ORDEN_FEFO } from "./movimientos";
import { umbralDe, valorDe } from "./ajustes";

// ---------------------------------------------------------------------
// EL PANEL DE IMPACTO — punto 10 de la cola del 2026-12-03
//
// ---------------------------------------------------------------------
// QUÉ RESUELVE
// ---------------------------------------------------------------------
//
// La pantalla de movimientos pedía producto, bodega y cantidad, y
// después del clic recién se sabía qué había pasado: de qué lote salió,
// cuánto valía, si la existencia quedaba en negativo, y —en los
// ajustes— si quedaba esperando la aprobación de un administrador.
//
// Eso último es lo peor de descubrir después: alguien ajusta 40 000
// colones creyendo que arregló el inventario, y el inventario sigue
// igual hasta que un administrador entre. El aviso llegaba en un toast
// **después** de enviar.
//
// Acá se calcula lo mismo **antes**, con los mismos datos y las mismas
// funciones que lo deciden al registrar.
//
// ---------------------------------------------------------------------
// NO CALCULA NADA PROPIO, Y ESO ES EL PUNTO
// ---------------------------------------------------------------------
//
// Todo lo que dice sale de donde se decide de verdad:
//
//   · el orden de los lotes, de `ORDEN_FEFO` —la misma expresión que
//     usa la salida real—;
//   · el valor, de `valorDe`, la función del ajuste;
//   · el umbral, de `umbralDe`, el parámetro de la clínica;
//   · la existencia, de `inv_lotes`, igual que el kardex.
//
// Si esto tuviera su propia aritmética, la pantalla anunciaría un lote
// o un umbral y el servidor haría otra cosa — y la pantalla, que es la
// que la persona cree, sería la que miente.
//
// LO QUE **NO** HACE: `FOR UPDATE`. La salida real bloquea las filas de
// los lotes hasta el COMMIT para que dos salidas simultáneas de la
// última unidad se serialicen. Una previsualización que bloqueara
// dejaría lotes trabados mientras alguien mira la pantalla sin decidir.
// Por eso lo que devuelve es **una intención**: entre el panel y el clic
// otra venta puede haber consumido ese lote, y el que manda es el
// registro.
// ---------------------------------------------------------------------

/** Los siete movimientos que una persona registra a mano. */
export const MOVIMIENTOS_MANUALES = [
  "ajuste_positivo",
  "ajuste_negativo",
  "merma",
  "consumo_interno",
  "traslado",
  "vencimiento",
  "devolucion_proveedor",
] as const;

export type MovimientoManual = (typeof MOVIMIENTOS_MANUALES)[number];

export function esMovimientoManual(valor: string): valor is MovimientoManual {
  return (MOVIMIENTOS_MANUALES as readonly string[]).includes(valor);
}

export interface LoteDelImpacto {
  numero: string;
  vencimiento: string | null;
  /** Cuánto saldría de ESTE lote. */
  cantidad: number;
  costoUnitario: number;
}

export interface BodegaDelImpacto {
  id: string;
  nombre: string;
  antes: number;
  despues: number;
  papel: "origen" | "destino" | "unica";
}

export interface ImpactoMovimiento {
  movimiento: MovimientoManual;
  direccion: "entrada" | "salida" | "traslado";
  productoNombre: string;
  unidadBase: string;
  bodegas: BodegaDelImpacto[];
  /** De qué lotes saldría, en orden FEFO. Vacío en las entradas. */
  lotes: LoteDelImpacto[];
  /** Lo que no alcanza a cubrirse con los lotes que hay. */
  faltante: number;
  dejaNegativo: boolean;
  permiteStockNegativo: boolean;
  /** Al costo de los lotes. En las entradas, al costo promedio. */
  valor: number;
  /** Solo en los ajustes; `null` en los demás. */
  umbral: number | null;
  requiereAprobacion: boolean;
}

interface Pedido {
  movimiento: MovimientoManual;
  productoId: string;
  bodegaId: string;
  /** Solo el traslado. */
  bodegaDestinoId?: string | null;
  cantidadBase: number;
}

/**
 * Qué va a pasar si se registra este movimiento.
 *
 * Lectura pura: no escribe nada y no bloquea nada.
 */
export async function impactoDeMovimiento(
  db: PoolClient,
  tenantId: string,
  pedido: Pedido
): Promise<ImpactoMovimiento> {
  const producto = await db.query<{
    nombre: string;
    unidad_base: string;
    permite_stock_negativo: boolean;
  }>(
    `SELECT nombre, unidad_base, permite_stock_negativo FROM inv_productos WHERE id = $1`,
    [pedido.productoId]
  );
  if (producto.rows.length === 0) {
    throw new Error(`No existe el producto ${pedido.productoId}.`);
  }
  const p = producto.rows[0];

  const esAjuste =
    pedido.movimiento === "ajuste_positivo" || pedido.movimiento === "ajuste_negativo";
  const direccion: "entrada" | "salida" | "traslado" =
    pedido.movimiento === "traslado"
      ? "traslado"
      : pedido.movimiento === "ajuste_positivo"
        ? "entrada"
        : "salida";

  // LA EXISTENCIA DE LAS BODEGAS QUE IMPORTAN. Del traslado son dos; de
  // los demás, una. No se traen todas: un panel que lista ocho bodegas
  // para un movimiento de una esconde el número que importa.
  const ids = [pedido.bodegaId, ...(pedido.bodegaDestinoId ? [pedido.bodegaDestinoId] : [])];
  const existencias = await db.query<{ id: string; nombre: string; cantidad: string }>(
    `SELECT b.id, b.nombre, COALESCE(sum(l.cantidad), 0)::text AS cantidad
       FROM inv_bodegas b
       LEFT JOIN inv_lotes l ON l.bodega_id = b.id AND l.producto_id = $2
      WHERE b.id = ANY($1::uuid[])
      GROUP BY b.id, b.nombre`,
    [ids, pedido.productoId]
  );

  const bodegas: BodegaDelImpacto[] = existencias.rows.map((f) => {
    const antes = Number(f.cantidad);
    const esOrigen = f.id === pedido.bodegaId;
    const delta =
      direccion === "entrada"
        ? pedido.cantidadBase
        : direccion === "salida"
          ? -pedido.cantidadBase
          : esOrigen
            ? -pedido.cantidadBase
            : pedido.cantidadBase;
    return {
      id: f.id,
      nombre: f.nombre,
      antes,
      despues: antes + delta,
      papel:
        direccion === "traslado" ? (esOrigen ? "origen" : "destino") : ("unica" as const),
    };
  });
  // El origen primero: es el que puede quedarse corto.
  bodegas.sort((a, b) => (a.papel === "origen" ? -1 : b.papel === "origen" ? 1 : 0));

  // ------------------------------------------------------------------
  // FEFO: DE QUÉ LOTES SALDRÍA
  // ------------------------------------------------------------------
  const lotes: LoteDelImpacto[] = [];
  let faltante = 0;

  if (direccion !== "entrada" && pedido.cantidadBase > 0) {
    const disponibles = await db.query<{
      numero: string;
      vencimiento: string | null;
      cantidad: string;
      costo_unitario: string;
    }>(
      `SELECT numero,
              -- EL EFECTIVO Y NO EL DEL LOTE: un frasco abierto vence
              -- antes que su etiqueta, y es el que la salida real elige
              -- primero. Mostrar el otro sería anunciar un lote y sacar
              -- de uno distinto.
              vencimiento_efectivo::text AS vencimiento,
              cantidad, costo_unitario
         FROM inv_lotes
        WHERE producto_id = $1 AND bodega_id = $2 AND cantidad > 0
        ORDER BY ${ORDEN_FEFO}`,
      [pedido.productoId, pedido.bodegaId]
    );

    let porCubrir = pedido.cantidadBase;
    for (const l of disponibles.rows) {
      if (porCubrir <= 0) break;
      const deEste = Math.min(porCubrir, Number(l.cantidad));
      lotes.push({
        numero: l.numero,
        vencimiento: l.vencimiento,
        cantidad: deEste,
        costoUnitario: Number(l.costo_unitario),
      });
      porCubrir -= deEste;
    }
    faltante = porCubrir > 0 ? porCubrir : 0;
  }

  // ------------------------------------------------------------------
  // EL VALOR Y, EN LOS AJUSTES, EL UMBRAL
  // ------------------------------------------------------------------
  // `valorDe` es la función del ajuste, y se usa para TODOS los
  // movimientos: el valor de una merma se calcula igual que el de un
  // ajuste negativo —cantidad por costo— y tener dos funciones para eso
  // sería tener dos respuestas.
  const valor = await valorDe(db, [
    {
      productoId: pedido.productoId,
      bodegaId: pedido.bodegaId,
      cantidadBase: pedido.cantidadBase,
    },
  ]);
  const umbral = esAjuste ? await umbralDe(db, tenantId) : null;

  const origen = bodegas.find((b) => b.papel !== "destino");

  return {
    movimiento: pedido.movimiento,
    direccion,
    productoNombre: p.nombre,
    unidadBase: p.unidad_base,
    bodegas,
    lotes,
    faltante,
    dejaNegativo: (origen?.despues ?? 0) < 0,
    permiteStockNegativo: p.permite_stock_negativo,
    valor,
    umbral,
    // LA MISMA COMPARACIÓN QUE `solicitarAjuste`: estrictamente mayor.
    // Con `>=`, un ajuste exactamente igual al umbral se anunciaría como
    // pendiente y se aplicaría de una.
    requiereAprobacion: umbral !== null && valor > umbral,
  };
}
