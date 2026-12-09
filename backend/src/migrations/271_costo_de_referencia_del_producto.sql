-- ---------------------------------------------------------------------
-- EL COSTO DE REFERENCIA DE UN PRODUCTO
-- ---------------------------------------------------------------------
--
-- `inv_productos` **no tenía ninguna columna de costo**. El costo vivía
-- en dos lugares y los dos son por movimiento: `inv_lotes.costo_unitario`
-- —lo que costó ese lote— y `inv_movimientos.costo_unitario` —lo que
-- costó lo que salió—. Eso es lo correcto para una clínica que compra y
-- vende con el inventario encendido: el margen de una venta se calcula
-- con lo que costó ESA unidad.
--
-- Pero Medicavet entra con 48 868 cargos importados de Digital Vet y
-- **cero movimientos de inventario** —medido: 0 de 48 868 cargos tienen
-- `movimiento_id`, y las tablas `inv_movimientos` e `inv_lotes` están
-- vacías—. El inventario es una fase posterior. Entonces
-- `COSTO_DIRECTO` da 0 para los 30 475 cargos de producto, el margen
-- sale del 100 % y Rentabilidad avisa «ítems vendidos sin costo
-- cargado» para todos.
--
-- ---------------------------------------------------------------------
-- ES UNA REFERENCIA Y SE LLAMA ASÍ
-- ---------------------------------------------------------------------
--
-- `costo_referencia` es el costo de lista del producto, no el costo de
-- una venta concreta. Se usa **solo cuando no hay movimiento**, y el
-- movimiento siempre gana: el día que Medicavet encienda el inventario,
-- cada venta nueva se costea con su compra real y esta columna deja de
-- intervenir sola, sin migrar nada.
--
-- El nombre dice lo que es a propósito. «costo» a secas habría hecho
-- creer que es el costo de la venta, y un margen calculado con un costo
-- de lista no es el margen: es una estimación. La pantalla lo distingue.
-- ---------------------------------------------------------------------

ALTER TABLE inv_productos
  ADD COLUMN IF NOT EXISTS costo_referencia        NUMERIC(14,4),
  ADD COLUMN IF NOT EXISTS costo_referencia_en     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS costo_referencia_origen TEXT;

-- CERO NO ES UN COSTO. Un producto con costo de referencia 0 tendría
-- 100 % de margen y saldría primero en «lo más rentable». Si no se sabe,
-- la columna va en nulo y el ítem se cuenta como «sin costo».
ALTER TABLE inv_productos DROP CONSTRAINT IF EXISTS inv_costo_referencia_positivo;
ALTER TABLE inv_productos ADD CONSTRAINT inv_costo_referencia_positivo
  CHECK (costo_referencia IS NULL OR costo_referencia > 0);

COMMENT ON COLUMN inv_productos.costo_referencia IS
  'Costo de LISTA del producto, por unidad base. Se usa para estimar el '
  'margen solo cuando el cargo no tiene movimiento de inventario; el '
  'costo del movimiento siempre gana. Nunca cero: si no se sabe, nulo.';
COMMENT ON COLUMN inv_productos.costo_referencia_origen IS
  'De donde salio: «digital_vet», «manual», «compra». Para poder volver a '
  'importar sin pisar lo que alguien corrigio a mano.';

CREATE INDEX IF NOT EXISTS idx_inv_productos_sin_costo_referencia
  ON inv_productos (tenant_id) WHERE costo_referencia IS NULL;
