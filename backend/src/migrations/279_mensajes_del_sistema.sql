-- ---------------------------------------------------------------------
-- LOS MENSAJES DEL SISTEMA EN EL CHAT — cola C, punto 24
-- ---------------------------------------------------------------------
--
-- Cuando alguien entra o sale de un grupo, el hilo tiene que decirlo.
-- Sin eso, una conversación de cinco personas pasa a tener seis y nadie
-- se enteró: alguien escribe algo delicado sobre un cliente creyendo que
-- lo leen los mismos de ayer.
--
-- ---------------------------------------------------------------------
-- POR QUÉ UNA COLUMNA `tipo` Y NO UNA TABLA APARTE
-- ---------------------------------------------------------------------
--
-- El aviso va EN EL LUGAR DEL HILO donde ocurrió: entre el mensaje de
-- antes y el de después. Con una tabla aparte habría que intercalar dos
-- listas ordenadas por fecha en cada lectura, en cada sondeo y en cada
-- paginación, y la primera vez que una de las dos consultas cambie el
-- orden, el aviso aparece en el lugar equivocado.
--
-- ---------------------------------------------------------------------
-- EL AUTOR SIGUE SIENDO UNA PERSONA, Y ESO ES A PROPÓSITO
-- ---------------------------------------------------------------------
--
-- `chat_mensajes.autor_id` es NOT NULL y no se afloja. Un mensaje del
-- sistema en un grupo no lo genera «el sistema»: lo genera alguien que
-- agregó o sacó a otra persona, y saber quién fue es justamente el dato
-- que hace falta. El `tipo` dice cómo se pinta —una línea gris centrada,
-- sin burbuja ni avatar—, no quién lo hizo.
--
-- Un aviso que de verdad no tenga autor humano (el día que el sistema
-- sincronice el canal solo) tendrá que decidir a quién atribuirlo, y esa
-- decisión no se adelanta acá.
-- ---------------------------------------------------------------------

ALTER TABLE chat_mensajes
  ADD COLUMN IF NOT EXISTS tipo VARCHAR(10) NOT NULL DEFAULT 'persona'
    CHECK (tipo IN ('persona', 'sistema'));

COMMENT ON COLUMN chat_mensajes.tipo IS
  '«persona» es lo que alguien escribió; «sistema» es un aviso del hilo (entró, salió, '
  'lo agregaron). El autor sigue siendo la persona que PROVOCÓ el aviso, no una fila '
  'fantasma: quién agregó a quién es el dato que importa.';

-- ---------------------------------------------------------------------
-- UN AVISO DEL SISTEMA NO SE REESCRIBE
-- ---------------------------------------------------------------------
--
-- Es el registro de quién cambió la composición del grupo, y un registro
-- que el interesado puede reescribir no es un registro. Lo impide la
-- base y no solo el frontend.
--
-- SOLO EL UPDATE, Y NO EL DELETE. Mi primera versión cubría los dos y el
-- verificador la tumbó al limpiar: borrar la clínica de prueba cascadea
-- a `chat_mensajes`, y el trigger abortaba el borrado. O sea que **la
-- purga de una clínica se habría trabado en producción** por un aviso
-- de chat —el mismo tipo de defecto que D-006, donde la purga quedó
-- bloqueada por 42 claves foráneas—.
--
-- Postgres no distingue dentro del trigger un borrado directo de uno en
-- cascada, así que la regla se parte donde sí se puede expresar sin
-- mentir:
--
--   · la BASE impide reescribirlo (acá);
--   · la APLICACIÓN impide borrarlo desde la pantalla (`eliminar()` en
--     `chat/mensajes.ts`, con su aserción).
--
-- Borrar la conversación o la clínica entera sigue funcionando, que es
-- lo correcto: ahí no queda nadie a quien el registro le sirva.
CREATE OR REPLACE FUNCTION chat_mensaje_sistema_inmutable()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.tipo = 'sistema' THEN
    RAISE EXCEPTION 'Un aviso del sistema no se puede editar: es el registro de quién cambió el grupo.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_chat_mensaje_sistema_inmutable ON chat_mensajes;
CREATE TRIGGER trg_chat_mensaje_sistema_inmutable
  BEFORE UPDATE ON chat_mensajes
  FOR EACH ROW EXECUTE FUNCTION chat_mensaje_sistema_inmutable();
