-- =====================================================================
-- LA VERIFICACIÓN DE UNA SUSTANCIA ES DE CADA CLÍNICA, NO DE LA LISTA
--
-- La migración 224 sembró diez sustancias de plataforma para Costa Rica
-- con `verificada = false` a propósito: nadie las confirmó contra el
-- reglamento. La pantalla las muestra con la etiqueta «Sin verificar»,
-- que es correcta.
--
-- EL DEFECTO: esa etiqueta no se podía quitar nunca.
-- `verificarSustancia` escribe `WHERE tenant_id = $2`, y las diez
-- sustancias sembradas tienen `tenant_id IS NULL`. O sea que las únicas
-- sustancias que una clínica usa de verdad eran justamente las que no
-- podía verificar: la llamada devolvía «esa sustancia es de la lista
-- del país y no de la clínica».
--
-- Y no se arregla dejando escribir en la fila compartida: si Medicavet
-- verifica «Ketamina» contra el reglamento 37111-S, las otras clínicas
-- del país no heredaron ese trabajo. La verificación es un hecho de una
-- clínica sobre una sustancia, con su fecha, su responsable y la norma
-- contra la que se hizo; no un atributo de la sustancia.
--
-- Por eso vive en su propia tabla y las tres columnas de
-- `ctl_sustancias` se van: dejarlas sería tener el mismo hecho en dos
-- lugares, y el de la fila compartida afirmaría de todas las clínicas
-- lo que verificó una.
-- =====================================================================

CREATE TABLE IF NOT EXISTS ctl_sustancias_verificadas (
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  sustancia_id  UUID NOT NULL REFERENCES ctl_sustancias(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  /* CONTRA QUÉ SE VERIFICÓ. Es obligatorio y es texto libre: «Reglamento
     37111-S, Lista II», «oficio de la Junta de Vigilancia de Drogas del
     12/11/2026», «consulta al Colegio». Una verificación que no dice
     contra qué documento se hizo no se puede volver a revisar, y la
     única razón de ser de esta tabla es que alguien pueda revisarla. */
  norma         TEXT NOT NULL CHECK (btrim(norma) <> ''),
  verificada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  /* QUIÉN. El id sirve para llegar a la persona; el nombre es el que
     tenía el día que verificó, y se guarda aparte a propósito: no es
     una copia que puede divergir del nombre actual, es el dato que
     tiene que sobrevivir a que esa persona se renombre o deje la
     clínica. Si se va, el id queda en nulo y el nombre sigue
     contestando «quién verificó esto». */
  verificada_por UUID REFERENCES personas(id) ON DELETE SET NULL
                  DEFERRABLE INITIALLY DEFERRED,
  verificada_por_nombre TEXT NOT NULL,
  notas         TEXT,
  PRIMARY KEY (tenant_id, sustancia_id)
);

COMMENT ON TABLE ctl_sustancias_verificadas IS
  'Cada clínica declara que revisó una sustancia contra una norma: quién, cuándo y contra qué documento. Una fila por clínica y sustancia; sin fila = «Sin verificar», que es el estado de fábrica.';

ALTER TABLE ctl_sustancias_verificadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctl_sustancias_verificadas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ctl_sustancias_verificadas_tenant ON ctl_sustancias_verificadas;
CREATE POLICY ctl_sustancias_verificadas_tenant ON ctl_sustancias_verificadas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- Lo que ya estuviera verificado se muda antes de que las columnas
-- desaparezcan. Hoy no hay ninguna fila así —se midió: 0 de 12 en la
-- base compartida—, pero la migración no puede depender de eso.
INSERT INTO ctl_sustancias_verificadas
  (tenant_id, sustancia_id, norma, verificada_en, verificada_por, verificada_por_nombre, notas)
SELECT s.tenant_id, s.id,
       'Verificada antes de que se registrara contra qué norma',
       COALESCE(s.verificada_en, now()), s.verificada_por,
       COALESCE(per.nombre, 'sin registro'), s.notas
  FROM ctl_sustancias s
  LEFT JOIN personas per ON per.id = s.verificada_por
 WHERE s.verificada AND s.tenant_id IS NOT NULL
ON CONFLICT DO NOTHING;

ALTER TABLE ctl_sustancias
  DROP COLUMN IF EXISTS verificada,
  DROP COLUMN IF EXISTS verificada_por,
  DROP COLUMN IF EXISTS verificada_en;

-- ---------------------------------------------------------------------
-- Y LA LISTA DE LA NORMA DEJA DE DECIR «Por verificar»
--
-- La semilla de la 224 puso el texto «Por verificar» en `lista`, que es
-- la **lista o anexo de la norma** donde aparece la sustancia («Lista
-- II», «Anexo I»). Metió un estado en un campo de contenido, y en la
-- pantalla se leía «Buprenorfina (estupefaciente · Por verificar)»:
-- parece que la norma tiene una lista llamada así.
--
-- Ahora el estado tiene dónde vivir —esta tabla—, así que el campo se
-- vacía: nadie sabe todavía en qué lista está cada una, y un campo
-- vacío lo dice sin mentir. Solo las de plataforma, y solo si nadie las
-- cambió.
UPDATE ctl_sustancias SET lista = NULL, actualizado_en = now()
 WHERE tenant_id IS NULL AND lista = 'Por verificar';
