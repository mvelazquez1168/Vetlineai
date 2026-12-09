-- ---------------------------------------------------------------------
-- D-023 · LA COLEGIATURA SE EXIGE AL VOLVERSE MÉDICO, NO EN CADA UPDATE
-- ---------------------------------------------------------------------
--
-- `colegiatura_medico_obligatoria` era un CHECK sobre la fila:
--
--   CHECK (es_medico = false OR colegiatura IS NOT NULL AND colegiatura <> '')
--     NOT VALID
--
-- Nació `NOT VALID` para perdonar a los médicos que ya estaban sin el
-- dato. Y `NOT VALID` perdona las filas viejas, **pero no perdona un
-- UPDATE sobre ellas**: Postgres revalida la fila que se escribe.
--
-- Resultado: a un médico sin colegiatura no se le podía cambiar nada
-- —ni el nombre, ni el correo, ni la pantalla de inicio— y el error
-- hablaba de la colegiatura, que no era lo que se estaba editando. Lo
-- destapó la migración 269 al partir los nombres.
--
-- ---------------------------------------------------------------------
-- UN CHECK NO PUEDE EXPRESAR ESTA REGLA, Y ESE ERA EL PROBLEMA DE FONDO
-- ---------------------------------------------------------------------
--
-- La regla de verdad es sobre un CAMBIO, no sobre un estado: «para que
-- alguien pase a ser médico hace falta su colegiatura». Un CHECK solo ve
-- la fila final y no sabe de dónde viene, así que la única forma que
-- tenía de aproximarse era prohibir el estado — y eso congela a quien ya
-- está en él.
--
-- Un trigger sí ve la transición. Entonces:
--
--   · INSERT con es_medico = true  → hace falta la colegiatura.
--   · UPDATE que vuelve médico a alguien (false → true) → hace falta.
--   · UPDATE de un médico que YA era médico → no se exige nada: su
--     ficha se edita como cualquier otra.
--   · UPDATE que le BORRA la colegiatura a un médico que la tenía → se
--     rechaza. Eso no es «editar una ficha incompleta», es quitar un
--     dato obligatorio, y es otra transición.
--
-- El mensaje habla de la colegiatura **solo en esos casos**, por
-- construcción: es la única cosa que el trigger mira. Es lo mismo que
-- pide D-021 —que un mensaje no mande a buscar lo que no es—.
--
-- ---------------------------------------------------------------------
-- CUÁNTOS SON, MEDIDO
-- ---------------------------------------------------------------------
--
-- En **producción, ninguno**: los 8 médicos de las 4 clínicas tienen su
-- colegiatura (3 Medicavet, 3 demo, 1 gastrocare, 1 vetglobal). Los 14
-- que aparecían sin ella viven solo en la base de desarrollo —clínicas
-- de prueba viejas: mundovet, petmarket, tupets, vicovet…—.
--
-- Así que esto no arregla un dato roto: cierra la puerta por la que el
-- dato roto habría quedado inservible, y la habría usado el primer
-- médico que entre por una importación.
-- ---------------------------------------------------------------------

ALTER TABLE personas DROP CONSTRAINT IF EXISTS colegiatura_medico_obligatoria;

CREATE OR REPLACE FUNCTION personas_colegiatura_al_volverse_medico()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  tiene_ahora BOOLEAN := NEW.colegiatura IS NOT NULL AND btrim(NEW.colegiatura) <> '';
  tenia_antes BOOLEAN;
BEGIN
  IF NOT NEW.es_medico THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT tiene_ahora THEN
      RAISE EXCEPTION 'Para registrar a una persona como médico hace falta su número de colegiatura.';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  tenia_antes := OLD.colegiatura IS NOT NULL AND btrim(OLD.colegiatura) <> '';

  -- Pasa a ser médico ahora: se exige.
  IF NOT OLD.es_medico AND NOT tiene_ahora THEN
    RAISE EXCEPTION 'Para darle el rol de médico hace falta su número de colegiatura.';
  END IF;

  -- Le estaban borrando la colegiatura a un médico que la tenía.
  IF OLD.es_medico AND tenia_antes AND NOT tiene_ahora THEN
    RAISE EXCEPTION 'No se puede dejar sin colegiatura a un médico. Corrija el número en vez de borrarlo.';
  END IF;

  -- Médico que ya era médico y sigue sin el dato: su ficha se edita
  -- igual. El aviso «Falta colegiatura» lo muestra Personas.
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_personas_colegiatura ON personas;
CREATE TRIGGER trg_personas_colegiatura
  BEFORE INSERT OR UPDATE ON personas
  FOR EACH ROW
  EXECUTE FUNCTION personas_colegiatura_al_volverse_medico();

COMMENT ON FUNCTION personas_colegiatura_al_volverse_medico() IS
  'D-023. La colegiatura se exige en la TRANSICION (al crear un medico y al '
  'darle el rol), no en cada UPDATE: un CHECK sobre la fila congelaba a los '
  'medicos que ya estaban sin el dato.';
