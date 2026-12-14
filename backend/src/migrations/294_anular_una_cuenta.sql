-- ---------------------------------------------------------------------
-- ANULAR UNA CUENTA — §5 del prompt de caja del 1 de diciembre
-- ---------------------------------------------------------------------
--
-- El estado `anulada` existe en `vta_cuentas` desde que la tabla nació
-- --está en el CHECK junto a `abierta` y `cobrada`--, pero no hay ninguna
-- función que lo escriba ni ningún botón que lo use. Es un estado
-- declarado y muerto: Miguel tuvo que anular diecisiete cuentas de prueba
-- de All Pets por SQL a mano.
--
-- Faltan las tres columnas sin las cuales anular es un dato que no se
-- puede auditar: cuándo, quién y por qué.
--
-- EL MOTIVO ES OBLIGATORIO CUANDO SE ANULA, y lo impone la base, no la
-- pantalla. Una cuenta anulada sin motivo es exactamente la fila que seis
-- meses después nadie puede explicar; y si la regla vive solo en el
-- formulario, el primer script que anule por lote se la salta. El CHECK
-- es condicional --solo exige el motivo si el estado es `anulada`--
-- porque las cuentas abiertas y cobradas no tienen nada que explicar.
--
-- NADA SE BORRA. Anular deja la cuenta, sus cargos y su número. Es la
-- misma decisión que `anulado_en` en los cargos y por el mismo motivo: el
-- número es un consecutivo y un hueco en un consecutivo es una pregunta
-- sin respuesta para quien revisa la caja.
-- ---------------------------------------------------------------------

ALTER TABLE vta_cuentas
  ADD COLUMN IF NOT EXISTS anulada_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS anulada_por UUID REFERENCES personas(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS anulacion_motivo VARCHAR(300);

-- Las 17 cuentas que Miguel anuló por SQL el 1 de diciembre no tienen
-- motivo y no se les inventa uno: se las marca por lo que son.
UPDATE vta_cuentas
   SET anulacion_motivo = 'Anulada por SQL antes de que existiera la función (1 dic 2026).',
       anulada_en = COALESCE(anulada_en, cerrada_en, abierta_en)
 WHERE estado = 'anulada' AND anulacion_motivo IS NULL;

ALTER TABLE vta_cuentas DROP CONSTRAINT IF EXISTS vta_cuentas_anulada_con_motivo;
ALTER TABLE vta_cuentas
  ADD CONSTRAINT vta_cuentas_anulada_con_motivo
  CHECK (
    estado <> 'anulada'
    OR (anulacion_motivo IS NOT NULL AND length(btrim(anulacion_motivo)) >= 5)
  );

CREATE INDEX IF NOT EXISTS vta_cuentas_anuladas
  ON vta_cuentas (tenant_id, anulada_en DESC)
  WHERE estado = 'anulada';

COMMENT ON COLUMN vta_cuentas.anulacion_motivo IS
  'Por qué se anuló. Obligatorio cuando estado = anulada, impuesto por '
  'vta_cuentas_anulada_con_motivo: una cuenta anulada sin motivo es la fila que nadie '
  'puede explicar seis meses después.';
