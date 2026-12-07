import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// EL NÚMERO CONSECUTIVO DE UNA ORDEN DE COMPRA, EN UN SOLO LUGAR
//
// Estaba escrito dos veces —el mismo `pg_advisory_xact_lock` y el mismo
// «el máximo más uno» en `crearOrden` y en `registrarCompraDesdeXml`—.
// Hoy las dos copias coinciden, que es exactamente lo que hace peligrosa
// a una copia: nada avisa cuando dejan de coincidir.
//
// ---------------------------------------------------------------------
// Y ES EL LUGAR DONDE VA A ENTRAR LA SEDE
// ---------------------------------------------------------------------
//
// El relevamiento de sucursales (S7.1) dice que la numeración de las
// órdenes pasa a ser **por sede**: `UNIQUE (tenant_id, sede_id, numero)`
// en vez de `UNIQUE (tenant_id, numero)`. Las sedes no se construyen
// ahora, pero el día que se construyan el cambio tiene que ser **acá y
// nada más**: el alcance del consecutivo es un parámetro de esta
// función, no una consulta repetida en cada quien que crea una orden.
//
// Por eso el `alcance` ya existe aunque hoy solo tenga una forma: es la
// costura por donde entra `sede_id` sin tocar a los tres que llaman.
// ---------------------------------------------------------------------

export interface AlcanceDelConsecutivo {
  tenantId: string;
  /**
   * La sede, cuando existan. Hoy siempre `null`: una clínica es un
   * local. Cuando el prompt de sedes lo encienda, lo único que cambia
   * es esta función y el índice único de la tabla.
   */
  sedeId?: string | null;
}

/**
 * El siguiente número de orden, serializado para que dos órdenes
 * creadas a la vez no lean el mismo máximo.
 *
 * SE SERIALIZA CON UN LOCK DE TRANSACCIÓN y no con `FOR UPDATE` sobre
 * el `max()`: Postgres no admite `FOR UPDATE` junto a una función de
 * agregado, y bloquear la última fila tampoco serviría cuando la
 * clínica todavía no tiene ninguna orden. El lock se libera solo al
 * COMMIT y es por clínica, así que dos clínicas no se estorban.
 */
export async function siguienteNumeroDeOrden(
  db: PoolClient,
  alcance: AlcanceDelConsecutivo
): Promise<number> {
  const clave = `${alcance.tenantId}:${alcance.sedeId ?? ""}:inv_orden_compra`;
  await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [clave]);

  const ultimo = await db.query<{ numero: number }>(
    `SELECT COALESCE(max(numero), 0) AS numero
       FROM inv_ordenes_compra WHERE tenant_id = $1`,
    [alcance.tenantId]
  );
  return Number(ultimo.rows[0].numero) + 1;
}
