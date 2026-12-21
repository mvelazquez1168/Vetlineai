import { PoolClient } from "pg";
import { moduloHabilitado } from "../tenantModulos";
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

// ---------------------------------------------------------------------
// EL INTERRUPTOR «ENVIAR COMPROBANTES A HACIENDA» (Miguel, 15/12 22:46)
// ---------------------------------------------------------------------
//
// Una clínica puede necesitar cobrar HOY sin facturar todavía: la marcha
// blanca de Medicavet es exactamente eso. El relevamiento midió que hoy
// no puede: con la emisión bloqueada, el cobro en efectivo y por SINPE
// mueren con el mensaje de arriba, el de tarjeta muere antes, y la cuenta
// queda con el producto descargado del inventario y sin un solo cobro.
//
// EL INTERRUPTOR NO ES UN MECANISMO NUEVO. Es esta misma tabla: apagar el
// envío escribe una fila con un motivo reconocible, encenderlo la borra.
// Así hay UN solo lugar donde mirar cuando algo no sale a Hacienda, y los
// dos puntos de salida (`emitir` e `intentarEnviar`) ya lo consultan.
//
// LA DIFERENCIA CON EL BLOQUEO DE LA PLATAFORMA es quién lo puso y qué
// hace la caja:
//
//   · bloqueo de la plataforma → la caja intenta emitir y FALLA. Es lo
//     correcto cuando el bloqueo existe porque algo está mal.
//   · interruptor apagado por la clínica → la caja **ni siquiera lo
//     intenta**: cierra la venta y deja un documento interno.
//
// Por eso el motivo tiene un prefijo reconocible en vez de ser texto
// libre: es lo que le permite al cobro saber cuál de las dos cosas es.
export const MOTIVO_ENVIO_APAGADO = "La clínica apagó el envío de comprobantes a Hacienda";

/** ¿Esta clínica manda comprobantes a Hacienda? */
export async function seEnvianComprobantes(tenantId: string): Promise<boolean> {
  return (await motivoDeBloqueo(tenantId)) === null;
}

/**
 * Si el envío está apagado POR LA CLÍNICA y no bloqueado por la
 * plataforma. Lo necesita la caja para decidir entre «cerrá la venta con
 * un documento interno» y «fallá, que acá hay algo mal».
 */
export async function apagadoPorLaClinica(tenantId: string): Promise<boolean> {
  return (await motivoDeBloqueo(tenantId)) === MOTIVO_ENVIO_APAGADO;
}

/**
 * CÓMO SE DOCUMENTA UNA VENTA DE ESTA CLÍNICA — defecto del 18/12.
 * ---------------------------------------------------------------------
 *
 * EL DEFECTO, con lo medido en la Clínica Demo: la caja intentaba emitir
 * una factura electrónica y el cobro de ₡1 356 fallaba entero con «La
 * facturación electrónica está bloqueada para esta clínica y no se
 * emitió nada: Arranque de diciembre de 2026…».
 *
 * La causa era una distinción que el código hacía y el negocio no:
 * `apagadoPorLaClinica` solo devuelve `true` cuando el motivo es
 * EXACTAMENTE el del interruptor. Con cualquier otro bloqueo --el de
 * arranque, puesto por la plataforma el 3/12-- la caja creía que sí
 * había que facturar, llamaba a la emisión, y la emisión la frenaba.
 *
 * Y había un tercer caso que no se miraba en ningún lado: el **módulo de
 * facturación apagado**. En la Demo está `deshabilitado` desde el 3/12.
 *
 * ---------------------------------------------------------------------
 * LA REGLA, dicha por Miguel el 18/12
 * ---------------------------------------------------------------------
 *
 * Si la clínica no puede o no quiere emitir --por el módulo, por un
 * bloqueo o por el interruptor--, **la venta se cobra igual** con un
 * documento interno: registra la venta, mueve la caja, descuenta el
 * inventario e imprime su tiquete. No se piden datos fiscales y no se
 * llama a la emisión.
 *
 * El motivo del bloqueo sigue importando --no es lo mismo «lo apagué yo»
 * que «falta el certificado»-- pero para QUIEN COBRA da igual: en los
 * tres casos la venta termina con documento interno. Por eso esta
 * función devuelve una decisión, y el motivo aparte.
 */
export interface ComoSeDocumenta {
  /** `electronico` llama a Hacienda; `interno` no lo intenta siquiera. */
  documento: "electronico" | "interno";
  /** Por qué no se emite. `null` cuando sí se emite. */
  porque: string | null;
  /** Para la pantalla: si tiene sentido pedir datos fiscales. */
  pideDatosFiscales: boolean;
}

export async function comoSeDocumentaLaVenta(tenantId: string): Promise<ComoSeDocumenta> {
  // EL MÓDULO PRIMERO: si está apagado, lo demás no importa --ni
  // siquiera hay pantallas de facturación-- y además es la respuesta
  // más barata.
  const hayModulo = await moduloHabilitado(pool, tenantId, "facturacion");
  if (!hayModulo) {
    return {
      documento: "interno",
      porque: "El módulo de facturación electrónica no está habilitado para esta clínica.",
      pideDatosFiscales: false,
    };
  }

  const motivo = await motivoDeBloqueo(tenantId);
  if (motivo !== null) {
    return { documento: "interno", porque: motivo, pideDatosFiscales: false };
  }

  return { documento: "electronico", porque: null, pideDatosFiscales: true };
}

/** Apaga el envío. Reusa el bloqueo: no hay una segunda bandera. */
export async function apagarEnvio(
  db: PoolClient,
  tenantId: string,
  personaId?: string | null
): Promise<void> {
  await bloquearEmision(db, tenantId, MOTIVO_ENVIO_APAGADO, personaId);
}

/**
 * Lo enciende.
 *
 * **NADA DE LO YA COBRADO SE MANDA HACIA ATRÁS.** El envío arranca desde
 * la venta siguiente, y es una decisión, no un descuido: los documentos
 * internos de la semana pasada corresponden a cobros que la clínica ya
 * registró en otro lado, y emitirlos ahora duplicaría el ingreso
 * declarado. Si alguno hay que facturar, se factura a mano y se sabe
 * cuál es.
 *
 * NO LEVANTA UN BLOQUEO DE LA PLATAFORMA: si el motivo es otro, este
 * interruptor no lo toca. Devuelve `false` para que la pantalla lo diga.
 */
export async function encenderEnvio(
  db: PoolClient,
  tenantId: string
): Promise<{ encendido: boolean; motivoQueQueda: string | null }> {
  const motivo = await motivoDeBloqueo(tenantId);
  if (motivo !== null && motivo !== MOTIVO_ENVIO_APAGADO) {
    return { encendido: false, motivoQueQueda: motivo };
  }
  await liberarEmision(db, tenantId);
  return { encendido: true, motivoQueQueda: null };
}
