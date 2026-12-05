-- ---------------------------------------------------------------------
-- EL INTERRUPTOR DEL CANAL DE WHATSAPP ASISTIDO, APAGADO
--
-- El canal se construyó en el prompt 20 y se unió a la integración hoy
-- (punto 22 de la cola del 03/12) con una condición: **queda apagado en
-- todas las clínicas, Medicavet incluida, hasta que Miguel lo
-- encienda**, y ningún aviso cambia de canal por esta unión.
--
-- POR QUÉ UN INTERRUPTOR Y NO BORRAR LA SEMILLA.
--
-- La migración 243 sembró `wa_configuracion_tipo` con el canal de cada
-- uno de los doce tipos de aviso: diez en «whatsapp_asistido» y los dos
-- promocionales en «correo». Esos valores —con su prioridad, su tope y
-- su vencimiento— son la decisión de producto del prompt 20, discutida
-- tipo por tipo. Poner los diez en «correo» para apagar el canal
-- borraría esa decisión, y encenderlo después sería volver a tomarla
-- doce veces desde la pantalla.
--
-- Con un interruptor por clínica, apagar y encender es UN cambio, y lo
-- sembrado sigue diciendo lo que la clínica quiere cuando encienda.
--
-- LO QUE PASA MIENTRAS ESTÁ APAGADO: `configuracionDeTipo` devuelve
-- `canalEfectivo: 'correo'` para todos los tipos, y ese es el valor que
-- usa `emitirNotificacion`. O sea, exactamente el camino de antes de la
-- unión: el correo, y la mensajería del CRM para quien prefiere
-- WhatsApp y ya tenía proveedor. No se crea ni un envío en `wa_envios`.
--
-- POR QUÉ VIVE EN `configuracion_notificaciones` Y NO EN
-- `tenant_modulos`. Un módulo se contrata; esto es una preferencia de
-- la clínica sobre cómo salen sus avisos, y vive al lado del número de
-- WhatsApp y de los interruptores de cada aviso, que es lo que la
-- pantalla de Administración › Notificaciones ya edita.
--
-- POR OMISIÓN `false`, y por eso las clínicas que hoy no tienen fila en
-- `configuracion_notificaciones` también quedan apagadas: sin fila, el
-- lector no encuentra `true` en ninguna parte.
-- ---------------------------------------------------------------------

ALTER TABLE configuracion_notificaciones
  ADD COLUMN IF NOT EXISTS whatsapp_asistido_activo BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN configuracion_notificaciones.whatsapp_asistido_activo IS
  'Si la clínica despacha avisos por WhatsApp asistido. Apagado por omisión: '
  'mientras lo esté, todos los tipos salen por su canal de antes y no se crea '
  'ningún envío en wa_envios, aunque wa_configuracion_tipo diga whatsapp_asistido.';

-- Y las que ya tienen fila, apagadas de forma explícita: el DEFAULT
-- solo alcanza a las filas nuevas en algunos caminos de ALTER, y acá no
-- se deja nada a la interpretación.
UPDATE configuracion_notificaciones SET whatsapp_asistido_activo = false;

-- ---------------------------------------------------------------------
-- Y EL CHECK DEL CANAL, OTRA VEZ COMPLETO
--
-- La migración 243 agregó 'whatsapp_asistido' a `notificaciones.canal`.
-- La rama de la app del cliente, en su migración **253**, rehace ese
-- mismo CHECK para agregar 'push' — y lo escribe como
-- ('correo','whatsapp','push'), **sin 'whatsapp_asistido'**. Las dos
-- ramas se escribieron en paralelo y ninguna sabía de la otra.
--
-- Esto se repite acá porque la base de desarrollo es compartida y ya
-- tenía la versión de la 253: sin esto, guardar un aviso del canal
-- asistido falla con 23514 en desarrollo aunque en producción funcione.
--
-- QUEDA ANOTADO PARA LA UNIÓN: cuando la rama de la app se una, su 253
-- va a correr DESPUÉS de esta y va a volver a dejar afuera
-- 'whatsapp_asistido'. El CHECK tiene que terminar con los cuatro
-- valores. Está en el informe de la unión y en DEFECTOS_ABIERTOS.
-- ---------------------------------------------------------------------
ALTER TABLE notificaciones DROP CONSTRAINT IF EXISTS notificaciones_canal_check;
ALTER TABLE notificaciones
  ADD CONSTRAINT notificaciones_canal_check
  CHECK (canal IS NULL OR canal IN ('correo', 'whatsapp', 'whatsapp_asistido'));
