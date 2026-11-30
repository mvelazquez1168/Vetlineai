-- ---------------------------------------------------------------------
-- 180 — LA INTERPRETACIÓN CON IA DE UN ESTUDIO DE LABORATORIO (07e)
--
-- QUÉ RESUELVE. Cuando llega un resultado, el médico transcribe los
-- valores y después los interpreta. Lo primero lo hace la lectura del
-- informe (no necesita tabla: no persiste nada hasta que el médico
-- confirma). Lo segundo es esto.
--
-- CADA GENERACIÓN ES UNA FILA, no un campo que se sobrescribe. Dos
-- motivos, y el segundo es el que importa:
--
--   · el consumo de IA ya se gastó, así que borrar la interpretación
--     anterior no devuelve nada y sí borra la evidencia de qué se pagó;
--   · un médico puede generarla de nuevo después de corregir un valor
--     mal leído, y querer comparar las dos. Pisar la primera convierte
--     «me dijo otra cosa» en una discusión sin papeles.
--
-- NACE SIN REVISAR, y eso no es un detalle de flujo: es la diferencia
-- entre un apoyo y un diagnóstico. Solo lo revisado puede citarse en la
-- nota de la atención o publicarse al cliente. La revisión es
-- IDEMPOTENTE —revisar dos veces no cambia al revisor original—, porque
-- quien revisó primero es quien se hizo responsable.
--
-- SE GUARDA EL PROMPT USADO. Un texto generado sin el prompt que lo
-- generó no se puede auditar: si mañana el prompt cambia y la
-- interpretación de ayer dice algo raro, sin esto no hay forma de saber
-- si el raro era el prompt o el modelo.
--
-- LA EXPLICACIÓN PARA EL DUEÑO vive en la misma fila y no en otra tabla:
-- es la misma interpretación dicha en otro registro, y separarlas
-- permitiría publicar una explicación cuya interpretación se editó
-- después.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS exp_lab_interpretaciones (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  estudio_id     UUID NOT NULL REFERENCES exp_estudios_lab(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  paciente_id    UUID NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  -- Quién la pidió. `SET NULL` y no `CASCADE`: si el médico se va de la
  -- clínica, la interpretación es parte del expediente del paciente.
  pedida_por     UUID REFERENCES personas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  pedida_en      TIMESTAMPTZ NOT NULL DEFAULT now(),

  modelo         VARCHAR(80) NOT NULL,
  prompt_usado   TEXT NOT NULL,
  texto          TEXT NOT NULL,
  tokens_entrada INTEGER NOT NULL DEFAULT 0,
  tokens_salida  INTEGER NOT NULL DEFAULT 0,

  -- QUÉ NO SE INTERPRETÓ Y POR QUÉ. Los cualitativos y los analitos sin
  -- catalogar no van al modelo —un «negativo» convertido en 0 se leería
  -- como un valor fuera de rango—, y la pantalla tiene que poder
  -- decirlo. Si no se guardara, habría que recalcularlo cada vez, con el
  -- riesgo de que el resultado cambie porque el catálogo cambió.
  no_interpretados JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- La revisión del médico. `texto_revisado` guarda lo que quedó después
  -- de editar: el original no se pisa, así que se puede ver qué cambió.
  revisada_en    TIMESTAMPTZ,
  revisada_por   UUID REFERENCES personas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  texto_revisado TEXT,

  -- La explicación en lenguaje simple para el dueño, y cuándo se le
  -- publicó. Se genera desde una interpretación YA REVISADA.
  explicacion_cliente        TEXT,
  explicacion_publicada_en   TIMESTAMPTZ,
  explicacion_tokens_entrada INTEGER NOT NULL DEFAULT 0,
  explicacion_tokens_salida  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS exp_lab_interpretaciones_estudio_idx
  ON exp_lab_interpretaciones (estudio_id, pedida_en DESC);
CREATE INDEX IF NOT EXISTS exp_lab_interpretaciones_paciente_idx
  ON exp_lab_interpretaciones (paciente_id, pedida_en DESC);

ALTER TABLE exp_lab_interpretaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE exp_lab_interpretaciones FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS exp_lab_interpretaciones_tenant ON exp_lab_interpretaciones;
CREATE POLICY exp_lab_interpretaciones_tenant ON exp_lab_interpretaciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- LA OPCIÓN POR CLÍNICA de interpretar al confirmar los resultados.
--
-- DESACTIVADA POR DEFECTO, como pide el prompt: una llamada al modelo
-- por cada estudio confirmado es plata que la clínica no pidió gastar.
--
-- Va como COLUMNA de `exp_parametros_clinicos` —que es una fila por
-- clínica con una columna por parámetro, no una tabla de clave/valor— y
-- no en `tenants`: es un parámetro clínico, de la misma clase que la
-- escala de condición corporal que ya vive ahí.
-- ---------------------------------------------------------------------
ALTER TABLE exp_parametros_clinicos
  ADD COLUMN IF NOT EXISTS lab_interpretar_al_confirmar BOOLEAN NOT NULL DEFAULT false;
