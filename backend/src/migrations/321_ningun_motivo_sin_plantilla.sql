-- ---------------------------------------------------------------------
-- NINGÚN TIPO DE ATENCIÓN SIN PLANTILLA — 17 de diciembre de 2026
-- ---------------------------------------------------------------------
--
-- LO QUE PASÓ, con las fechas medidas en producción:
--
--   · la migración 105 (26/11) sembró **6 plantillas** de examen;
--   · la 155 (27/11) sembró el catálogo `motivo_consulta` con **más**
--     entradas --desparasitación, enfermedad, herida, certificado,
--     estética--;
--   · la 291 (14/12) hizo que la lista que ve el médico fuera el
--     CATÁLOGO, y dejó dicho que «un motivo sin plantilla es
--     perfectamente válido»;
--   · el 12/12 a las 16:12 Medicavet creó «gastro» desde la app, sin
--     plantilla y sin aviso;
--   · el 17/12 a las 16:24 se abrió la consulta de Neron con ese tipo y
--     **quedó sin examen por sistemas**.
--
-- Desde `a1138c3` hay una cascada en el código que lo tapa --plantilla
-- del tipo → plantilla de consulta general → trece de base--. Eso es una
-- red de seguridad, y una red no es un piso: el vínculo entre el motivo
-- y su plantilla seguía sin existir en ninguna parte.
--
-- ---------------------------------------------------------------------
-- EL VÍNCULO SE HACE EXPLÍCITO
-- ---------------------------------------------------------------------
--
-- Hasta hoy la unión era por COINCIDENCIA DE TEXTO: el código del motivo
-- y `exp_plantillas_atencion.tipo_consulta`. Una unión invisible que
-- nadie podía ver ni cambiar, y que se rompía sola cada vez que alguien
-- escribía un motivo nuevo.
--
-- Ahora es una columna con su clave foránea. Se ve, se puede mover, y la
-- base garantiza que no quede vacía.
-- ---------------------------------------------------------------------

ALTER TABLE exp_catalogos_clinicos
  ADD COLUMN IF NOT EXISTS plantilla_id UUID
    REFERENCES exp_plantillas_atencion(id) ON DELETE SET NULL;

COMMENT ON COLUMN exp_catalogos_clinicos.plantilla_id IS
  'Qué examen por sistemas propone este motivo de consulta. Solo aplica a tipo = motivo_consulta; '
  'en los demás catálogos es NULL y se ignora.';

-- ---------------------------------------------------------------------
-- 1. LO QUE YA ESTÁ: cada motivo a su plantilla
-- ---------------------------------------------------------------------
--
-- Primero por su propio código --«vacunacion» con la plantilla de
-- vacunación--, prefiriendo la de la clínica sobre la de plataforma. Es
-- la misma precedencia que ya usaba el código.
UPDATE exp_catalogos_clinicos c
   SET plantilla_id = (
     SELECT p.id FROM exp_plantillas_atencion p
      WHERE p.tipo_consulta = c.codigo AND p.activo
      ORDER BY (p.tenant_id IS NOT NULL AND p.tenant_id = c.tenant_id) DESC,
               (p.tenant_id IS NULL) DESC
      LIMIT 1
   )
 WHERE c.tipo = 'motivo_consulta' AND c.plantilla_id IS NULL;

-- Y LOS QUE NO TIENEN LA SUYA, a la de consulta general. Son los seis de
-- la historia de arriba. No se les inventa una lista de sistemas propia:
-- qué examina una gastroenterología lo decide quien atiende, y eso tiene
-- su entrada en el BACKLOG.
UPDATE exp_catalogos_clinicos c
   SET plantilla_id = (
     SELECT p.id FROM exp_plantillas_atencion p
      WHERE p.tipo_consulta = 'consulta_general' AND p.activo AND p.tenant_id IS NULL
      LIMIT 1
   )
 WHERE c.tipo = 'motivo_consulta' AND c.plantilla_id IS NULL;

-- ---------------------------------------------------------------------
-- 2. LO QUE VENGA DESPUÉS: el relleno es de la base, no del que escribe
-- ---------------------------------------------------------------------
--
-- EL TRIGGER Y NO UN DEFAULT: un `DEFAULT` no puede consultar otra tabla,
-- y la plantilla de consulta general es una fila, no una constante. Y va
-- en la base y no en el backend porque el alta entra por tres puertas
-- --la app, la API y los scripts de migración-- y las tres tienen que
-- quedar cubiertas sin que nadie se acuerde.
CREATE OR REPLACE FUNCTION motivo_siempre_con_plantilla()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tipo <> 'motivo_consulta' OR NEW.plantilla_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- La del propio código, si existe.
  SELECT p.id INTO NEW.plantilla_id
    FROM exp_plantillas_atencion p
   WHERE p.tipo_consulta = NEW.codigo AND p.activo
   ORDER BY (p.tenant_id IS NOT NULL AND p.tenant_id = NEW.tenant_id) DESC,
            (p.tenant_id IS NULL) DESC
   LIMIT 1;

  -- Y si no, la de consulta general.
  IF NEW.plantilla_id IS NULL THEN
    SELECT p.id INTO NEW.plantilla_id
      FROM exp_plantillas_atencion p
     WHERE p.tipo_consulta = 'consulta_general' AND p.activo AND p.tenant_id IS NULL
     LIMIT 1;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_motivo_siempre_con_plantilla ON exp_catalogos_clinicos;
CREATE TRIGGER trg_motivo_siempre_con_plantilla
  BEFORE INSERT OR UPDATE ON exp_catalogos_clinicos
  FOR EACH ROW EXECUTE FUNCTION motivo_siempre_con_plantilla();

-- ---------------------------------------------------------------------
-- 3. Y LA GARANTÍA, para que el trigger no sea una promesa
-- ---------------------------------------------------------------------
--
-- NO ES «NOT VALID»: después de los dos UPDATE de arriba no queda ni una
-- fila incumpliendo, así que se valida ahora. Si mañana alguien borra una
-- plantilla, el `ON DELETE SET NULL` dejaría el motivo en NULL y esta
-- restricción lo detendría: eso es exactamente lo que se quiere, porque
-- un motivo sin examen fue el defecto.
-- SET CONSTRAINTS ALL IMMEDIATE ANTES DEL ALTER, y hace falta: esta base
-- tiene las claves foráneas diferidas desde la migración 092 (la purga
-- trabada por 42 FK), así que los UPDATE de arriba dejan eventos de
-- trigger pendientes y Postgres se niega a alterar la tabla con
-- «cannot ALTER TABLE ... because it has pending trigger events». Esto
-- los procesa ahora, dentro de la misma transacción.
SET CONSTRAINTS ALL IMMEDIATE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'exp_catalogos_motivo_con_plantilla'
  ) THEN
    ALTER TABLE exp_catalogos_clinicos
      ADD CONSTRAINT exp_catalogos_motivo_con_plantilla
      CHECK (tipo <> 'motivo_consulta' OR plantilla_id IS NOT NULL);
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 4. QUÉ QUEDÓ, dicho en el registro de la migración
-- ---------------------------------------------------------------------
DO $$
DECLARE
  n_total INTEGER;
  n_general INTEGER;
BEGIN
  SELECT count(*) INTO n_total
    FROM exp_catalogos_clinicos WHERE tipo = 'motivo_consulta';
  SELECT count(*) INTO n_general
    FROM exp_catalogos_clinicos c
    JOIN exp_plantillas_atencion p ON p.id = c.plantilla_id
   WHERE c.tipo = 'motivo_consulta' AND p.tipo_consulta = 'consulta_general'
     AND c.codigo <> 'consulta_general';
  RAISE NOTICE 'motivos de consulta: % en total, % quedaron con la plantilla de consulta general',
    n_total, n_general;
END $$;
