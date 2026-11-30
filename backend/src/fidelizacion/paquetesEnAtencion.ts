import { PoolClient } from "pg";
import { CoberturaPosible, coberturas } from "./consumoPaquetes";
import { PaqueteInvalido } from "./paquetes";

// ---------------------------------------------------------------------
// EL PAQUETE DENTRO DE LA ATENCIÓN — prompt 15b, §A2 y §A3.
//
// EL HUECO QUE ESTO CIERRA, de la matriz de cobertura del 2026-11-30: el
// consumo del paquete funcionaba en la CAJA y no en la ATENCIÓN. El
// médico que aplicaba la vacuna del plan preventivo no tenía forma de
// decir que salía del paquete: se enteraba la caja, o no se enteraba
// nadie y el cliente pagaba dos veces lo mismo.
//
// ---------------------------------------------------------------------
// LA DECISIÓN SE TOMA ACÁ Y EL CONSUMO PASA EN EL CIERRE
// ---------------------------------------------------------------------
//
// Mientras la atención está en borrador no hay cargo —es la primera idea
// del módulo de atención— y el consumo de un paquete necesita el cargo,
// porque es el cargo el que baja a ₡0. Así que:
//
//   1. el médico marca el ítem: «este baño sale del paquete de Nala», y
//      eso queda en `exp_atencion_items.paquete_id`;
//   2. el cierre crea el cargo y recién entonces consume la sesión.
//
// Consumir al marcar sería descontarle una sesión al cliente por una
// atención que todavía puede descartarse: una sesión perdida sin recibir
// nada.
// ---------------------------------------------------------------------

export interface ItemConCobertura {
  itemId: string;
  descripcion: string;
  cantidad: number;
  total: number;
  /** Lo que el médico ya eligió, si eligió. */
  paqueteId: string | null;
  componenteId: string | null;
  /** Las coberturas posibles, la primera es la que vence antes. */
  coberturas: CoberturaPosible[];
}

/**
 * Qué ítems de esta atención podría cubrir un paquete del cliente.
 *
 * SE PREGUNTA POR ÍTEM Y NO UNA VEZ: dos ítems distintos los cubren
 * componentes distintos, y un paquete de cinco baños no cubre la
 * vacuna. Son pocas consultas —los ítems de una consulta— y la
 * alternativa es adivinar.
 */
export async function itemsConCobertura(
  db: PoolClient,
  tenantId: string,
  atencionId: string
): Promise<{ items: ItemConCobertura[]; propietarioId: string | null }> {
  const a = await db.query<{ paciente_id: string; propietario_id: string }>(
    `SELECT a.paciente_id, p.propietario_id
       FROM atenciones a
       JOIN pacientes p ON p.id = a.paciente_id
      WHERE a.id = $1 AND p.tenant_id = $2`,
    [atencionId, tenantId]
  );
  if (a.rowCount === 0) return { items: [], propietarioId: null };
  const { paciente_id: pacienteId, propietario_id: propietarioId } = a.rows[0];

  const r = await db.query<{
    id: string;
    descripcion: string;
    cantidad: string;
    precio_unitario: string;
    descuento: string;
    servicio_id: string | null;
    presentacion_id: string | null;
    paquete_id: string | null;
    paquete_componente_id: string | null;
    cargo_id: string | null;
  }>(
    `SELECT id, descripcion, cantidad, precio_unitario, descuento,
            servicio_id, presentacion_id, paquete_id, paquete_componente_id, cargo_id
       FROM exp_atencion_items
      WHERE atencion_id = $1 AND dispensado_aqui
      ORDER BY creado_en`,
    [atencionId]
  );

  const items: ItemConCobertura[] = [];
  for (const i of r.rows) {
    // UN ÍTEM YA COBRADO NO SE TOCA: si la atención se cerró y el cargo
    // existe, la decisión pasó por el cierre.
    if (i.cargo_id) continue;
    const posibles = await coberturas(db, tenantId, {
      propietarioId,
      pacienteId,
      servicioId: i.servicio_id,
      presentacionId: i.presentacion_id,
    });
    if (posibles.length === 0 && !i.paquete_id) continue;
    items.push({
      itemId: i.id,
      descripcion: i.descripcion,
      cantidad: Number(i.cantidad),
      total: Number(i.cantidad) * Number(i.precio_unitario) - Number(i.descuento),
      paqueteId: i.paquete_id,
      componenteId: i.paquete_componente_id,
      coberturas: posibles,
    });
  }
  return { items, propietarioId };
}

/**
 * El médico decide que un ítem sale de un paquete, o se arrepiente.
 *
 * NO DESCUENTA NADA: solo guarda la decisión. Y verifica que la
 * cobertura exista de verdad en ese momento, para no guardar una
 * decisión sobre un paquete que venció mientras la consulta estaba
 * abierta.
 */
export async function marcarItemConPaquete(
  db: PoolClient,
  tenantId: string,
  atencionId: string,
  itemId: string,
  eleccion: { paqueteId: string; componenteId: string } | null
): Promise<void> {
  const item = await db.query<{ id: string }>(
    `SELECT i.id FROM exp_atencion_items i
      WHERE i.id = $1 AND i.atencion_id = $2 AND i.cargo_id IS NULL`,
    [itemId, atencionId]
  );
  if (item.rowCount === 0) {
    throw new PaqueteInvalido(
      "Ese ítem no existe en esta atención, o ya se cobró y no se puede cambiar."
    );
  }

  if (eleccion === null) {
    await db.query(
      `UPDATE exp_atencion_items
          SET paquete_id = NULL, paquete_componente_id = NULL
        WHERE id = $1`,
      [itemId]
    );
    return;
  }

  const disponible = await db.query<{ quedan: string; estado: string }>(
    `SELECT (s.total - s.usado)::text AS quedan, q.estado
       FROM fid_paquete_saldos s
       JOIN fid_paquetes q ON q.id = s.paquete_id
      WHERE s.paquete_id = $1 AND s.componente_id = $2 AND s.tenant_id = $3`,
    [eleccion.paqueteId, eleccion.componenteId, tenantId]
  );
  if (disponible.rowCount === 0) throw new PaqueteInvalido("Ese paquete no cubre eso.");
  if (disponible.rows[0].estado !== "vigente") {
    throw new PaqueteInvalido(`El paquete está «${disponible.rows[0].estado}»: no se puede usar.`);
  }
  if (Number(disponible.rows[0].quedan) <= 0) {
    throw new PaqueteInvalido("Ese paquete ya no tiene sesiones de eso.");
  }

  await db.query(
    `UPDATE exp_atencion_items
        SET paquete_id = $2, paquete_componente_id = $3
      WHERE id = $1`,
    [itemId, eleccion.paqueteId, eleccion.componenteId]
  );
}
