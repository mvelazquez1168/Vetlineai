import type { PoolClient } from "pg";

// ---------------------------------------------------------------------
// BUSCAR UN PRODUCTO PARA COMPRARLO
//
// Lo usan la compra de urgencia y la edición de una orden. Vive en un
// módulo y no dentro de la ruta por una razón concreta: **la consulta
// estaba mal y nadie lo vio**. Nombraba `inv_productos.codigo_interno` y
// `inv_productos.codigo_barras`, que no existen —son columnas de la
// PRESENTACIÓN—, así que la base contestaba 42703 en cada búsqueda y el
// buscador quedaba siempre vacío. El navegador lo mostró; el verificador
// no podía verlo porque no había nada que importar.
//
// Ahora el verificador llama a esta función, y si alguien vuelve a
// escribir una columna que no existe, la cadena lo dice antes de
// desplegar.
// ---------------------------------------------------------------------

/** Mínimo de letras para buscar: con una, el catálogo entero. */
export const MINIMO_LETRAS = 2;

export interface ProductoParaComprar {
  productoId: string;
  presentacionId: string;
  nombre: string;
  presentacion: string;
  ultimoCosto: number | null;
}

export async function buscarProductosParaComprar(
  db: PoolClient,
  texto: string
): Promise<ProductoParaComprar[]> {
  const q = texto.trim();
  if (q.length < MINIMO_LETRAS) return [];
  const r = await db.query<{
    producto_id: string;
    presentacion_id: string;
    nombre: string;
    presentacion: string;
    ultimo_costo: string | null;
  }>(
    `SELECT p.id AS producto_id, pres.id AS presentacion_id, p.nombre,
            pres.nombre AS presentacion,
            -- LO ÚLTIMO QUE SE PAGÓ, sacado de la entrada misma.
            --
            -- No de inv_proveedor_productos.ultimo_costo: esa columna
            -- solo se llena cuando llega una factura electrónica con
            -- código de proveedor, así que en una clínica que compra
            -- con tiquete estaba SIEMPRE vacía y el buscador no ofrecía
            -- ningún costo. El lote lo escribe toda entrada —orden,
            -- factura o compra de urgencia—, y por eso es la fuente.
            --
            -- El lote guarda el costo de UNA UNIDAD BASE; acá se ofrece
            -- el de la presentación de compra, que es la que se compra
            -- y el número que la persona va a escribir.
            (SELECT (l.costo_unitario * pres.factor)::text
               FROM inv_lotes l
              WHERE l.producto_id = p.id AND l.costo_unitario > 0
              ORDER BY l.creado_en DESC LIMIT 1) AS ultimo_costo
       FROM inv_productos p
       JOIN inv_presentaciones pres ON pres.producto_id = p.id AND pres.para_compra AND pres.activo
      WHERE p.activo
        -- El código interno y el de barras son de la PRESENTACIÓN: no se
        -- compra el mililitro, se compra la caja, y es la caja la que
        -- trae el código de barras. Del producto se busca su código de
        -- catálogo, que es el que la clínica dicta por teléfono.
        -- (Sin comillas invertidas acá: esto vive en una plantilla.)
        AND (p.nombre ILIKE '%' || $1 || '%'
             OR COALESCE(p.codigo,'') ILIKE '%' || $1 || '%'
             OR COALESCE(pres.codigo_interno,'') ILIKE '%' || $1 || '%'
             OR COALESCE(pres.codigo_barras,'') = $1)
      ORDER BY p.nombre, pres.factor
      LIMIT 20`,
    [q]
  );
  return r.rows.map((x) => ({
    productoId: x.producto_id,
    presentacionId: x.presentacion_id,
    nombre: x.nombre,
    presentacion: x.presentacion,
    ultimoCosto: x.ultimo_costo === null ? null : Number(x.ultimo_costo),
  }));
}
