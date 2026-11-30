-- ---------------------------------------------------------------------
-- 179 — LA CATEGORÍA DE UN EQUIPO, COMO CATÁLOGO
--
-- Punto 5 del paquete de la noche del 2026-11-27: en el modal de equipo
-- la categoría era texto libre con «Imagen» como ejemplo, y «Imagen» se
-- confunde con una solicitud de imagen. Pasa a ser una lista.
--
-- VA AL CATÁLOGO QUE YA EXISTE y no a una tabla propia ni a una lista en
-- el código. `exp_catalogos_clinicos` es exactamente esto: valores con
-- semilla de plataforma (`tenant_id IS NULL`) que cada clínica puede
-- extender con los suyos. Una lista en el código no se podría extender,
-- que es la mitad del pedido.
--
-- EL CHECK SE LEE, NO SE REESCRIBE. Mismo criterio que la 175: la lista
-- nueva sale del CHECK que ya existe en `pg_constraint` más el valor
-- nuevo. Este CHECK ya creció tres veces desde la 111 —`motivo_consulta`,
-- `duracion_receta`, `corte_grooming`— y cada vez que alguien lo
-- reescribe de memoria se arriesga a dejar afuera uno de los dieciséis.
-- ---------------------------------------------------------------------

DO $$
DECLARE
  v_definicion TEXT;
  v_valores TEXT;
BEGIN
  SELECT pg_get_constraintdef(c.oid)
    INTO v_definicion
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
   WHERE t.relname = 'exp_catalogos_clinicos'
     AND c.contype = 'c'
     AND pg_get_constraintdef(c.oid) LIKE '%tipo%';

  IF v_definicion IS NULL THEN
    RAISE EXCEPTION 'No se encontró el CHECK de exp_catalogos_clinicos.tipo: revise antes de seguir.';
  END IF;

  SELECT string_agg(DISTINCT quote_literal(v), ', ')
    INTO v_valores
    FROM (
      SELECT (regexp_matches(v_definicion, '''([^'']+)''', 'g'))[1] AS v
      UNION
      SELECT 'categoria_equipo'
    ) todos;

  IF v_valores NOT LIKE '%categoria_equipo%' THEN
    RAISE EXCEPTION 'No se pudieron leer los valores del CHECK: %', v_definicion;
  END IF;

  EXECUTE 'ALTER TABLE exp_catalogos_clinicos DROP CONSTRAINT ' ||
          (SELECT quote_ident(c.conname) FROM pg_constraint c
             JOIN pg_class t ON t.oid = c.conrelid
            WHERE t.relname = 'exp_catalogos_clinicos' AND c.contype = 'c'
              AND pg_get_constraintdef(c.oid) LIKE '%tipo%' LIMIT 1);
  EXECUTE format(
    'ALTER TABLE exp_catalogos_clinicos ADD CONSTRAINT exp_catalogos_clinicos_tipo_check CHECK (tipo IN (%s))',
    v_valores
  );
END $$;

-- Las seis de la semilla, las que pidió el prompt. «Otro» va último a
-- propósito: `orden` 99 para que no quede entre las específicas.
INSERT INTO exp_catalogos_clinicos (tenant_id, tipo, codigo, etiqueta, orden)
VALUES
  (NULL, 'categoria_equipo', 'imagen',       'Diagnóstico por imagen', 10),
  (NULL, 'categoria_equipo', 'laboratorio',  'Laboratorio',            20),
  (NULL, 'categoria_equipo', 'cirugia',      'Cirugía',                30),
  (NULL, 'categoria_equipo', 'anestesia',    'Anestesia',              40),
  (NULL, 'categoria_equipo', 'odontologia',  'Odontología',            50),
  (NULL, 'categoria_equipo', 'otro',         'Otro',                   99)
ON CONFLICT DO NOTHING;

-- LOS EQUIPOS QUE YA ESTÁN CARGADOS mantienen su categoría tal cual.
-- No se traduce nada: lo que haya escrito una clínica a mano es lo que
-- ella quiso decir, y adivinar a qué código corresponde «Imagen» —el
-- ejemplo que el modal sugería— sería inventar un dato. La pantalla
-- muestra el texto libre que haya y ofrece la lista para lo nuevo.
