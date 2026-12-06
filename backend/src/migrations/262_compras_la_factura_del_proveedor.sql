-- =====================================================================
-- LA FACTURA DEL PROVEEDOR, Y QUE LA MERCADERÍA NO ENTRE DOS VECES
--
-- Hoy una misma compra puede entrar dos veces al inventario, y está
-- medido (ver `docs/bitacora/2026-12-06-compras-relevamiento.md`):
--
--   1. llega la mercadería con la orden, alguien la recibe → entra;
--   2. llega el XML de esa misma mercadería, alguien lo registra →
--      `registrarCompraDesdeXml` **crea otra orden** ya recibida con
--      otros movimientos → entra de nuevo.
--
-- La única guarda que había protege lo que no estaba en riesgo —que el
-- MISMO XML no se registre dos veces— y su mensaje dice «una compra no
-- entra dos veces», que es justo lo que no garantizaba.
--
-- ---------------------------------------------------------------------
-- QUÉ AGREGA ESTA MIGRACIÓN
-- ---------------------------------------------------------------------
--
-- 1. `recibido_id`: a qué comprobante electrónico corresponde la orden.
--    Con FK y con UNIQUE en los dos sentidos, así la base —y no el
--    cuidado de quien programa— impide que un XML se ligue a dos
--    órdenes o que una orden tenga dos facturas.
--
-- 2. Los datos de la factura **sin** comprobante electrónico: número,
--    fecha y adjunto. Una compra de urgencia con un tiquete de papel es
--    un caso real y no se resuelve con un ajuste positivo.
--
-- 3. El historial de la orden: quién la cambió, cuándo, por qué y cómo
--    estaba antes. Lo pide la sección 5 del prompt y es lo que permite
--    «modificar una orden enviada» sin perder lo que decía.
--
-- NO se agrega un estado «recibida sin factura»: eso es
-- `estado = 'recibida'` sin comprobante ni número de factura, y
-- derivarlo evita tener el mismo hecho escrito en dos lugares.
-- =====================================================================

ALTER TABLE inv_ordenes_compra
  ADD COLUMN IF NOT EXISTS recibido_id UUID REFERENCES fact_recibidos(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED,
  /* La factura de papel: su número ya vive en `factura_proveedor`.
     Acá va lo que faltaba para poder encontrarla y respaldarla. */
  ADD COLUMN IF NOT EXISTS factura_fecha DATE,
  ADD COLUMN IF NOT EXISTS factura_adjunto_id UUID REFERENCES archivos(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED,
  /* Por qué se canceló. Una orden cancelada no se borra: se explica. */
  ADD COLUMN IF NOT EXISTS cancelada_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelada_por UUID REFERENCES personas(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS cancelada_motivo TEXT;

COMMENT ON COLUMN inv_ordenes_compra.recibido_id IS
  'El comprobante electrónico de esta orden. Único en los dos sentidos: un XML no se liga a dos órdenes ni una orden tiene dos facturas. «Recibida sin factura» se deriva de que esto y factura_proveedor estén vacíos.';

-- UN XML, UNA ORDEN. Es el árbitro de que la mercadería no entre dos
-- veces: si el comprobante ya está ligado a una orden, el segundo
-- intento choca acá y no en una comprobación que alguien pueda olvidar.
CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_ordenes_un_recibido
  ON inv_ordenes_compra (recibido_id) WHERE recibido_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- EL HISTORIAL DE LA ORDEN
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inv_orden_compra_historial (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
               DEFERRABLE INITIALLY DEFERRED,
  orden_id   UUID NOT NULL REFERENCES inv_ordenes_compra(id) ON DELETE CASCADE
               DEFERRABLE INITIALLY DEFERRED,
  /* `creada`, `editada`, `aprobada`, `enviada`, `recibida`,
     `cancelada`, `proveedor_cambiado`, `factura_ligada`. Texto y no
     enum: el día que haya una acción más, agregarla no debería ser una
     migración de tipo. */
  accion     VARCHAR(30) NOT NULL,
  motivo     TEXT,
  /* Cómo estaba la orden ANTES del cambio: encabezado y líneas. Es lo
     que permite ver qué cambió, no solo que cambió. */
  antes      JSONB,
  persona_id UUID REFERENCES personas(id) ON DELETE SET NULL
               DEFERRABLE INITIALLY DEFERRED,
  /* El nombre del día que lo hizo: si la persona se va, el historial
     tiene que seguir diciendo quién fue. */
  persona_nombre TEXT,
  creado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inv_orden_historial
  ON inv_orden_compra_historial (orden_id, creado_en);

ALTER TABLE inv_orden_compra_historial ENABLE ROW LEVEL SECURITY;
ALTER TABLE inv_orden_compra_historial FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inv_orden_compra_historial_tenant ON inv_orden_compra_historial;
CREATE POLICY inv_orden_compra_historial_tenant ON inv_orden_compra_historial
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE inv_orden_compra_historial IS
  'Quién creó, editó, aprobó, envió, recibió o canceló cada orden, con el motivo y cómo estaba antes. Solo se agrega: una orden enviada que se modifica no pierde lo que decía.';

-- ---------------------------------------------------------------------
-- LA LÍNEA RECUERDA LO QUE EL SISTEMA SUGERÍA
-- ---------------------------------------------------------------------
--
-- La sección 5 pide que cada línea editada muestre al lado lo que
-- sugería el sistema. Sin guardarlo, «lo sugerido» se pierde en cuanto
-- alguien cambia la cantidad: `cantidad_pedida` pasa a ser la de la
-- persona y no queda contra qué comparar.
ALTER TABLE inv_orden_compra_lineas
  ADD COLUMN IF NOT EXISTS cantidad_sugerida NUMERIC(14,4),
  ADD COLUMN IF NOT EXISTS motivo_ajuste TEXT;

COMMENT ON COLUMN inv_orden_compra_lineas.cantidad_sugerida IS
  'Lo que el sistema propuso cuando la línea nació de una sugerencia. Nulo si la línea la agregó una persona. Se guarda para poder mostrar «pedía 12» al lado de la cantidad editada.';
