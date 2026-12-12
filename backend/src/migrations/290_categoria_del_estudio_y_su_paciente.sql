-- ---------------------------------------------------------------------
-- EL TIPO DE ESTUDIO QUE ELIGE EL MEDICO, Y QUE EL ESTUDIO SEA DE SU
-- PACIENTE
-- ---------------------------------------------------------------------
--
-- Dos pedidos de la noche del 12 de diciembre, en una migracion porque
-- tocan la misma tabla y el mismo verificador.
--
-- =====================================================================
-- 1. LA CATEGORIA, ELEGIBLE Y NO SOLO DEDUCIDA
-- =====================================================================
--
-- Hoy la categoria sale del NOMBRE: `exp_es_estudio_de_imagen` busca
-- «ultrasonid», «radiograf», «rx»… La migracion 268 lo decidio asi a
-- proposito y dejo escrito por que: si la categoria se guardara aparte,
-- corregir el tipo de «Hemograma» a «Ultrasonido» dejaria la categoria
-- vieja y el estudio seguiria en la pestana equivocada.
--
-- ESO SIGUE SIENDO CIERTO, y por eso lo que se agrega no REEMPLAZA la
-- deduccion: la PISA solo cuando alguien la eligio a mano. La columna
-- nace NULL y en NULL se queda para los 1 440 estudios importados, que
-- no se reclasifican: siguen dependiendo de su nombre, igual que ayer.
--
-- POR QUE HACE FALTA IGUAL. Medido sobre los nombres reales de
-- Medicavet: «PROMOCION ULTRASONIDO + CONSULTA» se deduce bien, pero
-- nada en el nombre distingue un control posterior a una radiografia de
-- la radiografia misma, y el nombre llega TRUNCADO A 40 CARACTERES
-- desde la importacion —«Examen Directo KOH Deteccion de Acaros y»—,
-- asi que la palabra que decidia la categoria puede no haber entrado.
-- Sin una salida manual, esos estudios quedan en la pestana equivocada
-- para siempre.
--
-- Y EL RIESGO DEL 268 NO VUELVE, porque la diferencia es que ahora la
-- categoria es un campo VISIBLE del formulario: quien corrige el nombre
-- ve la categoria al lado y la cambia si hace falta. Lo que el 268
-- evitaba era un valor guardado que nadie veia.
--
-- DOS VALORES Y NO OCHO. La categoria decide dos cosas y nada mas: en
-- que pestana aparece el estudio y si cuenta como «laboratorio sin
-- revisar». Una lista de ocho categorias clinicas —hematologia,
-- bioquimica, citologia…— seria un campo que nada lee, y eso es
-- exactamente lo que no hay que crear.
-- =====================================================================

ALTER TABLE exp_estudios_lab
  ADD COLUMN IF NOT EXISTS categoria VARCHAR(20);

ALTER TABLE exp_estudios_lab
  DROP CONSTRAINT IF EXISTS exp_estudios_lab_categoria_check;
ALTER TABLE exp_estudios_lab
  ADD CONSTRAINT exp_estudios_lab_categoria_check
  CHECK (categoria IS NULL OR categoria IN ('laboratorio', 'imagen'));

COMMENT ON COLUMN exp_estudios_lab.categoria IS
  'La categoria ELEGIDA a mano. NULL quiere decir «la que diga el nombre», '
  'que es como quedan los estudios importados y los que nadie toco. Se lee '
  'siempre por exp_categoria_de_estudio, nunca sola.';

-- LA UNICA FORMA DE PREGUNTAR POR LA CATEGORIA, desde ahora.
--
-- Que sea una funcion y no un COALESCE repetido en cada consulta es lo
-- mismo que hizo el 268 con el predicado de «pendiente de revisar»: con
-- cuatro lugares preguntando, al sumar la columna elegida habria que
-- haber tocado los cuatro y acertar en los cuatro.
CREATE OR REPLACE FUNCTION exp_categoria_de_estudio(categoria TEXT, tipo TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT COALESCE(
           categoria,
           CASE WHEN exp_es_estudio_de_imagen(tipo) THEN 'imagen' ELSE 'laboratorio' END
         )
$$;

COMMENT ON FUNCTION exp_categoria_de_estudio(TEXT, TEXT) IS
  'La categoria de un estudio: la que alguien eligio, y si nadie eligio, la '
  'que deduce exp_es_estudio_de_imagen del nombre. La usan la ficha del '
  'paciente, el resumen del dia, el panel del medico y la bandeja.';

-- Y EL PREDICADO DE «SIN REVISAR» PASA A PREGUNTARLE A ELLA. Si se
-- quedara con la deduccion por nombre, el medico podria marcar un
-- estudio como imagen y seguiria apareciendo en la bandeja de
-- laboratorio: la eleccion no serviria para nada.
CREATE OR REPLACE FUNCTION exp_estudio_pendiente_de_revisar(e exp_estudios_lab)
RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE AS $$
  SELECT e.estado = 'resultado_recibido'
     AND e.visto_en IS NULL
     AND e.anulado_en IS NULL
     AND exp_categoria_de_estudio(e.categoria, e.tipo_estudio) <> 'imagen'
$$;

-- =====================================================================
-- 2. EL ESTUDIO ES DEL PACIENTE DE SU ATENCION
-- =====================================================================
--
-- `exp_estudios_lab` tiene `paciente_id` Y `atencion_id`, y nada obliga
-- a que la atencion sea de ese paciente. Un resultado de laboratorio
-- colgado del paciente equivocado es de los errores mas caros que puede
-- cometer una clinica: se decide un tratamiento con el hemograma de otro
-- animal.
--
-- MEDIDO EN PRODUCCION ANTES DE ESCRIBIR ESTO (12 de diciembre):
--
--     estudios con atencion ............ 660
--     con la atencion de OTRO paciente ... 0
--
-- Asi que no hay nada que reparar: esto es una puerta que se cierra
-- antes de que entre nadie, no una limpieza.
--
-- POR QUE UN DISPARADOR Y NO UNA VALIDACION EN EL CODIGO. Porque el
-- codigo tiene cinco caminos que escriben estudios —la atencion, la
-- carga suelta, el dictado, la importacion y la correccion— y la
-- validacion habria que ponerla en los cinco y acertar en los cinco. En
-- la base es uno solo y no se puede saltear, ni siquiera desde un
-- guion de operacion.
--
-- NO ES UNA CLAVE FORANEA COMPUESTA, que seria lo canonico, porque
-- `atenciones` no tiene un UNIQUE (id, paciente_id) y agregarselo para
-- esto obligaria a un indice mas en una tabla grande para una
-- comprobacion que una fila resuelve.
-- =====================================================================

CREATE OR REPLACE FUNCTION exp_estudio_de_su_paciente()
RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  paciente_de_la_atencion UUID;
BEGIN
  IF NEW.atencion_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT a.paciente_id INTO paciente_de_la_atencion
    FROM atenciones a WHERE a.id = NEW.atencion_id;

  -- SIN ATENCION NO SE OPINA: la clave foranea ya se encarga de que
  -- exista. Si no existe, el error correcto es el suyo y no este.
  IF paciente_de_la_atencion IS NULL THEN
    RETURN NEW;
  END IF;

  IF paciente_de_la_atencion <> NEW.paciente_id THEN
    RAISE EXCEPTION
      'El estudio es del paciente % y la atencion % es de otro paciente (%). '
      'Un resultado de laboratorio en la ficha equivocada hace que se trate a '
      'un animal con los datos de otro.',
      NEW.paciente_id, NEW.atencion_id, paciente_de_la_atencion
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_exp_estudio_de_su_paciente ON exp_estudios_lab;
CREATE TRIGGER trg_exp_estudio_de_su_paciente
  BEFORE INSERT OR UPDATE OF paciente_id, atencion_id ON exp_estudios_lab
  FOR EACH ROW EXECUTE FUNCTION exp_estudio_de_su_paciente();

COMMENT ON FUNCTION exp_estudio_de_su_paciente() IS
  'Impide que un estudio cuelgue de una atencion de otro paciente. Cinco '
  'caminos del codigo escriben estudios; esta puerta es una sola y no se '
  'puede saltear.';
