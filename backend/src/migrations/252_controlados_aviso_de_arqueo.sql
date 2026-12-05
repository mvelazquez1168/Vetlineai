-- ---------------------------------------------------------------------
-- EL AVISO A LA DIRECCIÓN CUANDO UN ARQUEO CIERRA CON DIFERENCIA
-- (§8 del prompt 19)
--
-- Un tipo nuevo de aviso toca DOS CHECK, y los dos hay que extender en
-- la misma migración: `notificaciones.tipo` y `correos_enviados.tipo`.
-- Olvidar el segundo es un defecto que ya pasó —la migración 050 tuvo
-- que arreglar tres tipos agregados solo al primero—, y el síntoma es el
-- peor posible: el aviso se crea, el registro del correo falla y la
-- transacción se cae DESPUÉS de haber hecho el trabajo.
--
-- NO SE REESCRIBE LA LISTA ENTERA A MANO: se leen los valores que el
-- CHECK vigente permite, se les suma el nuevo y se vuelve a armar. Así
-- esta migración no deshace sin querer un tipo que otra agregó en el
-- medio, y la lista no queda copiada en dos archivos.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION pg_temp.agregar_tipo_al_check(
  la_tabla TEXT, el_check TEXT, el_tipo TEXT
) RETURNS void AS $$
DECLARE
  definicion TEXT;
  valores TEXT[];
BEGIN
  SELECT pg_get_constraintdef(oid) INTO definicion
    FROM pg_constraint WHERE conname = el_check;

  IF definicion IS NULL THEN
    RAISE EXCEPTION 'No existe % : el modelo cambió y esta migración hay que revisarla.', el_check;
  END IF;

  IF position(el_tipo IN definicion) > 0 THEN
    RETURN;
  END IF;

  -- Los valores entre comillas simples que el CHECK ya permite.
  SELECT array_agg(DISTINCT v) INTO valores
    FROM (
      SELECT (regexp_matches(definicion, '''([a-z_]+)''', 'g'))[1] AS v
    ) t;

  valores := valores || el_tipo;

  EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', la_tabla, el_check);
  EXECUTE format(
    'ALTER TABLE %I ADD CONSTRAINT %I CHECK (tipo IN (%s))',
    la_tabla, el_check,
    (SELECT string_agg(quote_literal(v), ', ' ORDER BY v) FROM unnest(valores) AS v)
  );
END $$ LANGUAGE plpgsql;

SELECT pg_temp.agregar_tipo_al_check(
  'notificaciones', 'notificaciones_tipo_check', 'arqueo_con_diferencia'
);
SELECT pg_temp.agregar_tipo_al_check(
  'correos_enviados', 'correos_enviados_tipo_check', 'arqueo_con_diferencia'
);
