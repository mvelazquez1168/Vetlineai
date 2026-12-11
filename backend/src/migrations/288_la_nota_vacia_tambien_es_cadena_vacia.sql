-- ---------------------------------------------------------------------
-- «VACÍA» ES NULL *Y* CADENA VACÍA
-- ---------------------------------------------------------------------
--
-- La 287 dejó llenar la nota médica de una atención importada «si
-- estaba vacía», y escribió eso como `OLD.nota_medica IS NULL`. La
-- importación original no dejó NULL: dejó cadena vacía. Resultado: la
-- excepción no se aplicaba a ninguna de las 4 354 filas y la carga
-- seguía rebotando con el mismo mensaje.
--
-- Es el mismo error que ya costó una ronda con los nombres de persona:
-- una función devolvía '' donde uno esperaba NULL. «Vacío» en esta base
-- hay que preguntarlo con `COALESCE(x,'') = ''`, nunca con `IS NULL`.
--
-- Y la firma: se acepta tanto `firmada_por IS NULL` como una atención
-- importada sin médico de la clínica. Lo que no se acepta nunca es
-- CAMBIAR una nota que ya decía algo.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION exp_atencion_cerrada_inmutable() RETURNS trigger AS $$
DECLARE
  v_importada_sin_firma BOOLEAN;
BEGIN
  IF NOT fact_es_operacion_directa() THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.estado = 'cerrada' THEN
      RAISE EXCEPTION 'La atención del % no se borra: es un registro médico cerrado. Se anula o se le agrega una adenda.', to_char(OLD.creado_en, 'DD/MM/YYYY');
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.estado = 'cerrada' THEN
    v_importada_sin_firma :=
      OLD.origen_sistema IS NOT NULL AND OLD.firmada_por IS NULL;

    IF NEW.peso IS DISTINCT FROM OLD.peso
       OR NEW.temperatura IS DISTINCT FROM OLD.temperatura
       OR NEW.paciente_id IS DISTINCT FROM OLD.paciente_id
       OR NEW.medico_id IS DISTINCT FROM OLD.medico_id THEN
      RAISE EXCEPTION 'La atención ya está cerrada y firmada: no se edita. Agregale una adenda con el motivo.';
    END IF;

    IF NEW.nota_medica IS DISTINCT FROM OLD.nota_medica
       AND NOT (v_importada_sin_firma AND COALESCE(btrim(OLD.nota_medica), '') = '') THEN
      RAISE EXCEPTION 'La atención ya está cerrada y firmada: no se edita. Agregale una adenda con el motivo.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
