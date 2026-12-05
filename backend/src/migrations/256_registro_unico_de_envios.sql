-- ---------------------------------------------------------------------
-- REGISTRO ÚNICO DE ENVÍOS A CLIENTES, Y SU PURGA (punto 25)
-- ---------------------------------------------------------------------
--
-- EL PROBLEMA, MEDIDO. Hoy la clínica no tiene un solo lugar donde ver
-- lo que se le mandó a sus clientes. Agenda › Notificaciones muestra
-- `notificaciones` filtrada por NUEVE tipos, de los 43 que admite su
-- CHECK; y los correos de verdad están en `correos_enviados`, que admite
-- 73 tipos y en producción tiene 3 107 filas en desarrollo y 28 en
-- producción. Dos listas, ninguna completa.
--
-- ---------------------------------------------------------------------
-- LA DECISIÓN: EL REGISTRO SE CALCULA, NO SE COPIA
-- ---------------------------------------------------------------------
--
-- No se crea una tabla «envios» que duplique lo que ya está escrito en
-- otras cinco. Un dato en dos lugares es un defecto aunque hoy coincida,
-- y acá la copia tendría que mantenerse al día desde seis caminos de
-- escritura distintos.
--
-- `correos_enviados` YA ES el registro único del correo: todos los
-- correos pasan por `enviarCorreoTransaccional`, que escribe una fila
-- por intento —salga, se simule o falle—. Lo que le falta no es una
-- tabla nueva: le faltan CUATRO COLUMNAS para poder decir de quién es
-- cada correo y qué lo originó.
--
-- Lo que no es correo —el WhatsApp asistido, y el push cuando exista—
-- tiene su propia tabla y entra al registro por una sola función
-- (`envios/registro.ts`), que es donde se unen.
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 1. LAS CUATRO COLUMNAS QUE LE FALTAN A `correos_enviados`
-- ---------------------------------------------------------------------
--
-- SIN FK A `tenants`, igual que el resto de la tabla y por el mismo
-- motivo escrito en la migración 036: estas filas sobreviven a la
-- eliminación de la clínica porque son la evidencia de que se avisó
-- antes de borrar. Las FK a propietario y paciente SÍ van, diferidas
-- (D-006), porque un cliente borrado no debe dejar un id huérfano.
ALTER TABLE correos_enviados
  ADD COLUMN IF NOT EXISTS propietario_id UUID REFERENCES propietarios(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS paciente_id UUID REFERENCES pacientes(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS asunto TEXT,
  ADD COLUMN IF NOT EXISTS origen VARCHAR(60),
  ADD COLUMN IF NOT EXISTS contenido_purgado_en TIMESTAMPTZ;

COMMENT ON COLUMN correos_enviados.propietario_id IS
  'De quién es este correo, cuando quien lo manda lo sabe. NULL no quiere decir que no haya '
  'cliente: quiere decir que el remitente no lo pasó, y entonces el registro lo resuelve por la '
  'dirección de correo y lo muestra marcado como tal.';

COMMENT ON COLUMN correos_enviados.origen IS
  'Qué lo originó: «aviso_automatico», «campana», «encuesta», «facturacion», «app_cliente», '
  '«acceso», «suscripcion». No es el tipo: el tipo dice QUÉ se mandó, el origen dice POR QUÉ.';

COMMENT ON COLUMN correos_enviados.contenido_purgado_en IS
  'Cuándo la purga por retención borró el asunto. La fila se conserva —fecha, tipo, origen, '
  'canal, estado y de quién era— para que las métricas, los topes de frecuencia y el historial '
  'de campañas sigan funcionando.';

-- El índice que hace barata la pantalla: se lista por fecha descendente
-- dentro de una clínica, y se filtra por cliente.
CREATE INDEX IF NOT EXISTS idx_correos_enviados_tenant_fecha
  ON correos_enviados (tenant_id, enviado_en DESC);
CREATE INDEX IF NOT EXISTS idx_correos_enviados_propietario
  ON correos_enviados (tenant_id, propietario_id)
  WHERE propietario_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- 2. LA MARCA DE PURGA EN LAS TABLAS QUE GUARDAN CONTENIDO
-- ---------------------------------------------------------------------
--
-- Hace falta distinguir «este envío no guardó contenido» de «el
-- contenido se purgó». Sin esto, la pantalla diría «sin contenido» para
-- las dos cosas y nadie sabría si el mensaje existió.
ALTER TABLE notificaciones
  ADD COLUMN IF NOT EXISTS contenido_purgado_en TIMESTAMPTZ;
ALTER TABLE crm_mensajes
  ADD COLUMN IF NOT EXISTS contenido_purgado_en TIMESTAMPTZ;
ALTER TABLE wa_envios
  ADD COLUMN IF NOT EXISTS texto_purgado_en TIMESTAMPTZ;

COMMENT ON COLUMN notificaciones.contenido_purgado_en IS
  'Cuándo la purga por retención borró el asunto y el contenido de este aviso. La fila queda.';

-- EL CONTENIDO TIENE QUE PODER QUEDAR VACÍO PARA PODER PURGARSE.
--
-- `notificaciones.asunto`, `notificaciones.contenido`, `wa_envios.texto`
-- y `wa_envios.texto_original` eran NOT NULL, lo cual era correcto
-- mientras nadie los borrara: un aviso sin texto no se escribe. Pero la
-- purga por retención necesita vaciarlos sin borrar la fila, y con el
-- NOT NULL puesto fallaba con «null value in column "asunto" violates
-- not-null constraint». Lo encontró el verificador de este punto.
--
-- La alternativa era escribir una cadena vacía y dejar el NOT NULL. Se
-- descarta: «» no se distingue de «este aviso no tenía texto», y el
-- registro tiene que poder decir «se purgó» y no «estaba vacío». La
-- marca de purga es la que lo distingue, y para eso el valor tiene que
-- ser NULL.
ALTER TABLE notificaciones ALTER COLUMN asunto DROP NOT NULL;
ALTER TABLE notificaciones ALTER COLUMN contenido DROP NOT NULL;
ALTER TABLE wa_envios ALTER COLUMN texto DROP NOT NULL;
ALTER TABLE wa_envios ALTER COLUMN texto_original DROP NOT NULL;

-- LA GUARDA QUE REEMPLAZA AL NOT NULL: un aviso puede quedar sin texto
-- SOLO si se purgó. Así, nadie puede escribir uno vacío de entrada —que
-- es lo que el NOT NULL impedía— y la purga sigue pudiendo vaciarlo.
ALTER TABLE notificaciones DROP CONSTRAINT IF EXISTS notificaciones_sin_texto_solo_purgada;
ALTER TABLE notificaciones
  ADD CONSTRAINT notificaciones_sin_texto_solo_purgada
  CHECK (contenido_purgado_en IS NOT NULL OR (asunto IS NOT NULL AND contenido IS NOT NULL));

ALTER TABLE wa_envios DROP CONSTRAINT IF EXISTS wa_envios_sin_texto_solo_purgado;
ALTER TABLE wa_envios
  ADD CONSTRAINT wa_envios_sin_texto_solo_purgado
  CHECK (texto_purgado_en IS NOT NULL OR (texto IS NOT NULL AND texto_original IS NOT NULL));

-- ---------------------------------------------------------------------
-- 3. LA POLÍTICA DE RETENCIÓN
-- ---------------------------------------------------------------------
--
-- 24 MESES POR OMISIÓN Y 12 DE MÍNIMO. El mínimo no es decorativo: los
-- topes de frecuencia del CRM («no más de 4 promocionales por mes»), la
-- medición de campañas y el historial de recordatorios miran hasta un
-- año atrás. Dejar bajar la retención a tres meses rompería esas tres
-- cosas sin avisar, y el que la bajó no lo sabría hasta que el CRM
-- empezara a escribirle de más a la misma persona.
INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo,
                       modulo, orden)
VALUES
  ('envios.retencion_meses',
   'Cuánto se guarda el contenido de los mensajes',
   'Pasado este plazo, un trabajo diario borra el asunto y el cuerpo de los mensajes enviados a '
   'los clientes y conserva el registro mínimo: fecha, tipo, origen, canal, estado y de quién '
   'era. No se puede bajar de 12 meses porque los topes de frecuencia del CRM y la medición de '
   'campañas miran hasta un año atrás.',
   'numero', '24', '12', '120', 'admin', 85),
  ('envios.borrado_total_activo',
   'Borrar por completo los registros muy viejos',
   'Apagado por omisión. Encendido, el mismo trabajo borra la FILA ENTERA de los mensajes más '
   'viejos que el segundo plazo. Lo que nunca se borra es la evidencia de un consentimiento, de '
   'una baja de avisos o de una aceptación de términos.',
   'booleano', 'false', NULL, NULL, 'admin', 86),
  ('envios.borrado_total_anios',
   'A partir de cuántos años se borra la fila entera',
   'Solo se usa si lo anterior está encendido. Cinco años es el plazo habitual de conservación '
   'de documentación comercial en Costa Rica, y por eso es el mínimo.',
   'numero', '5', '5', '30', 'admin', 87)
ON CONFLICT (clave) DO NOTHING;

-- ---------------------------------------------------------------------
-- 4. LA CONSTANCIA DE CADA CORRIDA DE LA PURGA
-- ---------------------------------------------------------------------
--
-- «La purga deja constancia de qué borró y cuándo, y se puede simular».
-- La simulación escribe su fila igual, con `modo = 'simulacion'`: saber
-- que alguien miró qué se iba a borrar es parte de la historia.
CREATE TABLE IF NOT EXISTS envios_purga_corridas (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  modo            VARCHAR(12) NOT NULL CHECK (modo IN ('simulacion', 'real')),
  /* El plazo con el que corrió, guardado acá y no solo en la política:
     si mañana la clínica lo cambia, esta corrida tiene que seguir
     diciendo con qué plazo borró. */
  retencion_meses INTEGER NOT NULL,
  borrado_total_anios INTEGER,
  /* Cuántas filas por tabla, con su nombre. Un jsonb y no seis columnas
     porque la lista de tablas va a crecer —el push de la app del cliente
     entra cuando esa rama se una— y una columna por tabla obligaría a
     una migración por canal nuevo. */
  por_tabla       JSONB NOT NULL DEFAULT '{}'::jsonb,
  corrida_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  /* NULL cuando la corrió el trabajo diario. */
  ejecutado_por   UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX IF NOT EXISTS idx_envios_purga_corridas_tenant
  ON envios_purga_corridas (tenant_id, corrida_en DESC);

COMMENT ON TABLE envios_purga_corridas IS
  'Qué borró la purga de envíos y cuándo, con el plazo que usó. Las corridas en modo simulación '
  'también quedan: saber que alguien miró qué se iba a borrar es parte de la historia.';

ALTER TABLE envios_purga_corridas ENABLE ROW LEVEL SECURITY;
ALTER TABLE envios_purga_corridas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS envios_purga_corridas_tenant ON envios_purga_corridas;
CREATE POLICY envios_purga_corridas_tenant ON envios_purga_corridas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
