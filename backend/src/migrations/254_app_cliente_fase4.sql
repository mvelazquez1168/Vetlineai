-- =====================================================================
-- APP DEL CLIENTE · FASE 4 — pagos, avisos, invitar y asistente.
--
-- ---------------------------------------------------------------------
-- LO QUE NO SE CREA, Y POR QUÉ
-- ---------------------------------------------------------------------
--
-- · Los PAQUETES del cliente ya están en `fid_paquetes` y sus saldos en
--   `fid_paquete_saldos`. La pantalla 15 los lee; no copia nada.
-- · Las COMPRAS son `vta_cuentas` + `vta_cargos`, y el comprobante
--   electrónico cuelga de `vta_cobros.comprobante_id`. Tampoco se copia.
-- · Los AVISOS son `notificaciones`, que ya tiene `destinatario_tipo`,
--   `leida` y `leida_en`. El centro de avisos los lee por fecha. Una
--   tabla «avisos de la app» habría sido el segundo lugar donde vive lo
--   mismo, y el día que uno se marque leído en un lado y no en el otro
--   nadie sabría cuál creer.
-- · Los REFERIDOS son los del 15b y el punto 15, sin tocar.
-- · Las FOTOS que el cliente manda al asistente van a `archivos`, con
--   `es_externo = true`, que es exactamente «lo trajo el cliente».
--
-- Lo nuevo es: los dispositivos para el push, la conversación con el
-- asistente y su configuración por clínica.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. PUSH ES UN CANAL MÁS, NO UN MECANISMO NUEVO
-- ---------------------------------------------------------------------
--
-- El prompt lo pide con esas palabras, y es lo correcto: `puedeEnviar`
-- ya decide por canal y finalidad, respeta la franja horaria, el tope
-- mensual de promociones y el bloqueo de las clínicas de demostración.
-- Un «enviador de push» aparte habría tenido que volver a implementar
-- las cinco reglas, y la sexta que se agregue el mes que viene solo
-- entraría en uno de los dos.
--
-- ---------------------------------------------------------------------
-- SE AGREGA `push` A LA LISTA QUE HAYA, NO SE REESCRIBE LA LISTA
-- ---------------------------------------------------------------------
--
-- La primera versión de esta migración ponía
-- `CHECK (canal IN ('correo','whatsapp','push'))`. Eso BORRABA
-- `whatsapp_asistido`, que otra rama había agregado al mismo CHECK: la
-- migración de ellos corre antes que esta, así que la última palabra la
-- tiene esta, y su feature se habría caído sin que ninguna prueba lo
-- notara —hasta que alguien intentara registrar un envío asistido en
-- producción—. Es el mismo choque que ya había pasado con
-- `fid_beneficios.tipo` y `producto_gratis`.
--
-- Por eso el bloque LEE los valores que el CHECK ya admite y les suma
-- `push`. Si mañana otra rama agrega un canal más, esta migración no lo
-- pisa.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  objetivo RECORD;
  definicion TEXT;
  valores TEXT;
  acepta_nulo BOOLEAN;
BEGIN
  FOR objetivo IN
    SELECT * FROM (VALUES
      ('crm_consentimientos', 'crm_consentimientos_canal_check', false),
      ('crm_consentimiento_historial', 'crm_consentimiento_historial_canal_check', false),
      ('notificaciones', 'notificaciones_canal_check', true)
    ) AS t(tabla, restriccion, nulo)
  LOOP
    SELECT pg_get_constraintdef(c.oid) INTO definicion
      FROM pg_constraint c
     WHERE c.conrelid = objetivo.tabla::regclass
       AND c.conname = objetivo.restriccion;

    IF definicion IS NOT NULL AND position('''push''' IN definicion) > 0 THEN
      CONTINUE;  -- ya lo admite
    END IF;

    IF definicion IS NULL THEN
      valores := '''correo'',''whatsapp''';
      acepta_nulo := objetivo.nulo;
    ELSE
      -- Los literales que el CHECK ya enumera, tal cual están.
      SELECT string_agg(DISTINCT quote_literal(m[1]), ',')
        INTO valores
        FROM regexp_matches(definicion, '''([a-z_]+)''', 'g') AS m;
      acepta_nulo := position('IS NULL' IN definicion) > 0;
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', objetivo.tabla, objetivo.restriccion);
    END IF;

    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I CHECK (%s canal IN (%s,''push''))',
      objetivo.tabla,
      objetivo.restriccion,
      CASE WHEN acepta_nulo THEN 'canal IS NULL OR' ELSE '' END,
      valores
    );
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 2. LOS DISPOSITIVOS
--
-- Un cliente puede tener varios: el teléfono, la tablet, la computadora
-- del trabajo. El aviso va a TODOS los que siguen vivos.
--
-- `endpoint` ES LA IDENTIDAD, no el par (cliente, dispositivo): el
-- navegador puede regenerar su suscripción, y la vieja queda muerta. Por
-- eso el único es el endpoint y por eso hay `fallos`: tres rechazos
-- seguidos del servidor de push y el dispositivo se da de baja solo.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_push_dispositivos (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  endpoint       TEXT NOT NULL,
  p256dh         TEXT NOT NULL,
  auth           TEXT NOT NULL,
  user_agent     VARCHAR(300),
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  ultimo_envio_en TIMESTAMPTZ,
  fallos         SMALLINT NOT NULL DEFAULT 0,
  activo         BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT app_cli_push_endpoint_unico UNIQUE (endpoint)
);
CREATE INDEX IF NOT EXISTS app_cli_push_del_cliente
  ON app_cli_push_dispositivos (tenant_id, propietario_id) WHERE activo;
ALTER TABLE app_cli_push_dispositivos ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_push_dispositivos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_push_dispositivos_tenant ON app_cli_push_dispositivos;
CREATE POLICY app_cli_push_dispositivos_tenant ON app_cli_push_dispositivos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- Las claves VAPID son de la instalación, no de una clínica: el par se
-- genera una vez y vive en el entorno. Acá solo queda la pública para
-- poder servirla a la app sin leer variables desde el frontend.
CREATE TABLE IF NOT EXISTS app_push_claves (
  id          SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  publica     TEXT NOT NULL,
  privada     TEXT NOT NULL,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 3. EL ASISTENTE
--
-- UNA CONVERSACIÓN ES DE UNA MASCOTA. El asistente responde «sobre la
-- mascota que el cliente elige» y su contexto es el expediente de esa
-- mascota: una conversación que saltara de Toby a Luna tendría dos
-- contextos y ninguna forma de decir cuál se usó en qué respuesta.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_conversaciones (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  paciente_id    UUID NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  -- Se detectó una señal de urgencia en algún mensaje. No se borra
  -- aunque después la conversación siga: lo que pasó, pasó.
  urgencia       BOOLEAN NOT NULL DEFAULT false,
  -- La clínica la marcó como vista.
  revisada_en    TIMESTAMPTZ,
  revisada_por   UUID REFERENCES personas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  -- La cita que salió de acá, si el asistente derivó.
  cita_id        UUID REFERENCES citas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  ultimo_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_cli_conversaciones_del_cliente
  ON app_cli_conversaciones (tenant_id, propietario_id, ultimo_en DESC);
CREATE INDEX IF NOT EXISTS app_cli_conversaciones_sin_revisar
  ON app_cli_conversaciones (tenant_id, revisada_en) WHERE revisada_en IS NULL;
ALTER TABLE app_cli_conversaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_conversaciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_conversaciones_tenant ON app_cli_conversaciones;
CREATE POLICY app_cli_conversaciones_tenant ON app_cli_conversaciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

CREATE TABLE IF NOT EXISTS app_cli_mensajes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  conversacion_id UUID NOT NULL REFERENCES app_cli_conversaciones(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  rol             VARCHAR(10) NOT NULL CHECK (rol IN ('cliente', 'asistente')),
  texto           TEXT NOT NULL,
  -- Cuando el asistente ofreció horas, cuáles fueron. Se guardan para
  -- que volver a abrir la conversación muestre lo mismo que se vio, y
  -- no horas recalculadas que ya no existen.
  horas_ofrecidas JSONB,
  urgencia        BOOLEAN NOT NULL DEFAULT false,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_cli_mensajes_de_la_conversacion
  ON app_cli_mensajes (conversacion_id, creado_en);
ALTER TABLE app_cli_mensajes ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_mensajes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_mensajes_tenant ON app_cli_mensajes;
CREATE POLICY app_cli_mensajes_tenant ON app_cli_mensajes
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- LA FOTO VIVE EN `archivos`, con el paciente y `es_externo = true`.
-- Esto solo dice en qué mensaje se mandó: sin eso, la clínica vería
-- tres fotos sueltas en la ficha sin saber qué preguntó el cliente al
-- mandarlas, que es justamente lo que les da sentido.
CREATE TABLE IF NOT EXISTS app_cli_mensaje_fotos (
  mensaje_id UUID NOT NULL REFERENCES app_cli_mensajes(id) ON DELETE CASCADE
               DEFERRABLE INITIALLY DEFERRED,
  archivo_id UUID NOT NULL REFERENCES archivos(id) ON DELETE CASCADE
               DEFERRABLE INITIALLY DEFERRED,
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
               DEFERRABLE INITIALLY DEFERRED,
  PRIMARY KEY (mensaje_id, archivo_id)
);
ALTER TABLE app_cli_mensaje_fotos ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_mensaje_fotos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_mensaje_fotos_tenant ON app_cli_mensaje_fotos;
CREATE POLICY app_cli_mensaje_fotos_tenant ON app_cli_mensaje_fotos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 4. LA CONFIGURACIÓN DEL ASISTENTE, POR CLÍNICA
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_asistente_config (
  tenant_id        UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE
                     DEFERRABLE INITIALLY DEFERRED,
  -- APAGADO POR OMISIÓN. Encender un asistente que habla con los
  -- clientes de una clínica es una decisión de esa clínica, no un
  -- valor por defecto que aparece un martes.
  activo           BOOLEAN NOT NULL DEFAULT false,
  tope_diario      SMALLINT NOT NULL DEFAULT 10 CHECK (tope_diario > 0),
  hora_desde       TIME NOT NULL DEFAULT '07:00',
  hora_hasta       TIME NOT NULL DEFAULT '21:00',
  actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE app_cli_asistente_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_asistente_config FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_asistente_config_tenant ON app_cli_asistente_config;
CREATE POLICY app_cli_asistente_config_tenant ON app_cli_asistente_config
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- EL AVISO PROPIO DEL ASISTENTE, que el cliente acepta la primera vez.
--
-- NO VA EN `app_cli_aceptaciones`. Esa tabla exige un `terminos_id`
-- —una version concreta de los terminos de la clinica— y el aviso
-- del asistente no es una version de nada: es una frase fija del
-- producto. Meterlo ahi obligaba a hacer `terminos_id` nulable, y
-- entonces esa columna dejaria de significar «la version que esta
-- persona acepto».
CREATE TABLE IF NOT EXISTS app_cli_aviso_asistente (
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  aceptado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (propietario_id)
);
ALTER TABLE app_cli_aviso_asistente ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_aviso_asistente FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_aviso_asistente_tenant ON app_cli_aviso_asistente;
CREATE POLICY app_cli_aviso_asistente_tenant ON app_cli_aviso_asistente
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 5. LOS TIPOS DE AVISO NUEVOS
-- ---------------------------------------------------------------------
INSERT INTO crm_tipos_evento (codigo, etiqueta, modulo, clinico, orden)
VALUES ('consulta_al_asistente', 'Consultó al asistente de la app', 'clientes', true, 50)
ON CONFLICT (codigo) DO NOTHING;

-- ---------------------------------------------------------------------
-- 6. EL PERMISO DE LA PANTALLA DE PATROCINIOS (deuda del 17b)
--
-- No se crea uno nuevo: administrar patrocinios es administrar el reto
-- que los usa.
-- ---------------------------------------------------------------------
-- (sin cambios: `app_cliente.retos` ya cubre la pantalla)
