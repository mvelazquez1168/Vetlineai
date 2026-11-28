-- ---------------------------------------------------------------------
-- 174 — EL CERTIFICADO DE VACUNAS
--
-- El prompt 07 lo pedía y no existía: lo informé el 2026-11-27 al
-- corregir el registro histórico, y Miguel lo puso en la cola.
--
-- QUÉ SE GUARDA Y POR QUÉ, porque un certificado no es un PDF que se
-- genera y se olvida:
--
--   · El PDF lleva un QR. El QR tiene que llevar a una página que diga
--     «sí, esta clínica emitió este certificado el 5 de marzo para este
--     paciente». Eso exige una fila: sin ella, el QR no puede verificar
--     nada.
--   · La HUELLA (SHA-256 del contenido exacto) es lo que permite decir
--     que el papel que alguien muestra es el que se emitió. Mismo
--     criterio que los consentimientos (migración 167).
--   · El TOKEN es lo que viaja en el QR. Se guarda su SHA-256, no el
--     token: si alguien lee la base, no puede fabricar enlaces válidos.
--     Mismo criterio que la firma a distancia.
--
-- LA PÁGINA PÚBLICA NO MUESTRA MÁS QUE EL CERTIFICADO. Eso está en el
-- código, no acá; pero el `contenido` jsonb existe para que la
-- verificación muestre EXACTAMENTE lo que se emitió, y no una consulta
-- nueva que podría traer datos que cambiaron después (o de más).
--
-- NO SE BORRA NI SE EDITA: un certificado es un documento emitido.
-- Reemitir crea otra fila, con su propio token.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS exp_certificados_vacunas (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  paciente_id   UUID NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
  emitido_por   UUID REFERENCES personas(id) ON DELETE SET NULL,
  emitido_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- SHA-256 del token que viaja en el QR. El token no se guarda.
  token_hash    CHAR(64) NOT NULL UNIQUE,
  -- SHA-256 del contenido exacto, para comprobar que el papel es el que
  -- se emitió.
  huella        CHAR(64) NOT NULL,
  -- Lo que se imprimió, tal cual. La verificación muestra esto y no una
  -- consulta nueva: los datos pueden haber cambiado después, y el
  -- certificado dice lo que decía el día que se emitió.
  contenido     JSONB NOT NULL,
  -- Si se le mandó al cliente, y por dónde.
  enviado_en    TIMESTAMPTZ,
  enviado_canal VARCHAR(20)
);

CREATE INDEX IF NOT EXISTS exp_certificados_vacunas_paciente_idx
  ON exp_certificados_vacunas (paciente_id, emitido_en DESC);

-- No se edita ni se borra desde la aplicación. El DELETE queda libre
-- para que el borrado de la clínica pueda cascadear (criterio de la
-- migración 169 y del defecto D-006).
CREATE OR REPLACE FUNCTION exp_certificado_vacunas_no_se_edita() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Un certificado emitido no se edita. Para corregirlo, se emite otro.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS exp_certificados_vacunas_inmutable ON exp_certificados_vacunas;
CREATE TRIGGER exp_certificados_vacunas_inmutable
  BEFORE UPDATE OF paciente_id, huella, contenido, token_hash, emitido_en
  ON exp_certificados_vacunas
  FOR EACH ROW EXECUTE FUNCTION exp_certificado_vacunas_no_se_edita();

ALTER TABLE exp_certificados_vacunas ENABLE ROW LEVEL SECURITY;
ALTER TABLE exp_certificados_vacunas FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS exp_certificados_vacunas_tenant ON exp_certificados_vacunas;
CREATE POLICY exp_certificados_vacunas_tenant ON exp_certificados_vacunas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
