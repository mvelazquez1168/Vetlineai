-- ---------------------------------------------------------------------
-- LA COPIA OCULTA DE LOS AVISOS AL CLIENTE
-- Pedido de Miguel del 14 de diciembre, para el arranque de Medicavet.
-- ---------------------------------------------------------------------
--
-- La clínica quiere ver lo que le llega a sus clientes sin tener que
-- entrar al sistema: una copia oculta de cada aviso automático a una
-- casilla suya.
--
-- ---------------------------------------------------------------------
-- POR QUÉ DOS COLUMNAS Y NO UNA
-- ---------------------------------------------------------------------
--
-- Con una sola --la dirección, y «apagado» significando NULL-- apagar la
-- copia borraría la dirección, y volver a encenderla obligaría a
-- escribirla de nuevo. El interruptor y la dirección son dos cosas: una
-- se toca seguido y la otra casi nunca.
--
-- Es la misma forma que ya tiene el canal de WhatsApp en esta tabla
-- (`whatsapp_numero` + `whatsapp_asistido_activo`), y seguirla es más
-- barato que explicar por qué esta es distinta.
--
-- ---------------------------------------------------------------------
-- APAGADA POR OMISIÓN, Y NO ES UN DETALLE
-- ---------------------------------------------------------------------
--
-- Una copia oculta encendida sin que nadie la pidiera manda los avisos de
-- los clientes de una clínica a una casilla que esa clínica no eligió.
-- Sin un `true` explícito no sale ninguna copia.
--
-- ---------------------------------------------------------------------
-- LO QUE NO HACE FALTA GUARDAR
-- ---------------------------------------------------------------------
--
-- La copia NO lleva fila propia en `correos_enviados`, y por eso esta
-- migración no agrega nada ahí. Es un `bcc` del MISMO mensaje: un solo
-- envío, un solo id de proveedor, un solo registro. Mandarla como un
-- segundo correo habría sido el camino fácil y habría roto dos cosas que
-- el pedido pide expresamente: contaría para el tope de frecuencia y
-- aparecería como una fila aparte en «Envíos a clientes».
-- ---------------------------------------------------------------------

ALTER TABLE configuracion_notificaciones
  ADD COLUMN IF NOT EXISTS cco_activo BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cco_email VARCHAR(255);

-- LA DIRECCIÓN TIENE QUE SER UNA DIRECCIÓN, y se exige en la base y no
-- solo en la pantalla: `enviarEmail` la valida otra vez antes de usarla
-- --si no sirve, se descarta la copia y el aviso al cliente sale igual--,
-- pero una fila con basura ahí es una fila que alguien va a mirar en un
-- año sin entender por qué nunca llegó la copia.
--
-- El patrón es deliberadamente flojo (algo, arroba, algo, punto, algo):
-- validar correos con una expresión estricta rechaza direcciones
-- legítimas, y el que decide de verdad es el proveedor.
ALTER TABLE configuracion_notificaciones
  DROP CONSTRAINT IF EXISTS configuracion_notificaciones_cco_email_check;
ALTER TABLE configuracion_notificaciones
  ADD CONSTRAINT configuracion_notificaciones_cco_email_check
  CHECK (cco_email IS NULL OR cco_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$');

-- ENCENDIDA SIN DIRECCIÓN NO TIENE SENTIDO: sería un interruptor que
-- dice «sí» y no manda nada, que es justo la clase de estado que después
-- nadie entiende.
ALTER TABLE configuracion_notificaciones
  DROP CONSTRAINT IF EXISTS configuracion_notificaciones_cco_coherente;
ALTER TABLE configuracion_notificaciones
  ADD CONSTRAINT configuracion_notificaciones_cco_coherente
  CHECK (cco_activo = false OR cco_email IS NOT NULL);

COMMENT ON COLUMN configuracion_notificaciones.cco_activo IS
  'Si cada aviso automático al CLIENTE lleva copia oculta a cco_email. Apagado por omisión. '
  'No aplica a los correos al personal (CORREOS_AL_PERSONAL): el restablecimiento de contraseña '
  'de la doctora no es asunto de la recepción.';
COMMENT ON COLUMN configuracion_notificaciones.cco_email IS
  'La casilla que recibe la copia oculta. El cliente no la ve: va en bcc del mismo mensaje, '
  'no en un segundo correo.';
