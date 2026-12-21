-- =====================================================================
-- Migración 311 — CUANDO QUIEN PIDE ES QUIEN APRUEBA, SE DICE
-- =====================================================================
--
-- Miguel, 15/12 a las 22:06: «Si el que la pide es administrador, se
-- aprueba y se aplica en el mismo paso, dejando registro de que la
-- aprobó él mismo».
--
-- Es una excepción al control más importante de la caja —«quien pide no
-- aprueba», `aprobaciones.ts:113`— y por eso **no se implementa
-- saltándose el control**: se implementa haciéndola visible. La
-- diferencia es lo que una auditoría puede ver.
--
-- El control existe porque, sin él, «pedir autorización» sería apretar
-- dos botones. Y el comentario del código cuenta que el agujero ya
-- existió: cuando `solicitada_por` era opcional, el `if` se salteaba
-- entero y el cajero podía aprobarse su propia anulación.
--
-- La excepción es legítima: en una clínica de cinco personas, el
-- administrador que atiende la caja un sábado no tiene a quién pedirle
-- autorización, y obligarlo a crear una solicitud que nadie va a
-- resolver termina en una devolución hecha por fuera del sistema. Pero
-- queda escrito en la fila, no implícito en que los dos ids coincidan:
-- quien lea la auditoría dentro de un año tiene que poder contar cuántas
-- se autoaprobaron sin comparar columnas.
-- =====================================================================

ALTER TABLE vta_aprobaciones
  ADD COLUMN IF NOT EXISTS resuelta_por_quien_la_pidio BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN vta_aprobaciones.resuelta_por_quien_la_pidio IS
  'La misma persona pidió y aprobó, porque tiene el permiso de aprobar y lo hizo en un paso. Es '
  'una excepción explícita al control de «quien pide no aprueba» y se guarda para que la auditoría '
  'pueda contarlas sin comparar solicitada_por con resuelta_por: el día que alguien pregunte '
  '«¿cuántas devoluciones se autoaprobó la administradora?», la respuesta es un COUNT.';

-- Las que ya están resueltas por la misma persona no existen —el control
-- las rechazaba— así que no hay nada que rellenar. Si apareciera alguna,
-- sería una fila escrita por fuera de `resolverAprobacion` y conviene
-- que se vea:
CREATE INDEX IF NOT EXISTS idx_vta_aprobaciones_autoaprobadas
  ON vta_aprobaciones (tenant_id, resuelta_en DESC)
  WHERE resuelta_por_quien_la_pidio;
