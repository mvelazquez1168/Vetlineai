-- ---------------------------------------------------------------------
-- COMPLETAR UNA ATENCIÓN IMPORTADA NO ES EDITAR LO FIRMADO
-- Pedido urgente del 10 de diciembre: el historial de Digital Vet.
-- ---------------------------------------------------------------------
--
-- `exp_atencion_cerrada_inmutable` (migración 101) prohíbe cambiar
-- `nota_medica`, `peso`, `temperatura`, `paciente_id` y `medico_id` de
-- una atención cerrada. Es correcto y no se toca: un registro médico
-- firmado se corrige con una adenda, no editándolo.
--
-- PERO UNA ATENCIÓN IMPORTADA NO LA FIRMÓ NADIE ACÁ. Las 4 354 de
-- Medicavet entraron con `origen_sistema = 'digital_vet'`, sin médico de
-- esta clínica y sin firma; el reporte DIN-65 trae el Detalle completo
-- que la importación original no trajo, y cargarlo es TERMINAR DE
-- IMPORTAR, no corregir lo que alguien escribió.
--
-- LA EXCEPCIÓN ES LO MÁS ANGOSTA QUE SE PUEDE, y por eso tiene tres
-- condiciones a la vez:
--
--   1. la fila es importada (`origen_sistema IS NOT NULL`);
--   2. nadie la firmó (`firmada_por IS NULL`);
--   3. el campo estaba VACÍO. No se permite cambiar un valor por otro:
--      solo llenar lo que no tenía nada.
--
-- Con las tres, el día que un médico firme una atención importada
-- —porque le agregó algo y la cerró— vuelve a quedar protegida como
-- cualquier otra.
--
-- NO SE AFLOJA NADA PARA LO PROPIO: una atención escrita en Vetline
-- sigue sin poder cambiar ni una de las cinco columnas.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION exp_atencion_cerrada_inmutable() RETURNS trigger AS $$
DECLARE
  v_es_importada_sin_firma BOOLEAN;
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
    v_es_importada_sin_firma :=
      OLD.origen_sistema IS NOT NULL AND OLD.firmada_por IS NULL;

    IF NEW.peso IS DISTINCT FROM OLD.peso
       OR NEW.temperatura IS DISTINCT FROM OLD.temperatura
       OR NEW.paciente_id IS DISTINCT FROM OLD.paciente_id
       OR NEW.medico_id IS DISTINCT FROM OLD.medico_id THEN
      RAISE EXCEPTION 'La atención ya está cerrada y firmada: no se edita. Agregale una adenda con el motivo.';
    END IF;

    -- LA NOTA MÉDICA: se puede LLENAR si estaba vacía y la atención es
    -- importada y sin firma. Cambiar una nota que ya decía algo sigue
    -- prohibido, venga de donde venga.
    IF NEW.nota_medica IS DISTINCT FROM OLD.nota_medica
       AND NOT (v_es_importada_sin_firma AND OLD.nota_medica IS NULL) THEN
      RAISE EXCEPTION 'La atención ya está cerrada y firmada: no se edita. Agregale una adenda con el motivo.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION exp_atencion_cerrada_inmutable() IS
  'Una atención cerrada no se edita ni se borra. Única excepción, desde la 287: en una atención '
  'IMPORTADA y SIN FIRMA se puede LLENAR la nota médica si estaba vacía, porque completar lo que '
  'la importación no trajo es terminar de importar, no corregir lo que alguien escribió.';
