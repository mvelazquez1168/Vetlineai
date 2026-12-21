-- =====================================================================
-- Migración 310 — LA CAJA FUNCIONA CON LA FACTURACIÓN FISCAL APAGADA
-- =====================================================================
--
-- Lo midió el relevamiento de la marcha blanca el 15/12
-- (`docs/reportes/relevamiento-marcha-blanca-caja-2026-12-15.md`,
-- punto 0): **Medicavet hoy no puede cobrar**. Con la emisión bloqueada,
-- el cobro en efectivo y por SINPE mueren con «La facturación electrónica
-- está bloqueada», el de tarjeta muere antes, y la cuenta queda con el
-- producto ya descargado del inventario y sin un solo cobro. Dos días de
-- marcha blanca con eso significan dos días sin caja.
--
-- La decisión de Miguel (15/12, 22:46): un interruptor por clínica,
-- «Enviar comprobantes a Hacienda». Apagado, la caja cierra la venta sin
-- llamar a emitir y deja un **documento interno** con numeración propia.
--
-- EL INTERRUPTOR NO ES UNA TABLA NUEVA. Reusa `fact_emision_bloqueada`,
-- que ya es el freno duro que se consulta dentro de `emitir()` y de
-- `intentarEnviar()` —los dos únicos puntos por donde sale algo a
-- Hacienda—. Apagar el envío es escribir ahí una fila con un motivo
-- reconocible; encenderlo es borrarla. Un tercer mecanismo sería un
-- tercer lugar donde mirar cuando algo no sale.
-- =====================================================================

-- ---------------------------------------------------------------------
-- EL DOCUMENTO INTERNO
-- ---------------------------------------------------------------------
--
-- No es un comprobante: no tiene clave de Hacienda, no se firma y no se
-- envía. Es el papel que la clínica le da al cliente mientras la
-- facturación está apagada, y el número que le permite a la caja hablar
-- de esa venta («el interno 000123»).
--
-- NUMERACIÓN PROPIA Y POR CLÍNICA. No se mezcla con la de los
-- comprobantes: el día que se encienda el envío, los consecutivos
-- fiscales tienen que arrancar donde corresponde y no donde los dejó una
-- semana de documentos internos.
CREATE TABLE IF NOT EXISTS vta_documentos_internos (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  /* Consecutivo por clínica, desde 1. */
  numero      INTEGER NOT NULL,
  cuenta_id   UUID NOT NULL REFERENCES vta_cuentas(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  cobro_id    UUID REFERENCES vta_cobros(id) ON DELETE SET NULL
                DEFERRABLE INITIALLY DEFERRED,
  /* Lo que se cobró, congelado: el documento se imprime después y los
     cargos de la cuenta pueden cambiar. */
  total       NUMERIC(14,4) NOT NULL CHECK (total >= 0),
  /* POR QUÉ NO SALIÓ A HACIENDA. Se guarda el motivo del momento: dentro
     de un mes nadie se va a acordar de si fue por la marcha blanca, por
     un bloqueo de la plataforma o porque el módulo estaba apagado. */
  motivo      TEXT NOT NULL,
  emitido_por UUID REFERENCES personas(id) ON DELETE SET NULL
                DEFERRABLE INITIALLY DEFERRED,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, numero)
);

CREATE INDEX IF NOT EXISTS idx_vta_documentos_internos_cuenta
  ON vta_documentos_internos (cuenta_id);

ALTER TABLE vta_documentos_internos ENABLE ROW LEVEL SECURITY;
ALTER TABLE vta_documentos_internos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vta_documentos_internos_tenant ON vta_documentos_internos;
CREATE POLICY vta_documentos_internos_tenant ON vta_documentos_internos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE vta_documentos_internos IS
  'El papel que la caja entrega cuando «Enviar comprobantes a Hacienda» está apagado: sin clave, '
  'sin firma y con la leyenda «Documento interno, sin valor fiscal». Numeración propia por clínica '
  'para no contaminar los consecutivos fiscales.';

-- ---------------------------------------------------------------------
-- EL SIGUIENTE NÚMERO, EN LA BASE
-- ---------------------------------------------------------------------
--
-- Y no en el código: dos cobros simultáneos con el número calculado en
-- TypeScript se llevarían el mismo. Acá el UNIQUE los frena y el
-- reintento toma el siguiente.
CREATE OR REPLACE FUNCTION vta_siguiente_documento_interno(p_tenant UUID)
RETURNS INTEGER
LANGUAGE sql AS $$
  SELECT COALESCE(max(numero), 0) + 1
    FROM vta_documentos_internos WHERE tenant_id = p_tenant
$$;

COMMENT ON FUNCTION vta_siguiente_documento_interno(UUID) IS
  'El próximo número de documento interno de la clínica. Va en la base y no en el código porque '
  'dos cobros simultáneos calculándolo en TypeScript se llevarían el mismo número.';
