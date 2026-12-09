-- ---------------------------------------------------------------------
-- EL MÍNIMO POR BODEGA, Y «REPONER DESDE» EN VEZ DE COMPRAR
--   cola C, punto 20
-- ---------------------------------------------------------------------
--
-- Hasta hoy el mínimo era UNO POR PRODUCTO (`inv_productos.minimo`) y
-- se comparaba contra la existencia TOTAL de la clínica. Eso está bien
-- para decidir una compra —lo que importa es si la clínica tiene— y es
-- ciego para el problema de todos los días:
--
--   el quirófano se queda sin gasas un martes a las tres de la tarde
--   mientras hay cuatro paquetes en la farmacia, a quince metros.
--
-- Con un solo mínimo total, esa situación **no dispara nada**: la
-- clínica tiene de sobra. Y cuando dispara, propone comprar, que es la
-- respuesta equivocada: lo que hay que hacer es caminar quince metros.
--
-- ---------------------------------------------------------------------
-- LAS DOS COSAS SON DISTINTAS Y SE QUEDAN DISTINTAS
-- ---------------------------------------------------------------------
--
-- | Mínimo | Se compara contra | Qué propone |
-- |---|---|---|
-- | `inv_productos.minimo` | la existencia **total** | comprar |
-- | esta tabla, por bodega | la existencia **de esa bodega** | **trasladar** |
--
-- No se reemplaza uno con el otro. Un producto puede estar bien de
-- total y mal repartido —hay que trasladar— o mal de total aunque una
-- bodega esté llena —hay que comprar—. Son dos preguntas y hacen falta
-- las dos respuestas.
--
-- ---------------------------------------------------------------------
-- POR QUÉ EN LA BODEGA Y NO EN LA SEDE: la compatibilidad con Multisede
-- ---------------------------------------------------------------------
--
-- La rama de sucursales agrega la sede y **cada bodega pertenece a
-- exactamente una sede**. Poniendo el mínimo en la bodega:
--
--   · «el mínimo de la sede de Escazú» es el de sus bodegas, sin
--     ninguna columna nueva;
--   · un traslado entre sedes es un traslado entre bodegas, que es lo
--     que el sistema ya sabe hacer (`registrarTraslado`);
--   · y cuando la rama se una, esta tabla no se toca.
--
-- Si el mínimo se hubiera puesto en la sede, hoy no existiría dónde
-- guardarlo y el día de la unión habría que decidir qué pasa con las
-- dos bodegas de una misma sede. Guardarlo en la pieza más chica es lo
-- que hace que la pieza más grande salga gratis.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS inv_minimos_bodega (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  producto_id  UUID NOT NULL REFERENCES inv_productos(id) ON DELETE CASCADE
                 DEFERRABLE INITIALLY DEFERRED,
  bodega_id    UUID NOT NULL REFERENCES inv_bodegas(id) ON DELETE CASCADE
                 DEFERRABLE INITIALLY DEFERRED,
  -- EN UNIDAD BASE, como todo lo demás del inventario: el mínimo de un
  -- producto que se compra en cajas y se usa en tabletas tiene que
  -- poder decir «treinta tabletas».
  minimo       NUMERIC(14,4) NOT NULL CHECK (minimo >= 0),
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_por UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED
);

-- UN MÍNIMO POR PRODUCTO Y BODEGA, y lo impone la base: dos filas para
-- el mismo par dejarían a la pantalla eligiendo cuál creer.
CREATE UNIQUE INDEX IF NOT EXISTS idx_minimo_bodega_par
  ON inv_minimos_bodega (tenant_id, producto_id, bodega_id);

-- Para la consulta que recorre una bodega entera.
CREATE INDEX IF NOT EXISTS idx_minimo_bodega_bodega
  ON inv_minimos_bodega (tenant_id, bodega_id);

COMMENT ON TABLE inv_minimos_bodega IS
  'Cuánto tiene que haber de un producto EN UNA BODEGA. Distinto de '
  'inv_productos.minimo, que es el total de la clínica y decide una '
  'compra: este decide un TRASLADO. Vive en la bodega y no en la sede '
  'para que Multisede no tenga que cambiarlo.';

COMMENT ON COLUMN inv_minimos_bodega.minimo IS
  'En unidad base del producto. Cero es un valor válido y significa '
  '"acá no hace falta tener": el quirófano no necesita alimento.';

-- RLS, igual que el resto del inventario.
ALTER TABLE inv_minimos_bodega ENABLE ROW LEVEL SECURITY;
ALTER TABLE inv_minimos_bodega FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS minimos_bodega_por_tenant ON inv_minimos_bodega;
CREATE POLICY minimos_bodega_por_tenant ON inv_minimos_bodega
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
