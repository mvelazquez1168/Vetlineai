-- ---------------------------------------------------------------------
-- 216 — El aviso sonoro del chat, por persona
-- ---------------------------------------------------------------------
--
-- Un contador que sube no sirve si nadie está mirando la pantalla, y en
-- una clínica nadie la está mirando: el médico está con el paciente y
-- quien atiende el mostrador está con un cliente. El aviso sonoro es
-- para eso.
--
-- ES UNA PREFERENCIA DE LA PERSONA, NO DEL NAVEGADOR, por la misma razón
-- que `pantalla_inicio` (prompt 01c): la misma persona entra desde la
-- computadora del mostrador y desde la de la sala, y eligió una vez.
-- Guardarla en el `localStorage` haría que tuviera que apagarla en cada
-- equipo de la clínica.
--
-- TRES VALORES Y NO UNA CASILLA. «Solo cuando me mencionan» es la opción
-- que de verdad se usa en una clínica con un chat activo: el bip de cada
-- mensaje se vuelve ruido y la persona termina apagándolo todo, que es
-- peor que no haberlo ofrecido.
--
--   todos           suena cualquier mensaje no leído
--   menciones       suena solo una mención o un «Avisar al médico»
--   ninguno         no suena nunca
--
-- EL VALOR DE ARRANQUE ES `menciones`, no `todos`: es el que no molesta
-- a nadie el primer día y el que deja llegar lo urgente. Quien quiera
-- oír todo lo enciende.
ALTER TABLE personas
  ADD COLUMN IF NOT EXISTS chat_aviso_sonoro VARCHAR(20) NOT NULL DEFAULT 'menciones';

ALTER TABLE personas DROP CONSTRAINT IF EXISTS personas_chat_aviso_sonoro_check;
ALTER TABLE personas
  ADD CONSTRAINT personas_chat_aviso_sonoro_check
  CHECK (chat_aviso_sonoro IN ('todos', 'menciones', 'ninguno'));
