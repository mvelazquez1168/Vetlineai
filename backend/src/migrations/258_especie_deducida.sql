-- =====================================================================
-- UNA ESPECIE DEDUCIDA NO ES UNA ESPECIE SABIDA
--
-- 782 de las 1 308 mascotas que entraron de Digital Vet no traen
-- especie: el export de pacientes no la tiene. De muchas se puede
-- deducir mirando su historia —una vacuna de triple felina solo se le
-- pone a un gato, una de tos de perreras solo a un perro—, y eso es
-- mejor que una ficha vacía el día que haya que mandarle un
-- recordatorio.
--
-- Pero deducir no es saber. Si la especie deducida se escribe igual que
-- la que dijo el dueño, nadie va a volver a mirarla nunca, y una
-- deducción equivocada queda como verdad para siempre. Por eso quedan
-- las dos cosas: la especie, para que el sistema funcione, y **de dónde
-- salió**, para que recepción la confirme o la corrija.
--
-- `especie_origen` es nulo cuando la especie la escribió una persona o
-- vino del origen con el dato: lo normal no necesita marca.
-- =====================================================================

ALTER TABLE pacientes
  ADD COLUMN IF NOT EXISTS especie_origen VARCHAR(20)
    CHECK (especie_origen IS NULL OR especie_origen IN ('deducida', 'confirmada')),
  /* POR QUÉ se dedujo, en palabras de la clínica: «tiene una vacuna
     triple felina del 12/03/2024». Sin el motivo, quien la revisa no
     tiene con qué decidir si está bien. */
  ADD COLUMN IF NOT EXISTS especie_motivo TEXT,
  ADD COLUMN IF NOT EXISTS especie_deducida_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS especie_confirmada_por UUID REFERENCES personas(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS especie_confirmada_en TIMESTAMPTZ;

COMMENT ON COLUMN pacientes.especie_origen IS
  '«deducida» = la dedujo el sistema de la historia del paciente y nadie la miró todavía; «confirmada» = alguien de la clínica la revisó. Nulo = la escribió una persona, no hace falta marca.';

-- Para la lista «Fichas por completar»: las deducidas sin confirmar son
-- lo primero que hay que mirar.
CREATE INDEX IF NOT EXISTS idx_pacientes_especie_deducida
  ON pacientes (tenant_id) WHERE especie_origen = 'deducida';
