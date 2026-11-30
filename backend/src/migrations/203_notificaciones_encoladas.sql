-- ---------------------------------------------------------------------
-- 203 — Un aviso rechazado por la franja horaria se encola, no se pierde.
-- Cierre de D-009, con la decisión de Miguel del 2026-11-30.
--
-- ---------------------------------------------------------------------
-- QUÉ ESTABA MAL, Y ERA MÁS GRANDE QUE D-009
-- ---------------------------------------------------------------------
--
-- `puedeEnviar` no manda nada fuera de la franja de 08:00 a 20:00. Es
-- una política deliberada —no se le escribe a un cliente a las once de
-- la noche— y está bien. Lo que estaba mal es lo que pasaba después:
-- `emitirNotificacion` dejaba la fila en «fallida» y NADIE LA VOLVÍA A
-- MIRAR. El aviso se perdía.
--
-- D-009 lo describía solo para el recordatorio de saldo, donde además
-- consumía la ventana de catorce días sin que al cliente le llegara
-- nada. Pero la franja bloquea TODOS los tipos: un `recordatorio_cita`
-- disparado a las 20:30 se perdía igual, y el motivo decía «se manda a
-- las 08:00» SIN QUE NADA LO MANDARA. El texto prometía un
-- comportamiento que no existía.
--
-- ---------------------------------------------------------------------
-- LA DECISIÓN (Miguel, 2026-11-30)
-- ---------------------------------------------------------------------
--
-- «Encola el recordatorio para la primera hora de la franja permitida,
-- salvo que a esa hora ya no tenga sentido (la cita ya pasó, se canceló
-- o se reprogramó, o el preventivo ya se aplicó). En ese caso no se
-- envía: queda registrado como vencido con su motivo.»
--
-- De ahí salen los dos estados nuevos y las tres columnas:
--
--   · `encolada` — se va a mandar a la hora que dice `reintentar_en`.
--   · `vencida` — llegó esa hora y ya no tenía sentido. NO es «fallida»:
--     fallida es «se intentó y no se pudo»; vencida es «se dejó de
--     intentar a propósito, y acá está el motivo».
--
-- `datos_correo` hace falta para poder mandarlo DESPUÉS. La plantilla
-- del correo se arma con esos datos, y hasta hoy vivían solo en la
-- memoria de quien llamaba: una fila encolada sin ellos saldría con
-- huecos donde va el nombre de la mascota.
-- ---------------------------------------------------------------------

ALTER TABLE notificaciones DROP CONSTRAINT IF EXISTS notificaciones_estado_check;
ALTER TABLE notificaciones
  ADD CONSTRAINT notificaciones_estado_check
  CHECK (estado IN ('simulada', 'enviada', 'fallida', 'encolada', 'vencida'));

ALTER TABLE notificaciones
  ADD COLUMN IF NOT EXISTS reintentar_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reintentos SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS datos_correo JSONB;

COMMENT ON COLUMN notificaciones.reintentar_en IS
  'Cuándo volver a intentarlo: la primera hora de la franja permitida. Solo para estado «encolada». Cierre de D-009.';
COMMENT ON COLUMN notificaciones.reintentos IS
  'Cuántas veces se reintentó. Un aviso que se encola dos veces seguidas se abandona en vez de girar en el vacío.';
COMMENT ON COLUMN notificaciones.datos_correo IS
  'Los datos con los que se arma la plantilla del correo. Hacen falta para poder enviarlo DESPUÉS de encolarlo.';

-- EL ÍNDICE ES PARCIAL: el job pregunta «qué hay que mandar ahora», y
-- esa pregunta solo tiene sentido sobre las encoladas. Un índice sobre
-- toda la tabla sería grande y para nada: las enviadas son el 99 %.
CREATE INDEX IF NOT EXISTS notificaciones_encoladas
  ON notificaciones (reintentar_en)
  WHERE estado = 'encolada';
