import { Pool, PoolClient } from "pg";

type EjecutorSql = Pool | PoolClient;

// ---------------------------------------------------------------------
// LAS CLÍNICAS INTERNAS — punto 8 de los ajustes del 2026-12-03.
//
// Una clínica interna es la que tiene un plan con `planes.interno`. No
// vence, no se cobra, no se suspende y no se bloquea. Hoy son dos:
// Medicavet —la clínica piloto, que no paga— y la de demostración del
// 21c.
//
// ---------------------------------------------------------------------
// UNA SOLA DEFINICIÓN, EN UN SOLO LUGAR
// ---------------------------------------------------------------------
//
// Son SEIS los procesos que tienen que saltearlas: el ciclo de crédito,
// el ciclo de cobro, el aviso de tarjeta por vencer, el fin de pruebas
// que abre la ventana de purga, y las dos transiciones manuales de
// suspender y bloquear.
//
// Si cada uno escribiera su propio `JOIN planes ... WHERE NOT interno`,
// el día que la condición cambie habría que acordarse de los seis. Por
// eso acá hay UNA constante con el SQL y UNA función para el caso de
// una sola clínica; nadie más escribe la condición.
//
// EL CONSUMO DE IA SÍ SE REGISTRA. Lo que no pasa es que la frenen: la
// plataforma necesita saber cuánto le cuesta Medicavet, y para eso hace
// falta medirla, no eximirla de la medición.
// ---------------------------------------------------------------------

/**
 * La condición, para meterla en un `WHERE` que ya tiene la suscripción
 * en un alias.
 *
 * Se usa como `AND ${NO_ES_INTERNA("s")}`, donde `s` es el alias de
 * `suscripciones`. Devuelve texto y no un parámetro porque es una
 * condición estructural, no un valor: no hay nada que escapar.
 */
export function NO_ES_INTERNA(aliasSuscripcion: string): string {
  return `NOT EXISTS (
    SELECT 1 FROM planes pl_int
     WHERE pl_int.id = ${aliasSuscripcion}.plan_id AND pl_int.interno = true
  )`;
}

/** La misma condición, en positivo, para los informes. */
export function ES_INTERNA(aliasSuscripcion: string): string {
  return `EXISTS (
    SELECT 1 FROM planes pl_int
     WHERE pl_int.id = ${aliasSuscripcion}.plan_id AND pl_int.interno = true
  )`;
}

/**
 * Si esta clínica es interna.
 *
 * Una clínica SIN suscripción —en modo de arranque, antes de asignarle
 * el plan— **no** es interna: es una clínica a medio configurar. La
 * diferencia importa porque los procesos que consultan esto ya la
 * saltean por otro motivo (no tienen fila de suscripción que procesar),
 * y decir que sí sería afirmar algo que nadie decidió.
 */
export async function esClinicaInterna(db: EjecutorSql, tenantId: string): Promise<boolean> {
  const r = await db.query<{ interno: boolean }>(
    `SELECT pl.interno
       FROM tenants t
       JOIN suscripciones s ON s.id = t.suscripcion_id
       JOIN planes pl ON pl.id = s.plan_id
      WHERE t.id = $1`,
    [tenantId]
  );
  return r.rows[0]?.interno === true;
}

/** El error que levantan las transiciones manuales. */
export class ClinicaInternaError extends Error {
  constructor(accion: string) {
    super(
      `No se puede ${accion} una clínica con plan interno. ` +
        `Su plan dice que no vence, no se cobra y no se suspende; si eso cambió, ` +
        `lo que hay que cambiar es el plan.`
    );
    this.name = "ClinicaInternaError";
  }
}
