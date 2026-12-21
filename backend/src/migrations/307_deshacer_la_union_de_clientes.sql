-- =====================================================================
-- Migración 307 — DESHACER UNA UNIÓN DE CLIENTES
-- =====================================================================
--
-- Miguel pidió el 15/12 «auditoría y reversa». La auditoría estaba
-- (`crm_unificaciones`, migración 126) pero **con la reversa no
-- alcanzaba**: `detalle.movido` guarda CUÁNTAS filas se movieron de cada
-- tabla, no cuáles. Con un conteo no hay reversa posible: después de
-- unir, las 180 ventas que vinieron de la ficha absorbida son
-- indistinguibles de las que el sobreviviente ya tenía.
--
-- Así que se guarda cada fila movida. Una tabla y no un jsonb más grande:
-- una unión de la ficha de ANDREA QUIROS MENDEZ movería más de mil
-- ventas, y mil ids adentro de una celda es un dato que no se puede
-- consultar ni indexar.
-- =====================================================================

CREATE TABLE IF NOT EXISTS crm_unificacion_filas (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  unificacion_id  UUID NOT NULL REFERENCES crm_unificaciones(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  -- Qué se movió y de dónde a dónde. `columna` porque una misma tabla
  -- puede apuntar al cliente por dos columnas distintas
  -- (`fact_comprobantes.receptor_propietario_id`, por ejemplo).
  tabla           TEXT NOT NULL,
  columna         TEXT NOT NULL,
  -- EL ID DE LA FILA MOVIDA, sin FK: la tabla es distinta en cada fila,
  -- así que no hay una sola a la que apuntar.
  fila_id         UUID NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crm_unificacion_filas_unificacion
  ON crm_unificacion_filas (unificacion_id);

ALTER TABLE crm_unificacion_filas ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_unificacion_filas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_unificacion_filas_tenant ON crm_unificacion_filas;
CREATE POLICY crm_unificacion_filas_tenant ON crm_unificacion_filas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE crm_unificacion_filas IS
  'Cada fila que una unión de fichas movió de la absorbida a la sobreviviente, con su '
  'tabla y su columna. Existe para poder deshacer: el conteo de crm_unificaciones.detalle '
  'dice cuántas se movieron pero no cuáles, y después de unir no hay forma de '
  'distinguirlas de las que el sobreviviente ya tenía.';

-- ---------------------------------------------------------------------
-- CUÁNDO SE DESHIZO — en una tabla aparte, y hay un motivo
-- ---------------------------------------------------------------------
--
-- Mi primera versión le agregaba dos columnas a `crm_unificaciones`.
-- **No se puede**, y el verificador lo encontró: la 126 le puso un
-- disparador `BEFORE UPDATE OR DELETE` que la hace **solo de inserción**,
-- igual que el historial de consentimientos. Es a propósito —es el
-- registro de una operación que movió plata e historia clínica— y la
-- decisión correcta no es aflojarlo, es escribir al lado.
--
-- Así que deshacer es una fila nueva, no una fila corregida. Que la unión
-- se haya hecho Y revertido es la historia completa de esas dos fichas, y
-- se lee tal cual.
CREATE TABLE IF NOT EXISTS crm_unificaciones_deshechas (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  -- UNA SOLA VEZ: deshacer dos veces no es deshacer más.
  unificacion_id  UUID NOT NULL UNIQUE REFERENCES crm_unificaciones(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  -- Qué volvió y qué no, para que no haya que reconstruirlo después.
  devueltas       JSONB NOT NULL DEFAULT '{}'::jsonb,
  no_volvieron    JSONB NOT NULL DEFAULT '{}'::jsonb,
  deshecha_por    UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  deshecha_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE crm_unificaciones_deshechas ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_unificaciones_deshechas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_unificaciones_deshechas_tenant ON crm_unificaciones_deshechas;
CREATE POLICY crm_unificaciones_deshechas_tenant ON crm_unificaciones_deshechas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE crm_unificaciones_deshechas IS
  'Las uniones de fichas que se revirtieron, con qué filas volvieron y cuáles no. Es una '
  'tabla aparte y no dos columnas en crm_unificaciones porque esa es solo de inserción '
  '(migración 126): el registro de la unión no se reescribe ni para decir que se deshizo.';
