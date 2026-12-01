-- ---------------------------------------------------------------------
-- 211 — LOS AVISOS DEL CHAT, DISTINGUIBLES (prompt 18, pedido del
--       2026-11-30)
--
-- «Los mensajes que mencionan al usuario (@nombre) o que vienen de
-- "Avisar al médico" se distinguen y generan un aviso en la campana; si
-- el usuario lleva más de 15 minutos con mensajes sin leer de "Avisar al
-- médico", se le vuelve a avisar.»
--
-- LA MENCION YA SE DISTINGUIA (`chat_participantes.mencion_pendiente`).
-- Lo que no existia era la otra mitad: «Avisar al medico» manda un
-- mensaje de chat comun —y eso esta bien, es un mensaje— pero el
-- contador no podia saber que ese mensaje era el que la caja mando
-- porque el cliente esta esperando.
--
-- TRES COLUMNAS, Y CADA UNA RESPONDE UNA PREGUNTA DISTINTA:
--
--   · `chat_mensajes.es_aviso` — que clase de mensaje es. Va en el
--     mensaje y no en la conversacion porque es del mensaje;
--   · `chat_participantes.aviso_pendiente` — si ESTA persona tiene uno
--     sin leer. Es por participante, igual que `no_leidos`: el mismo
--     mensaje esta leido para uno y no para otro;
--   · `chat_participantes.aviso_desde` — DESDE CUANDO. Es lo que hace
--     posible la regla de los 15 minutos, y no se puede derivar del
--     mensaje: lo que importa es cuanto lleva ESTA persona sin leerlo.
--
-- `avisado_en` guarda la ultima vez que se le insistio, para no
-- insistirle cada vez que el navegador sondea.
-- ---------------------------------------------------------------------

ALTER TABLE chat_mensajes
  ADD COLUMN IF NOT EXISTS es_aviso BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN chat_mensajes.es_aviso IS
  'Lo mandó «Avisar al médico»: alguien espera una respuesta ahora, no cuando se pueda.';

ALTER TABLE chat_participantes
  ADD COLUMN IF NOT EXISTS aviso_pendiente BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS aviso_desde TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS avisado_en TIMESTAMPTZ;

COMMENT ON COLUMN chat_participantes.aviso_desde IS
  'Cuándo llegó el primer aviso sin leer de esta persona. Null cuando no tiene ninguno.';
