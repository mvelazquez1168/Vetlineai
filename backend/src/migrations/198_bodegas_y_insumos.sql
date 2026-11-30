-- ---------------------------------------------------------------------
-- 198 — LA BODEGA COMO CATÁLOGO DE VERDAD (revisión del 2026-11-30, §4)
--
-- ---------------------------------------------------------------------
-- RELEVAMIENTO: LO QUE YA EXISTÍA
-- ---------------------------------------------------------------------
--
-- El prompt dice «no existe el catálogo de bodegas» y pide relevar antes
-- de construir. Relevado: EXISTE, y bastante completo. Lo que había:
--
--   · `inv_bodegas` (código, nombre, `es_default`, activo), con un
--     índice único parcial que garantiza UNA sola bodega por omisión por
--     clínica;
--   · `inv_lotes.bodega_id`: la existencia ya se guarda POR BODEGA, y el
--     kardex y las alertas ya la muestran así;
--   · `GET` y `POST /inventario/bodegas`;
--   · el TRASLADO entre bodegas ya construido en
--     `inventario/movimientos.ts` —una salida y una entrada ligadas, con
--     su validación de que origen y destino no sean la misma—;
--   · la entrada de una compra por XML ya elige bodega.
--
-- Lo que NO había: los dos datos que el prompt nombra (**sede** y
-- **responsable**) y una pantalla para administrarlas. Así que esto
-- COMPLETA el catálogo, no lo duplica.
-- ---------------------------------------------------------------------

ALTER TABLE inv_bodegas
  -- La sede es TEXTO y no una FK: no existe una tabla de sedes en el
  -- sistema —«sucursal» en facturación es un código de tres dígitos de
  -- la clave de Hacienda, otra cosa— y crear una tabla de sedes para
  -- rotularla sería inventar una entidad que nadie administra todavía.
  -- Cuando haya sedes de verdad, esto se migra.
  ADD COLUMN IF NOT EXISTS sede VARCHAR(60),
  ADD COLUMN IF NOT EXISTS responsable_id UUID
    REFERENCES personas(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED;

COMMENT ON COLUMN inv_bodegas.sede IS
  'Dónde está físicamente la bodega. Texto libre: el sistema no tiene (todavía) un catálogo de '
  'sedes, y crearlo para rotular esto sería inventar una entidad que nadie administra.';

-- UNA BODEGA PRINCIPAL POR CLÍNICA, como pide el prompt. Solo donde no
-- hay ninguna: no se toca la que ya exista.
INSERT INTO inv_bodegas (tenant_id, codigo, nombre, es_default)
SELECT t.id, 'PRINCIPAL', 'Bodega principal', true
  FROM tenants t
 WHERE NOT EXISTS (SELECT 1 FROM inv_bodegas b WHERE b.tenant_id = t.id)
   AND EXISTS (
     SELECT 1 FROM tenant_modulos m
      WHERE m.tenant_id = t.id AND m.modulo = 'inventario' AND m.estado = 'habilitado'
   );

-- Y si una clínica tiene bodegas pero ninguna marcada por omisión, la
-- más vieja pasa a serlo: sin bodega por omisión, un movimiento sin
-- bodega elegida no tiene a dónde ir.
UPDATE inv_bodegas b
   SET es_default = true
 WHERE b.id IN (
   SELECT DISTINCT ON (tenant_id) id
     FROM inv_bodegas
    WHERE tenant_id NOT IN (SELECT tenant_id FROM inv_bodegas WHERE es_default)
    ORDER BY tenant_id, creado_en
 );
