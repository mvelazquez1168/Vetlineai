import { PoolClient } from "pg";
import { textoDeBeneficioCompleto } from "./beneficioDeReferido";
import { VersionDelPrograma, versiones } from "./programaVersiones";

// ---------------------------------------------------------------------
// COMPARAR DOS PROGRAMAS — punto 15.6
//
// «Año 1: 10 % a ambos» contra «año 2: grooming gratis». La pregunta de
// la clínica no es cuánto costó el programa, es CUÁL DE LOS DOS
// convino: y eso no se puede responder con una sola fila que se
// sobrescribe.
//
// ---------------------------------------------------------------------
// TRES NÚMEROS Y UNA ADVERTENCIA
// ---------------------------------------------------------------------
//
//   · **conversión** — de los referidos que entraron con esa versión,
//     cuántos llegaron a premiarse. Es lo único que mide si la promesa
//     convencía.
//   · **ventas generadas** — lo que facturaron esos referidos, en toda
//     su vida como clientes y no solo en la primera visita: el referido
//     que vuelve tres años es el valor del programa.
//   · **costo aplicado** — lo que la clínica resignó de verdad,
//     separando lo que aportó un patrocinador. Lo otorgado y no usado
//     no costó nada y no se suma acá.
//
// LA ADVERTENCIA: una versión abierta hace una semana tiene conversión
// baja **porque sus referidos todavía están dentro del plazo para
// calificar**, no porque la promesa sea mala. Se dice en la lectura,
// porque es el error de interpretación que este tablero invita a
// cometer.
// ---------------------------------------------------------------------

export interface FilaDeVersion {
  versionId: string;
  version: number;
  nombre: string | null;
  vigenteDesde: string;
  vigenteHasta: string | null;
  vigente: boolean;
  activo: boolean;
  promesa: string;
  registrados: number;
  premiados: number;
  pendientes: number;
  vencidos: number;
  conversionPct: number | null;
  ventasGeneradas: number;
  costoAplicado: number;
  costoDeLaClinica: number;
  aporteDePatrocinadores: number;
  /** Ventas por cada colón que costó. NULL si todavía no costó nada. */
  retorno: number | null;
  lectura: string;
}

const colones = (n: number) => `₡${Math.round(n).toLocaleString("es-CR")}`;

export async function tableroDeVersiones(
  db: PoolClient,
  tenantId: string
): Promise<FilaDeVersion[]> {
  const lista = await versiones(db, tenantId);
  if (lista.length === 0) return [];

  const ids = lista.map((v) => v.id);

  const conteos = await db.query<{
    version_id: string;
    registrados: number;
    premiados: number;
    pendientes: number;
    vencidos: number;
    ventas: string;
  }>(
    `SELECT r.version_id,
            count(*)::int AS registrados,
            count(*) FILTER (WHERE r.estado = 'premiado')::int AS premiados,
            count(*) FILTER (WHERE r.estado = 'pendiente')::int AS pendientes,
            count(*) FILTER (WHERE r.estado = 'vencido')::int AS vencidos,
            -- LAS VENTAS DE SUS REFERIDOS, DE TODA SU VIDA. El subselect
            -- va por referido y no por un JOIN al cobro porque un JOIN
            -- multiplicaría los conteos de arriba por la cantidad de
            -- cobros de cada cliente.
            COALESCE(sum((
              SELECT COALESCE(sum(co.total), 0)
                FROM vta_cuentas cu
                JOIN vta_cobros co ON co.cuenta_id = cu.id
               WHERE cu.tenant_id = r.tenant_id
                 AND cu.propietario_id = r.referido_id
                 AND co.anulado_en IS NULL AND co.estado = 'aplicado'
            )), 0)::numeric(14,2)::text AS ventas
       FROM fid_referidos r
      WHERE r.tenant_id = $1 AND r.version_id = ANY($2::uuid[])
      GROUP BY r.version_id`,
    [tenantId, ids]
  );

  const costos = await db.query<{
    version_id: string;
    costo: string;
    clinica: string;
    patrocinador: string;
  }>(
    `SELECT b.version_id,
            COALESCE(sum(b.monto_aplicado) FILTER (WHERE b.estado = 'aplicado'), 0)
              ::numeric(14,2)::text AS costo,
            COALESCE(sum(b.monto_aplicado)
              FILTER (WHERE b.estado = 'aplicado' AND b.aportado_por = 'clinica'), 0)
              ::numeric(14,2)::text AS clinica,
            COALESCE(sum(b.monto_aplicado)
              FILTER (WHERE b.estado = 'aplicado' AND b.aportado_por = 'patrocinador'), 0)
              ::numeric(14,2)::text AS patrocinador
       FROM fid_beneficios b
      WHERE b.tenant_id = $1 AND b.version_id = ANY($2::uuid[])
        AND b.rol IN ('refiere', 'referido')
      GROUP BY b.version_id`,
    [tenantId, ids]
  );

  const porId = new Map(conteos.rows.map((f) => [f.version_id, f]));
  const costoPorId = new Map(costos.rows.map((f) => [f.version_id, f]));

  return lista.map((v) => fila(v, porId.get(v.id), costoPorId.get(v.id)));
}

function fila(
  v: VersionDelPrograma,
  c:
    | {
        registrados: number;
        premiados: number;
        pendientes: number;
        vencidos: number;
        ventas: string;
      }
    | undefined,
  k: { costo: string; clinica: string; patrocinador: string } | undefined
): FilaDeVersion {
  const registrados = c?.registrados ?? 0;
  const premiados = c?.premiados ?? 0;
  const pendientes = c?.pendientes ?? 0;
  const ventas = Number(c?.ventas ?? 0);
  const costo = Number(k?.costo ?? 0);

  const promesa =
    `quien refiere: ${textoDeBeneficioCompleto(v.condiciones.beneficioRefiere)}; ` +
    `el referido: ${textoDeBeneficioCompleto(v.condiciones.beneficioReferido)}`;

  const conversion = registrados > 0 ? Math.round((premiados / registrados) * 1000) / 10 : null;

  const partes: string[] = [];
  if (registrados === 0) {
    partes.push("Ningún referido entró con esta versión.");
  } else {
    partes.push(
      `${premiados} de ${registrados} referidos se premiaron` +
        (conversion !== null ? ` (${conversion} %)` : "")
    );
    if (ventas > 0) partes.push(`facturaron ${colones(ventas)}`);
    if (costo > 0) partes.push(`y costó ${colones(costo)}`);
    else partes.push("y todavía no costó nada");
    if (pendientes > 0 && v.vigenteHasta === null) {
      partes.push(
        `${pendientes} siguen dentro del plazo para calificar, así que la conversión puede subir`
      );
    }
  }

  return {
    versionId: v.id,
    version: v.version,
    nombre: v.nombre,
    vigenteDesde: v.vigenteDesde,
    vigenteHasta: v.vigenteHasta,
    vigente: v.vigenteHasta === null,
    activo: v.activo,
    promesa,
    registrados,
    premiados,
    pendientes,
    vencidos: c?.vencidos ?? 0,
    conversionPct: conversion,
    ventasGeneradas: ventas,
    costoAplicado: costo,
    costoDeLaClinica: Number(k?.clinica ?? 0),
    aporteDePatrocinadores: Number(k?.patrocinador ?? 0),
    retorno: costo > 0 ? Math.round((ventas / costo) * 100) / 100 : null,
    lectura: `${partes.join(", ")}.`,
  };
}
