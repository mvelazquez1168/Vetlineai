-- ---------------------------------------------------------------------
-- 220 — UNA SOLA INICIATIVA **VIVA** POR RESPUESTA Y ACCIÓN
--
-- Termina lo que la 212 dejó a medias, y de paso corrige su criterio.
--
-- ---------------------------------------------------------------------
-- POR QUÉ LA 212 NO PUDO, Y POR QUÉ NO ALCANZABA CON CANCELAR
-- ---------------------------------------------------------------------
--
-- La 212 quería `UNIQUE (tenant_id, mensaje_id, accion)` y no lo creaba
-- si encontraba duplicados —avisaba y seguía—. Los duplicados eran las
-- tres iniciativas que salieron de apretar el botón del asesor tres
-- veces.
--
-- Miguel pidió cancelarlas, no borrarlas, y eso es lo correcto: la
-- historia de lo que se intentó es parte de lo que el asesor mide. Pero
-- **cancelar no las saca del índice**: las filas siguen ahí, y con el
-- criterio de la 212 el índice seguiría sin poder crearse nunca. La
-- única forma de crearlo sería borrar historia.
--
-- ASÍ QUE EL CRITERIO ESTABA MAL, no los datos. La regla de negocio no
-- es «una iniciativa por respuesta y acción para siempre»: es **una
-- iniciativa VIVA**. Una cancelada es algo que se intentó y se deshizo,
-- y no tiene por qué impedir volver a intentarlo —si la campaña se
-- canceló, crear otra para la misma recomendación es exactamente lo que
-- alguien querría hacer—.
--
-- El índice, entonces, excluye las canceladas. Con eso: protege del
-- doble clic (dos vivas a la vez es imposible), deja la historia
-- intacta y permite reintentar.
--
-- `medida` y `vencida` SÍ cuentan: una iniciativa que ya se midió ocupó
-- su lugar y no se repite sola; para volver a intentarla hay una acción
-- explícita.
-- ---------------------------------------------------------------------

DROP INDEX IF EXISTS iniciativas_una_por_respuesta_y_accion;

CREATE UNIQUE INDEX IF NOT EXISTS iniciativas_una_viva_por_respuesta_y_accion
  ON iniciativas (tenant_id, mensaje_id, accion)
  WHERE mensaje_id IS NOT NULL AND estado <> 'cancelada';

COMMENT ON INDEX iniciativas_una_viva_por_respuesta_y_accion IS
  'Una sola iniciativa no cancelada por respuesta del asesor y acción. Las canceladas quedan como historia y no bloquean reintentar.';
