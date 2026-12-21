-- ---------------------------------------------------------------------
-- EL COSTO SE CONGELA AL VENDER — 20 de diciembre de 2026, defecto 5
-- ---------------------------------------------------------------------
--
-- LO QUE PASA HOY. El costo de una línea vendida no se guarda: se
-- RECALCULA cada vez que alguien abre un reporte, con esta cadena
-- (`backend/src/finanzas/costos.ts`, `COSTO_DIRECTO`):
--
--   COALESCE(m.cantidad_base * m.costo_unitario,     -- el movimiento
--            prod_ref.costo_referencia * c.cantidad, -- el costo de HOY
--            0)
--
-- La segunda rama es el defecto: **`inv_productos.costo_referencia` es
-- el costo de hoy, no el del día de la venta.** El día que alguien
-- actualice la lista de costos --que es lo que va a pasar en enero, con
-- las compras-- el margen de todas las ventas pasadas cambia solo. Un
-- reporte de octubre deja de decir lo que decía, sin que nadie haya
-- tocado octubre.
--
-- Lo mismo con la receta de un servicio: `ultimoCostoConocido` lee el
-- movimiento MÁS RECIENTE del insumo, así que la próxima compra de
-- jeringas reescribe el margen de todas las curaciones del año.
--
-- ---------------------------------------------------------------------
-- QUÉ SE GUARDA
-- ---------------------------------------------------------------------
--
-- `costo_congelado` es **el costo directo de esa línea, en plata, tal
-- como era el día de la venta**: el total de la línea, no el unitario.
-- Se guarda el total y no el unitario a propósito: el costo del
-- movimiento viene en unidades base (`cantidad_base * costo_unitario`) y
-- el de referencia en unidades del cargo; convertir entre las dos en
-- cada lectura es exactamente la clase de cuenta repetida que termina
-- dando dos números distintos.
--
-- NO INCLUYE LA COMISIÓN. La comisión se aprueba después de la venta, a
-- veces semanas, y por eso se suma aparte en `COSTO_DIRECTO` desde su
-- liquidación aprobada: congelarla al vender sería congelar un dato que
-- todavía no existe.
--
-- `costo_congelado_origen` dice de dónde salió, que es lo que permite
-- seguir distinguiendo un costo real de una estimación:
--
--   · `movimiento` — salió del movimiento de inventario de esa venta. Es
--     lo que costó ESA unidad;
--   · `referencia` — no hubo movimiento y se usó el costo de referencia
--     del producto VIGENTE ESE DÍA. Es una estimación y la pantalla lo
--     dice;
--   · `receta`     — es un servicio y el costo salió de sus insumos,
--     valuados ese día.
--
-- ---------------------------------------------------------------------
-- SIN CARGA HACIA ATRÁS, A PROPÓSITO
-- ---------------------------------------------------------------------
--
-- Lo pidió Miguel y es lo correcto: rellenar las líneas viejas con el
-- costo de referencia de hoy sería escribir en 48 868 filas un dato que
-- nadie midió, y encima dejarlo como si fuera un hecho. Las líneas
-- anteriores a esta migración quedan **sin costo** y los reportes las
-- cuentan como «sin costo cargado», que es lo que son.
-- ---------------------------------------------------------------------

ALTER TABLE vta_cargos
  ADD COLUMN IF NOT EXISTS costo_congelado NUMERIC(14,4),
  ADD COLUMN IF NOT EXISTS costo_congelado_origen VARCHAR(12),
  ADD COLUMN IF NOT EXISTS costo_congelado_en TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'vta_cargos_costo_congelado_origen'
  ) THEN
    ALTER TABLE vta_cargos
      ADD CONSTRAINT vta_cargos_costo_congelado_origen
      CHECK (costo_congelado_origen IS NULL
             OR costo_congelado_origen IN ('movimiento', 'referencia', 'receta'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'vta_cargos_costo_con_origen'
  ) THEN
    -- UN COSTO SIN ORIGEN NO SE PUEDE INTERPRETAR: no se sabría si es un
    -- costo real o una estimación, y esa diferencia es la mitad del
    -- punto de este cambio.
    ALTER TABLE vta_cargos
      ADD CONSTRAINT vta_cargos_costo_con_origen
      CHECK (costo_congelado IS NULL OR costo_congelado_origen IS NOT NULL);
  END IF;
END $$;

COMMENT ON COLUMN vta_cargos.costo_congelado IS
  'El costo directo TOTAL de esta línea el día de la venta, sin comisión. Es el único '
  'costo que leen los reportes: el costo de referencia del catálogo cambia, y con él '
  'cambiaban los márgenes del pasado.';
COMMENT ON COLUMN vta_cargos.costo_congelado_origen IS
  'movimiento = lo que costó esa unidad; referencia = estimado con el costo de '
  'referencia vigente ese día; receta = insumos del servicio valuados ese día.';
COMMENT ON COLUMN vta_cargos.costo_congelado_en IS
  'Cuándo se congeló. Nulo en las líneas anteriores al 20/12/2026, que quedan sin '
  'costo a propósito: no se carga hacia atrás un dato que nadie midió.';

-- Para contar rápido las líneas sin costo, que es la lista de trabajo de
-- Rentabilidad.
CREATE INDEX IF NOT EXISTS idx_vta_cargos_sin_costo
  ON vta_cargos(tenant_id) WHERE costo_congelado IS NULL;
