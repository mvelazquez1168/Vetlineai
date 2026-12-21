// LA MISMA APLICACIÓN, CARGADA VARIAS VECES.
//
// Decisión de Miguel del 15/12 a las 21:01: «misma mascota, mismo tipo
// o serie o subtipo, misma fecha de aplicación = son duplicados, y se
// queda la que más datos tenga».
//
// Esto NO es la deduplicación de la carga. La carga ya deduplica por
// `origen_id` (el documento y la línea de donde salió), y eso funciona:
// lo que no preguntaba era si **esa aplicación** ya estaba, cuando viene
// de dos papeles distintos —la venta y el expediente, o dos líneas de la
// misma factura—. Esa pregunta la contesta `yaExisteLaAplicacion`, que
// la carga usa desde el 15/12 para no volver a traer lo que ya está.
//
// ---------------------------------------------------------------------
// LO QUE NO ES OBVIO Y COSTÓ ENCONTRAR
// ---------------------------------------------------------------------
//
// **Borrar la fila a secas se lleva por delante dos cosas que importan.**
// Cuatro tablas apuntan a `cuidados_preventivos` y todas con
// `ON DELETE CASCADE`:
//
//   · `notificacion_preventivos` — qué dosis entró en cada resumen que ya
//     se le mandó al dueño. Es el antirrepetido. En producción hay **211
//     filas** colgando de aplicaciones que la limpieza borraría: borrarlas
//     es volverle a escribir al dueño por una dosis que ya se le avisó.
//   · `preventivos_revision` — lo que la clínica decidió sobre ese
//     vencimiento (aceptarlo o sacarlo de la lista con su motivo). Son
//     **11 filas**: once decisiones de Fiorela que desaparecerían sin que
//     nada avise.
//
// Por eso la limpieza **mueve las referencias a la que se queda antes de
// borrar**, y no al revés. Cada tabla con su UNIQUE resuelto: si la
// sobreviviente ya tiene esa referencia, la de la duplicada sobra.
import type { PoolClient } from "pg";

export type Alcance = "todo" | "solo_vigentes";

export interface GrupoDuplicado {
  pacienteId: string;
  paciente: string;
  tipo: string;
  serie: string;
  fechaAplicacion: string;
  copias: number;
  sobrevivienteId: string;
  /** Las que sobran, en el orden en que se van a borrar. */
  sobran: Array<{
    id: string;
    datos: number;
    confianza: string | null;
    origenSistema: string | null;
    referencias: number;
  }>;
  vigente: boolean;
}

export interface ResumenLimpieza {
  grupos: number;
  filasEliminadas: number;
  mascotas: number;
  porTipo: Record<string, number>;
  referenciasMovidas: Record<string, number>;
  subtiposCompletados: number;
  aplicado: boolean;
}

/**
 * LAS TABLAS QUE APUNTAN A UNA APLICACIÓN.
 *
 * `clave` es lo que hace única a la fila **sin contar la aplicación**:
 * si la sobreviviente ya tiene una fila con esa misma clave, la de la
 * duplicada es la misma referencia dos veces y sobra.
 *
 * `null` quiere decir que no hay UNIQUE: se mueven todas.
 */
export const REFERENCIAS_A_LA_APLICACION: Array<{
  tabla: string;
  columna: string;
  clave: string[] | null;
}> = [
  { tabla: "notificaciones", columna: "cuidado_preventivo_id", clave: null },
  // UNIQUE (notificacion_id, cuidado_preventivo_id).
  { tabla: "notificacion_preventivos", columna: "cuidado_preventivo_id", clave: ["notificacion_id"] },
  // UNIQUE (tenant_id, cuidado_id): una revisión por vencimiento.
  { tabla: "preventivos_revision", columna: "cuidado_id", clave: ["tenant_id"] },
  { tabla: "cuidado_preventivo_enfermedades", columna: "cuidado_preventivo_id", clave: null },
];

/**
 * ¿YA ESTÁ ESTA APLICACIÓN?
 *
 * La pregunta que le faltaba a la carga. Se contesta con la MISMA
 * función que usa la vista (`prev_serie_de_aplicacion`, migración 306),
 * porque agrupar distinto que la vista sería considerar otra cosa.
 */
export async function yaExisteLaAplicacion(
  db: PoolClient,
  tenantId: string,
  a: {
    pacienteId: string;
    tipo: string;
    fechaAplicacion: string;
    vacuna?: string | null;
    subtipo?: string | null;
  }
): Promise<boolean> {
  const r = await db.query<{ n: string }>(
    `SELECT count(*)::text AS n
       FROM cuidados_preventivos cp
      WHERE cp.tenant_id = $1
        AND cp.paciente_id = $2
        AND cp.tipo = $3
        AND cp.fecha_aplicacion = $4::date
        AND prev_serie_de_aplicacion(cp.tipo, cp.vacuna, cp.subtipo_desparasitacion)
            = prev_serie_de_aplicacion($3, $5, $6)`,
    [tenantId, a.pacienteId, a.tipo, a.fechaAplicacion, a.vacuna ?? null, a.subtipo ?? null]
  );
  return Number(r.rows[0].n) > 0;
}

// EL ORDEN DE PREFERENCIA, en un solo lugar porque lo usan la consulta de
// los grupos y la limpieza, y tienen que elegir la misma fila.
//
//   1. la que más datos trae —es la regla de Miguel—;
//   2. a igualdad, la confirmada antes que la probable;
//   3. después, la que algo ya referencia: mover referencias es seguro,
//      pero no moverlas es gratis;
//   4. y al final el id, para que dos corridas elijan lo mismo.
const SE_QUEDA = `ORDER BY f.datos DESC, f.confirmada DESC, f.referencias DESC, f.id`;

const DATOS_QUE_TRAE = `
  ((cp.vacuna IS NOT NULL)::int + (cp.lote IS NOT NULL)::int
   + (cp.producto_desparasitacion IS NOT NULL)::int
   + (cp.subtipo_desparasitacion IS NOT NULL)::int
   + (cp.producto_id IS NOT NULL)::int + (cp.atencion_id IS NOT NULL)::int
   + (cp.lugar IS NOT NULL)::int + (cp.registrado_por IS NOT NULL)::int
   + (cp.confirmada_en IS NOT NULL)::int)`;

const REFERENCIAS_QUE_TIENE = REFERENCIAS_A_LA_APLICACION.map(
  (r) => `(SELECT count(*) FROM ${r.tabla} x WHERE x.${r.columna} = cp.id)`
).join(" + ");

const CONSULTA_DE_GRUPOS = `
  WITH filas AS (
    SELECT cp.id, cp.paciente_id, cp.tipo, cp.fecha_aplicacion,
           prev_serie_de_aplicacion(cp.tipo, cp.vacuna, cp.subtipo_desparasitacion) AS serie,
           cp.origen_sistema, cp.confianza,
           ${DATOS_QUE_TRAE} AS datos,
           (cp.confianza = 'confirmada')::int AS confirmada,
           (${REFERENCIAS_QUE_TIENE}) AS referencias
      FROM cuidados_preventivos cp
     WHERE cp.tenant_id = $1
  ),
  grupos AS (
    SELECT paciente_id, tipo, fecha_aplicacion, serie, count(*)::int AS copias
      FROM filas GROUP BY 1,2,3,4 HAVING count(*) > 1
  )
  SELECT f.id, f.paciente_id, f.tipo, f.fecha_aplicacion::text AS fecha_aplicacion,
         f.serie, f.origen_sistema, f.confianza, f.datos::int AS datos,
         f.referencias::int AS referencias, g.copias,
         pa.nombre AS paciente,
         EXISTS (SELECT 1 FROM preventivos_vigentes pv WHERE pv.id = f.id) AS vigente,
         row_number() OVER (
           PARTITION BY f.paciente_id, f.tipo, f.fecha_aplicacion, f.serie
           ${SE_QUEDA}
         ) AS puesto
    FROM filas f
    JOIN grupos g USING (paciente_id, tipo, fecha_aplicacion, serie)
    JOIN pacientes pa ON pa.id = f.paciente_id
   ORDER BY f.paciente_id, f.tipo, f.fecha_aplicacion, f.serie, puesto`;

/** Los grupos de duplicados, con cuál se queda y cuáles sobran. */
export async function gruposDeDuplicados(
  db: PoolClient,
  tenantId: string,
  o: { alcance?: Alcance } = {}
): Promise<GrupoDuplicado[]> {
  const r = await db.query<{
    id: string;
    paciente_id: string;
    paciente: string;
    tipo: string;
    fecha_aplicacion: string;
    serie: string;
    origen_sistema: string | null;
    confianza: string | null;
    datos: number;
    referencias: number;
    copias: number;
    vigente: boolean;
    puesto: string;
  }>(CONSULTA_DE_GRUPOS, [tenantId]);

  const porClave = new Map<string, GrupoDuplicado>();
  for (const f of r.rows) {
    const clave = `${f.paciente_id}|${f.tipo}|${f.fecha_aplicacion}|${f.serie}`;
    if (Number(f.puesto) === 1) {
      porClave.set(clave, {
        pacienteId: f.paciente_id,
        paciente: f.paciente,
        tipo: f.tipo,
        serie: f.serie,
        fechaAplicacion: f.fecha_aplicacion,
        copias: f.copias,
        sobrevivienteId: f.id,
        sobran: [],
        // EL GRUPO ES VIGENTE SI LA QUE SE QUEDA LO ES: es la única que
        // va a seguir existiendo, y por lo tanto la única que el aviso
        // y la ficha van a mirar.
        vigente: f.vigente,
      });
      continue;
    }
    const g = porClave.get(clave);
    if (!g) continue;
    g.sobran.push({
      id: f.id,
      datos: f.datos,
      confianza: f.confianza,
      origenSistema: f.origen_sistema,
      referencias: f.referencias,
    });
  }

  const todos = [...porClave.values()];
  return o.alcance === "solo_vigentes" ? todos.filter((g) => g.vigente) : todos;
}

/**
 * LAS DESPARASITACIONES SIN SUBTIPO.
 *
 * Sin subtipo, la serie de la aplicación es la cadena vacía: no es
 * «interna» ni «externa», es una tercera cosa que no existe. La vista no
 * la deja superar a ninguna interna anterior, así que el dueño sigue
 * recibiendo el aviso de una desparasitación que le pusieron.
 *
 * Miguel pidió el 15/12 que las del 11/12 pasen a `interna` **antes** de
 * agrupar, porque hasta que no tengan subtipo no se agrupan con nada.
 */
export async function completarSubtipoFaltante(
  db: PoolClient,
  tenantId: string,
  o: { aplicar: boolean }
): Promise<{ filas: number; detalle: Array<{ id: string; paciente: string; fecha: string }> }> {
  const r = await db.query<{ id: string; paciente: string; fecha: string }>(
    `SELECT cp.id, pa.nombre AS paciente, cp.fecha_aplicacion::text AS fecha
       FROM cuidados_preventivos cp
       JOIN pacientes pa ON pa.id = cp.paciente_id
      WHERE cp.tenant_id = $1 AND cp.tipo = 'desparasitacion'
        AND (cp.subtipo_desparasitacion IS NULL OR btrim(cp.subtipo_desparasitacion) = '')
      ORDER BY cp.fecha_aplicacion, pa.nombre`,
    [tenantId]
  );
  if (o.aplicar && (r.rowCount ?? 0) > 0) {
    await db.query(
      `UPDATE cuidados_preventivos SET subtipo_desparasitacion = 'interna'
        WHERE tenant_id = $1 AND tipo = 'desparasitacion'
          AND (subtipo_desparasitacion IS NULL OR btrim(subtipo_desparasitacion) = '')`,
      [tenantId]
    );
  }
  return { filas: r.rowCount ?? 0, detalle: r.rows };
}

/**
 * LA LIMPIEZA.
 *
 * Con `aplicar: false` no escribe nada y devuelve exactamente lo que
 * haría. Con `aplicar: true` mueve las referencias, escribe la auditoría
 * y recién entonces borra.
 *
 * Todo en la transacción de quien llama: si algo falla a la mitad, no
 * queda media mascota limpia.
 */
export async function limpiarDuplicados(
  db: PoolClient,
  tenantId: string,
  o: { aplicar: boolean; alcance?: Alcance; personaId?: string | null }
): Promise<ResumenLimpieza> {
  const subtipos = await completarSubtipoFaltante(db, tenantId, { aplicar: o.aplicar });

  const grupos = await gruposDeDuplicados(db, tenantId, { alcance: o.alcance });
  const porTipo: Record<string, number> = {};
  const referenciasMovidas: Record<string, number> = {};
  const mascotas = new Set<string>();
  let filasEliminadas = 0;

  for (const g of grupos) {
    mascotas.add(g.pacienteId);
    for (const s of g.sobran) {
      filasEliminadas += 1;
      porTipo[g.tipo] = (porTipo[g.tipo] ?? 0) + 1;
      if (!o.aplicar) continue;

      // 1. LAS REFERENCIAS, A LA QUE SE QUEDA. Antes de borrar: después
      //    ya no hay qué mover porque el CASCADE se las llevó.
      const movidas: Record<string, number> = {};
      for (const ref of REFERENCIAS_A_LA_APLICACION) {
        const noChoca = ref.clave
          ? `AND NOT EXISTS (SELECT 1 FROM ${ref.tabla} y
                              WHERE y.${ref.columna} = $2
                                ${ref.clave.map((c) => `AND y.${c} = ${ref.tabla}.${c}`).join(" ")})`
          : "";
        const m = await db.query(
          `UPDATE ${ref.tabla} SET ${ref.columna} = $2
            WHERE ${ref.columna} = $1 ${noChoca}`,
          [s.id, g.sobrevivienteId]
        );
        if (m.rowCount) {
          movidas[ref.tabla] = m.rowCount;
          referenciasMovidas[ref.tabla] = (referenciasMovidas[ref.tabla] ?? 0) + m.rowCount;
        }
      }

      // 2. LA FILA COMPLETA, A LA AUDITORÍA. `to_jsonb(cp)` y no una
      //    lista de columnas: una columna nueva entra sola.
      await db.query(
        `INSERT INTO preventivos_eliminados
           (tenant_id, cuidado_id, sobreviviente_id, paciente_id, tipo, serie,
            fecha_aplicacion, referencias, fila, eliminado_por)
         SELECT $1, cp.id, $2, cp.paciente_id, cp.tipo, $3, cp.fecha_aplicacion,
                $4::jsonb, to_jsonb(cp), $5
           FROM cuidados_preventivos cp
          WHERE cp.id = $6`,
        [tenantId, g.sobrevivienteId, g.serie, JSON.stringify(movidas), o.personaId ?? null, s.id]
      );

      // 3. Y RECIÉN AHORA.
      await db.query(`DELETE FROM cuidados_preventivos WHERE tenant_id = $1 AND id = $2`, [
        tenantId,
        s.id,
      ]);
    }
  }

  return {
    grupos: grupos.length,
    filasEliminadas,
    mascotas: mascotas.size,
    porTipo,
    referenciasMovidas,
    subtiposCompletados: subtipos.filas,
    aplicado: o.aplicar,
  };
}
