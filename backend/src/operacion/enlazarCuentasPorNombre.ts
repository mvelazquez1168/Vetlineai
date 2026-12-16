import { PoolClient } from "pg";
import { NOMBRE_NORMALIZADO } from "../ventas/clienteDeLaCuenta";

// ---------------------------------------------------------------------
// EL RELLENO: LAS CUENTAS QUE YA ESTÁN CARGADAS Y NO TIENEN CLIENTE
// Migración 300, decisión de Miguel del 15 de diciembre.
// ---------------------------------------------------------------------
//
// Medido en producción antes de tocar nada: 24 336 cuentas con nombre y
// sin `propietario_id`. La regla es la de `ventas/clienteDeLaCuenta.ts`
// —exacta y única— y acá se aplica EN BLOQUE, no fila por fila: son
// miles, y una consulta por cuenta serían miles de viajes a la base
// mientras la clínica atiende.
//
// ---------------------------------------------------------------------
// EN SECO PRIMERO, SIEMPRE
// ---------------------------------------------------------------------
//
// `escribir: false` cuenta exactamente lo mismo que escribiría y no toca
// nada. Es la corrida que se lee ANTES de aprobar, y es la que produce
// los números del informe.
//
// ---------------------------------------------------------------------
// LA AUDITORÍA NO ES OPCIONAL
// ---------------------------------------------------------------------
//
// Cada enlace deja su fila en `vta_cuentas_enlace_auditoria` con el
// nombre que había y la corrida, para poder revertir sin adivinar:
//
//     UPDATE vta_cuentas c SET propietario_id = NULL
//       FROM vta_cuentas_enlace_auditoria a
//      WHERE a.cuenta_id = c.id AND a.corrida = '<la corrida>';
// ---------------------------------------------------------------------

export interface ResultadoDelEnlace {
  corrida: string;
  /** Cuentas con nombre y sin enlace, antes de empezar. */
  candidatas: number;
  /** Las que se enlazaron (o se enlazarían, en seco). */
  enlazadas: number;
  /** Las que quedan sin enlazar, con el porqué. */
  sinCandidato: number;
  variosCandidatos: number;
  escribio: boolean;
}

/**
 * Enlaza las cuentas de UNA clínica. El tenant va explícito —no se
 * recorre la base entera— porque los números de Medicavet y los de la
 * demo tienen que poder leerse por separado.
 */
export async function enlazarCuentasPorNombre(
  db: PoolClient,
  tenantId: string,
  opciones: { escribir: boolean; corrida: string }
): Promise<ResultadoDelEnlace> {
  // LAS CANDIDATAS: con nombre, sin enlace. Nada más. Una cuenta sin
  // nombre no tiene por dónde empezar y una ya enlazada no se toca
  // —reasignar un cliente ya puesto sería pisar una decisión humana—.
  const base = `
    FROM vta_cuentas c
   WHERE c.tenant_id = $1
     AND c.propietario_id IS NULL
     AND btrim(COALESCE(c.cliente_nombre, '')) <> ''`;

  const candidatas = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n ${base}`,
    [tenantId]
  );

  // EL CRUCE, EN UNA SOLA CONSULTA. `count(*) OVER (PARTITION BY ...)` es
  // lo que implementa «única»: cuenta cuántos propietarios comparten el
  // nombre normalizado, y después se queda solo con los que tienen uno.
  const cruce = `
    WITH candidatas AS (
      SELECT c.id, c.numero, c.cliente_nombre,
             ${NOMBRE_NORMALIZADO("c.cliente_nombre")} AS clave
        ${base}
    ),
    duenos AS (
      SELECT p.id, p.nombre, ${NOMBRE_NORMALIZADO("p.nombre")} AS clave
        FROM propietarios p
       WHERE p.tenant_id = $1 AND p.unificado_hacia_id IS NULL
    ),
    conteo AS (
      SELECT clave, count(*)::int AS cuantos, min(id::text) AS unico_id,
             min(nombre) AS unico_nombre
        FROM duenos GROUP BY clave
    )
    SELECT ca.id AS cuenta_id, ca.numero, ca.cliente_nombre,
           co.cuantos, co.unico_id, co.unico_nombre
      FROM candidatas ca
      LEFT JOIN conteo co ON co.clave = ca.clave`;

  const filas = await db.query<{
    cuenta_id: string;
    numero: number;
    cliente_nombre: string;
    cuantos: number | null;
    unico_id: string | null;
    unico_nombre: string | null;
  }>(cruce, [tenantId]);

  const aEnlazar = filas.rows.filter((f) => f.cuantos === 1 && f.unico_id);
  const sinCandidato = filas.rows.filter((f) => f.cuantos === null).length;
  const variosCandidatos = filas.rows.filter((f) => (f.cuantos ?? 0) > 1).length;

  if (opciones.escribir && aEnlazar.length > 0) {
    // LA AUDITORÍA PRIMERO Y EL ENLACE DESPUÉS, en la misma transacción
    // del llamador. Al revés, una caída entre las dos dejaría cuentas
    // enlazadas sin forma de revertirlas.
    for (const f of aEnlazar) {
      await db.query(
        `INSERT INTO vta_cuentas_enlace_auditoria
           (tenant_id, cuenta_id, numero, cliente_nombre_original,
            propietario_asignado_id, propietario_nombre, corrida)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          tenantId,
          f.cuenta_id,
          f.numero,
          f.cliente_nombre,
          f.unico_id,
          f.unico_nombre,
          opciones.corrida,
        ]
      );
      await db.query(
        `UPDATE vta_cuentas SET propietario_id = $2 WHERE id = $1 AND propietario_id IS NULL`,
        [f.cuenta_id, f.unico_id]
      );
    }
  }

  return {
    corrida: opciones.corrida,
    candidatas: Number(candidatas.rows[0].n),
    enlazadas: aEnlazar.length,
    sinCandidato,
    variosCandidatos,
    escribio: opciones.escribir,
  };
}
