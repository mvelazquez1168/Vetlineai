-- =====================================================================
-- 232 — IMPORTACIÓN DIARIA DE VENTAS DESDE DIGITAL VET (prompt 22)
-- =====================================================================
--
-- Durante diciembre, Medicavet cobra y factura en Digital Vet. Esta
-- importación es el puente: cada día, las ventas del otro sistema
-- entran a Vetline a nombre de cada cliente, sin volver a digitar nada.
--
-- ---------------------------------------------------------------------
-- ES LA MISMA «VENTA IMPORTADA» DEL 21b
-- ---------------------------------------------------------------------
--
-- No hay un modelo nuevo: la venta del martes entra igual que la venta
-- de 2021 —`vta_cuentas` con su origen, sin sesión de caja, sin
-- movimiento de inventario y sin comprobante—. Lo único que esta
-- migración agrega es **el registro de cada subida**, que es lo que
-- permite dos cosas que la carga histórica no necesitaba:
--
--   · **deshacer** una importación cuando alguien subió el archivo
--     equivocado, y
--   · **avisar del día que falta**, que es el modo real en que esto se
--     rompe: nadie se olvida de importar dos semanas, se olvida un
--     martes y nadie lo nota hasta fin de mes.
-- =====================================================================

-- La etapa `diaria` se suma al CHECK existente.
DO $$
DECLARE
  definicion TEXT;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO definicion
    FROM pg_constraint WHERE conname = 'mig_lotes_etapa_check';
  IF definicion IS NOT NULL AND position('diaria' IN definicion) = 0 THEN
    ALTER TABLE mig_lotes DROP CONSTRAINT mig_lotes_etapa_check;
    ALTER TABLE mig_lotes ADD CONSTRAINT mig_lotes_etapa_check
      CHECK (etapa IN ('etapa1', 'etapa2', 'diaria'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS mig_importaciones_diarias (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  /* Qué archivo subió, para que el historial diga algo reconocible. */
  archivo       TEXT NOT NULL,
  /* El rango que el archivo cubre, calculado de sus filas — NO pedido
     al usuario. Digital Vet exporta el resultado del último «Generar»,
     no lo que está en pantalla: preguntarle al usuario qué rango subió
     sería pedirle que confirme algo que no puede saber. */
  desde         DATE NOT NULL,
  hasta         DATE NOT NULL,
  lineas        INTEGER NOT NULL DEFAULT 0,
  documentos_nuevos INTEGER NOT NULL DEFAULT 0,
  documentos_repetidos INTEGER NOT NULL DEFAULT 0,
  clientes_ligados INTEGER NOT NULL DEFAULT 0,
  clientes_sin_ligar INTEGER NOT NULL DEFAULT 0,
  /* El total del archivo y el total que entró: si no coinciden, algo se
     perdió y la pantalla lo muestra al lado. */
  total_archivo NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_importado NUMERIC(14,2) NOT NULL DEFAULT 0,
  notas_credito INTEGER NOT NULL DEFAULT 0,
  estado        VARCHAR(20) NOT NULL DEFAULT 'aplicada'
    CHECK (estado IN ('aplicada', 'deshecha')),
  subida_por    UUID REFERENCES personas(id) ON DELETE SET NULL,
  subida_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deshecha_por  UUID REFERENCES personas(id) ON DELETE SET NULL,
  deshecha_en   TIMESTAMPTZ,
  deshecha_motivo TEXT
);

CREATE INDEX IF NOT EXISTS idx_mig_importaciones_tenant
  ON mig_importaciones_diarias (tenant_id, desde DESC);

-- ---------------------------------------------------------------------
-- DE QUÉ IMPORTACIÓN VINO CADA CUENTA
-- ---------------------------------------------------------------------
--
-- Sin esto, deshacer sería adivinar: habría que borrar «las ventas de
-- ese día», y una venta de ese día pudo haber entrado en otra subida, o
-- haberse creado a mano. Con la referencia, deshacer borra exactamente
-- lo que esa subida creó.
ALTER TABLE vta_cuentas
  ADD COLUMN IF NOT EXISTS importacion_id UUID
    REFERENCES mig_importaciones_diarias(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_vta_cuentas_importacion
  ON vta_cuentas (importacion_id) WHERE importacion_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- RLS FORZADA
-- ---------------------------------------------------------------------
SET CONSTRAINTS ALL IMMEDIATE;

ALTER TABLE mig_importaciones_diarias ENABLE ROW LEVEL SECURITY;
ALTER TABLE mig_importaciones_diarias FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mig_importaciones_diarias_tenant ON mig_importaciones_diarias;
CREATE POLICY mig_importaciones_diarias_tenant ON mig_importaciones_diarias
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE mig_importaciones_diarias IS
  'Prompt 22: cada subida del reporte diario de ventas de Digital Vet. Existe para poder deshacer una subida equivocada y para saber qué día falta.';
