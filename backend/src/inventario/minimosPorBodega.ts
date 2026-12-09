import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// «REPONER DESDE» EN VEZ DE COMPRAR — cola C, punto 20
// ---------------------------------------------------------------------
//
// El mínimo por producto decide una COMPRA y se compara contra el total
// de la clínica. El mínimo por bodega decide un TRASLADO. Ver el
// encabezado de la migración 277, que es donde está el argumento
// completo y la compatibilidad con Multisede.
//
// Lo que esto resuelve, dicho con el caso: el quirófano se queda sin
// gasas un martes a las tres mientras hay cuatro paquetes en la
// farmacia. Con un solo mínimo total eso no dispara nada —la clínica
// tiene de sobra— y cuando dispara propone comprar, que es la respuesta
// equivocada.
// ---------------------------------------------------------------------

export interface MinimoDeBodega {
  productoId: string;
  producto: string;
  bodegaId: string;
  bodega: string;
  unidadBase: string;
  minimo: string;
  existencia: string;
}

/**
 * Los mínimos definidos, con la existencia de esa bodega al lado.
 *
 * Trae SOLO los pares que tienen un mínimo escrito: una lista de todos
 * los productos por todas las bodegas serían 1 409 × 4 filas de las
 * cuales interesan diez.
 */
export async function minimosPorBodega(
  db: PoolClient,
  opciones: { bodegaId?: string; productoId?: string } = {}
): Promise<MinimoDeBodega[]> {
  const r = await db.query<MinimoDeBodega>(
    `SELECT m.producto_id AS "productoId", p.nombre AS producto,
            m.bodega_id AS "bodegaId", b.nombre AS bodega,
            p.unidad_base AS "unidadBase",
            m.minimo::text AS minimo,
            COALESCE((
              SELECT sum(l.cantidad) FROM inv_lotes l
               WHERE l.producto_id = m.producto_id AND l.bodega_id = m.bodega_id
            ), 0)::text AS existencia
       FROM inv_minimos_bodega m
       JOIN inv_productos p ON p.id = m.producto_id
       JOIN inv_bodegas b ON b.id = m.bodega_id
      WHERE ($1::uuid IS NULL OR m.bodega_id = $1::uuid)
        AND ($2::uuid IS NULL OR m.producto_id = $2::uuid)
      ORDER BY b.nombre, p.nombre`,
    [opciones.bodegaId ?? null, opciones.productoId ?? null]
  );
  return r.rows;
}

/**
 * Fija el mínimo de un producto en una bodega.
 *
 * `null` lo BORRA, y eso es distinto de poner cero: cero significa «acá
 * no hace falta tener» —el quirófano no necesita alimento— y borrarlo
 * significa «acá no se controla». Sin la diferencia, no habría forma de
 * sacar un producto de la lista de control.
 */
export async function fijarMinimoDeBodega(
  db: PoolClient,
  tenantId: string,
  datos: { productoId: string; bodegaId: string; minimo: number | null; personaId?: string | null }
): Promise<void> {
  if (datos.minimo === null) {
    await db.query(
      `DELETE FROM inv_minimos_bodega
        WHERE tenant_id = $1 AND producto_id = $2 AND bodega_id = $3`,
      [tenantId, datos.productoId, datos.bodegaId]
    );
    return;
  }
  if (!Number.isFinite(datos.minimo) || datos.minimo < 0) {
    throw new Error("El mínimo no puede ser negativo.");
  }
  await db.query(
    `INSERT INTO inv_minimos_bodega
       (tenant_id, producto_id, bodega_id, minimo, actualizado_por)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (tenant_id, producto_id, bodega_id)
       DO UPDATE SET minimo = EXCLUDED.minimo,
                     actualizado_en = now(),
                     actualizado_por = EXCLUDED.actualizado_por`,
    [tenantId, datos.productoId, datos.bodegaId, datos.minimo, datos.personaId ?? null]
  );
}

export interface SugerenciaDeTraslado {
  productoId: string;
  producto: string;
  unidadBase: string;
  /** La bodega que está corta. */
  destinoId: string;
  destino: string;
  existenciaDestino: string;
  minimoDestino: string;
  falta: string;
  /** De dónde se puede sacar. */
  origenId: string;
  origen: string;
  existenciaOrigen: string;
  minimoOrigen: string;
  /** Cuánto se puede mover sin dejar al origen bajo SU mínimo. */
  sugerido: string;
  /**
   * Si moviendo todo lo que el origen puede dar igual no alcanza. La
   * pantalla lo dice en vez de sugerir un traslado que no resuelve.
   */
  alcanzaSolo: boolean;
}

/**
 * QUÉ SE PUEDE REPONER MOVIENDO, SIN COMPRAR.
 *
 * Por cada bodega bajo su mínimo, busca otra bodega del mismo producto
 * que tenga de sobra —existencia por encima de SU propio mínimo— y
 * propone mover lo que falta, o lo que el origen pueda dar.
 *
 * ---------------------------------------------------------------------
 * EL ORIGEN NO QUEDA BAJO SU MÍNIMO
 * ---------------------------------------------------------------------
 *
 * Es la regla que hace que la sugerencia se pueda obedecer sin pensar:
 * mover de la farmacia al quirófano hasta dejar a la farmacia corta
 * sería cambiar un problema de lugar y generar la sugerencia inversa
 * mañana. Si el excedente no alcanza, se dice (`alcanzaSolo: false`) y
 * la decisión de comprar queda donde corresponde.
 *
 * UNA BODEGA SIN MÍNIMO ESCRITO cuenta como mínimo cero, así que todo
 * lo que tenga es excedente. Es lo correcto: nadie dijo que ahí haga
 * falta tener nada.
 */
export async function sugerenciasDeTraslado(
  db: PoolClient,
  limite = 50
): Promise<SugerenciaDeTraslado[]> {
  const r = await db.query<{
    producto_id: string;
    producto: string;
    unidad_base: string;
    destino_id: string;
    destino: string;
    existencia_destino: string;
    minimo_destino: string;
    falta: string;
    origen_id: string;
    origen: string;
    existencia_origen: string;
    minimo_origen: string;
    disponible_origen: string;
  }>(
    `WITH existencias AS (
       -- La existencia de cada producto en cada bodega donde tiene algo
       -- o tiene un minimo escrito.
       SELECT p.id AS producto_id, p.nombre AS producto, p.unidad_base,
              b.id AS bodega_id, b.nombre AS bodega,
              COALESCE((
                SELECT sum(l.cantidad) FROM inv_lotes l
                 WHERE l.producto_id = p.id AND l.bodega_id = b.id
              ), 0) AS existencia,
              COALESCE((
                SELECT mb.minimo FROM inv_minimos_bodega mb
                 WHERE mb.producto_id = p.id AND mb.bodega_id = b.id
              ), 0) AS minimo
         FROM inv_productos p
         CROSS JOIN inv_bodegas b
        WHERE p.activo
          AND EXISTS (
            SELECT 1 FROM inv_minimos_bodega mb WHERE mb.producto_id = p.id
          )
     ),
     cortas AS (
       SELECT * FROM existencias WHERE existencia < minimo
     ),
     sobrantes AS (
       SELECT * FROM existencias WHERE existencia > minimo
     )
     SELECT c.producto_id, c.producto, c.unidad_base,
            c.bodega_id AS destino_id, c.bodega AS destino,
            c.existencia::text AS existencia_destino,
            c.minimo::text AS minimo_destino,
            (c.minimo - c.existencia)::text AS falta,
            s.bodega_id AS origen_id, s.bodega AS origen,
            s.existencia::text AS existencia_origen,
            s.minimo::text AS minimo_origen,
            (s.existencia - s.minimo)::text AS disponible_origen
       FROM cortas c
       JOIN sobrantes s
         ON s.producto_id = c.producto_id AND s.bodega_id <> c.bodega_id
      -- EL ORIGEN CON MAS EXCEDENTE PRIMERO: si hay dos que pueden dar,
      -- se saca del que menos lo necesita.
      ORDER BY (c.minimo - c.existencia) DESC, (s.existencia - s.minimo) DESC
      LIMIT $1`,
    [limite * 4]
  );

  // UNA SUGERENCIA POR BODEGA CORTA, no una por cada origen posible: la
  // pantalla tiene que decir qué hacer, no ofrecer un menú de cuatro
  // formas de hacer lo mismo. Se queda el primer origen, que por el
  // ORDER BY es el que tiene mas excedente.
  const vistas = new Set<string>();
  const salida: SugerenciaDeTraslado[] = [];
  for (const f of r.rows) {
    const clave = `${f.producto_id}|${f.destino_id}`;
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    const falta = Number(f.falta);
    const disponible = Number(f.disponible_origen);
    salida.push({
      productoId: f.producto_id,
      producto: f.producto,
      unidadBase: f.unidad_base,
      destinoId: f.destino_id,
      destino: f.destino,
      existenciaDestino: f.existencia_destino,
      minimoDestino: f.minimo_destino,
      falta: f.falta,
      origenId: f.origen_id,
      origen: f.origen,
      existenciaOrigen: f.existencia_origen,
      minimoOrigen: f.minimo_origen,
      sugerido: String(Math.min(falta, disponible)),
      alcanzaSolo: disponible >= falta,
    });
    if (salida.length >= limite) break;
  }
  return salida;
}
