import { PoolClient } from "pg";

// ---------------------------------------------------------------------
// EL BUSCADOR DEL CATÁLOGO DE LA CAJA — defecto del 2026-12-24.
//
// ---------------------------------------------------------------------
// QUÉ PASABA
// ---------------------------------------------------------------------
//
// Fiorela no podía cobrar «CANIS FULL 11-25KG». El producto existe, está
// activo y tiene 1 004 de existencia: lo que pasaba es que la pantalla
// de cobro pedía `productos({ porPagina: 100 })` **sin término de
// búsqueda** y después filtraba esas cien filas en memoria. Medicavet
// tiene **1 409 productos**, y «CANIS FULL 11-25KG» es el 202 por orden
// alfabético.
//
// O sea: de 1 409 productos, la caja solo podía cobrar 100. Los otros
// 1 309 no existían para el buscador, y no había ningún aviso — el
// cajero escribía el nombre correcto y la lista salía vacía.
//
// ---------------------------------------------------------------------
// POR QUÉ UN SOLO ENDPOINT PARA LAS TRES COSAS
// ---------------------------------------------------------------------
//
// La caja no busca «un producto»: busca lo que el cliente se lleva, que
// puede ser un producto, un servicio o un paquete. Con tres llamadas la
// pantalla tendría que ordenar y recortar el resultado combinado por su
// cuenta —que es justo lo que se está quitando— y con el cliente
// enfrente son tres esperas en vez de una.
//
// EL LÍMITE SE INFORMA, NO SE ESCONDE. `hay` dice cuántos coinciden de
// verdad: si son más de los que caben, la pantalla lo dice. Una lista
// recortada en silencio es exactamente el defecto que esto corrige.
// ---------------------------------------------------------------------

export interface LoteDisponible {
  id: string;
  numero: string;
  cantidad: number;
  vence: string | null;
}

export type HallazgoDelCatalogo =
  | {
      tipo: "producto";
      /** El id de la PRESENTACIÓN: es lo que se carga a la cuenta. */
      id: string;
      titulo: string;
      detalle: string;
      precio: number | null;
      existencia: number;
      unidad: string;
      factor: number;
      esControlado: boolean;
      lotes: LoteDisponible[];
    }
  | { tipo: "servicio"; id: string; titulo: string; detalle: string; precio: number }
  | { tipo: "paquete"; id: string; titulo: string; detalle: string; precio: number };

export interface ResultadoDelCatalogo {
  hallazgos: HallazgoDelCatalogo[];
  /** Cuántos coinciden en total, para poder decir que hay más. */
  hay: number;
  /** Cuántos se devolvieron. */
  mostrados: number;
}

/** Cuántos resultados caben en la lista del mostrador sin estorbar. */
const TOPE = 25;

/**
 * Busca en el catálogo vendible: productos, servicios y paquetes.
 *
 * El término entra por nombre, por código y **por código de barras** —el
 * lector escribe en el mismo campo, así que tiene que encontrar por ahí
 * sin que nadie cambie de modo—.
 */
export async function buscarCatalogo(
  db: PoolClient,
  q: string,
  opciones: { bodegaId?: string | null } = {}
): Promise<ResultadoDelCatalogo> {
  const termino = q.trim();
  if (termino.length < 2) return { hallazgos: [], hay: 0, mostrados: 0 };

  // ------------------------------------------------------------------
  // PRODUCTOS, por presentación vendible.
  //
  // El orden pone primero lo que coincide por CÓDIGO DE BARRAS: si el
  // lector disparó, eso es exactamente lo que el cajero tiene en la
  // mano y no hay nada que elegir.
  // ------------------------------------------------------------------
  const productos = await db.query<{
    presentacion_id: string;
    producto_id: string;
    producto: string;
    presentacion: string;
    precio: string | null;
    factor: string;
    unidad: string;
    existencia: string;
    es_controlado: boolean;
    exacto: boolean;
    total: string;
  }>(
    `WITH coincide AS (
       SELECT pr.id AS presentacion_id, p.id AS producto_id, p.nombre AS producto,
              pr.nombre AS presentacion, pr.precio_venta::text AS precio,
              pr.factor::text AS factor, p.unidad_base AS unidad,
              COALESCE((SELECT sum(l.cantidad) FROM inv_lotes l
                         WHERE l.producto_id = p.id
                           AND ($2::uuid IS NULL OR l.bodega_id = $2::uuid)), 0)::text AS existencia,
              p.sustancia_controlada_id IS NOT NULL AS es_controlado,
              (pr.codigo_barras = $1 OR pr.codigo_interno = $1 OR p.codigo = $1) AS exacto
         FROM inv_presentaciones pr
         JOIN inv_productos p ON p.id = pr.producto_id
        WHERE p.activo AND pr.activo AND pr.para_venta
          AND (
            inmutable_unaccent(lower(p.nombre)) ILIKE '%' || inmutable_unaccent(lower($1)) || '%'
            OR inmutable_unaccent(lower(pr.nombre)) ILIKE '%' || inmutable_unaccent(lower($1)) || '%'
            OR p.codigo ILIKE $1 || '%'
            OR pr.codigo_barras = $1
            OR pr.codigo_interno ILIKE $1 || '%'
          )
     )
     SELECT *, (SELECT count(*)::text FROM coincide) AS total
       FROM coincide
      ORDER BY exacto DESC, producto, presentacion
      LIMIT ${TOPE}`,
    [termino, opciones.bodegaId ?? null]
  );

  // LOS LOTES, SOLO DE LO QUE SE DEVUELVE. Pedirlos de todo el catálogo
  // sería traer miles de filas para mostrar veinticinco.
  const idsProducto = [...new Set(productos.rows.map((f) => f.producto_id))];
  const lotes = idsProducto.length
    ? await db.query<{
        producto_id: string;
        id: string;
        numero: string;
        cantidad: string;
        vencimiento: string | null;
      }>(
        `SELECT producto_id, id, numero, cantidad::text, vencimiento::text
           FROM inv_lotes
          WHERE producto_id = ANY($1::uuid[]) AND cantidad > 0
            AND ($2::uuid IS NULL OR bodega_id = $2::uuid)
          ORDER BY vencimiento NULLS LAST`,
        [idsProducto, opciones.bodegaId ?? null]
      )
    : { rows: [] as Array<{ producto_id: string; id: string; numero: string; cantidad: string; vencimiento: string | null }> };

  const lotesPorProducto = new Map<string, LoteDisponible[]>();
  for (const l of lotes.rows) {
    const lista = lotesPorProducto.get(l.producto_id) ?? [];
    lista.push({
      id: l.id,
      numero: l.numero,
      cantidad: Number(l.cantidad),
      vence: l.vencimiento,
    });
    lotesPorProducto.set(l.producto_id, lista);
  }

  // ------------------------------------------------------------------
  const servicios = await db.query<{
    id: string;
    nombre: string;
    codigo: string;
    precio: string;
    linea_negocio: string | null;
    duracion_min: number | null;
    total: string;
  }>(
    `WITH coincide AS (
       SELECT s.id, s.nombre, s.codigo, s.precio::text, s.linea_negocio, s.duracion_min
         FROM inv_servicios s
        WHERE s.activo
          AND (inmutable_unaccent(lower(s.nombre)) ILIKE '%' || inmutable_unaccent(lower($1)) || '%'
               OR s.codigo ILIKE $1 || '%')
     )
     SELECT *, (SELECT count(*)::text FROM coincide) AS total
       FROM coincide ORDER BY nombre LIMIT ${TOPE}`,
    [termino]
  );

  const paquetes = await db.query<{
    id: string;
    nombre: string;
    precio: string;
    total: string;
  }>(
    `WITH coincide AS (
       SELECT pl.id, pl.nombre, pl.precio::text
         FROM fid_paquete_plantillas pl
        WHERE pl.vigente
          AND (inmutable_unaccent(lower(pl.nombre)) ILIKE '%' || inmutable_unaccent(lower($1)) || '%'
               OR pl.codigo ILIKE $1 || '%')
     )
     SELECT *, (SELECT count(*)::text FROM coincide) AS total
       FROM coincide ORDER BY nombre LIMIT ${TOPE}`,
    [termino]
  );

  const hallazgos: HallazgoDelCatalogo[] = [
    // EL ORDEN IMPORTA: primero los productos, que es lo que más se
    // cobra en un mostrador y lo que llega por el lector de códigos.
    ...productos.rows.map((f): HallazgoDelCatalogo => {
      const existencia = Number(f.existencia);
      return {
        tipo: "producto",
        id: f.presentacion_id,
        titulo: `${f.producto} — ${f.presentacion}`,
        detalle: `hay ${existencia} ${f.unidad}${existencia <= 0 ? " · SIN EXISTENCIA" : ""}`,
        precio: f.precio === null ? null : Number(f.precio),
        existencia,
        unidad: f.unidad,
        factor: Number(f.factor),
        esControlado: f.es_controlado,
        lotes: lotesPorProducto.get(f.producto_id) ?? [],
      };
    }),
    ...servicios.rows.map((f): HallazgoDelCatalogo => ({
      tipo: "servicio",
      id: f.id,
      titulo: f.nombre,
      detalle: `servicio${f.linea_negocio ? ` · ${f.linea_negocio}` : ""}${
        f.duracion_min ? ` · ${f.duracion_min} min` : ""
      }`,
      precio: Number(f.precio),
    })),
    ...paquetes.rows.map((f): HallazgoDelCatalogo => ({
      tipo: "paquete",
      id: f.id,
      titulo: f.nombre,
      detalle: "paquete prepagado · hay que elegir la mascota",
      precio: Number(f.precio),
    })),
  ];

  const hay =
    Number(productos.rows[0]?.total ?? 0) +
    Number(servicios.rows[0]?.total ?? 0) +
    Number(paquetes.rows[0]?.total ?? 0);

  return { hallazgos, hay, mostrados: hallazgos.length };
}
