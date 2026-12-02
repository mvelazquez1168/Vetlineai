-- =====================================================================
-- 221 — POTENCIAL DE CRECIMIENTO: supuestos por clínica y referentes
--
-- Prompt 16c, §2. El potencial lo calcula el motor con SUPUESTOS, y un
-- supuesto que no se puede ver ni cambiar es una cifra inventada con
-- otro nombre. Así que viven en una tabla, con su valor por defecto de
-- plataforma y la nota de por qué ese valor.
--
-- ---------------------------------------------------------------------
-- POR QUÉ DOS TABLAS Y NO UNA
-- ---------------------------------------------------------------------
--
-- Son dos cosas distintas:
--
--   · un SUPUESTO es una decisión de la clínica —«creo que puedo
--     recuperar el 6 % de los perdidos»—, y cada clínica tiene el suyo;
--   · un REFERENTE es un dato del sector con su fuente —«la retención
--     de referencia es 68 %, según tal estudio de tal año»—, es igual
--     para todas y **no se inventa**: si nadie lo cargó, la comparación
--     es contra la propia historia de la clínica y se dice.
--
-- Mezclarlas dejaría a una clínica «configurando» un dato del sector,
-- que es exactamente como nace un número sin fuente.
-- =====================================================================

CREATE TABLE IF NOT EXISTS potencial_supuestos (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULO = el valor por defecto de la plataforma. Mismo molde que
  -- `agente_preguntas` y `crm_palabras_baja`.
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  palanca     VARCHAR(32) NOT NULL CHECK (palanca IN (
                'retencion', 'recuperar_perdidos', 'preventivo',
                'paquetes', 'recompra', 'campanas', 'traslape'
              )),
  -- El rango. Para `traslape` solo se usa `bajo`, que es el factor.
  bajo        NUMERIC(6,3) NOT NULL,
  alto        NUMERIC(6,3) NOT NULL,
  -- POR QUÉ ESE VALOR. Lo lee la persona que decide si cambiarlo, y es
  -- lo que convierte un número suelto en un supuesto discutible.
  nota        TEXT NOT NULL,
  actualizado_por UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT potencial_supuestos_rango CHECK (alto >= bajo)
);

CREATE UNIQUE INDEX IF NOT EXISTS potencial_supuestos_plataforma
  ON potencial_supuestos (palanca) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS potencial_supuestos_tenant
  ON potencial_supuestos (tenant_id, palanca) WHERE tenant_id IS NOT NULL;

ALTER TABLE potencial_supuestos ENABLE ROW LEVEL SECURITY;
ALTER TABLE potencial_supuestos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS potencial_supuestos_tenant_pol ON potencial_supuestos;
CREATE POLICY potencial_supuestos_tenant_pol ON potencial_supuestos
  USING (tenant_id IS NULL OR tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- Los valores por defecto del prompt, con su motivo.
INSERT INTO potencial_supuestos (tenant_id, palanca, bajo, alto, nota) VALUES
  (NULL, 'retencion', 8, 12,
   'Puntos porcentuales de mejora de la retención. Es lo que una clínica logra en 12-18 meses con recordatorios y seguimiento, sin cambiar precios ni horarios. Nunca se supera el referente del sector si hay uno cargado.'),
  (NULL, 'recuperar_perdidos', 5, 8,
   'Porcentaje de los clientes perdidos de los últimos 3 años que vuelve con una campaña de recuperación. Es bajo a propósito: la mayoría se fue por algo y no vuelve por un mensaje.'),
  (NULL, 'preventivo', 20, 40,
   'Aumento de la venta de las categorías preventivas al avisar a tiempo. El rango es ancho porque depende de cuánto se esté avisando hoy.'),
  (NULL, 'paquetes', 10, 15,
   'Porcentaje de clientes activos que se inscribe en un paquete o plan. Si la clínica ya vende paquetes, se mide con su propia historia en vez de usar esto.'),
  (NULL, 'recompra', 10, 20,
   'Aumento de la venta de alimento y servicios recurrentes como grooming, con recordatorio de recompra.'),
  (NULL, 'campanas', 1, 3,
   'Porcentaje sobre la venta total que aportan las campañas segmentadas. Es el más incierto de todos y por eso el más chico.'),
  (NULL, 'traslape', 0.7, 0.7,
   'Factor de traslape entre palancas. Las palancas no son independientes: el cliente que vuelve por el recordatorio preventivo es el mismo que mejora la retención. Después de combinarlas se multiplica por este factor. 0,7 es prudente; subirlo es afirmar que las palancas se pisan poco.')
ON CONFLICT DO NOTHING;

-- =====================================================================
-- LOS REFERENTES DEL SECTOR — de plataforma, con su fuente
-- =====================================================================
--
-- SIN FUENTE NO HAY REFERENTE. La columna es obligatoria porque un
-- número de sector sin fuente es exactamente lo que el 16 prohíbe:
-- comparar la clínica contra algo que nadie puede verificar.
--
-- NACE VACÍA A PROPÓSITO. No se siembra «retención de referencia 68 %»
-- porque no tenemos un estudio que lo respalde. Mientras esté vacía, el
-- potencial se compara solo contra la historia de la clínica y lo dice.
CREATE TABLE IF NOT EXISTS referentes_sector (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clave     VARCHAR(48) NOT NULL UNIQUE,
  valor     NUMERIC(10,3) NOT NULL,
  unidad    VARCHAR(16) NOT NULL DEFAULT 'porcentaje',
  fuente    TEXT NOT NULL,
  anio      SMALLINT NOT NULL,
  nota      TEXT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE referentes_sector IS
  'Referentes del sector para comparar. Nace vacía: sin un estudio detrás no se carga un número. Si está vacía, el potencial compara contra la propia historia de la clínica y lo dice.';
