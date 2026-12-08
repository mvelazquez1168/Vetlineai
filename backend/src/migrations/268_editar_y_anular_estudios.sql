-- ---------------------------------------------------------------------
-- UN ESTUDIO CARGADO SE PUEDE CORREGIR, Y LA CORRECCIÓN SE VE
-- ---------------------------------------------------------------------
--
-- Caso real: dos ultrasonidos de Mikka (expediente 2168) quedaron
-- cargados como «Hemograma», y uno con el laboratorio escrito «Ibeitar»
-- en lugar de «Albeitar». No había ninguna forma de arreglarlo: el
-- estudio se cargaba y quedaba así para siempre.
--
-- Lo que no se puede corregir se borra y se vuelve a cargar, y entonces
-- se pierde quién lo pidió, cuándo llegó la muestra y el archivo. Por
-- eso la corrección va con historia: lo que cambió, quién y cuándo.
--
-- ---------------------------------------------------------------------
-- ANULAR NO ES BORRAR
-- ---------------------------------------------------------------------
--
-- Un estudio cargado por error se anula con un motivo y deja de contar
-- como pendiente de revisar, pero la fila queda. Es historia clínica:
-- si alguien la vio y tomó una decisión con ella, borrarla deja un
-- hueco que después nadie puede explicar.
-- ---------------------------------------------------------------------

ALTER TABLE exp_estudios_lab
  ADD COLUMN IF NOT EXISTS anulado_en      TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS anulado_por     UUID REFERENCES personas(id)
                                             DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS anulacion_motivo TEXT;

COMMENT ON COLUMN exp_estudios_lab.anulado_en IS
  'Cargado por error y anulado. La fila queda: es historia clinica. '
  'Un estudio anulado no cuenta como pendiente de revisar.';

-- ---------------------------------------------------------------------
-- QUÉ ES UN ESTUDIO DE IMÁGENES, EN UN SOLO LUGAR
-- ---------------------------------------------------------------------
--
-- Un ultrasonido no es un laboratorio: no tiene analitos, no tiene
-- rangos de referencia y lo que importa es el informe y las imágenes.
-- Va en «Imágenes y documentos».
--
-- `tipo_estudio` es texto libre a propósito (ninguna lista cubre todo
-- lo que se pide), así que la categoría se DEDUCE del nombre en vez de
-- guardarse aparte. Si se guardara aparte, corregir el tipo de
-- «Hemograma» a «Ultrasonido» dejaría la categoría vieja y el estudio
-- seguiría en la pestaña equivocada —que es justo el defecto que esto
-- viene a cerrar—.
--
-- Una sola definición, en la base, para que la lista, los contadores y
-- los reportes no puedan discrepar.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION exp_es_estudio_de_imagen(tipo TEXT)
RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT inmutable_unaccent(lower(coalesce(tipo, ''))) ~
         '(ultrasonid|ecograf|ecocardio|radiograf|rayos *x|tomograf|resonanc|endoscop|\mtac\M|\mrx\M|doppler)'
$$;

COMMENT ON FUNCTION exp_es_estudio_de_imagen(TEXT) IS
  'Un estudio de imagenes va en la pestana «Imagenes y documentos» y no '
  'cuenta como laboratorio pendiente de revisar. Se deduce del nombre '
  'porque tipo_estudio es texto libre: guardarlo aparte dejaria la '
  'categoria vieja al corregir el tipo.';

-- ---------------------------------------------------------------------
-- LA HISTORIA DE CAMBIOS
-- ---------------------------------------------------------------------
--
-- Un campo por fila, no un jsonb con el estudio entero: lo que se
-- muestra es «el tipo pasó de Hemograma a Ultrasonido», y armar esa
-- frase desde dos fotos completas obliga a compararlas en cada lectura.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS exp_estudios_cambios (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  estudio_id  UUID NOT NULL REFERENCES exp_estudios_lab(id) ON DELETE CASCADE,
  campo       VARCHAR(40) NOT NULL,
  valor_antes   TEXT,
  valor_despues TEXT,
  cambiado_por  UUID REFERENCES personas(id) ON DELETE SET NULL
                  DEFERRABLE INITIALLY DEFERRED,
  cambiado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_exp_estudios_cambios_estudio
  ON exp_estudios_cambios (estudio_id, cambiado_en DESC);

ALTER TABLE exp_estudios_cambios ENABLE ROW LEVEL SECURITY;
ALTER TABLE exp_estudios_cambios FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS exp_estudios_cambios_tenant ON exp_estudios_cambios;
CREATE POLICY exp_estudios_cambios_tenant ON exp_estudios_cambios
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- LA HISTORIA NO SE REESCRIBE: SOLO SE AGREGA
-- ---------------------------------------------------------------------
--
-- EL GUARDA VA DENTRO DEL CUERPO, NO EN EL `WHEN`. La primera versión
-- lo puso en el `WHEN (fact_es_operacion_directa())` y el trigger
-- NUNCA disparaba: `pg_trigger_depth()` vale 0 cuando Postgres evalúa
-- la condición —todavía no entró al trigger— y la función pregunta por
-- `= 1`. El verificador lo encontró: el UPDATE a la historia pasaba.
--
-- Adentro, la profundidad sí es 1 para una sentencia del cliente y 2 o
-- más para una cascada, que es justo la distinción que hace falta: al
-- borrar el estudio, el ON DELETE CASCADE tiene que poder llevarse sus
-- filas de historia.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION exp_estudios_cambios_solo_agregar()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF fact_es_operacion_directa() THEN
    RAISE EXCEPTION 'La historia de cambios de un estudio no se modifica ni se borra.';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

DROP TRIGGER IF EXISTS trg_exp_estudios_cambios_solo_agregar ON exp_estudios_cambios;
CREATE TRIGGER trg_exp_estudios_cambios_solo_agregar
  BEFORE UPDATE OR DELETE ON exp_estudios_cambios
  FOR EACH ROW
  EXECUTE FUNCTION exp_estudios_cambios_solo_agregar();

-- ---------------------------------------------------------------------
-- «PENDIENTE DE REVISAR», EN UN SOLO LUGAR
-- ---------------------------------------------------------------------
--
-- El aviso de «resultados de laboratorio sin revisar» se calculaba en
-- cuatro consultas distintas (la ficha, el resumen del día, el panel del
-- médico y la bandeja), y ya habían divergido: tres preguntaban por
-- `estado = 'resultado_recibido'` y la cuarta por `fecha_resultado IS
-- NOT NULL`, que también es cierto para un estudio cancelado.
--
-- Al sumar los anulados y las imágenes habría que haber tocado las
-- cuatro y acertar en las cuatro. Con el predicado acá, las cuatro
-- preguntan lo mismo por construcción.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION exp_estudio_pendiente_de_revisar(e exp_estudios_lab)
RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE AS $$
  SELECT e.estado = 'resultado_recibido'
     AND e.visto_en IS NULL
     AND e.anulado_en IS NULL
     AND NOT exp_es_estudio_de_imagen(e.tipo_estudio)
$$;

COMMENT ON FUNCTION exp_estudio_pendiente_de_revisar(exp_estudios_lab) IS
  'La unica definicion de «resultado de laboratorio sin revisar». La usan '
  'la ficha del paciente, el resumen del dia, el panel del medico y la '
  'bandeja de pendientes.';
