-- ---------------------------------------------------------------------
-- 217 — El paquete que factura al consumir entra como anticipo
-- ---------------------------------------------------------------------
--
-- `fid_paquete_plantillas.factura_al` existía desde el 15b con sus dos
-- valores —`vender` y `consumir`— y NINGÚN LECTOR: la venta siempre
-- creaba un cargo. El prompt del 2026-12-01 pide que los dos modos
-- funcionen, y son contablemente distintos:
--
--   vender    el paquete ES una línea de factura: lleva su CABYS y su
--             tarifa de IVA, y el impuesto se paga al venderlo.
--   consumir  la venta es plata recibida por adelantado —un ANTICIPO,
--             sin IVA— y el impuesto lo paga cada sesión cuando el
--             servicio se presta, con la tarifa de ESE servicio.
--
-- El segundo modo existe porque es lo que un contador puede pedir: el
-- IVA se devenga cuando el servicio se presta, no cuando se cobra.
--
-- POR QUÉ UNA COLUMNA NUEVA Y NO REUSAR `cargo_id`: un anticipo no es
-- un cargo. Guardarlo en `cargo_id` haría que toda consulta que une
-- `fid_paquetes` con `vta_cargos` traiga un id que no está en esa tabla,
-- y que el nombre de la columna mienta sobre lo que guarda. Son dos
-- formas de haber cobrado, y cada una tiene su documento.
ALTER TABLE fid_paquetes
  ADD COLUMN IF NOT EXISTS anticipo_id UUID
    REFERENCES vta_anticipos(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED;

COMMENT ON COLUMN fid_paquetes.anticipo_id IS
  'El anticipo con que se cobró, cuando la plantilla factura al consumir. Excluyente con cargo_id.';

-- UNO DE LOS DOS, NUNCA LOS DOS. Un paquete se cobró de una sola forma,
-- y tener los dos llenos significaría que se cobró dos veces.
--
-- NOT VALID: hay paquetes vendidos antes de este cambio y no se tocan
-- —lo pide el prompt: se reportan en la bitácora, no se corrigen por
-- script—. Todos ellos tienen `cargo_id` y `anticipo_id` nulo, así que
-- cumplen igual; el NOT VALID es por prudencia, no porque se sepa de
-- una fila que falle.
ALTER TABLE fid_paquetes DROP CONSTRAINT IF EXISTS fid_paquetes_cobro_unico;
ALTER TABLE fid_paquetes
  ADD CONSTRAINT fid_paquetes_cobro_unico
  CHECK (NOT (cargo_id IS NOT NULL AND anticipo_id IS NOT NULL)) NOT VALID;

CREATE INDEX IF NOT EXISTS fid_paquetes_anticipo_idx
  ON fid_paquetes(anticipo_id) WHERE anticipo_id IS NOT NULL;
