-- ---------------------------------------------------------------------
-- 184 — CRM COMPLETO (prompt 14)
--
-- El 03 dejó el pegamento: la línea de tiempo, los consentimientos,
-- `puedeEnviar()` y el proveedor de mensajería con su simulado. El anexo
-- B sumó la unificación de duplicados, la fuente de referencia y el
-- canal preferido. Esta migración agrega lo que convierte todo eso en
-- clientes que vuelven: segmentos, oportunidades, tareas y campañas.
--
-- ---------------------------------------------------------------------
-- LO QUE NO SE CREA, Y POR QUÉ
-- ---------------------------------------------------------------------
--
-- · NINGUNA TABLA DE CLIENTES. El CRM se construye ENCIMA de
--   `propietarios` y `pacientes`. Una tabla `crm_clientes` sería una
--   segunda verdad sobre quién es cliente de la clínica, y el día que
--   se desincronice nadie sabría cuál mirar.
-- · NINGUNA SEGUNDA LÍNEA DE TIEMPO. `crm_interacciones` ya existe, con
--   sus triggers que prohíben UPDATE y DELETE, y todo lo que pase acá se
--   anota ahí.
-- · NINGÚN SEGUNDO PUNTO DE ENVÍO. Todo sale por `enviarMensaje()` y
--   pasa por `puedeEnviar()`.
-- · NINGÚN SEGUNDO CÁLCULO DE INGRESOS. La atribución de una campaña
--   mira `vta_cargos` con las mismas exclusiones del diccionario del 12.
--
-- ---------------------------------------------------------------------
-- LA DECISIÓN DEL 27 DE NOVIEMBRE: CONVERZA NO SE CONECTA
-- ---------------------------------------------------------------------
--
-- Todo WhatsApp sale por el proveedor SIMULADO del 03. No hay
-- credenciales, ni webhooks, ni plantillas de Meta en esta migración.
-- Lo que sí hay es el modelo completo detrás de la misma interfaz, así
-- que conectar Converza después es agregar el proveedor real y nada
-- más.
-- ---------------------------------------------------------------------

-- =====================================================================
-- 1. SEGMENTOS DINÁMICOS (§2)
-- =====================================================================

-- ---------------------------------------------------------------------
-- UN SEGMENTO ES UNA REGLA, NO UNA LISTA.
--
-- `reglas` es jsonb y guarda el árbol de condiciones; la lista de
-- clientes NO se guarda nunca. Es la diferencia entre un segmento y una
-- lista congelada: «perros senior sin chequeo en 12 meses» tiene que
-- significar lo mismo dentro de seis meses, con otros perros.
--
-- Lo que SÍ se congela es la FOTO de a quién se le envió una campaña, y
-- eso vive en `crm_campana_destinatarios`. Las dos cosas son
-- necesarias: el segmento para volver a usarlo, la foto para poder
-- medir.
--
-- `de_fabrica` marca los cuatro sugeridos del prompt. Son editables: si
-- una clínica cambia «12 meses» por «18», es su segmento y deja de ser
-- de fábrica.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm_segmentos (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  nombre         VARCHAR(120) NOT NULL,
  descripcion    TEXT,
  reglas         JSONB NOT NULL,
  de_fabrica     BOOLEAN NOT NULL DEFAULT false,
  creado_por     UUID REFERENCES personas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, nombre)
);

ALTER TABLE crm_segmentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_segmentos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_segmentos_tenant ON crm_segmentos;
CREATE POLICY crm_segmentos_tenant ON crm_segmentos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 2. OPORTUNIDADES (§3)
-- =====================================================================

-- ---------------------------------------------------------------------
-- EL CICLO: detectada → contactada → convertida | descartada | vencida.
--
-- `clave_dedupe` ES LA COLUMNA QUE HACE QUE EL JOB SEA IDEMPOTENTE.
-- Identifica el HECHO que originó la oportunidad —«la vacuna X del
-- paciente Y vencida el día Z»— y no la oportunidad. Con el índice
-- único parcial de abajo, correr el job dos veces no crea dos
-- oportunidades del mismo hecho; y una vez cerrada, el mismo hecho
-- puede volver a generar una (la vacuna vence otra vez el año que
-- viene).
--
-- EL ÍNDICE ES PARCIAL, sobre las ABIERTAS. Si fuera total, una
-- oportunidad descartada bloquearía para siempre la detección del mismo
-- preventivo el año próximo.
--
-- `valor_estimado` SE CONGELA al detectar. El precio vigente de hoy es
-- el que se le ofreció al cliente; si el precio sube la semana que
-- viene, la oportunidad que se midió no cambia de valor retroactivamente.
--
-- LA ATRIBUCIÓN ES LIGADA, NO INFERIDA: `cita_id` y `cuenta_id` apuntan
-- al registro que la resolvió. Sin el enlace, «el motor vendió 2
-- millones» no se podría auditar.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm_oportunidades (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  origen          VARCHAR(40) NOT NULL CHECK (origen IN (
                    'preventivo_vencido',
                    'preventivo_por_vencer',
                    'recompra',
                    'control_no_agendado',
                    'presupuesto_sin_convertir',
                    'cambio_etapa_vida',
                    'capacidad_ociosa',
                    'inventario_por_vencer'
                  )),
  propietario_id  UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  paciente_id     UUID REFERENCES pacientes(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  responsable_id  UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  titulo          VARCHAR(160) NOT NULL,
  detalle         TEXT,
  valor_estimado  NUMERIC(14,2) NOT NULL DEFAULT 0,
  fecha_limite    DATE,
  estado          VARCHAR(16) NOT NULL DEFAULT 'detectada'
                    CHECK (estado IN ('detectada', 'contactada', 'convertida', 'descartada', 'vencida')),
  motivo_descarte TEXT,
  clave_dedupe    VARCHAR(160) NOT NULL,
  detectada_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  contactada_en   TIMESTAMPTZ,
  cerrada_en      TIMESTAMPTZ,
  -- Lo que la resolvió. Uno de los dos, nunca los dos inventados.
  cita_id         UUID REFERENCES citas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  cuenta_id       UUID REFERENCES vta_cuentas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  monto_real      NUMERIC(14,2),
  -- La campaña que la contactó, si fue por una campaña.
  campana_id      UUID
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_oportunidades_dedupe_uq
  ON crm_oportunidades (tenant_id, clave_dedupe)
  WHERE estado IN ('detectada', 'contactada');

CREATE INDEX IF NOT EXISTS crm_oportunidades_cliente_idx
  ON crm_oportunidades (tenant_id, propietario_id, estado);
CREATE INDEX IF NOT EXISTS crm_oportunidades_responsable_idx
  ON crm_oportunidades (tenant_id, responsable_id, estado, fecha_limite);

ALTER TABLE crm_oportunidades ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_oportunidades FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_oportunidades_tenant ON crm_oportunidades;
CREATE POLICY crm_oportunidades_tenant ON crm_oportunidades
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 3. TAREAS (§1 y §7)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Lo que alguien tiene que hacer, con responsable y vencimiento.
--
-- NO ES UNA OPORTUNIDAD: una oportunidad es plata que se puede vender y
-- la detecta el sistema; una tarea es un pendiente que alguien escribió
-- o que nació de la respuesta de un cliente. Mezclarlas haría que «el
-- motor vendió X» incluyera «llamar al laboratorio».
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm_tareas (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  propietario_id  UUID REFERENCES propietarios(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  paciente_id     UUID REFERENCES pacientes(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  titulo          VARCHAR(160) NOT NULL,
  detalle         TEXT,
  responsable_id  UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  vence           DATE,
  estado          VARCHAR(12) NOT NULL DEFAULT 'abierta'
                    CHECK (estado IN ('abierta', 'hecha', 'descartada')),
  resultado       TEXT,
  origen          VARCHAR(30) NOT NULL DEFAULT 'manual',
  oportunidad_id  UUID REFERENCES crm_oportunidades(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  creado_por      UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
  cerrada_en      TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS crm_tareas_responsable_idx
  ON crm_tareas (tenant_id, responsable_id, estado, vence);
CREATE INDEX IF NOT EXISTS crm_tareas_cliente_idx
  ON crm_tareas (tenant_id, propietario_id, estado);

ALTER TABLE crm_tareas ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_tareas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_tareas_tenant ON crm_tareas;
CREATE POLICY crm_tareas_tenant ON crm_tareas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 4. CAMPAÑAS (§4)
-- =====================================================================

-- ---------------------------------------------------------------------
-- LA APROBACIÓN NO LA DA QUIEN LA CREÓ.
--
-- `aprobada_por <> creado_por` está como CHECK y no como una validación
-- en el código: una campaña manda mensajes a los clientes de la clínica
-- y puede llevar un descuento. Es el mismo criterio de cuatro ojos del
-- arqueo de caja.
--
-- Con la política apagada el CHECK sigue pidiendo dos personas
-- distintas, así que si algún día la clínica quiere permitir
-- autoaprobación habrá que cambiar la migración a propósito. Eso es
-- deliberado: es más seguro que un booleano que alguien apaga sin
-- darse cuenta.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm_campanas (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                       DEFERRABLE INITIALLY DEFERRED,
  nombre             VARCHAR(120) NOT NULL,
  segmento_id        UUID REFERENCES crm_segmentos(id) ON DELETE SET NULL
                       DEFERRABLE INITIALLY DEFERRED,
  -- La regla con la que se envió, COPIADA del segmento al aprobar. El
  -- segmento sigue vivo y puede cambiar; lo que se envió, no.
  reglas_usadas      JSONB,
  canal              VARCHAR(12) NOT NULL CHECK (canal IN ('whatsapp', 'correo')),
  asunto             VARCHAR(160),
  cuerpo             TEXT NOT NULL,
  -- La oferta: `{tipo: 'descuento'|'servicio', porcentaje, servicioId, ...}`.
  oferta             JSONB,
  desde              DATE NOT NULL,
  hasta              DATE,
  -- Cuántos días después del envío se le atribuye una venta.
  ventana_dias       SMALLINT NOT NULL DEFAULT 30 CHECK (ventana_dias BETWEEN 1 AND 180),
  -- El porcentaje del segmento que NO recibe, para medir el efecto.
  control_pct        SMALLINT NOT NULL DEFAULT 0 CHECK (control_pct BETWEEN 0 AND 50),
  estado             VARCHAR(16) NOT NULL DEFAULT 'borrador'
                       CHECK (estado IN ('borrador', 'aprobada', 'enviando', 'enviada', 'cancelada')),
  costo_estimado     NUMERIC(14,2),
  impacto_margen     NUMERIC(14,2),
  creado_por         UUID REFERENCES personas(id) ON DELETE SET NULL
                       DEFERRABLE INITIALLY DEFERRED,
  creado_en          TIMESTAMPTZ NOT NULL DEFAULT now(),
  aprobada_por       UUID REFERENCES personas(id) ON DELETE SET NULL
                       DEFERRABLE INITIALLY DEFERRED,
  aprobada_en        TIMESTAMPTZ,
  enviada_en         TIMESTAMPTZ,
  -- CUATRO OJOS: quien aprueba no es quien creó.
  CONSTRAINT crm_campanas_cuatro_ojos
    CHECK (aprobada_por IS NULL OR creado_por IS NULL OR aprobada_por <> creado_por)
);

CREATE INDEX IF NOT EXISTS crm_campanas_tenant_idx
  ON crm_campanas (tenant_id, estado, desde DESC);

ALTER TABLE crm_campanas ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_campanas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_campanas_tenant ON crm_campanas;
CREATE POLICY crm_campanas_tenant ON crm_campanas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- LA FOTO DEL ENVÍO.
--
-- Una fila por cliente del segmento AL MOMENTO DE APROBAR, con tres
-- destinos posibles:
--
--   · `envio`   — le toca recibir;
--   · `control` — le toca NO recibir, para medir;
--   · `excluido` — no es contactable, y `motivo` dice por qué.
--
-- LOS EXCLUIDOS SE GUARDAN, NO SE DESCARTAN. Es la única forma de que la
-- pantalla pueda decir «de 340 del segmento, 212 contactables» con el
-- detalle de los 128 restantes. Sin esta fila, «cuántos la recibirán»
-- sería un número sin explicación, y nadie podría arreglar la causa.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm_campana_destinatarios (
  campana_id      UUID NOT NULL REFERENCES crm_campanas(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  propietario_id  UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  grupo           VARCHAR(10) NOT NULL CHECK (grupo IN ('envio', 'control', 'excluido')),
  motivo          VARCHAR(40),
  mensaje_id      UUID REFERENCES crm_mensajes(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  enviado_en      TIMESTAMPTZ,
  -- La atribución, que la escribe el job: lo que este cliente compró
  -- dentro de la ventana, y la cita que agendó.
  venta_atribuida NUMERIC(14,2),
  cita_atribuida  UUID REFERENCES citas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  medido_en       TIMESTAMPTZ,
  PRIMARY KEY (campana_id, propietario_id)
);

CREATE INDEX IF NOT EXISTS crm_campana_dest_tenant_idx
  ON crm_campana_destinatarios (tenant_id, campana_id, grupo);

ALTER TABLE crm_campana_destinatarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_campana_destinatarios FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_campana_dest_tenant ON crm_campana_destinatarios;
CREATE POLICY crm_campana_dest_tenant ON crm_campana_destinatarios
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- La FK de la oportunidad a la campaña se agrega ahora que la tabla
-- existe. Va al final y no en el CREATE porque las dos se referencian.
ALTER TABLE crm_oportunidades
  DROP CONSTRAINT IF EXISTS crm_oportunidades_campana_fk;
ALTER TABLE crm_oportunidades
  ADD CONSTRAINT crm_oportunidades_campana_fk
  FOREIGN KEY (campana_id) REFERENCES crm_campanas(id) ON DELETE SET NULL
  DEFERRABLE INITIALLY DEFERRED;

-- =====================================================================
-- 5. LOS TIPOS DE EVENTO NUEVOS
-- =====================================================================

INSERT INTO crm_tipos_evento (codigo, etiqueta, modulo, clinico, orden) VALUES
  ('oportunidad_detectada',  'Oportunidad detectada',   'crm', false, 70),
  ('oportunidad_contactada', 'Oportunidad contactada',  'crm', false, 71),
  ('oportunidad_convertida', 'Oportunidad convertida',  'crm', false, 72),
  ('oportunidad_descartada', 'Oportunidad descartada',  'crm', false, 73),
  ('campana_enviada',        'Campaña enviada',         'crm', false, 74),
  ('tarea_creada',           'Tarea creada',            'crm', false, 75),
  ('tarea_cerrada',          'Tarea cerrada',           'crm', false, 76),
  ('llamada_registrada',     'Llamada registrada',      'crm', false, 77),
  ('visita_registrada',      'Visita registrada',       'crm', false, 78)
ON CONFLICT (codigo) DO NOTHING;

-- =====================================================================
-- 6. LOS PERMISOS (§8)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Seis permisos. El reparto del prompt:
--
--   · recepción: ver, contactar y la bandeja del día;
--   · administrador: todo;
--   · contador: NADA del CRM. Es el único rol con un «no» explícito en
--     el prompt, y por eso no aparece abajo.
-- ---------------------------------------------------------------------
INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
VALUES
  ('crm.ver',                  'Ver el CRM',                        'crm', true, 60),
  ('crm.contactar',            'Contactar clientes',                'crm', true, 61),
  ('crm.segmentos.editar',     'Crear y editar segmentos',          'crm', true, 62),
  ('crm.campanas.crear',       'Crear campañas',                    'crm', true, 63),
  ('crm.campanas.aprobar',     'Aprobar campañas',                  'crm', true, 64),
  ('crm.oportunidades.asignar','Asignar oportunidades',             'crm', true, 65)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO rol_permisos (rol, permiso) VALUES
  ('admin_clinica', 'crm.ver'),
  ('admin_clinica', 'crm.contactar'),
  ('admin_clinica', 'crm.segmentos.editar'),
  ('admin_clinica', 'crm.campanas.crear'),
  ('admin_clinica', 'crm.campanas.aprobar'),
  ('admin_clinica', 'crm.oportunidades.asignar'),
  ('recepcion',     'crm.ver'),
  ('recepcion',     'crm.contactar')
ON CONFLICT DO NOTHING;

-- =====================================================================
-- 7. LOS TRES RECORDATORIOS COMERCIALES (§4)
-- =====================================================================

-- ---------------------------------------------------------------------
-- NO SON UN MECANISMO NUEVO: son tres TIPOS del mecanismo de
-- notificaciones que ya existe. Cada uno con su interruptor en
-- Administración › Notificaciones, su plantilla y su paso por
-- `puedeEnviar()`. Los avisos que Vetline Ai ya manda siguen igual.
--
-- EL CHECK DE `correos_enviados.tipo` SE LEE DE LA BASE Y SE EXTIENDE,
-- no se reescribe con una lista a mano. Es el patrón que la migración
-- 175 estableció después de que la 168 dejara una tercera copia de la
-- lista de tipos: una lista copiada divergió y rompió un envío real.
-- ---------------------------------------------------------------------
-- EL BLOQUE ES EL DE LA MIGRACIÓN 175, COPIADO TAL CUAL. Su comentario
-- invitaba a copiarlo, y el primer intento de esta migración lo
-- reescribió «mejorado» con un regexp_replace sobre el final de la
-- definición. No funcionó: `pg_get_constraintdef` imprime
-- `CHECK (((tipo)::text = ANY ((ARRAY[...])::text[])))` y pegarle un
-- literal antes de los paréntesis finales produce un record, no un
-- booleano. Postgres lo rechazó con «argument of CHECK must be type
-- boolean, not type record».
--
-- La versión de la 175 extrae los LITERALES con `regexp_matches` y
-- reconstruye un `tipo IN (...)` limpio, que es lo único que no depende
-- de cómo Postgres haya decidido imprimir la restricción.
DO $$
DECLARE
  v_tabla TEXT;
  v_restriccion TEXT;
  v_definicion TEXT;
  v_valores TEXT;
BEGIN
  FOREACH v_tabla IN ARRAY ARRAY['correos_enviados', 'notificaciones'] LOOP
    v_restriccion := v_tabla || '_tipo_check';

    SELECT pg_get_constraintdef(c.oid)
      INTO v_definicion
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
     WHERE t.relname = v_tabla
       AND c.conname = v_restriccion;

    IF v_definicion IS NULL THEN
      RAISE EXCEPTION
        'No existe el CHECK %. Se agregó el tipo a mano o la restricción cambió de nombre: revise antes de seguir.',
        v_restriccion;
    END IF;

    SELECT string_agg(DISTINCT quote_literal(v), ', ')
      INTO v_valores
      FROM (
        SELECT (regexp_matches(v_definicion, '''([^'']+)''', 'g'))[1] AS v
        UNION SELECT 'recompra_sugerida'
        UNION SELECT 'preventivo_por_vencer'
        UNION SELECT 'control_no_agendado'
      ) todos;

    IF v_valores IS NULL OR v_valores NOT LIKE '%recompra_sugerida%' THEN
      RAISE EXCEPTION 'No se pudieron leer los valores del CHECK %: %', v_restriccion, v_definicion;
    END IF;

    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', v_tabla, v_restriccion);
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I CHECK (tipo IN (%s))',
      v_tabla, v_restriccion, v_valores
    );
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- LOS INTERRUPTORES: TRES COLUMNAS DE `configuracion_notificaciones`.
--
-- No hay catálogo de avisos en este esquema —lo busqué: no existe
-- ninguna tabla con «aviso» en el nombre—. El mecanismo del 03 y del
-- paquete de notificaciones es una COLUMNA BOOLEANA por aviso en
-- `configuracion_notificaciones`, leída por `avisoActivo()`. Así que los
-- tres recordatorios comerciales son tres columnas más, con su
-- parámetro de días.
--
-- VIENEN EN FALSE, y eso obliga a un cambio en el código: `avisoActivo()`
-- devuelve `true` cuando la clínica NO tiene fila de configuración
-- —`COALESCE(..., true)`—, que es lo correcto para un recordatorio de
-- cita y lo CONTRARIO de lo correcto para un mensaje comercial. Una
-- clínica sin fila empezaría a mandar promociones sin haberlo pedido.
-- Por eso `avisoActivo()` ahora acepta el valor por omisión y estos tres
-- lo pasan en `false`.
-- ---------------------------------------------------------------------
ALTER TABLE configuracion_notificaciones
  ADD COLUMN IF NOT EXISTS recompra_activo BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dias_aviso_recompra INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS preventivo_por_vencer_activo BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dias_aviso_preventivo_por_vencer INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS control_no_agendado_activo BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dias_aviso_control_no_agendado INTEGER NOT NULL DEFAULT 3;

COMMENT ON COLUMN configuracion_notificaciones.recompra_activo IS
  'Aviso COMERCIAL del 14: viene apagado y avisoActivo() lo lee con valor por omisión false. Encenderlo es una decisión de la clínica.';
COMMENT ON COLUMN configuracion_notificaciones.preventivo_por_vencer_activo IS
  'Aviso COMERCIAL del 14, distinto de vacunacion_activo: ese avisa cuando ya venció, este ANTES.';
COMMENT ON COLUMN configuracion_notificaciones.control_no_agendado_activo IS
  'Aviso COMERCIAL del 14: el control que el médico recomendó y nadie agendó.';
