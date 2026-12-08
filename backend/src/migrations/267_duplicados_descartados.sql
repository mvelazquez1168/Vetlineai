-- ---------------------------------------------------------------------
-- «NO SON DUPLICADOS»: LA DECISIÓN SE GUARDA
-- ---------------------------------------------------------------------
--
-- La pantalla de servicios sugiere pares que podrían ser el mismo
-- servicio cargado dos veces. Algunas sugerencias son equivocadas y
-- siempre lo van a ser: «OVH 0 a 10 KG» y «OVH 11 a 25 KG» se parecen
-- muchísimo y son dos servicios distintos con dos precios distintos.
--
-- Sin esta tabla, la clínica ve el mismo par equivocado cada vez que
-- abre la pantalla, para siempre. Una sugerencia que no se puede
-- descartar deja de ser una sugerencia: es ruido, y el ruido enseña a
-- ignorar la pantalla entera —incluidos los duplicados de verdad—.
--
-- ---------------------------------------------------------------------
-- SE GUARDA EL PAR, NO EL GRUPO
-- ---------------------------------------------------------------------
--
-- Los grupos se arman encadenando pares parecidos: si A se parece a B y
-- B a C, los tres salen juntos. Si la decisión se guardara por grupo, un
-- grupo de cuatro donde solo uno sobra no se podría arreglar: habría que
-- descartar los cuatro o ninguno.
--
-- Guardando el PAR, decir «estos dos no» saca una sola arista y el resto
-- del grupo sigue sugiriéndose. Es lo que pidió Miguel con «si un grupo
-- tiene varios ítems, que se pueda sacar uno solo del grupo».
--
-- `menor`/`mayor` ordenados: el par (A,B) y el (B,A) son el mismo par, y
-- el índice único lo impone en vez de confiar en que quien escriba los
-- ordene.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS inv_duplicados_descartados (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tipo        TEXT NOT NULL CHECK (tipo IN ('servicio', 'producto')),
  menor       UUID NOT NULL,
  mayor       UUID NOT NULL,
  motivo      TEXT,
  descartado_por UUID REFERENCES personas(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  descartado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (menor < mayor)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_duplicados_descartados_par
  ON inv_duplicados_descartados (tenant_id, tipo, menor, mayor);

COMMENT ON TABLE inv_duplicados_descartados IS
  'Pares que alguien revisó y dijo que NO son el mismo ítem. La pantalla '
  'de posibles duplicados no los vuelve a sugerir. Se guarda el par y no el '
  'grupo, para poder sacar una sola pareja de un grupo de varios.';

-- RLS, igual que el resto: una clínica no ve las decisiones de otra.
ALTER TABLE inv_duplicados_descartados ENABLE ROW LEVEL SECURITY;
ALTER TABLE inv_duplicados_descartados FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS inv_duplicados_descartados_tenant ON inv_duplicados_descartados;
CREATE POLICY inv_duplicados_descartados_tenant ON inv_duplicados_descartados
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
