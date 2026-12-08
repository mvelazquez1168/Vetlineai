-- ---------------------------------------------------------------------
-- UNA CLÍNICA PUEDE QUEDAR SIN LÍMITE DE IA, Y SE DICE EXPLÍCITAMENTE
-- ---------------------------------------------------------------------
--
-- Hasta ahora, «esta clínica no se frena por saldo» se deducía de que su
-- plan fuera interno. Dedujo mal dos veces en el mismo día:
--
--   · La clínica de demostración tiene plan interno y aun así el motor
--     de crédito la frenó, porque el motor no miraba el plan.
--   · Medicavet NO tiene plan interno —es un cliente— y también tiene
--     que poder trabajar sin que un saldo la detenga durante el piloto.
--     Con la regla del plan interno habría que mentirle al plan.
--
-- Deducirlo de otra cosa es el problema. Esta columna lo dice: es una
-- decisión comercial, se toma en el Administrador de plataforma, y queda
-- escrita con quién la tomó y cuándo.
--
-- QUÉ NO CAMBIA: el consumo se sigue registrando en `uso_api` igual que
-- siempre, y los reportes de consumo lo siguen viendo. Lo único que no
-- pasa es que frene a nadie.
-- ---------------------------------------------------------------------

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS sin_limite_ia BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sin_limite_ia_desde TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sin_limite_ia_por TEXT;

COMMENT ON COLUMN tenants.sin_limite_ia IS
  'Decisión comercial: esta clínica no se frena por saldo de IA. Su consumo '
  'se sigue registrando; lo que no pasa es que se la bloquee. Se marca desde '
  'el Administrador de plataforma.';
COMMENT ON COLUMN tenants.sin_limite_ia_desde IS
  'Cuándo se marcó. NULL si nunca se marcó.';
COMMENT ON COLUMN tenants.sin_limite_ia_por IS
  'Id del usuario de plataforma que la marcó, para que la decisión tenga dueño.';
