-- ---------------------------------------------------------------------
-- 188 — LOS SEIS CORREOS DE FIDELIZACIÓN (prompt 15a)
--
-- `recuperacion_cliente`, `bienvenida_cliente`, `aniversario_cliente`,
-- `cambio_etapa_vida`, `condolencia` y `encuesta_satisfaccion` en los
-- dos CHECK de siempre: `correos_enviados.tipo` y `notificaciones.tipo`.
--
-- EL BLOQUE ES EL DE LA MIGRACIÓN 175, copiado tal cual. Su comentario
-- invitaba a copiarlo y la migración 184 ya aprendió —por las malas— que
-- «mejorarlo» con un regexp_replace sobre el final de la definición
-- produce un record y no un booleano.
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

    SELECT string_agg(DISTINCT quote_literal(v), ', ')
      INTO v_valores
      FROM (
        SELECT (regexp_matches(v_definicion, '''([^'']+)''', 'g'))[1] AS v
        UNION SELECT 'recuperacion_cliente'
        UNION SELECT 'bienvenida_cliente'
        UNION SELECT 'aniversario_cliente'
        UNION SELECT 'cambio_etapa_vida'
        UNION SELECT 'condolencia'
        UNION SELECT 'encuesta_satisfaccion'
      ) todos;

    IF v_valores IS NULL OR v_valores NOT LIKE '%encuesta_satisfaccion%' THEN
      RAISE EXCEPTION 'No se pudieron leer los valores del CHECK %: %', v_restriccion, v_definicion;
    END IF;

    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', v_tabla, v_restriccion);
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I CHECK (tipo IN (%s))',
      v_tabla, v_restriccion, v_valores
    );
  END LOOP;
END $$;
