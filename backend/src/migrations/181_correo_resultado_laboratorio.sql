-- ---------------------------------------------------------------------
-- 181 — EL RESULTADO DEL LABORATORIO SE LE PUBLICA AL DUEÑO (07e)
--
-- Un tipo nuevo, `resultado_laboratorio`, en los dos CHECK de siempre.
-- Es la explicación en lenguaje simple que el médico revisó y decidió
-- publicarle al dueño.
--
-- EL BLOQUE ES EL DE LA 175, COPIADO A PROPÓSITO. Ahí se explica por
-- qué: lee el CHECK que ya existe desde `pg_constraint` y le suma el
-- valor nuevo, en vez de reescribir la lista de memoria —que es lo que
-- la rompió dos veces—. Copiar este bloque es lo que la 175 pedía que
-- hicieran las migraciones siguientes.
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
        SELECT 'resultado_laboratorio'
      ) todos;

    IF v_valores IS NULL OR v_valores NOT LIKE '%resultado_laboratorio%' THEN
      RAISE EXCEPTION 'No se pudieron leer los valores del CHECK %: %', v_restriccion, v_definicion;
    END IF;

    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', v_tabla, v_restriccion);
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I CHECK (tipo IN (%s))',
      v_tabla, v_restriccion, v_valores
    );
  END LOOP;
END $$;
