import { PoolClient } from "pg";
import { registrarMovimiento } from "../inventario/movimientos";

// ---------------------------------------------------------------------
// LA SALIDA DE INVENTARIO DE UN PREMIO — prompt 17b, §4.
//
// Vive aparte de `retos.ts` a propósito: el motor del reto no tiene por
// qué saber de bodegas, lotes ni FEFO, y el inventario no tiene por qué
// saber de metas ni de cupos. `canjear()` recibe esta función como
// parámetro y por eso se puede probar el canje sin mover una lata.
//
// ---------------------------------------------------------------------
// PATROCINADO NO ES GASTO DE LA CLÍNICA
// ---------------------------------------------------------------------
//
// Las dos salidas descargan stock por el camino normal —el producto
// salió de la estantería en los dos casos— pero el motivo las separa:
// con patrocinio el costo lo puso el proveedor, y el tablero de
// finanzas tiene que poder distinguirlo del gasto de mercadeo propio.
// Eso viaja en `motivo_detalle`, que es texto que una persona lee, y en
// `fid_beneficios.patrocinio_id`, que es lo que una consulta agrupa.
// ---------------------------------------------------------------------

export function salidaDePremio(
  db: PoolClient,
  tenantId: string,
  personaId: string | null
): (p: {
  productoId: string;
  unidades: number;
  patrocinioId: string | null;
  bodegaId: string;
}) => Promise<string | null> {
  return async (p) => {
    const movimientos = await registrarMovimiento(db, tenantId, {
      tipo: "premio",
      productoId: p.productoId,
      bodegaId: p.bodegaId,
      cantidadBase: p.unidades,
      motivo: "premio_reto",
      motivoDetalle: p.patrocinioId
        ? "Premio de Comparte y gana aportado por un patrocinador"
        : "Premio de Comparte y gana, a cargo de la clínica",
      personaId: personaId ?? undefined,
    });
    // `registrarMovimiento` puede partir la salida en varios lotes
    // (FEFO). El premio guarda el primero como referencia; los demás
    // quedan ligados por el motivo y la fecha, que es como el
    // inventario los agrupa.
    return movimientos[0]?.id ?? null;
  };
}
