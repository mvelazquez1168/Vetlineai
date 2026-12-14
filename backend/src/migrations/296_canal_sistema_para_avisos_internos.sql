-- ---------------------------------------------------------------------
-- UN CANAL PARA LOS AVISOS QUE NO SALEN — punto 10 del 14 de diciembre
-- ---------------------------------------------------------------------
--
-- El aviso de «te asignaron una oportunidad» no sale por ningún lado: es
-- trabajo interno que vive en la campana del encabezado. No pasa por
-- Resend, no consume cupo de envíos y no lo frena CORREOS_APAGADOS.
--
-- Lo primero que intenté fue dejar `canal` en NULL, porque el CHECK dice
-- literalmente `canal IS NULL OR canal = ANY(...)`. Y falla: la columna
-- es NOT NULL. **El CHECK contempla un caso que el NOT NULL impide**, así
-- que una de las dos reglas sobra desde hace meses y nadie se dio cuenta
-- porque hasta hoy todos los avisos salían por un canal real.
--
-- Se resuelve agregando el canal que corresponde en vez de aflojar el
-- NOT NULL: «no salió por ningún lado» es un valor, no la ausencia de
-- uno, y con un nombre se puede filtrar --«mostrame lo que de verdad se
-- mandó al cliente»-- cosa que con NULL también, pero mintiendo sobre lo
-- que significa un nulo en esa columna.
--
-- EL CHECK SE AMPLÍA, no se reescribe: los canales son pocos pero el
-- patrón de reescribir listas ya costó un defecto (`correos_enviados.tipo`
-- en la migración 050).
-- ---------------------------------------------------------------------

ALTER TABLE notificaciones DROP CONSTRAINT IF EXISTS notificaciones_canal_check;
ALTER TABLE notificaciones
  ADD CONSTRAINT notificaciones_canal_check
  CHECK (canal IN ('correo', 'whatsapp', 'whatsapp_asistido', 'push', 'sistema'));

COMMENT ON COLUMN notificaciones.canal IS
  'Por dónde salió. «sistema» = no salió hacia afuera: es un aviso de trabajo interno que '
  'vive en la campana (no pasa por Resend, no consume cupo y no lo frena CORREOS_APAGADOS). '
  'El NULL que el CHECK viejo contemplaba nunca fue posible: la columna es NOT NULL.';
