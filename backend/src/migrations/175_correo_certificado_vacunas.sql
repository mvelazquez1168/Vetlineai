-- ---------------------------------------------------------------------
-- 175 — EL CERTIFICADO DE VACUNAS SE LE MANDA AL CLIENTE
--
-- Hace falta un tipo nuevo, `certificado_vacunas`, en los dos CHECK de
-- siempre: `correos_enviados.tipo` y `notificaciones.tipo`.
--
-- NO SE REESCRIBE LA LISTA. La 168 ya explicó por qué: el CHECK rompió
-- dos veces porque alguien lo volvió a escribir de memoria y se olvidó
-- tipos que ya estaban en la base. La 168 lo resolvió calculando la
-- lista desde las filas existentes más un ARRAY copiado del código —y
-- ese ARRAY, hoy, ya es una tercera copia de `TipoCorreo` que envejece.
--
-- Acá se cierra el agujero: la lista nueva sale del CHECK QUE YA EXISTE,
-- leído de `pg_constraint`, más el valor nuevo. No hay nada que copiar,
-- así que no hay nada que pueda quedar corto. Las migraciones siguientes
-- que agreguen un tipo pueden copiar este bloque tal cual.
-- ---------------------------------------------------------------------

DO $$
DECLARE
  v_tabla TEXT;
  v_restriccion TEXT;
  v_definicion TEXT;
  v_valores TEXT;
BEGIN
  FOREACH v_tabla IN ARRAY ARRAY['correos_enviados', 'notificaciones'] LOOP
    v_restriccion := v_tabla || '_tipo_check';

    SELECT pg_get_constraintdef(c.oid)
      INTO v_definicion
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
     WHERE t.relname = v_tabla
       AND c.conname = v_restriccion;

    IF v_definicion IS NULL THEN
      RAISE EXCEPTION
        'No existe el CHECK %. Se agregó el tipo a mano o la restricción cambió de nombre: revise antes de seguir.',
        v_restriccion;
    END IF;

    -- Los literales de la definición, cualquiera sea la forma que le dé
    -- Postgres al imprimirla (`IN (…)` o `= ANY (ARRAY[…])`, con o sin
    -- los `::text`), más el valor nuevo. Si ya estuviera, el DISTINCT lo
    -- deja en uno.
    SELECT string_agg(DISTINCT quote_literal(v), ', ')
      INTO v_valores
      FROM (
        SELECT (regexp_matches(v_definicion, '''([^'']+)''', 'g'))[1] AS v
        UNION
        SELECT 'certificado_vacunas'
      ) todos;

    IF v_valores IS NULL OR v_valores NOT LIKE '%certificado_vacunas%' THEN
      RAISE EXCEPTION 'No se pudieron leer los valores del CHECK %: %', v_restriccion, v_definicion;
    END IF;

    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', v_tabla, v_restriccion);
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I CHECK (tipo IN (%s))',
      v_tabla, v_restriccion, v_valores
    );
  END LOOP;
END $$;
