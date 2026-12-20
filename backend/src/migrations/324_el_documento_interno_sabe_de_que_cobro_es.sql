-- ---------------------------------------------------------------------
-- EL DOCUMENTO INTERNO SABE DE QUÉ COBRO ES — D-047, 19 de diciembre
-- ---------------------------------------------------------------------
--
-- `vta_documentos_internos.cobro_id` existe desde que se creó la tabla y
-- **nunca se llenó**: el documento se inserta ANTES de que exista la fila
-- del cobro, así que el INSERT no podía ponerlo. Quedó anotado como
-- D-047 el 18/12.
--
-- Lo que lo destapa ahora: la tarjeta de la caja del día dice «2 cobros ·
-- 0 facturas · 0 tiquetes» y tiene que contar también los documentos
-- internos. Contarlos por `cuenta_id` --que es como los lee el tiquete--
-- funciona para imprimir, porque el documento es uno por venta; pero
-- para contar «cuántos de los cobros de ESTA sesión salieron con
-- documento interno» hace falta el vínculo al cobro, y no existía.
--
-- Así que se llena, y de ahora en más lo escribe `cobrar()` con un UPDATE
-- justo después de crear el cobro, dentro de la misma transacción.
--
-- ---------------------------------------------------------------------
-- EL RELLENO, y por qué solo donde no hay duda
-- ---------------------------------------------------------------------
--
-- Solo se completa el documento cuya cuenta tiene **exactamente un**
-- cobro aplicado. Con dos cobros parciales de la misma cuenta no hay
-- forma de saber cuál lo disparó --el documento se emite una vez, en el
-- primero-- y adivinar sería inventar un dato. Esos quedan en NULL y se
-- cuentan por cuenta, que es lo que ya se hacía.
UPDATE vta_documentos_internos d
   SET cobro_id = (
     SELECT co.id FROM vta_cobros co
      WHERE co.cuenta_id = d.cuenta_id AND co.estado = 'aplicado'
   )
 WHERE d.cobro_id IS NULL
   AND (SELECT count(*) FROM vta_cobros co
         WHERE co.cuenta_id = d.cuenta_id AND co.estado = 'aplicado') = 1;

DO $$
DECLARE
  n_con INTEGER;
  n_sin INTEGER;
BEGIN
  SELECT count(*) FILTER (WHERE cobro_id IS NOT NULL),
         count(*) FILTER (WHERE cobro_id IS NULL)
    INTO n_con, n_sin
    FROM vta_documentos_internos;
  RAISE NOTICE 'documentos internos: % con cobro, % sin cobro', n_con, n_sin;
END $$;
