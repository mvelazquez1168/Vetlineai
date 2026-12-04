-- =====================================================================
-- Vetline — Migración 238
-- CUÁNDO LLEGÓ EL ÚLTIMO AVISO AL INSTANTE
--
-- `cal_conexiones` ya decía si el canal está abierto (`canal_id`) y
-- cuándo fue la última sincronización (`ultima_sync_en`). Lo que no
-- decía es **cuál de los dos mecanismos** la provocó: la corrida de cada
-- dos minutos deja la misma marca que un aviso de Google.
--
-- Y esa es justamente la pregunta que hay que poder contestar. «Los
-- avisos al instante funcionan» no se puede comprobar mirando
-- `ultima_sync_en`: con la corrida periódica encendida, ese campo se
-- refresca igual, aunque Google no haya llamado nunca. Alguien podría
-- mirar la pantalla, ver «sincronizado hace 40 segundos» y concluir que
-- los avisos llegan, cuando lo que ve es la red de seguridad.
--
-- Con esta columna, la pantalla puede decir la verdad de las dos cosas:
-- el canal está abierto, y el último aviso llegó hace tanto.
-- =====================================================================

ALTER TABLE cal_conexiones
  ADD COLUMN IF NOT EXISTS ultimo_aviso_push_en TIMESTAMPTZ;

COMMENT ON COLUMN cal_conexiones.ultimo_aviso_push_en IS
  'Cuándo llegó el último aviso push del proveedor para este canal. NULL '
  'significa que nunca llegó ninguno: o el canal no está abierto, o está '
  'abierto y el calendario no cambió desde entonces. NO es lo mismo que '
  'ultima_sync_en, que también la refresca la corrida periódica.';
