-- =====================================================================
-- Vetline — Migración 241
-- EL CASO DE VETLINE AI, LIGADO A LA ATENCIÓN DESDE LA QUE SE ABRIÓ
--
-- El #79 pide que el caso abierto desde una atención quede ligado a esa
-- atención, para que su conclusión vuelva a esa consulta y no solo al
-- expediente del paciente.
--
-- Hasta ahora `casos` tenía `paciente_id` y nada más: por el paciente se
-- sabía de quién era el caso, pero no de qué consulta había salido. Y la
-- diferencia importa: un paciente crónico puede tener cuatro consultas
-- en el año y dos casos de IA, y «¿este caso lo abrí por lo de hoy o por
-- lo de marzo?» no se podía contestar.
--
-- POR QUÉ NO SE RESUELVE POR LA CITA. `atenciones.cita_id` existe y
-- `citas.caso_id` también, así que en teoría se podría llegar del caso a
-- la atención dando la vuelta por la cita. Pero **no toda atención tiene
-- cita** —la que se registra sin agenda, el que llega sin aviso— y
-- justamente esas son las consultas difíciles donde el médico abre un
-- caso. Un vínculo que funciona solo cuando hubo cita no es el vínculo.
--
-- NULABLE Y DEFERRABLE, como el resto: un caso abierto desde la ficha
-- del paciente —sin atención en curso— es legítimo y queda con `NULL`.
-- =====================================================================

ALTER TABLE casos
  ADD COLUMN IF NOT EXISTS atencion_id UUID
    REFERENCES atenciones(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED;

COMMENT ON COLUMN casos.atencion_id IS
  'La atención desde la que se abrió el caso (#79), o NULL si se abrió '
  'desde la ficha del paciente o desde el wizard de Nuevo caso.';

-- Para la pregunta que hace la pantalla de la atención: «¿esta consulta
-- ya tiene un caso de IA?». Parcial, porque la enorme mayoría de los
-- casos no viene de una atención y no hay nada que indexar de ellos.
CREATE INDEX IF NOT EXISTS idx_casos_atencion
  ON casos (atencion_id)
  WHERE atencion_id IS NOT NULL;
