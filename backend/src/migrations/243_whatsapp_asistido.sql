-- =====================================================================
-- CANAL WHATSAPP ASISTIDO — prompt 20, punto 12 de la cola
-- =====================================================================
--
-- POR QUÉ EXISTE ESTA TABLA Y NO ALCANZA `notificaciones`.
--
-- El aviso ya se registra en `notificaciones`: qué se iba a decir, a
-- quién, por qué canal y si salió. Lo que esa tabla NO puede
-- representar es el TRABAJO de recepción: que alguien abrió el mensaje,
-- que lo está despachando ahora, que lo omitió con un motivo, que lo
-- editó antes de mandarlo, o que el cliente contestó que ya agendó.
--
-- Eso es una fila de trabajo con su propio ciclo de vida, y por eso
-- `wa_envios` es una tabla aparte **ligada** a la notificación: el aviso
-- sigue siendo uno —con su deduplicación, su tope de frecuencia y su
-- consentimiento, todo lo que `emitirNotificacion` ya hace— y el envío
-- asistido es cómo ese aviso llega a la persona.
--
-- Y ES EL MISMO REGISTRO QUE USARÁ LA API. Cuando llegue el proveedor
-- de Converza, un envío por API es esta misma fila con
-- `proveedor = 'api'` y sin pasar por «abierto»: lo que cambia es quién
-- lo despacha, no qué se despachó. Activar la API no debe tocar el
-- código de quien emite avisos.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. EL CANAL, EN EL MECANISMO QUE YA EXISTE
-- ---------------------------------------------------------------------
--
-- `notificaciones.canal` tenía 'correo' y 'whatsapp' (migración 153).
-- Se agrega 'whatsapp_asistido': es un canal distinto de 'whatsapp'
-- porque el envío NO sale del servidor — lo manda una persona desde el
-- teléfono de la clínica—, y confundirlos haría que las métricas digan
-- que el sistema envió algo que en realidad despachó recepción.
ALTER TABLE notificaciones DROP CONSTRAINT IF EXISTS notificaciones_canal_check;
ALTER TABLE notificaciones
  ADD CONSTRAINT notificaciones_canal_check
  CHECK (canal IN ('correo', 'whatsapp', 'whatsapp_asistido'));

-- UN ESTADO QUE DICE LO QUE PASA: «asistida».
--
-- El aviso está creado, pasó el consentimiento y el tope, tiene su
-- mensaje armado — y espera a que una persona lo despache. Eso no es
-- 'simulada' (no se simuló nada), no es 'enviada' (todavía no salió) y
-- no es 'encolada' (no espera una hora, espera a alguien). Sin este
-- estado habría que elegir uno que miente, y las métricas de envío
-- dirían cualquier cosa.
ALTER TABLE notificaciones DROP CONSTRAINT IF EXISTS notificaciones_estado_check;
ALTER TABLE notificaciones
  ADD CONSTRAINT notificaciones_estado_check
  CHECK (estado IN ('simulada', 'enviada', 'fallida', 'encolada', 'vencida', 'asistida'));

-- ---------------------------------------------------------------------
-- 2. LA CONFIGURACIÓN POR TIPO DE AVISO
-- ---------------------------------------------------------------------
--
-- UNA FILA POR TIPO Y NO UNA COLUMNA POR TIPO EN
-- `configuracion_notificaciones`. Esa tabla ya tiene 26 columnas, dos
-- por cada aviso (`..._activo` y `dias_aviso_...`), y agregarle cuatro
-- más por tipo —canal, prioridad, tope, vencimiento— la haría crecer a
-- más de cien. Con una fila por tipo, un aviso nuevo es un INSERT.
--
-- Lo que NO se mueve: el interruptor de encendido de cada aviso sigue en
-- `configuracion_notificaciones`. Mover eso sería un cambio de modelo
-- que este prompt no pide y que tocaría el job diario entero.
CREATE TABLE IF NOT EXISTS wa_configuracion_tipo (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  /* El tipo de aviso, de `correos_enviados.tipo`/`notificaciones.tipo`. */
  tipo          VARCHAR(40) NOT NULL,
  /* Por dónde sale: correo, WhatsApp asistido o los dos. */
  canal         VARCHAR(20) NOT NULL DEFAULT 'correo'
                  CHECK (canal IN ('correo', 'whatsapp_asistido', 'ambos')),
  /* Menor número = se despacha primero. */
  prioridad     INTEGER NOT NULL DEFAULT 50,
  /* Cuántos de ESTE tipo se crean por día. 0 = sin tope. */
  tope_diario   INTEGER NOT NULL DEFAULT 0 CHECK (tope_diario >= 0),
  /* A las cuántas horas deja de servir mandarlo. */
  vence_en_horas INTEGER NOT NULL DEFAULT 24 CHECK (vence_en_horas > 0),
  /*
   * SERVICIO O PROMOCIONAL.
   *
   * Decide si cuenta para el tope de frecuencia del cliente, y es lo
   * que habrá que declarar en Meta cuando llegue la API. No es un
   * adorno: un recordatorio de vacuna y una promoción tienen reglas
   * distintas por ley y por sentido común.
   */
  categoria     VARCHAR(20) NOT NULL DEFAULT 'servicio'
                  CHECK (categoria IN ('servicio', 'promocional')),
  /* La plantilla de WhatsApp: corta, en usted, con sus variables. */
  plantilla     TEXT,
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, tipo)
);

ALTER TABLE wa_configuracion_tipo ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_configuracion_tipo FORCE ROW LEVEL SECURITY;
CREATE POLICY wa_configuracion_tipo_isolation ON wa_configuracion_tipo
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- ---------------------------------------------------------------------
-- 3. EL NÚMERO DE LA CLÍNICA Y EL CÓDIGO DE PAÍS
-- ---------------------------------------------------------------------
--
-- El número de WhatsApp de la clínica es un dato de la clínica, no de
-- este canal: se muestra en los mensajes, en los correos y en la futura
-- app del cliente. Va en `configuracion_notificaciones` porque ahí vive
-- la configuración de avisos y es la tabla que la pantalla ya edita.
ALTER TABLE configuracion_notificaciones
  ADD COLUMN IF NOT EXISTS whatsapp_numero VARCHAR(20),
  /*
   * El código de país para normalizar teléfonos a E.164.
   *
   * Por omisión nulo y no '506': el país de la clínica ya está en
   * `tenants.pais_codigo`, y repetirlo acá con un valor fijo sería la
   * segunda fuente de un dato que ya existe. Esta columna es la
   * EXCEPCIÓN —una clínica fronteriza que recibe clientes de otro
   * país— y cuando está vacía se usa el del país de la clínica.
   */
  ADD COLUMN IF NOT EXISTS whatsapp_codigo_pais VARCHAR(5);

-- ---------------------------------------------------------------------
-- 4. LOS ENVÍOS ASISTIDOS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS wa_envios (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  /*
   * El aviso del que sale. Nulable: el 14 y el 15a van a crear envíos
   * que no nacen de un aviso del job diario (una oportunidad, una
   * secuencia de recuperación), y obligar a inventar una notificación
   * para ellos sería ensuciar esa tabla.
   */
  notificacion_id UUID REFERENCES notificaciones(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  propietario_id  UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  paciente_id     UUID REFERENCES pacientes(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  tipo            VARCHAR(40) NOT NULL,
  /* El teléfono normalizado a E.164, sin «+». Es lo que va al enlace. */
  telefono_e164   VARCHAR(20),
  /* El texto armado. Si recepción lo edita, acá queda el final. */
  texto           TEXT NOT NULL,
  /* Lo que se armó al crearlo, para poder ver si se editó. */
  texto_original  TEXT NOT NULL,
  prioridad       INTEGER NOT NULL DEFAULT 50,
  programado_para TIMESTAMPTZ NOT NULL DEFAULT now(),
  /* Después de esto ya no sirve mandarlo. */
  vence_en        TIMESTAMPTZ NOT NULL,
  estado          VARCHAR(20) NOT NULL DEFAULT 'pendiente'
                    CHECK (estado IN ('pendiente', 'abierto', 'enviado', 'omitido', 'vencido')),
  /*
   * QUIÉN LO ABRIÓ Y CUÁNDO. Es lo que impide que dos personas de
   * recepción manden el mismo mensaje: el segundo que abre ve que ya
   * está tomado. El `abierto_en` permite soltarlo si quien lo abrió se
   * fue sin despacharlo.
   */
  abierto_por     UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  abierto_en      TIMESTAMPTZ,
  enviado_por     UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  enviado_en      TIMESTAMPTZ,
  /* Por qué no se envió: numero_equivocado, ya_agendo, otro. */
  motivo_omision  VARCHAR(30),
  nota_omision    TEXT,
  /*
   * QUÉ PASÓ CON LA CONVERSACIÓN.
   *
   * La respuesta del cliente llega a WhatsApp y no al sistema, así que
   * sin esto el circuito queda abierto: se sabe que se mandó y nunca si
   * sirvió. Lo marca recepción con un botón.
   */
  resultado       VARCHAR(30)
                    CHECK (resultado IS NULL OR resultado IN
                      ('respondio', 'agendo', 'no_le_interesa', 'numero_equivocado', 'sin_respuesta')),
  resultado_en    TIMESTAMPTZ,
  resultado_por   UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  /*
   * QUIÉN DESPACHA: una persona o la API.
   *
   * Hoy siempre 'asistido'. Existe desde ahora para que encender el
   * proveedor de Converza sea configuración y no un cambio de modelo.
   */
  proveedor       VARCHAR(20) NOT NULL DEFAULT 'asistido'
                    CHECK (proveedor IN ('asistido', 'api')),
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE wa_envios ENABLE ROW LEVEL SECURITY;
ALTER TABLE wa_envios FORCE ROW LEVEL SECURITY;
CREATE POLICY wa_envios_isolation ON wa_envios
  USING (tenant_id::text = current_setting('app.tenant_id', true));

-- La bandeja del día, que es la consulta que se hace todo el tiempo.
CREATE INDEX IF NOT EXISTS idx_wa_envios_bandeja
  ON wa_envios (tenant_id, estado, prioridad, programado_para)
  WHERE estado IN ('pendiente', 'abierto');

-- Para el tope diario por tipo y para las métricas por día.
CREATE INDEX IF NOT EXISTS idx_wa_envios_tipo_dia
  ON wa_envios (tenant_id, tipo, creado_en);

-- ---------------------------------------------------------------------
-- 5. LOS PERMISOS
-- ---------------------------------------------------------------------
--
-- Dos, como pide el prompt: despachar la bandeja es trabajo de
-- recepción, y configurar los canales y las plantillas es de dirección.
-- Configurables los dos: una clínica chica puede querer que recepción
-- también configure.
INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
VALUES
  ('whatsapp_asistido.enviar',     'Despachar la bandeja de WhatsApp', 'crm', true, 66),
  ('whatsapp_asistido.configurar', 'Configurar el canal de WhatsApp',  'crm', true, 67)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO rol_permisos (rol, permiso) VALUES
  ('admin_clinica', 'whatsapp_asistido.enviar'),
  ('admin_clinica', 'whatsapp_asistido.configurar'),
  ('recepcion',     'whatsapp_asistido.enviar')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- 6. LA SEMILLA: UNA FILA POR TIPO DE AVISO QUE YA EXISTE
-- ---------------------------------------------------------------------
--
-- CON SUS PRIORIDADES, que son las del prompt y en su orden: primero lo
-- urgente de una visita, después lo que tiene fecha, después lo
-- comercial. Un envío sin prioridad se despacharía por orden de
-- creación, que es el orden en que el job los generó — o sea, ninguno.
--
-- EL CANAL POR OMISIÓN DE LOS DE SERVICIO ES `whatsapp_asistido`, y el
-- respaldo por correo NO es otro canal: está dentro. Si el cliente no
-- tiene un teléfono que sirva, el aviso sale por correo igual — eso es
-- lo que el prompt pide con «WhatsApp asistido con respaldo por correo
-- cuando el cliente no tiene teléfono válido».
--
-- `ambos` existe para quien quiera las dos cosas de verdad (el correo
-- Y el mensaje), y no es el valor por omisión: duplicar cada aviso es
-- trabajo de recepción que nadie pidió.
--
-- Los promocionales, por correo: una promoción que hay que despachar a
-- mano una por una no escala.
--
-- SE SIEMBRA PARA LAS CLÍNICAS QUE YA EXISTEN y para las nuevas lo hace
-- el código al leer la configuración (`configuracionDeTipo` completa lo
-- que falta con estos mismos valores por omisión). Si esto solo
-- sembrara acá, una clínica creada mañana no tendría ninguna fila.
INSERT INTO wa_configuracion_tipo (tenant_id, tipo, canal, prioridad, vence_en_horas, categoria)
SELECT t.id, v.tipo, v.canal, v.prioridad, v.horas, v.categoria
  FROM tenants t
 CROSS JOIN (VALUES
   -- Lo que sale de una visita y no puede esperar.
   ('seguimiento_posterior_consulta', 'whatsapp_asistido', 10, 48,  'servicio'),
   ('seguimiento_faltante',           'whatsapp_asistido', 15, 48,  'servicio'),
   -- Lo que tiene hora: si se manda tarde, no sirve.
   ('recordatorio_cita',              'whatsapp_asistido', 20, 12,  'servicio'),
   ('confirmacion_cita',              'whatsapp_asistido', 25, 12,  'servicio'),
   ('cita_cancelada_o_reprogramada',  'whatsapp_asistido', 25, 12,  'servicio'),
   -- Lo preventivo, que tiene días de margen.
   ('vacunacion_proxima',             'whatsapp_asistido', 30, 72,  'servicio'),
   ('desparasitacion_proxima',        'whatsapp_asistido', 30, 72,  'servicio'),
   ('resumen_preventivos',            'whatsapp_asistido', 32, 72,  'servicio'),
   ('preventivo_por_vencer',          'whatsapp_asistido', 34, 72,  'servicio'),
   ('control_no_agendado',            'whatsapp_asistido', 40, 96,  'servicio'),
   -- Lo comercial, al final y por correo.
   ('recompra',                       'correo', 60, 96, 'promocional'),
   ('cumpleanos',                     'correo', 70, 24, 'promocional')
 ) AS v(tipo, canal, prioridad, horas, categoria)
ON CONFLICT (tenant_id, tipo) DO NOTHING;
