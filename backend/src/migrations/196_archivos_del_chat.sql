-- ---------------------------------------------------------------------
-- 196 — LOS ADJUNTOS DEL CHAT INTERNO (prompt 18, §2)
--
-- El §2 pide adjuntar imágenes y PDF «con el almacenamiento de archivos
-- existente y la validación de tipo por firma de bytes». El
-- almacenamiento y la validación ya están; lo que faltaba era que la
-- tabla `archivos` pudiera recibir un archivo que NO cuelga de un caso
-- ni de un paciente.
--
-- ---------------------------------------------------------------------
-- POR QUÉ NO SE PODÍA, Y POR QUÉ NO ERA UNA FUGA
-- ---------------------------------------------------------------------
--
-- `archivos` no tiene `tenant_id`: su aislamiento se deduce del registro
-- del que cuelga —el caso o el paciente—, y la política de la migración
-- 110 lo dice así. Un archivo de chat sin caso y sin paciente habría
-- quedado **invisible para todos**, incluido quien lo subió: RLS falla
-- cerrado, de más y no de menos. Y además el CHECK
-- `archivos_cuelga_de_algo` lo habría rechazado antes.
--
-- LO QUE SE AGREGA, ENTONCES, ES UN TERCER ANCLA: la conversación. Con
-- ella el archivo tiene de dónde deducir su clínica, igual que los otros
-- dos.
--
-- ---------------------------------------------------------------------
-- LA REGLA ES MÁS ESTRICTA QUE LAS OTRAS DOS, A PROPÓSITO
-- ---------------------------------------------------------------------
--
-- Un documento del expediente lo ve toda la clínica (lo gobierna el
-- permiso del expediente). El adjunto de un chat NO: lo ven **los
-- participantes de esa conversación**, porque es la misma regla que el
-- mensaje que lo acompaña —«la conversación es de quienes están en
-- ella»— y un adjunto que se viera desde afuera sería la forma de leer
-- el hilo ajeno por la ventana.
--
-- Por eso la rama nueva pide DOS cosas: el tenant de la conversación Y
-- que quien consulta sea participante. `app.persona_id` lo pone el
-- middleware en cada solicitud (`withTenantClient`) y
-- `conAlcanceTenant` cuando se le pasa la persona; si no estuviera
-- puesto, la rama no deja ver nada —cerrado, otra vez—.
-- ---------------------------------------------------------------------

ALTER TABLE archivos
  ADD COLUMN IF NOT EXISTS chat_conversacion_id UUID
    REFERENCES chat_conversaciones(id) ON DELETE CASCADE
    DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX IF NOT EXISTS archivos_chat
  ON archivos (chat_conversacion_id) WHERE chat_conversacion_id IS NOT NULL;

-- El CHECK admite el tercer ancla. Sigue siendo obligatorio colgar de
-- alguno: un archivo que no cuelga de nada no lo ve nadie y no se puede
-- borrar con su dueño.
ALTER TABLE archivos DROP CONSTRAINT IF EXISTS archivos_cuelga_de_algo;
ALTER TABLE archivos ADD CONSTRAINT archivos_cuelga_de_algo CHECK (
  caso_id IS NOT NULL OR paciente_id IS NOT NULL OR chat_conversacion_id IS NOT NULL
);

DROP POLICY IF EXISTS archivos_tenant ON archivos;
CREATE POLICY archivos_tenant ON archivos
  USING (
    EXISTS (
      SELECT 1 FROM casos c
       WHERE c.id = archivos.caso_id
         AND c.tenant_id::text = current_setting('app.tenant_id', true)
    )
    OR EXISTS (
      SELECT 1 FROM pacientes p
       WHERE p.id = archivos.paciente_id
         AND p.tenant_id::text = current_setting('app.tenant_id', true)
    )
    -- EL ADJUNTO DEL CHAT: su clínica Y su participante.
    OR EXISTS (
      SELECT 1 FROM chat_participantes cp
       WHERE cp.conversacion_id = archivos.chat_conversacion_id
         AND cp.tenant_id::text = current_setting('app.tenant_id', true)
         AND cp.persona_id::text = current_setting('app.persona_id', true)
         AND cp.salio_en IS NULL
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM casos c
       WHERE c.id = archivos.caso_id
         AND c.tenant_id::text = current_setting('app.tenant_id', true)
    )
    OR EXISTS (
      SELECT 1 FROM pacientes p
       WHERE p.id = archivos.paciente_id
         AND p.tenant_id::text = current_setting('app.tenant_id', true)
    )
    OR EXISTS (
      SELECT 1 FROM chat_participantes cp
       WHERE cp.conversacion_id = archivos.chat_conversacion_id
         AND cp.tenant_id::text = current_setting('app.tenant_id', true)
         AND cp.persona_id::text = current_setting('app.persona_id', true)
         AND cp.salio_en IS NULL
    )
  );

-- La política de la 001 solo mira el caso, y es PERMISIVA: se suma con
-- OR a la de arriba, así que no hace falta tocarla. Se deja anotado para
-- que nadie la busque pensando que falta.
COMMENT ON TABLE archivos IS
  'Adjuntos: de un caso de Vetline Ai (caso_id), del expediente de un paciente (paciente_id) o '
  'de una conversación del chat interno (chat_conversacion_id). La política de RLS cubre los tres '
  'caminos, y la del chat es la más estricta: además del tenant exige ser PARTICIPANTE de esa '
  'conversación — ver la migración 196.';
