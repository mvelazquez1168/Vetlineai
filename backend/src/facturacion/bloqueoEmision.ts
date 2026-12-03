import { PoolClient } from "pg";
import { pool } from "../db";

// ---------------------------------------------------------------------
// EL BLOQUEO DURO DE LA EMISIÓN A HACIENDA (prompt 23, §1).
//
// Una clínica puede estar operando en Vetline —agenda, expediente,
// recetas— mientras **factura en otro sistema**. En ese escenario, un
// solo comprobante que se escape a Hacienda desde Vetline le rompe la
// declaración del mes: queda un documento electrónico que su contador
// no tiene y que no corresponde a ningún cobro de su sistema.
//
// POR QUÉ NO ALCANZA CON APAGAR EL MÓDULO:
//
//   · a Hacienda se emite desde el cobro de caja, desde la
//     contingencia, desde las notas de crédito y desde el job de la
//     cola, no solo desde una pantalla;
//   · el módulo se enciende con una casilla en el Administrador de
//     plataforma, y una casilla se toca por error;
//   · el job de la cola corre sin sesión y sin pasar por ninguna ruta,
//     así que ninguna guarda de ruta lo frena.
//
// POR ESO EL BLOQUEO SE CONSULTA DENTRO DE `emitir()` Y DE
// `intentarEnviar()`, que son los dos puntos por donde sale todo. No
// hay forma de llamar a uno de ellos sin pasar por acá.
// ---------------------------------------------------------------------

export class EmisionBloqueada extends Error {
  constructor(readonly tenantId: string, readonly motivo: string) {
    super(
      `La facturación electrónica está bloqueada para esta clínica y no se emitió nada: ${motivo}`
    );
    this.name = "EmisionBloqueada";
  }
}

/**
 * Si esta clínica tiene la emisión bloqueada, con su motivo.
 *
 * VA CONTRA EL POOL ADMIN y no contra el cliente de la transacción en
 * curso. Dos motivos:
 *
 *   1. `intentarEnviar` lo llama desde el job de la cola, que no tiene
 *      transacción de clínica abierta;
 *   2. el bloqueo lo pone la PLATAFORMA. Si dependiera de la RLS de la
 *      clínica, bastaría con un camino que no ponga `app.tenant_id`
 *      para que el bloqueo no se viera, y un freno que se puede no ver
 *      no es un freno.
 */
export async function motivoDeBloqueo(tenantId: string): Promise<string | null> {
  const r = await pool.query<{ motivo: string }>(
    `SELECT motivo FROM fact_emision_bloqueada WHERE tenant_id = $1`,
    [tenantId]
  );
  return r.rows[0]?.motivo ?? null;
}

/**
 * Frena la emisión si está bloqueada. Se llama al principio de los dos
 * puntos de salida.
 *
 * LANZA en vez de devolver `false`: quien emite tiene que enterarse, y
 * un valor de retorno se puede ignorar. El mensaje es el que termina
 * viendo la persona en la caja, así que dice qué pasó y por qué.
 */
export async function exigirEmisionHabilitada(tenantId: string): Promise<void> {
  const motivo = await motivoDeBloqueo(tenantId);
  if (motivo !== null) throw new EmisionBloqueada(tenantId, motivo);
}

/** Bloquea. El motivo es obligatorio: sin él, nadie sabe qué levantar. */
export async function bloquearEmision(
  db: PoolClient,
  tenantId: string,
  motivo: string,
  personaId?: string | null
): Promise<void> {
  if (!motivo.trim()) throw new Error("El bloqueo necesita un motivo escrito.");
  await db.query(
    `INSERT INTO fact_emision_bloqueada (tenant_id, motivo, bloqueado_por)
     VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id) DO UPDATE
       SET motivo = EXCLUDED.motivo, bloqueado_por = EXCLUDED.bloqueado_por,
           bloqueado_en = now()`,
    [tenantId, motivo.trim(), personaId ?? null]
  );
}

/** Lo levanta. Es una decisión explícita: borra la fila. */
export async function liberarEmision(db: PoolClient, tenantId: string): Promise<void> {
  await db.query(`DELETE FROM fact_emision_bloqueada WHERE tenant_id = $1`, [tenantId]);
}
