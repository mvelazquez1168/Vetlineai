-- ---------------------------------------------------------------------
-- LAS PLANTILLAS DEL EXAMEN, EDITABLES POR LA CLÍNICA — 20/12/2026
-- ---------------------------------------------------------------------
--
-- El modelo ya estaba (migración 105): `exp_plantillas_atencion` con
-- `tenant_id` nulo para las de la plataforma, y desde la 321 cada motivo
-- de consulta apunta a la suya. Lo que no había era pantalla ni forma de
-- crear una propia, que es el D-041.
--
-- ---------------------------------------------------------------------
-- LO QUE ESTA MIGRACIÓN ARREGLA DE VERDAD: SE PODÍA ESCRIBIR SOBRE LAS
-- PLANTILLAS DE LA PLATAFORMA
-- ---------------------------------------------------------------------
--
-- La política de la 105 es:
--
--     USING (tenant_id IS NULL OR tenant_id = current_setting('app.tenant_id'))
--
-- y **no tiene `WITH CHECK`**. En Postgres, cuando una política no
-- declara `WITH CHECK`, se usa su `USING` como control de escritura. O
-- sea que con esa política, desde cualquier clínica:
--
--   · un INSERT con `tenant_id = NULL` creaba una plantilla **de la
--     plataforma**, visible para TODAS las clínicas;
--   · un UPDATE sobre una fila de plataforma la cambiaba para todas.
--
-- Nadie lo hizo porque hasta hoy no existía ninguna ruta que escribiera
-- en esta tabla. Al construir la pantalla, deja de ser teórico.
--
-- Se separa en dos políticas: una de LECTURA, que sigue dejando ver las
-- de la plataforma, y una de ESCRITURA, que exige que la fila sea de la
-- clínica que escribe. `FORCE ROW LEVEL SECURITY` ya está puesto en la
-- 105, así que también alcanza al dueño de la tabla.
-- ---------------------------------------------------------------------

DROP POLICY IF EXISTS exp_plantillas_atencion_tenant ON exp_plantillas_atencion;

-- LEER: las propias y las de la plataforma.
CREATE POLICY exp_plantillas_lectura ON exp_plantillas_atencion
  FOR SELECT
  USING (tenant_id IS NULL OR tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ESCRIBIR: solo las propias. Una plantilla de plataforma se duplica,
-- no se edita: la copia nace con el `tenant_id` de la clínica.
CREATE POLICY exp_plantillas_escritura_insert ON exp_plantillas_atencion
  FOR INSERT
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

CREATE POLICY exp_plantillas_escritura_update ON exp_plantillas_atencion
  FOR UPDATE
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

CREATE POLICY exp_plantillas_escritura_delete ON exp_plantillas_atencion
  FOR DELETE
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE exp_plantillas_atencion IS
  'Qué sistemas se examinan en cada tipo de atención. Las de tenant_id NULL son de la '
  'plataforma: se ven desde todas las clínicas y NINGUNA puede escribirlas (migración 328). '
  'Una clínica duplica la que quiere cambiar y edita su copia.';

-- ---------------------------------------------------------------------
-- DE QUÉ PLANTILLA SE COPIÓ, para poder decirlo en la pantalla
-- ---------------------------------------------------------------------
--
-- No es decorativo: cuando alguien duplica «Consulta general» y le
-- agrega dos sistemas, seis meses después nadie se acuerda de si esa
-- lista salió de la nuestra o la escribió entera. Con esto la pantalla
-- puede decir «copiada de Consulta general (de Vetline)».
ALTER TABLE exp_plantillas_atencion
  ADD COLUMN IF NOT EXISTS copiada_de_id UUID
    REFERENCES exp_plantillas_atencion(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS actualizado_en TIMESTAMPTZ;

COMMENT ON COLUMN exp_plantillas_atencion.copiada_de_id IS
  'La plantilla de la que esta es copia, si se creó con «Duplicar». Nulo en las escritas de cero.';

-- ---------------------------------------------------------------------
-- UN NOMBRE NO SE REPITE DENTRO DE LA MISMA CLÍNICA
-- ---------------------------------------------------------------------
--
-- Dos plantillas llamadas «Dermatología» en la misma clínica son un
-- problema de la persona que tiene que elegir una en un selector, no del
-- sistema: no hay forma de saber cuál es cuál.
CREATE UNIQUE INDEX IF NOT EXISTS idx_plantillas_nombre_por_clinica
  ON exp_plantillas_atencion (tenant_id, lower(nombre))
  WHERE tenant_id IS NOT NULL;
