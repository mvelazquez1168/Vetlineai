-- ---------------------------------------------------------------------
-- 187 — FIDELIZACIÓN: RETENCIÓN (prompt 15a)
--
-- Seis programas configurables, la encuesta de recomendación, la
-- calificación de cada visita y la voz del cliente. Todo encima de lo
-- que ya existe: el mecanismo de notificaciones de Vetline Ai, el
-- `puedeEnviar()` del 03 y las tareas, la bandeja y las oportunidades
-- del 14.
--
-- ---------------------------------------------------------------------
-- LO QUE NO SE CREA, Y POR QUÉ
-- ---------------------------------------------------------------------
--
-- · NINGÚN SISTEMA DE TAREAS APARTE. `crm_tareas` del 14 es el que hay,
--   con su bandeja del día. Una segunda tabla de pendientes significa
--   dos lugares donde mirar qué hay que hacer hoy, y entonces nadie
--   mira ninguno.
-- · NINGÚN SEGUNDO PUNTO DE ENVÍO. Cada mensaje de estos programas es un
--   TIPO más de `emitirNotificacion`, y pasa por `puedeEnviar()`.
-- · NINGUNA SEGUNDA LÍNEA DE TIEMPO. `crm_interacciones`.
-- · NINGÚN MECANISMO DE TOKEN PROPIO POR PÁGINA. La §8 del prompt pide
--   una sola infraestructura de páginas públicas por token, y es
--   `pub_tokens`: la usan la encuesta, la respuesta del día 3, la
--   calificación de la visita y la sugerencia espontánea, y queda lista
--   para la app del cliente del 17.
--
-- ---------------------------------------------------------------------
-- EL AVISO DE CUMPLEAÑOS NO SE TOCA
-- ---------------------------------------------------------------------
--
-- El prompt es explícito: «el aviso existente de Vetline Ai no se
-- toca». `cumpleanos_activo` y su plantilla siguen exactamente como
-- están. Lo único que el 15a agrega es el BENEFICIO del mes de
-- cumpleaños, que vive en la configuración del programa y lo reconoce
-- la caja al cobrar.
-- ---------------------------------------------------------------------

-- =====================================================================
-- 1. LOS PROGRAMAS Y SUS INSCRIPCIONES (§2)
-- =====================================================================

-- ---------------------------------------------------------------------
-- UN PROGRAMA POR TIPO Y POR CLÍNICA.
--
-- `configuracion` es jsonb y la valida el código por tipo: los pasos de
-- la recuperación no son los de la bienvenida, y siete columnas de
-- «dias_paso_1» a «dias_paso_7» serían siete columnas nulas en seis de
-- los siete programas.
--
-- VIENEN APAGADOS. Son mensajes que la clínica le manda a sus clientes:
-- encenderlos es su decisión, no un regalo del sistema. El único con
-- una excepción razonada es el protocolo de FALLECIMIENTO, que no manda
-- nada por sí mismo —cancela— y por eso nace encendido: lo que hace es
-- dejar de mandar.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fid_programas (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  tipo           VARCHAR(24) NOT NULL CHECK (tipo IN (
                   'recuperacion', 'bienvenida', 'cumpleanos', 'aniversario',
                   'etapa_vida', 'fallecimiento', 'nps'
                 )),
  activo         BOOLEAN NOT NULL DEFAULT false,
  configuracion  JSONB NOT NULL DEFAULT '{}'::jsonb,
  actualizado_por UUID REFERENCES personas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, tipo)
);

ALTER TABLE fid_programas ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_programas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_programas_tenant ON fid_programas;
CREATE POLICY fid_programas_tenant ON fid_programas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- UNA INSCRIPCIÓN ES UN CLIENTE RECORRIENDO UN PROGRAMA.
--
-- `clave_dedupe` cumple el mismo papel que en las oportunidades del 14:
-- identifica el HECHO que la originó —«el riesgo alto de este cliente
-- detectado en esta fecha», «la primera visita de este cliente»— y el
-- índice único es PARCIAL sobre las activas. Correr el job dos veces no
-- inscribe dos veces; el año que viene, el mismo aniversario sí.
--
-- `convertida_cita_id` y `convertida_cuenta_id` son la atribución
-- LIGADA, igual que en el 14: «el programa de recuperación trajo de
-- vuelta a nueve clientes» tiene que poder mostrar las nueve citas.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fid_inscripciones (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                         DEFERRABLE INITIALLY DEFERRED,
  programa_id          UUID NOT NULL REFERENCES fid_programas(id) ON DELETE CASCADE
                         DEFERRABLE INITIALLY DEFERRED,
  tipo                 VARCHAR(24) NOT NULL,
  propietario_id       UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                         DEFERRABLE INITIALLY DEFERRED,
  paciente_id          UUID REFERENCES pacientes(id) ON DELETE CASCADE
                         DEFERRABLE INITIALLY DEFERRED,
  paso_actual          SMALLINT NOT NULL DEFAULT 0,
  estado               VARCHAR(12) NOT NULL DEFAULT 'activa'
                         CHECK (estado IN ('activa', 'completada', 'cortada', 'convertida')),
  motivo_corte         VARCHAR(40),
  clave_dedupe         VARCHAR(160) NOT NULL,
  inscrita_en          TIMESTAMPTZ NOT NULL DEFAULT now(),
  proximo_paso_en      DATE,
  cerrada_en           TIMESTAMPTZ,
  convertida_cita_id   UUID REFERENCES citas(id) ON DELETE SET NULL
                         DEFERRABLE INITIALLY DEFERRED,
  convertida_cuenta_id UUID REFERENCES vta_cuentas(id) ON DELETE SET NULL
                         DEFERRABLE INITIALLY DEFERRED,
  monto_atribuido      NUMERIC(14,2),
  -- La oportunidad o campaña del 14 que ya cubrió este motivo, para no
  -- escribirle dos veces por lo mismo (§1).
  cubierto_por_oportunidad UUID REFERENCES crm_oportunidades(id) ON DELETE SET NULL
                         DEFERRABLE INITIALLY DEFERRED,
  cubierto_por_campana UUID REFERENCES crm_campanas(id) ON DELETE SET NULL
                         DEFERRABLE INITIALLY DEFERRED
);

CREATE UNIQUE INDEX IF NOT EXISTS fid_inscripciones_dedupe_uq
  ON fid_inscripciones (tenant_id, clave_dedupe)
  WHERE estado = 'activa';

CREATE INDEX IF NOT EXISTS fid_inscripciones_cliente_idx
  ON fid_inscripciones (tenant_id, propietario_id, estado);
CREATE INDEX IF NOT EXISTS fid_inscripciones_paso_idx
  ON fid_inscripciones (tenant_id, estado, proximo_paso_en);

ALTER TABLE fid_inscripciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_inscripciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_inscripciones_tenant ON fid_inscripciones;
CREATE POLICY fid_inscripciones_tenant ON fid_inscripciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- CADA PASO, CON SU RESULTADO Y SU MOTIVO DE OMISIÓN.
--
-- El paso omitido SE GUARDA con el por qué. Es la diferencia entre
-- poder contestar «¿por qué este cliente no recibió el mensaje?» —que
-- es la pregunta frecuente que el propio prompt anticipa en el manual—
-- y tener que adivinar.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fid_pasos_ejecutados (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  inscripcion_id  UUID NOT NULL REFERENCES fid_inscripciones(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  paso            SMALLINT NOT NULL,
  programada_para DATE NOT NULL,
  ejecutada_en    TIMESTAMPTZ,
  resultado       VARCHAR(16) NOT NULL DEFAULT 'pendiente'
                    CHECK (resultado IN ('pendiente', 'enviado', 'omitido', 'tarea')),
  motivo_omision  VARCHAR(60),
  notificacion_id UUID,
  tarea_id        UUID REFERENCES crm_tareas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  UNIQUE (inscripcion_id, paso)
);

ALTER TABLE fid_pasos_ejecutados ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_pasos_ejecutados FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_pasos_tenant ON fid_pasos_ejecutados;
CREATE POLICY fid_pasos_tenant ON fid_pasos_ejecutados
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 2. LA INFRAESTRUCTURA DE PÁGINAS PÚBLICAS POR TOKEN (§8)
-- =====================================================================

-- ---------------------------------------------------------------------
-- UNA SOLA TABLA DE TOKENS PARA TODAS LAS PÁGINAS PÚBLICAS.
--
-- El repo ya tiene dos mecanismos de token público —la firma remota del
-- consentimiento (`exp_firmas_remotas`) y la verificación del
-- certificado de vacunas— y cada uno con su tabla, porque cada uno
-- guarda cosas distintas. El prompt pide no hacer un tercero por
-- página: la encuesta, la respuesta del día 3, la calificación de la
-- visita y la sugerencia espontánea comparten exactamente la misma
-- forma —un enlace de un solo uso que vence— y por eso comparten tabla.
--
-- SE GUARDA EL HASH, NO EL TOKEN. Es el mismo criterio de la firma
-- remota: si la base se filtra, los enlaces no sirven. El token en
-- claro existe solo en el momento de crearlo y en el correo.
--
-- EL TENANT SE RESUELVE DESDE EL TOKEN, lo que obliga a leer esta tabla
-- SIN alcance de tenant —no hay sesión— y después entrar al alcance.
-- Por eso la política de RLS de abajo deja LEER por hash: es la única
-- forma de que una página pública funcione, y lo que se expone es
-- exactamente lo que el enlace ya autoriza a ver.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pub_tokens (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  tipo           VARCHAR(24) NOT NULL CHECK (tipo IN (
                   'nps', 'seguimiento_dia3', 'calificacion', 'voz'
                 )),
  token_hash     VARCHAR(64) NOT NULL UNIQUE,
  propietario_id UUID REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  paciente_id    UUID REFERENCES pacientes(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  atencion_id    UUID REFERENCES atenciones(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  -- Lo que la página necesita mostrar, congelado: el nombre de la
  -- mascota y el del servicio. SE CONGELA a propósito — si la mascota se
  -- renombra entre el envío y la respuesta, el cliente tiene que ver lo
  -- que decía su correo.
  datos          JSONB,
  vence_en       TIMESTAMPTZ NOT NULL,
  usado_en       TIMESTAMPTZ,
  -- Cuántas veces se intentó abrirlo. Es el límite de solicitudes que
  -- pide el prompt: un enlace tanteado cien veces se cierra.
  intentos       SMALLINT NOT NULL DEFAULT 0,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pub_tokens_tenant_idx
  ON pub_tokens (tenant_id, tipo, creado_en DESC);

ALTER TABLE pub_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE pub_tokens FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pub_tokens_tenant ON pub_tokens;
-- LECTURA POR HASH SIN ALCANCE, escritura solo con alcance.
--
-- `current_setting('app.tenant_id', true)` devuelve NULL cuando no hay
-- sesión, y en ese caso `USING` deja pasar: es lo que permite resolver
-- el tenant desde el token en la ruta pública. Lo que NO deja es
-- escribir: `WITH CHECK` exige el tenant, así que ninguna página
-- pública puede crear ni mover un token de otra clínica.
CREATE POLICY pub_tokens_tenant ON pub_tokens
  USING (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)::uuid
  )
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 3. LA ENCUESTA DE RECOMENDACIÓN (§7)
-- =====================================================================

CREATE TABLE IF NOT EXISTS nps_encuestas (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  propietario_id  UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  paciente_id     UUID REFERENCES pacientes(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  atencion_id     UUID REFERENCES atenciones(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  medico_id       UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  linea_negocio   VARCHAR(40),
  token_id        UUID REFERENCES pub_tokens(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  enviada_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  respondida_en   TIMESTAMPTZ,
  puntaje         SMALLINT CHECK (puntaje IS NULL OR puntaje BETWEEN 0 AND 10),
  comentario      TEXT,
  -- Se GUARDA la clasificación en vez de derivarla al leer, por una
  -- razón: los cortes (9-10, 7-8, 0-6) son una convención del NPS y no
  -- van a cambiar, pero si algún día cambiaran, las respuestas viejas
  -- tienen que seguir clasificadas como se las clasificó cuando se
  -- actuó sobre ellas.
  clasificacion   VARCHAR(10) CHECK (clasificacion IS NULL OR clasificacion IN
                    ('promotor', 'neutral', 'detractor')),
  tarea_id        UUID REFERENCES crm_tareas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  resena_invitada BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS nps_encuestas_tenant_idx
  ON nps_encuestas (tenant_id, enviada_en DESC);
CREATE INDEX IF NOT EXISTS nps_encuestas_cliente_idx
  ON nps_encuestas (tenant_id, propietario_id, enviada_en DESC);

ALTER TABLE nps_encuestas ENABLE ROW LEVEL SECURITY;
ALTER TABLE nps_encuestas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS nps_encuestas_tenant ON nps_encuestas;
CREATE POLICY nps_encuestas_tenant ON nps_encuestas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 4. LA CALIFICACIÓN DE CADA VISITA (§8b)
-- =====================================================================

-- ---------------------------------------------------------------------
-- DISTINTA DEL NPS, Y NO ES UN DETALLE.
--
-- El NPS mide la lealtad a la clínica y se pregunta cada 90 días como
-- máximo. Esto mide CADA VISITA y se pregunta siempre. Son dos
-- preguntas con dos propósitos: mezclarlas en una tabla haría que el
-- promedio de una contamine a la otra.
--
-- `aspectos` es jsonb porque la lista de aspectos es CONFIGURABLE por la
-- clínica (atención del médico, espera, trato de recepción, limpieza,
-- precio): cinco columnas booleanas se quedarían cortas la primera vez
-- que alguien quiera agregar «estacionamiento».
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS visita_calificaciones (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  paciente_id    UUID REFERENCES pacientes(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  atencion_id    UUID REFERENCES atenciones(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  medico_id      UUID REFERENCES personas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  servicio       VARCHAR(120),
  linea_negocio  VARCHAR(40),
  token_id       UUID REFERENCES pub_tokens(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  estrellas      SMALLINT CHECK (estrellas IS NULL OR estrellas BETWEEN 1 AND 5),
  comentario     TEXT,
  aspectos       JSONB,
  enviada_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
  respondida_en  TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS visita_calificaciones_tenant_idx
  ON visita_calificaciones (tenant_id, respondida_en DESC);
CREATE INDEX IF NOT EXISTS visita_calificaciones_medico_idx
  ON visita_calificaciones (tenant_id, medico_id, respondida_en DESC);

ALTER TABLE visita_calificaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE visita_calificaciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS visita_calificaciones_tenant ON visita_calificaciones;
CREATE POLICY visita_calificaciones_tenant ON visita_calificaciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 5. LA VOZ DEL CLIENTE (§8c)
-- =====================================================================

-- ---------------------------------------------------------------------
-- LOS TEMAS: catálogo por clínica con semilla de plataforma.
--
-- Mismo molde que `est_eventos` y `exp_catalogos_clinicos`:
-- `tenant_id IS NULL` es la semilla, la clínica agrega los suyos, y la
-- política de RLS deja leer lo de plataforma y escribir solo lo propio.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS voz_temas (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID REFERENCES tenants(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  clave       VARCHAR(40) NOT NULL,
  etiqueta    VARCHAR(80) NOT NULL,
  -- Quién responde los comentarios de este tema. La §8c pide que el
  -- responsable salga de una tabla configurable por tema.
  responsable_id UUID REFERENCES personas(id) ON DELETE SET NULL
                DEFERRABLE INITIALLY DEFERRED,
  orden       SMALLINT NOT NULL DEFAULT 100,
  activo      BOOLEAN NOT NULL DEFAULT true
);

CREATE UNIQUE INDEX IF NOT EXISTS voz_temas_plataforma_uq
  ON voz_temas (clave) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS voz_temas_tenant_uq
  ON voz_temas (tenant_id, clave) WHERE tenant_id IS NOT NULL;

ALTER TABLE voz_temas ENABLE ROW LEVEL SECURITY;
ALTER TABLE voz_temas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS voz_temas_tenant ON voz_temas;
CREATE POLICY voz_temas_tenant ON voz_temas
  USING (tenant_id IS NULL OR tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

INSERT INTO voz_temas (tenant_id, clave, etiqueta, orden) VALUES
  (NULL, 'espera',            'Tiempo de espera',            10),
  (NULL, 'trato',             'Trato del personal',          20),
  (NULL, 'precio',            'Precio',                      30),
  (NULL, 'limpieza',          'Limpieza e instalaciones',    40),
  (NULL, 'comunicacion',      'Comunicación',                50),
  (NULL, 'resultado_clinico', 'Resultado clínico',           60),
  (NULL, 'grooming',          'Grooming',                    70),
  (NULL, 'horarios',          'Horarios',                    80),
  (NULL, 'app',               'La aplicación',               90),
  (NULL, 'servicio_nuevo',    'Un servicio que no tenemos', 100),
  (NULL, 'otro',              'Otro',                       999)
ON CONFLICT (clave) WHERE tenant_id IS NULL DO NOTHING;

-- ---------------------------------------------------------------------
-- CADA COMENTARIO TIENE DUEÑO, PLAZO Y RESPUESTA.
--
-- Es la regla central de la §8c, y las columnas están para hacerla
-- cumplir: `responsable_id`, `vence_en`, `respuesta` y el estado que va
-- de `nuevo` a `cerrado` con motivo.
--
-- ---------------------------------------------------------------------
-- LA CLASIFICACIÓN DE LA IA ES UNA PROPUESTA, NO LA VERDAD
-- ---------------------------------------------------------------------
--
-- Por eso hay DOS juegos de columnas: `ia_tema`/`ia_tipo`/… con lo que
-- el modelo propuso, y `tema_id`/`tipo`/… con lo que una persona
-- confirmó o corrigió. Guardar solo el valor final perdería la
-- corrección, y la corrección es el dato que permite medir si la
-- clasificación sirve — que es lo que el prompt pide explícitamente.
--
-- `ia_critico` existe aparte porque dispara un aviso inmediato a
-- dirección: posible error clínico, maltrato, seguridad, amenaza de
-- reclamo. Es la única clasificación que ACTÚA antes de que una persona
-- la confirme, y es correcto que sea así: si el modelo se equivoca,
-- dirección mira un comentario de más; si no avisara, podría enterarse
-- por otro lado.
--
-- `respuesta_borrador` la escribe la IA y `respuesta` la escribe una
-- persona. NUNCA SALE UNA RESPUESTA SIN REVISIÓN HUMANA: son dos
-- columnas distintas justamente para que eso sea verificable, y
-- `respondido_por` dice quién se hizo responsable del texto.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS voz_cliente (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                     DEFERRABLE INITIALLY DEFERRED,
  propietario_id   UUID REFERENCES propietarios(id) ON DELETE CASCADE
                     DEFERRABLE INITIALLY DEFERRED,
  paciente_id      UUID REFERENCES pacientes(id) ON DELETE CASCADE
                     DEFERRABLE INITIALLY DEFERRED,
  atencion_id      UUID REFERENCES atenciones(id) ON DELETE SET NULL
                     DEFERRABLE INITIALLY DEFERRED,
  medico_id        UUID REFERENCES personas(id) ON DELETE SET NULL
                     DEFERRABLE INITIALLY DEFERRED,
  origen           VARCHAR(16) NOT NULL CHECK (origen IN
                     ('nps', 'calificacion', 'sugerencia')),
  canal            VARCHAR(16) NOT NULL DEFAULT 'pagina_publica',
  texto            TEXT NOT NULL,
  quiere_respuesta BOOLEAN NOT NULL DEFAULT false,

  -- Lo que PROPUSO la IA.
  ia_tema          VARCHAR(40),
  ia_tipo          VARCHAR(16),
  ia_sentimiento   VARCHAR(12),
  ia_urgencia      VARCHAR(12),
  ia_critico       BOOLEAN NOT NULL DEFAULT false,
  ia_critico_motivo TEXT,
  ia_resumen       TEXT,
  ia_en            TIMESTAMPTZ,

  -- Lo que CONFIRMÓ una persona.
  tema_id          UUID REFERENCES voz_temas(id) ON DELETE SET NULL
                     DEFERRABLE INITIALLY DEFERRED,
  tipo             VARCHAR(16) CHECK (tipo IS NULL OR tipo IN
                     ('queja', 'sugerencia', 'felicitacion')),
  corregida_por    UUID REFERENCES personas(id) ON DELETE SET NULL
                     DEFERRABLE INITIALLY DEFERRED,
  corregida_en     TIMESTAMPTZ,

  estado           VARCHAR(12) NOT NULL DEFAULT 'nuevo'
                     CHECK (estado IN ('nuevo', 'asignado', 'respondido', 'cerrado')),
  responsable_id   UUID REFERENCES personas(id) ON DELETE SET NULL
                     DEFERRABLE INITIALLY DEFERRED,
  vence_en         TIMESTAMPTZ,
  escalado_en      TIMESTAMPTZ,

  respuesta_borrador TEXT,
  respuesta        TEXT,
  respondido_por   UUID REFERENCES personas(id) ON DELETE SET NULL
                     DEFERRABLE INITIALLY DEFERRED,
  respondido_en    TIMESTAMPTZ,
  motivo_cierre    TEXT,
  cerrado_en       TIMESTAMPTZ,

  -- La iniciativa del 16b en la que se convirtió un tema recurrente.
  -- Sin FK porque el 16b todavía no existe: cuando exista, se agrega.
  iniciativa_id    UUID,

  creado_en        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS voz_cliente_bandeja_idx
  ON voz_cliente (tenant_id, estado, vence_en);
CREATE INDEX IF NOT EXISTS voz_cliente_tema_idx
  ON voz_cliente (tenant_id, tema_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS voz_cliente_cliente_idx
  ON voz_cliente (tenant_id, propietario_id, creado_en DESC);

ALTER TABLE voz_cliente ENABLE ROW LEVEL SECURITY;
ALTER TABLE voz_cliente FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS voz_cliente_tenant ON voz_cliente;
CREATE POLICY voz_cliente_tenant ON voz_cliente
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 6. LOS PERMISOS (§8c y §10)
-- =====================================================================
INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
VALUES
  ('fidelizacion.configurar',  'Configurar los programas de fidelización', 'crm', true, 66),
  ('fidelizacion.ver_tablero', 'Ver el tablero de fidelización',           'crm', true, 67),
  ('nps.ver_respuestas',       'Ver las respuestas de la encuesta',        'crm', true, 68),
  ('voz_cliente.ver',          'Ver la voz del cliente',                   'crm', true, 69),
  ('voz_cliente.responder',    'Responder comentarios de clientes',        'crm', true, 70),
  ('voz_cliente.configurar',   'Configurar temas y responsables',          'crm', true, 71)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO rol_permisos (rol, permiso) VALUES
  ('admin_clinica', 'fidelizacion.configurar'),
  ('admin_clinica', 'fidelizacion.ver_tablero'),
  ('admin_clinica', 'nps.ver_respuestas'),
  ('admin_clinica', 'voz_cliente.ver'),
  ('admin_clinica', 'voz_cliente.responder'),
  ('admin_clinica', 'voz_cliente.configurar'),
  -- RECEPCIÓN ATIENDE LA VOZ DEL CLIENTE: es quien habla con el cliente
  -- cuando llama molesto, y el prompt pide que cada comentario tenga
  -- dueño. Sin esto, el dueño sería siempre el administrador.
  ('recepcion',     'voz_cliente.ver'),
  ('recepcion',     'voz_cliente.responder'),
  ('recepcion',     'nps.ver_respuestas')
ON CONFLICT DO NOTHING;

-- =====================================================================
-- 7. LAS POLÍTICAS (§6, §7, §8c)
-- =====================================================================
INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES
  (
    'fidelizacion.duelo_dias',
    'Período de duelo',
    'Cuántos días después de que muere una mascota la clínica no le manda nada promocional a ese cliente. Los avisos de servicio de sus otras mascotas sí le llegan. Es la diferencia entre acompañar y vender.',
    'dias', '60', '0', '365', 'fidelizacion', 100
  ),
  (
    'fidelizacion.nps_horas_espera',
    'Horas de espera antes de pedir la encuesta',
    'Cuántas horas después de cerrar y cobrar la visita se le pregunta al cliente si recomendaría la clínica. Preguntar mientras todavía está en la sala mide el momento, no la experiencia.',
    'numero', '4', '1', '168', 'fidelizacion', 101
  ),
  (
    'fidelizacion.nps_dias_entre',
    'Días mínimos entre dos encuestas al mismo cliente',
    'Cada cuánto, como máximo, se le vuelve a preguntar a la misma persona si recomendaría la clínica. Preguntar en cada visita convierte la encuesta en ruido y baja la tasa de respuesta.',
    'dias', '90', '7', '730', 'fidelizacion', 102
  ),
  (
    'fidelizacion.recuperacion_no_reingreso_meses',
    'Meses antes de volver a intentar una recuperación',
    'Un cliente que terminó la secuencia de recuperación no vuelve a entrar antes de este plazo. Insistirle cada mes a quien ya decidió no venir es la forma más rápida de que pida la baja.',
    'numero', '6', '1', '36', 'fidelizacion', 103
  ),
  (
    'fidelizacion.recuperacion_no_interesa_meses',
    'Meses de descanso cuando el cliente dice que no le interesa',
    'Cuando el cliente contesta que no le interesa o que se mudó, no se le vuelve a escribir por este plazo.',
    'numero', '12', '1', '60', 'fidelizacion', 104
  ),
  (
    'voz_cliente.plazo_queja_horas',
    'Plazo para responder una queja',
    'Cuántas horas tiene el responsable para contestarle a un cliente que se quejó. Pasado el plazo, el comentario escala a dirección.',
    'numero', '24', '1', '168', 'voz_cliente', 110
  ),
  (
    'voz_cliente.plazo_sugerencia_horas',
    'Plazo para responder una sugerencia',
    'Lo mismo para una sugerencia, que no es urgente pero tampoco se puede quedar sin respuesta: un buzón que nadie contesta deja de recibir sugerencias.',
    'numero', '72', '1', '720', 'voz_cliente', 111
  )
ON CONFLICT (clave) DO NOTHING;
