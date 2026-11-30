import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// LAS REGLAS DE UNA BODEGA — ajustes del 2026-11-30, §4 y su entrega.
//
// Nacieron dentro del `PATCH /inventario/bodegas/:id` y se mudaron acá
// por un motivo concreto: NO SE PODÍAN VERIFICAR. Una regla que solo
// vive en una ruta se prueba por HTTP o no se prueba, y las dos reglas
// de abajo son las que impiden perder inventario — justo las que uno
// quiere ver en verde antes de desplegar.
//
// Las dos, con su por qué:
//
//   1. UNA SOLA BODEGA POR OMISIÓN. El índice único parcial de la base
//      ya lo garantiza, pero si se dejara que el UPDATE choque, el
//      usuario leería un error de índice. Acá se baja la anterior
//      primero, en la misma transacción.
//
//   2. DESACTIVAR NO VACÍA. Lo que hay adentro no desaparece porque la
//      bodega deje de estar activa: queda siendo inventario que nadie va
//      a encontrar. Y la bodega POR OMISIÓN no se puede desactivar
//      nunca, porque un movimiento sin bodega elegida no tendría a dónde
//      ir.
// ---------------------------------------------------------------------

export class BodegaEnUso extends Error {
  readonly estado = 409;
}

export interface CambioDeBodega {
  nombre?: string;
  sede?: string | null;
  responsableId?: string | null;
  esDefault?: boolean;
  activo?: boolean;
}

export async function actualizarBodega(
  db: PoolClient,
  tenantId: string,
  bodegaId: string,
  cambio: CambioDeBodega
): Promise<void> {
  if (cambio.esDefault === true) {
    await db.query(
      `UPDATE inv_bodegas SET es_default = false WHERE tenant_id = $1 AND id <> $2`,
      [tenantId, bodegaId]
    );
  }

  if (cambio.activo === false) {
    const conStock = await db.query<{ unidades: string }>(
      `SELECT COALESCE(sum(cantidad), 0)::text AS unidades
         FROM inv_lotes WHERE bodega_id = $1 AND cantidad > 0`,
      [bodegaId]
    );
    if (Number(conStock.rows[0].unidades) > 0) {
      throw new BodegaEnUso(
        `Esa bodega todavía tiene ${conStock.rows[0].unidades} unidades. ` +
          `Trasládelas a otra bodega antes de desactivarla: lo que queda en una bodega ` +
          `inactiva es inventario que nadie va a encontrar.`
      );
    }
    const esDefault = await db.query<{ es_default: boolean }>(
      `SELECT es_default FROM inv_bodegas WHERE id = $1`,
      [bodegaId]
    );
    if (esDefault.rows[0]?.es_default) {
      throw new BodegaEnUso(
        "Esa es la bodega principal. Marque otra como principal antes de desactivarla: sin " +
          "una principal, un movimiento sin bodega elegida no tiene a dónde ir."
      );
    }
  }

  const r = await db.query(
    `UPDATE inv_bodegas
        SET nombre = COALESCE($2, nombre),
            sede = CASE WHEN $3::text IS NULL THEN sede ELSE NULLIF(trim($3), '') END,
            responsable_id = CASE WHEN $4::text IS NULL THEN responsable_id
                                  ELSE NULLIF($4, '')::uuid END,
            es_default = COALESCE($5, es_default),
            activo = COALESCE($6, activo)
      WHERE id = $1 AND tenant_id = $7
      RETURNING id`,
    [
      bodegaId,
      cambio.nombre ?? null,
      cambio.sede ?? null,
      cambio.responsableId ?? null,
      cambio.esDefault ?? null,
      cambio.activo ?? null,
      tenantId,
    ]
  );
  if (r.rowCount === 0) throw new Error("No existe esa bodega.");
}
