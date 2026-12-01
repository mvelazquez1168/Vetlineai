-- ---------------------------------------------------------------------
-- 213 — RESULTADOS QUE NO SON UN NUMERO (ajustes de laboratorio del
--       2026-11-30, §3 y §4)
--
-- ---------------------------------------------------------------------
-- EL CALLEJON SIN SALIDA
-- ---------------------------------------------------------------------
--
-- La lectura con IA de un informe de piel devolvia tres resultados que
-- el sistema no podia guardar —cultivo por hongos, tincion de Gram,
-- KOH/raspado—, avisaba «No se cargaron · 3» y dejaba «Confirmar los
-- valores» DESHABILITADO. No era un error de la IA: los tres son
-- resultados DESCRIPTIVOS y `exp_analitos` solo admitia numericos
-- (unidad, ref_min, ref_max). Un informe de micologia entero no se podia
-- registrar.
--
-- ---------------------------------------------------------------------
-- TRES TIPOS DE RESULTADO
-- ---------------------------------------------------------------------
--
--   · `numerico` — lo de siempre: unidad y rango de referencia;
--   · `cualitativo` — opciones cerradas («positivo»/«negativo»,
--     «presencia»/«ausencia») con su valor normal;
--   · `texto` — libre, para lo que solo se puede describir.
--
-- `exp_lab_resultados.valor_texto` YA EXISTIA: lo que faltaba era que el
-- catalogo dijera que un analito se mide asi, y que la pantalla lo
-- supiera. Por eso esto es casi todo catalogo.
--
-- ---------------------------------------------------------------------
-- EL CATALOGO PASA A SER DE LA PLATAFORMA **Y** DE LA CLINICA
-- ---------------------------------------------------------------------
--
-- `exp_analitos` no tenia `tenant_id`: era una lista unica para todas.
-- El §4 pide que el medico pueda agregar un analito DESDE EL MODAL
-- cuando la lectura trae algo que no esta —«Agregar al catalogo»—, y eso
-- es de su clinica, no de la plataforma.
--
-- Mismo patron que `vta_motivos_descuento`: NULL es de la plataforma y
-- se ve desde todas; una fila con `tenant_id` es de esa clinica. El
-- codigo sigue siendo la clave de las series, asi que el indice unico
-- pasa a ser por (tenant, codigo, especie) con su version parcial para
-- la plataforma.
--
-- ---------------------------------------------------------------------
-- LOS SINONIMOS, PARA QUE LA SEGUNDA LECTURA RECONOZCA
-- ---------------------------------------------------------------------
--
-- «Asociar a un analito existente» no sirve de nada si al proximo
-- informe del mismo laboratorio hay que volver a asociarlo a mano. El
-- texto que vino en el informe se guarda, y la lectura lo mira antes de
-- declarar que no reconoce.
-- ---------------------------------------------------------------------

ALTER TABLE exp_analitos
  ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE
    DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS tipo_resultado VARCHAR(12) NOT NULL DEFAULT 'numerico',
  -- Para los cualitativos: las opciones y cuál es la normal.
  ADD COLUMN IF NOT EXISTS opciones TEXT[],
  ADD COLUMN IF NOT EXISTS valor_normal VARCHAR(60),
  ADD COLUMN IF NOT EXISTS creado_por UUID REFERENCES personas(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED;

-- ---------------------------------------------------------------------
-- UN RESULTADO DESCRIPTIVO NO TIENE UNIDAD NI ESPECIE
-- ---------------------------------------------------------------------
--
-- Las dos columnas eran NOT NULL porque el catalogo nacio solo numerico:
-- un hematocrito es «%» y su rango depende de si es perro o gato. Una
-- tincion de Gram no tiene unidad, y es la misma tincion en las dos
-- especies.
--
-- NULL EN `especie` SIGNIFICA «TODAS», y es lo que hace que estos
-- analitos no haya que sembrarlos dos veces. Los numericos siguen
-- llevando la suya: el rango por especie es justamente lo que el §7
-- pide respetar.
ALTER TABLE exp_analitos ALTER COLUMN unidad DROP NOT NULL;
ALTER TABLE exp_analitos ALTER COLUMN especie DROP NOT NULL;

COMMENT ON COLUMN exp_analitos.especie IS
  'NULL = vale para todas las especies. Con valor = el rango es de esa especie.';

ALTER TABLE exp_analitos DROP CONSTRAINT IF EXISTS exp_analitos_tipo_resultado_check;
ALTER TABLE exp_analitos
  ADD CONSTRAINT exp_analitos_tipo_resultado_check
  CHECK (tipo_resultado IN ('numerico', 'cualitativo', 'texto'));

-- UN CUALITATIVO SIN OPCIONES NO SE PUEDE LLENAR, y un numerico con
-- opciones es una contradiccion: la base lo impide en vez de dejar que
-- la pantalla lo descubra.
ALTER TABLE exp_analitos DROP CONSTRAINT IF EXISTS exp_analitos_opciones_coherentes;
ALTER TABLE exp_analitos
  ADD CONSTRAINT exp_analitos_opciones_coherentes
  CHECK (
    (tipo_resultado = 'cualitativo' AND opciones IS NOT NULL AND array_length(opciones, 1) >= 2)
    OR (tipo_resultado <> 'cualitativo' AND opciones IS NULL)
  );

COMMENT ON COLUMN exp_analitos.tenant_id IS
  'NULL = catálogo de la plataforma, visible para todas. Con valor = analito propio de esa clínica.';
COMMENT ON COLUMN exp_analitos.tipo_resultado IS
  'numerico (unidad y rango), cualitativo (opciones cerradas) o texto (libre).';

CREATE UNIQUE INDEX IF NOT EXISTS exp_analitos_codigo_plataforma
  ON exp_analitos (codigo, COALESCE(especie, ''))
  WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS exp_analitos_codigo_clinica
  ON exp_analitos (tenant_id, codigo, COALESCE(especie, ''))
  WHERE tenant_id IS NOT NULL;

ALTER TABLE exp_analitos ENABLE ROW LEVEL SECURITY;
ALTER TABLE exp_analitos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS exp_analitos_tenant ON exp_analitos;
-- Se ve lo propio y lo de la plataforma; se escribe solo lo propio.
CREATE POLICY exp_analitos_tenant ON exp_analitos
  USING (tenant_id IS NULL OR tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

-- ---------------------------------------------------------------------
-- LOS SINONIMOS
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS exp_analito_sinonimos (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Por clínica: cada laboratorio nombra las cosas a su manera, y el
  -- sinónimo que aprende una clínica no tiene por qué valer para otra.
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  analito_id  UUID NOT NULL REFERENCES exp_analitos(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  -- El texto tal como vino en el informe, en minúsculas y sin tildes.
  texto       VARCHAR(120) NOT NULL,
  creado_por  UUID REFERENCES personas(id) ON DELETE SET NULL
                DEFERRABLE INITIALLY DEFERRED,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, texto)
);

ALTER TABLE exp_analito_sinonimos ENABLE ROW LEVEL SECURITY;
ALTER TABLE exp_analito_sinonimos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS exp_analito_sinonimos_tenant ON exp_analito_sinonimos;
CREATE POLICY exp_analito_sinonimos_tenant ON exp_analito_sinonimos
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

-- ---------------------------------------------------------------------
-- LA SEMILLA DESCRIPTIVA
-- ---------------------------------------------------------------------
--
-- Los estudios veterinarios que el §3 nombra. Van al catalogo de la
-- PLATAFORMA porque son los de cualquier clinica: cultivos,
-- antibiograma, citologias, raspados, KOH, tinciones, sedimento
-- urinario, coprologico y tricograma.
--
-- LOS GRUPOS SON LOS QUE YA EXISTEN mas los nuevos que estos piden
-- (microbiologia, citologia, dermatologia, coprologico): la vista de
-- Analitica los usa como pestañas.
INSERT INTO exp_analitos
  (codigo, nombre, tipo_resultado, opciones, valor_normal, grupo, orden, activo)
SELECT * FROM (VALUES
  -- Microbiología
  ('CULT_BACT', 'Cultivo bacteriano', 'cualitativo',
   ARRAY['sin crecimiento', 'crecimiento escaso', 'crecimiento moderado', 'crecimiento abundante'],
   'sin crecimiento', 'microbiologia', 10, true),
  ('CULT_HONGOS', 'Cultivo para hongos', 'cualitativo',
   ARRAY['negativo', 'positivo'], 'negativo', 'microbiologia', 20, true),
  ('ANTIBIOGRAMA', 'Antibiograma', 'texto',
   NULL, NULL, 'microbiologia', 30, true),
  ('GRAM', 'Tinción de Gram', 'texto',
   NULL, NULL, 'microbiologia', 40, true),
  -- Dermatología
  ('KOH', 'KOH / raspado cutáneo', 'cualitativo',
   ARRAY['negativo', 'positivo'], 'negativo', 'dermatologia', 10, true),
  ('TRICOGRAMA', 'Tricograma', 'texto',
   NULL, NULL, 'dermatologia', 20, true),
  ('ACAROS', 'Raspado para ácaros', 'cualitativo',
   ARRAY['negativo', 'positivo'], 'negativo', 'dermatologia', 30, true),
  -- Citología
  ('CITOLOGIA', 'Citología', 'texto',
   NULL, NULL, 'citologia', 10, true),
  ('CITO_OIDO', 'Citología de oído', 'texto',
   NULL, NULL, 'citologia', 20, true),
  -- Urianálisis descriptivo
  ('SEDIMENTO', 'Sedimento urinario', 'texto',
   NULL, NULL, 'urianalisis', 50, true),
  ('PROTEINA_U', 'Proteína en orina', 'cualitativo',
   ARRAY['negativo', 'trazas', '+', '++', '+++'], 'negativo', 'urianalisis', 60, true),
  ('SANGRE_U', 'Sangre en orina', 'cualitativo',
   ARRAY['negativo', 'trazas', '+', '++', '+++'], 'negativo', 'urianalisis', 70, true),
  -- Coprológico
  ('COPRO_DIRECTO', 'Coprológico directo', 'cualitativo',
   ARRAY['negativo', 'positivo'], 'negativo', 'coprologico', 10, true),
  ('COPRO_FLOTACION', 'Coprológico por flotación', 'texto',
   NULL, NULL, 'coprologico', 20, true),
  ('GIARDIA', 'Giardia (antígeno)', 'cualitativo',
   ARRAY['negativo', 'positivo'], 'negativo', 'coprologico', 30, true)
) AS v(codigo, nombre, tipo_resultado, opciones, valor_normal, grupo, orden, activo)
WHERE NOT EXISTS (
  SELECT 1 FROM exp_analitos a
   WHERE a.tenant_id IS NULL AND a.codigo = v.codigo
);

-- ---------------------------------------------------------------------
-- LA BANDERA «ALTERADO»
-- ---------------------------------------------------------------------
--
-- `exp_lab_resultados.bandera` admitia alto, bajo y normal. Un cultivo
-- positivo esta fuera de rango y no es ninguna de las tres: no hay una
-- recta donde ponerlo. `alterado` es su bandera, y la pantalla lo pinta
-- con el mismo color clinico que un hematocrito bajo.
ALTER TABLE exp_lab_resultados DROP CONSTRAINT IF EXISTS exp_lab_resultados_bandera_check;
ALTER TABLE exp_lab_resultados
  ADD CONSTRAINT exp_lab_resultados_bandera_check
  CHECK (bandera IS NULL OR bandera IN ('alto', 'bajo', 'normal', 'alterado'));
