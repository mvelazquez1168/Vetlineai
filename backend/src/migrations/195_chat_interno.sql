-- ---------------------------------------------------------------------
-- 195 — CHAT INTERNO DEL EQUIPO (prompt 18)
--
-- Portado del chat profesional–paciente de NutriSmart (su migración
-- 013), con las diferencias que el prompt pide: prefijo `chat_`,
-- `tenant_id` con RLS forzada y `ON DELETE CASCADE` en todas las tablas,
-- y PARTICIPANTES MÚLTIPLES en vez del par fijo paciente–profesional.
--
-- Lo que se adopta tal cual de NutriSmart, porque ya está pensado:
--
--   · `ultimo_mensaje_en` en la conversación, duplicado a propósito: la
--     bandeja ordena por eso y calcularlo con un max() por hilo en cada
--     carga escala mal justo cuando la clínica crece;
--   · los CONTADORES DESNORMALIZADOS de no leídos, que se actualizan en
--     la MISMA transacción que el mensaje —si el mensaje entrara y el
--     contador no, la bandeja diría que no hay nada pendiente teniendo
--     un mensaje sin leer—;
--   · el índice por (conversación, fecha) en los dos sentidos: el hilo
--     se lee hacia adelante y el sondeo pregunta por lo más reciente.
--
-- ---------------------------------------------------------------------
-- LO QUE NO SE CREA, Y POR QUÉ
-- ---------------------------------------------------------------------
--
-- · NO SE TOCA `mensajes` (migración 001). Esa es la conversación del
--   médico con el agente de IA dentro de un caso (`remitente` 'medico' o
--   'ai'). No es un chat entre personas y reusarla mezclaría dos cosas
--   que se leen distinto, se borran distinto y se auditan distinto.
-- · NO HAY TABLA DE LECTURAS POR MENSAJE. El prompt la nombra como
--   ejemplo («por ejemplo, `chat_lecturas`»), y acá la marca de leído
--   vive en el PARTICIPANTE: `ultimo_leido_en` más el contador. Una fila
--   por (mensaje × participante) en el canal de toda la clínica son
--   quince filas por mensaje para contestar una pregunta —«¿lo vio?»—
--   que la marca por participante contesta igual. El «Visto» de las
--   directas sale de comparar `ultimo_leido_en` del otro con la fecha
--   del mensaje.
-- · NINGÚN ADJUNTO NUEVO. Los adjuntos son `archivos` (el almacenamiento
--   que ya existe, con su RLS y su validación de tipo por firma de
--   bytes); el mensaje guarda su id.
-- · NINGUNA NOTIFICACIÓN POR MENSAJE. Ver el razonamiento completo en
--   `backend/src/chat/mensajes.ts`: una fila de `notificaciones` por
--   mensaje de chat dejaría la campana inservible. Lo que el prompt pide
--   —que una MENCIÓN llegue aunque la conversación esté silenciada— se
--   resuelve con `mencion_pendiente` en el participante.
-- ---------------------------------------------------------------------

-- =====================================================================
-- 1. LAS CONVERSACIONES
-- =====================================================================

CREATE TABLE IF NOT EXISTS chat_conversaciones (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
               DEFERRABLE INITIALLY DEFERRED,
  -- `directa` entre dos personas, `grupo` con nombre, `canal` el de toda
  -- la clínica. Un «canal de recepción» se arma como grupo: no hace
  -- falta un tipo más (§1 del prompt).
  tipo       VARCHAR(10) NOT NULL CHECK (tipo IN ('directa', 'grupo', 'canal')),
  nombre     VARCHAR(80),
  -- LA CLAVE DE LA DIRECTA: los dos ids ordenados y pegados. Es lo que
  -- hace que «abrir conversación con X» sea idempotente —el mismo par
  -- siempre cae en el mismo hilo— sin un índice sobre una subconsulta.
  -- Es el equivalente del `uq_conversacion` de NutriSmart, que podía
  -- usar las dos columnas porque el par era fijo.
  clave_directa VARCHAR(80),
  creada_por UUID REFERENCES personas(id) ON DELETE SET NULL
               DEFERRABLE INITIALLY DEFERRED,
  ultimo_mensaje_en TIMESTAMPTZ,
  activa     BOOLEAN NOT NULL DEFAULT true,
  creado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chat_conversaciones_nombre_coherente CHECK (
    (tipo = 'directa' AND nombre IS NULL AND clave_directa IS NOT NULL) OR
    (tipo = 'grupo'   AND nombre IS NOT NULL AND clave_directa IS NULL) OR
    (tipo = 'canal'   AND nombre IS NOT NULL AND clave_directa IS NULL)
  )
);

-- Un solo hilo por par. Sin esto, dos «abrir conversación» simultáneos
-- crearían dos y los mensajes se repartirían entre ambos (el defecto que
-- NutriSmart ya tenía resuelto con su índice único).
CREATE UNIQUE INDEX IF NOT EXISTS chat_conversaciones_directa
  ON chat_conversaciones (tenant_id, clave_directa) WHERE clave_directa IS NOT NULL;
-- UN SOLO CANAL POR CLÍNICA: es «el General», no una lista de canales.
CREATE UNIQUE INDEX IF NOT EXISTS chat_conversaciones_canal
  ON chat_conversaciones (tenant_id) WHERE tipo = 'canal';
CREATE INDEX IF NOT EXISTS chat_conversaciones_recientes
  ON chat_conversaciones (tenant_id, ultimo_mensaje_en DESC NULLS LAST);

ALTER TABLE chat_conversaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_conversaciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chat_conversaciones_tenant ON chat_conversaciones;
CREATE POLICY chat_conversaciones_tenant ON chat_conversaciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 2. LOS PARTICIPANTES
--
-- LA PRIVACIDAD VIVE ACÁ, y es la regla que se adopta de NutriSmart: la
-- conversación es de quienes están en ella. Un administrador no lee las
-- conversaciones de sus compañeros por ser administrador —leer el hilo
-- de otro no es supervisión, es abrir el correo ajeno—. Todas las
-- consultas del chat pasan por esta tabla, no por el rol.
-- =====================================================================

CREATE TABLE IF NOT EXISTS chat_participantes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  conversacion_id UUID NOT NULL REFERENCES chat_conversaciones(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  persona_id      UUID NOT NULL REFERENCES personas(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  no_leidos       INTEGER NOT NULL DEFAULT 0 CHECK (no_leidos >= 0),
  -- Silenciar NO deja de contar los mensajes: deja de pedir atención.
  -- La diferencia importa porque una mención sí la pide (§2).
  silenciada      BOOLEAN NOT NULL DEFAULT false,
  mencion_pendiente BOOLEAN NOT NULL DEFAULT false,
  ultimo_leido_en TIMESTAMPTZ,
  agregado_por    UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  agregado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Salir de un grupo no borra los mensajes de la persona: se conservan
  -- con su nombre, como pide el §1 para una persona desactivada.
  salio_en        TIMESTAMPTZ,
  UNIQUE (conversacion_id, persona_id)
);
CREATE INDEX IF NOT EXISTS chat_participantes_persona
  ON chat_participantes (tenant_id, persona_id) WHERE salio_en IS NULL;

ALTER TABLE chat_participantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_participantes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chat_participantes_tenant ON chat_participantes;
CREATE POLICY chat_participantes_tenant ON chat_participantes
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 3. LOS MENSAJES
-- =====================================================================

CREATE TABLE IF NOT EXISTS chat_mensajes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  conversacion_id UUID NOT NULL REFERENCES chat_conversaciones(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  -- El autor es siempre una PERSONA de la clínica: no hay polimorfismo
  -- como en NutriSmart (profesional o paciente), así que acá sí hay
  -- clave foránea de verdad.
  autor_id        UUID NOT NULL REFERENCES personas(id) ON DELETE RESTRICT
                    DEFERRABLE INITIALLY DEFERRED,
  contenido       TEXT NOT NULL CHECK (char_length(contenido) BETWEEN 1 AND 4000),
  -- EL CONTEXTO LIGADO (§2). Se guarda el tipo y el id, y NO se copia
  -- nada del registro: el nombre del paciente, el médico y el estado se
  -- resuelven al leer, con los permisos de QUIEN LEE. Copiarlos acá
  -- sería filtrar por escrito lo que el permiso tendría que tapar.
  contexto_tipo   VARCHAR(12) CHECK (contexto_tipo IN ('paciente','atencion','cita','cuenta')),
  contexto_id     UUID,
  -- El adjunto es un `archivos`: una imagen o un PDF, con el
  -- almacenamiento y la validación que ya existen.
  archivo_id      UUID REFERENCES archivos(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  editado_en      TIMESTAMPTZ,
  -- Borrado LÓGICO: la burbuja queda con «Mensaje eliminado». Borrar la
  -- fila dejaría un hueco en una conversación que la otra persona ya
  -- leyó, y eso confunde más que el aviso.
  eliminado_en    TIMESTAMPTZ,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chat_mensajes_contexto_coherente CHECK (
    (contexto_tipo IS NULL AND contexto_id IS NULL) OR
    (contexto_tipo IS NOT NULL AND contexto_id IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS chat_mensajes_hilo
  ON chat_mensajes (conversacion_id, creado_en ASC);
-- El sondeo pregunta «mensajes de esta conversación posteriores a X»;
-- sin este índice cada sondeo recorre el hilo entero.
CREATE INDEX IF NOT EXISTS chat_mensajes_hilo_reciente
  ON chat_mensajes (conversacion_id, creado_en DESC);

ALTER TABLE chat_mensajes ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_mensajes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chat_mensajes_tenant ON chat_mensajes;
CREATE POLICY chat_mensajes_tenant ON chat_mensajes
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 4. LAS MENCIONES
--
-- Tabla aparte y no un arreglo en el mensaje: se consulta por persona
-- («¿me mencionaron?») y un arreglo obligaría a recorrer los mensajes.
-- =====================================================================

CREATE TABLE IF NOT EXISTS chat_menciones (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
               DEFERRABLE INITIALLY DEFERRED,
  mensaje_id UUID NOT NULL REFERENCES chat_mensajes(id) ON DELETE CASCADE
               DEFERRABLE INITIALLY DEFERRED,
  persona_id UUID NOT NULL REFERENCES personas(id) ON DELETE CASCADE
               DEFERRABLE INITIALLY DEFERRED,
  UNIQUE (mensaje_id, persona_id)
);
CREATE INDEX IF NOT EXISTS chat_menciones_persona
  ON chat_menciones (tenant_id, persona_id);

ALTER TABLE chat_menciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_menciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chat_menciones_tenant ON chat_menciones;
CREATE POLICY chat_menciones_tenant ON chat_menciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 5. LOS MENSAJES RÁPIDOS
--
-- Mismo molde que los demás catálogos de la clínica: semilla de
-- plataforma, y la clínica agrega los suyos. Los cinco del §2 son los
-- que una clínica dice veinte veces por día.
-- =====================================================================

CREATE TABLE IF NOT EXISTS chat_mensajes_rapidos (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE
              DEFERRABLE INITIALLY DEFERRED,
  texto     VARCHAR(160) NOT NULL,
  activo    BOOLEAN NOT NULL DEFAULT true,
  orden     SMALLINT NOT NULL DEFAULT 100
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_rapidos_plataforma
  ON chat_mensajes_rapidos (texto) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS chat_rapidos_tenant
  ON chat_mensajes_rapidos (tenant_id, texto) WHERE tenant_id IS NOT NULL;

ALTER TABLE chat_mensajes_rapidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_mensajes_rapidos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS chat_rapidos_tenant ON chat_mensajes_rapidos;
CREATE POLICY chat_rapidos_tenant ON chat_mensajes_rapidos
  USING (tenant_id IS NULL OR tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

INSERT INTO chat_mensajes_rapidos (tenant_id, texto, orden) VALUES
  (NULL, 'El paciente llegó', 10),
  (NULL, 'Pase a consulta', 20),
  (NULL, 'Cierre la atención, el cliente está en caja', 30),
  (NULL, 'Necesito ayuda en consulta', 40),
  (NULL, 'El resultado de laboratorio llegó', 50)
ON CONFLICT DO NOTHING;

-- =====================================================================
-- 6. EL PEDIDO DEL MÉDICO A LA RECEPCIÓN (§4)
--
-- «Cárgale una consulta y una vacuna» lo puede hacer alguien que no es
-- médico. «Y amoxicilina por 7 días» NO: una receta es contenido
-- clínico y la firma un médico. Lo que se puede hacer es TRANSCRIBIRLA
-- COMO BORRADOR, y el médico confirma.
--
-- Las cuatro columnas van en `receta_items` y no en una tabla nueva
-- porque son el estado de esa línea, no otra entidad.
-- =====================================================================

ALTER TABLE receta_items
  ADD COLUMN IF NOT EXISTS transcrita_por UUID REFERENCES personas(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS transcrita_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS confirmada_por UUID REFERENCES personas(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS confirmada_en TIMESTAMPTZ;

COMMENT ON COLUMN receta_items.transcrita_por IS
  'Quién la escribió cuando NO es el médico (prompt 18 §4). Una línea con '
  'esto y sin confirmar no deja cerrar la atención.';

-- La pregunta que el cierre hace veinte veces por día —«¿hay líneas
-- transcritas sin confirmar en esta receta?»— tiene que ser barata.
CREATE INDEX IF NOT EXISTS receta_items_sin_confirmar
  ON receta_items (receta_id) WHERE transcrita_por IS NOT NULL AND confirmada_en IS NULL;

-- =====================================================================
-- 7. PERMISOS Y POLÍTICAS
-- =====================================================================

-- EL CHAT NO LLEVA PERMISO PROPIO, y es una decisión: coordinarse es de
-- todo el personal. Lo que lleva permiso es cargar ítems en la atención
-- de otro, que es plata.
INSERT INTO permisos (codigo, nombre, modulo, configurable, orden) VALUES
  ('atencion.cargar_items', 'Cargar servicios y productos en una atención abierta', 'expediente', true, 60),
  ('chat.rapidos_editar', 'Editar los mensajes rápidos del chat', 'admin', true, 70)
ON CONFLICT (codigo) DO NOTHING;

-- APAGADO POR OMISIÓN, como pide el §4: se enciende por rol y a
-- propósito. `chat.rapidos_editar` sí va al administrador: es un
-- catálogo de la clínica.
INSERT INTO rol_permisos (rol, permiso) VALUES
  ('admin_clinica', 'chat.rapidos_editar')
ON CONFLICT DO NOTHING;

-- LA RETENCIÓN, sin valor por omisión: se conservan. El §5 lo pide así
-- —«se crea la política, sin valor por defecto»— y 0 significa «para
-- siempre», que es lo que hace hoy.
INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES (
  'chat.retencion_dias',
  'Retención de los mensajes del chat interno',
  'Después de cuántos días se borran los mensajes del chat interno. En 0 se conservan mientras '
  'la clínica exista, que es lo que hace hoy. No borra nada por sí sola: hace falta además que '
  'alguien corra la purga.',
  'dias',
  '0',
  0,
  3650,
  'admin',
  80
)
ON CONFLICT (clave) DO NOTHING;
