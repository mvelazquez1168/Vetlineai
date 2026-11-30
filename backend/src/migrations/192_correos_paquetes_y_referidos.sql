-- ---------------------------------------------------------------------
-- 192 — LOS CINCO CORREOS DE PAQUETES Y REFERIDOS (prompt 15b)
--
-- Los cuatro avisos del paquete prepagado —saldo bajo, por vencer,
-- sesión programada y agotado— más el aviso a quien refirió, en los dos
-- CHECK de siempre: `correos_enviados.tipo` y `notificaciones.tipo`.
--
-- EL BLOQUE ES EL DE LA MIGRACIÓN 175, copiado tal cual por tercera vez
-- (175 → 188 → ésta). Su comentario invitaba a copiarlo y la 184 ya
-- aprendió por las malas que «mejorarlo» con un regexp_replace sobre el
-- final de la definición produce un record y no un booleano.
--
-- POR QUÉ SIGUE SIENDO UN BLOQUE COPIADO Y NO UNA FUNCIÓN: una función
-- de migración que reescriba CHECK de cualquier tabla es una herramienta
-- apuntada a la base entera, y el día que se la llame con el nombre
-- equivocado reescribe el CHECK que no era. Copiado, cada migración solo
-- puede romper lo suyo.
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
        UNION SELECT 'paquete_saldo_bajo'
        UNION SELECT 'paquete_por_vencer'
        UNION SELECT 'paquete_sesion_programada'
        UNION SELECT 'paquete_agotado'
        UNION SELECT 'referido_premiado'
      ) todos;

    IF v_valores IS NULL OR v_valores NOT LIKE '%referido_premiado%' THEN
      RAISE EXCEPTION 'No se pudieron leer los valores del CHECK %: %', v_restriccion, v_definicion;
    END IF;

    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', v_tabla, v_restriccion);
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I CHECK (tipo IN (%s))',
      v_tabla, v_restriccion, v_valores
    );
  END LOOP;
END $$;
