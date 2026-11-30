-- ---------------------------------------------------------------------
-- 190 — EL ASESOR DE GESTIÓN (prompt 16b)
--
-- El 16a dejó la ayuda del sistema: responde «cómo se usa Vetline
-- Clinic» con el manual. Esto es la otra mitad: responde «cómo va mi
-- clínica» con los DIAGNÓSTICOS que dejaron el 10b, el 12, el 13, el 14
-- y el 06.
--
-- ---------------------------------------------------------------------
-- LA REGLA QUE ORDENA TODA LA MIGRACIÓN
-- ---------------------------------------------------------------------
--
-- **El agente no calcula: ejecuta.** Por eso acá NO hay ninguna tabla de
-- métricas, de márgenes ni de resultados: cada cifra sale de una función
-- determinista que ya existe y que tiene su propia pantalla. Lo que se
-- guarda es:
--
--   1. el CATÁLOGO DE PREGUNTAS, que es lo que convierte «preguntarle a
--      una IA» en «pulsar una pregunta»;
--   2. la CONVERSACIÓN y su AUDITORÍA —qué se preguntó, qué herramientas
--      se llamaron con qué parámetros y qué se ejecutó—;
--   3. las INICIATIVAS, que es lo único que el asesor deja como huella
--      en la clínica: «esto se hizo, esta métrica tiene que moverse»;
--   4. el RESUMEN DE LA MAÑANA, para no regenerarlo por cada persona que
--      abre la app;
--   5. la AUTONOMÍA por tipo de acción y el USO de cada pregunta.
--
-- ---------------------------------------------------------------------
-- POR QUÉ UN CATÁLOGO DE PREGUNTAS Y NO SOLO UN CHAT
-- ---------------------------------------------------------------------
--
-- La §7 del prompt es explícita: «la forma principal de usar el asesor
-- es PULSAR una pregunta, no escribirla». Una pregunta pulsada va
-- derecho a su diagnóstico con sus parámetros, sin que el modelo
-- interprete nada: es más barata, más rápida y —lo que importa— no se
-- puede malinterpretar. El texto libre sigue existiendo para lo que no
-- está en el catálogo, y lo que se escribe y no tiene pregunta es la
-- lista de lo que falta agregar.
-- ---------------------------------------------------------------------

-- =====================================================================
-- 1. EL CATÁLOGO DE PREGUNTAS (§7)
-- =====================================================================

-- ---------------------------------------------------------------------
-- `tenant_id` NULO SIGNIFICA «DE LA PLATAFORMA».
--
-- Es el mismo molde de `crm_palabras_baja` y `crm_fuentes_referencia`:
-- la semilla la ve toda clínica y cada clínica puede agregar las suyas
-- —«preguntas de la clínica», §7— sin tocar la semilla. La política de
-- RLS deja LEER las de la plataforma y solo deja ESCRIBIR las propias.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agente_preguntas (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  -- El código es estable y es el que usan el banco de evaluación y los
  -- enlaces desde las pantallas. El texto se puede mejorar sin romper
  -- nada; el código, no.
  codigo        VARCHAR(48) NOT NULL,
  texto         VARCHAR(200) NOT NULL,
  categoria     VARCHAR(32) NOT NULL CHECK (categoria IN (
                  'ventas', 'rentabilidad', 'inventario', 'clientes', 'simulacion', 'mercadeo'
                )),
  -- Los diagnósticos que ejecuta, en orden. Son CÓDIGOS de funciones
  -- tipadas del catálogo de herramientas, no SQL: el agente no genera
  -- SQL, y una columna con SQL adentro sería la puerta para que lo haga.
  diagnosticos  VARCHAR(48)[] NOT NULL CHECK (cardinality(diagnosticos) > 0),
  -- Los parámetros por omisión: período, línea, producto, palancas. La
  -- §7 pide que cada pregunta se pueda responder «con un solo clic sin
  -- tocar nada», y esto es lo que lo hace posible.
  parametros    JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- El permiso que hace falta para verla. Las financieras no se le
  -- muestran a recepción: no es que fallen, es que no aparecen.
  permiso       VARCHAR(64),
  -- Dónde aparece en contexto: una ruta del frontend o NULL para
  -- «solo en el panel del asesor».
  contexto      VARCHAR(64),
  activa        BOOLEAN NOT NULL DEFAULT true,
  orden         SMALLINT NOT NULL DEFAULT 100,
  creado_por    UUID REFERENCES personas(id) ON DELETE SET NULL
                  DEFERRABLE INITIALLY DEFERRED,
  creado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- El código es único dentro de su alcance. Dos índices parciales en vez
-- de un UNIQUE con NULL, por el mismo motivo de siempre: en Postgres
-- dos NULL no son iguales y el UNIQUE no impediría dos preguntas de
-- plataforma con el mismo código.
CREATE UNIQUE INDEX IF NOT EXISTS agente_preguntas_codigo_plataforma
  ON agente_preguntas (codigo) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS agente_preguntas_codigo_tenant
  ON agente_preguntas (tenant_id, codigo) WHERE tenant_id IS NOT NULL;

ALTER TABLE agente_preguntas ENABLE ROW LEVEL SECURITY;
ALTER TABLE agente_preguntas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS agente_preguntas_tenant ON agente_preguntas;
CREATE POLICY agente_preguntas_tenant ON agente_preguntas
  USING (tenant_id IS NULL OR tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- Las favoritas de cada persona, y las frecuentes salen del uso.
CREATE TABLE IF NOT EXISTS agente_favoritas (
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  persona_id  UUID NOT NULL REFERENCES personas(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  pregunta_id UUID NOT NULL REFERENCES agente_preguntas(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (persona_id, pregunta_id)
);
ALTER TABLE agente_favoritas ENABLE ROW LEVEL SECURITY;
ALTER TABLE agente_favoritas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS agente_favoritas_tenant ON agente_favoritas;
CREATE POLICY agente_favoritas_tenant ON agente_favoritas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 2. LA CONVERSACIÓN Y SU AUDITORÍA (§«Principios»)
-- =====================================================================

CREATE TABLE IF NOT EXISTS agente_conversaciones (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
               DEFERRABLE INITIALLY DEFERRED,
  persona_id UUID REFERENCES personas(id) ON DELETE SET NULL
               DEFERRABLE INITIALLY DEFERRED,
  titulo     VARCHAR(160),
  -- El contexto: en qué pantalla estaba y de qué entidad se hablaba. Es
  -- lo que hace que «¿cuánto ha gastado?» en la ficha de un cliente se
  -- entienda sin repetir de quién se habla.
  ruta       VARCHAR(160),
  entidad    VARCHAR(32),
  entidad_id UUID,
  creado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE agente_conversaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE agente_conversaciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS agente_conversaciones_tenant ON agente_conversaciones;
CREATE POLICY agente_conversaciones_tenant ON agente_conversaciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- CADA MENSAJE GUARDA LO QUE HIZO FALTA PARA RESPONDERLO.
--
-- `respondio = false` con su motivo es la mitad valiosa de esta tabla:
-- la lista de lo que el asesor no pudo contestar es la lista de lo que
-- falta construir. El 16a ya probó que eso sirve (`ayuda_consultas`).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agente_mensajes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  conversacion_id UUID NOT NULL REFERENCES agente_conversaciones(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  rol             VARCHAR(8) NOT NULL CHECK (rol IN ('usuario', 'asesor')),
  texto           TEXT NOT NULL,
  -- Si vino de una pregunta del catálogo, cuál y con qué parámetros.
  pregunta_id     UUID REFERENCES agente_preguntas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  parametros      JSONB,
  respondio       BOOLEAN,
  motivo          VARCHAR(32),
  modelo          VARCHAR(64),
  tokens_entrada  INTEGER NOT NULL DEFAULT 0,
  tokens_salida   INTEGER NOT NULL DEFAULT 0,
  -- La valoración de quien preguntó: sirve para saber qué respuestas no
  -- sirven, que es distinto de las que no se pudieron dar.
  valoracion      SMALLINT CHECK (valoracion IN (-1, 1)),
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agente_mensajes_conversacion
  ON agente_mensajes (conversacion_id, creado_en);
ALTER TABLE agente_mensajes ENABLE ROW LEVEL SECURITY;
ALTER TABLE agente_mensajes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS agente_mensajes_tenant ON agente_mensajes;
CREATE POLICY agente_mensajes_tenant ON agente_mensajes
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- LAS HERRAMIENTAS QUE SE LLAMARON, CON SUS PARÁMETROS.
--
-- Sin esto no se puede contestar «¿de dónde salió ese número?» tres
-- semanas después, que es la única pregunta que importa cuando alguien
-- duda de una recomendación.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agente_llamadas (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  mensaje_id  UUID NOT NULL REFERENCES agente_mensajes(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  herramienta VARCHAR(48) NOT NULL,
  parametros  JSONB NOT NULL DEFAULT '{}'::jsonb,
  filas       INTEGER,
  ms          INTEGER,
  error       TEXT,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE agente_llamadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE agente_llamadas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS agente_llamadas_tenant ON agente_llamadas;
CREATE POLICY agente_llamadas_tenant ON agente_llamadas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 3. LA AUTONOMÍA POR TIPO DE ACCIÓN (§5)
-- =====================================================================

-- ---------------------------------------------------------------------
-- POR OMISIÓN, TODO LO QUE MODIFICA PIDE CONFIRMACIÓN.
--
-- El prompt lo dice con esas palabras, y la tabla lo impone con el
-- DEFAULT: una clínica que nunca entra a esta pantalla tiene un asesor
-- que sugiere y no ejecuta. «Ejecuta solo» se habilita acción por
-- acción, y cada fila guarda quién lo habilitó.
--
-- LAS ACCIONES PROHIBIDAS NO ESTÁN EN EL CHECK, y eso es la mitad del
-- diseño: escribir contenido clínico, mover saldo de controlados,
-- anular, dar descuentos, registrar pagos y mandar mensajes fuera del
-- CRM **no son configurables**. No se pueden habilitar porque no
-- existen como valor posible.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agente_autonomia (
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  accion         VARCHAR(32) NOT NULL CHECK (accion IN (
                   'campana_borrador',   -- crear un borrador de campaña en el CRM
                   'orden_compra',       -- una orden de compra sugerida
                   'tarea',              -- una tarea para alguien
                   'cita',               -- proponer una cita
                   'iniciativa'          -- registrar la iniciativa y su medición
                 )),
  nivel          VARCHAR(16) NOT NULL DEFAULT 'confirma' CHECK (nivel IN (
                   'informa', 'sugiere', 'confirma', 'solo'
                 )),
  actualizado_por UUID REFERENCES personas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, accion)
);
ALTER TABLE agente_autonomia ENABLE ROW LEVEL SECURITY;
ALTER TABLE agente_autonomia FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS agente_autonomia_tenant ON agente_autonomia;
CREATE POLICY agente_autonomia_tenant ON agente_autonomia
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 4. LAS INICIATIVAS Y SU MEDICIÓN (§4)
-- =====================================================================

-- ---------------------------------------------------------------------
-- UNA INICIATIVA ES UNA RECOMENDACIÓN QUE SE EJECUTÓ.
--
-- Y lo que la hace distinta de una tarea es que **nace con su medición
-- puesta**: qué métrica tiene que moverse, cuánto valía al empezar y en
-- cuántos días se mira. Sin eso, una recomendación ejecutada es una
-- anécdota.
--
-- `valor_inicial` se congela al crearla a propósito: si se recalculara
-- al medir, el punto de partida se movería con los datos y la mejora
-- siempre sería cero.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS iniciativas (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  titulo          VARCHAR(160) NOT NULL,
  -- De qué diagnóstico salió, para poder volver a mirarlo.
  diagnostico     VARCHAR(48),
  -- Qué se hizo: la acción y a qué quedó ligada.
  accion          VARCHAR(32) NOT NULL,
  destino_tabla   VARCHAR(48),
  destino_id      UUID,
  -- La lista accionable, congelada: sobre quiénes se actuó.
  lista           JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- La medición.
  metrica         VARCHAR(48) NOT NULL,
  valor_inicial   NUMERIC(14, 2),
  horizonte_dias  SMALLINT NOT NULL DEFAULT 30 CHECK (horizonte_dias IN (30, 60, 90)),
  vence_en        DATE NOT NULL,
  valor_final     NUMERIC(14, 2),
  medido_en       TIMESTAMPTZ,
  resultado       TEXT,
  estado          VARCHAR(16) NOT NULL DEFAULT 'en_curso' CHECK (estado IN (
                    'en_curso', 'medida', 'cancelada'
                  )),
  -- «Hecho por el agente a pedido de X» (§«Auditoría»).
  a_pedido_de     UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  mensaje_id      UUID REFERENCES agente_mensajes(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS iniciativas_por_vencer
  ON iniciativas (tenant_id, vence_en) WHERE estado = 'en_curso';
ALTER TABLE iniciativas ENABLE ROW LEVEL SECURITY;
ALTER TABLE iniciativas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS iniciativas_tenant ON iniciativas;
CREATE POLICY iniciativas_tenant ON iniciativas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- LA DEUDA QUE EL 15a DEJÓ ANOTADA.
--
-- `voz_cliente.iniciativa_id` existía SIN FK porque la tabla a la que
-- apunta no existía todavía —quedó escrito en el informe del 15a—. Ya
-- existe, así que la FK se pone. Es lo que cierra «de tema a iniciativa»
-- del contrato C9.
-- ---------------------------------------------------------------------
ALTER TABLE voz_cliente DROP CONSTRAINT IF EXISTS voz_cliente_iniciativa_id_fkey;
ALTER TABLE voz_cliente
  ADD CONSTRAINT voz_cliente_iniciativa_id_fkey
  FOREIGN KEY (iniciativa_id) REFERENCES iniciativas(id) ON DELETE SET NULL
  DEFERRABLE INITIALLY DEFERRED;

-- =====================================================================
-- 5. EL RESUMEN DE LA MAÑANA (§5)
-- =====================================================================

-- ---------------------------------------------------------------------
-- UNO POR CLÍNICA Y POR DÍA, no uno por persona que abre la app.
--
-- Las alertas las detectan REGLAS EN CÓDIGO y el modelo solo prioriza y
-- redacta: por eso el resumen se puede guardar: es el mismo para toda la
-- dirección, y generarlo de nuevo por cada persona sería cobrarle a la
-- clínica el mismo texto cinco veces.
--
-- `bloques` guarda los datos con los que se redactó. Es lo que permite
-- mostrar el resumen de ayer sin volver a llamar al modelo y sin que los
-- números cambien debajo.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS agente_resumen_dia (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
               DEFERRABLE INITIALLY DEFERRED,
  fecha      DATE NOT NULL,
  bloques    JSONB NOT NULL DEFAULT '{}'::jsonb,
  texto      TEXT,
  modelo     VARCHAR(64),
  generado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, fecha)
);
ALTER TABLE agente_resumen_dia ENABLE ROW LEVEL SECURITY;
ALTER TABLE agente_resumen_dia FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS agente_resumen_dia_tenant ON agente_resumen_dia;
CREATE POLICY agente_resumen_dia_tenant ON agente_resumen_dia
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 6. LOS PERMISOS
-- =====================================================================

-- ---------------------------------------------------------------------
-- TRES PERMISOS, Y EL SEGUNDO ES EL QUE IMPORTA.
--
--   * `asesor.usar` — abrir el panel y preguntar. Configurable: hay
--     clínicas donde recepción va a querer preguntar «¿a quién le mando
--     una campaña?». Lo que vea depende de los permisos que ya tiene:
--     sin `finanzas.rentabilidad.ver` no le aparecen las preguntas
--     financieras, y las cifras tampoco.
--   * `asesor.ejecutar` — dejar que una recomendación se convierta en
--     una campaña, una orden de compra o una tarea. Es otra decisión que
--     preguntar.
--   * `iniciativas.ver` — el historial y su resultado medido.
-- ---------------------------------------------------------------------
INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
SELECT * FROM (VALUES
  ('asesor.usar',      'Usar el asesor de gestión',                 'admin', true,  90),
  ('asesor.ejecutar',  'Ejecutar las acciones que el asesor sugiere','admin', true,  91),
  ('iniciativas.ver',  'Ver las iniciativas y su resultado',        'admin', true,  92)
) AS v(codigo, nombre, modulo, configurable, orden)
WHERE NOT EXISTS (SELECT 1 FROM permisos p WHERE p.codigo = v.codigo);

INSERT INTO rol_permisos (rol, permiso)
SELECT * FROM (VALUES
  ('admin_clinica', 'asesor.usar'),
  ('admin_clinica', 'asesor.ejecutar'),
  ('admin_clinica', 'iniciativas.ver')
) AS v(rol, permiso)
WHERE NOT EXISTS (
  SELECT 1 FROM rol_permisos rp WHERE rp.rol = v.rol AND rp.permiso = v.permiso
);

-- =====================================================================
-- 7. LA SEMILLA DEL CATÁLOGO — las 30 preguntas de la §7 del 00b
-- =====================================================================

-- ---------------------------------------------------------------------
-- VEINTINUEVE, NO TREINTA, Y LA QUE FALTA ESTÁ IDENTIFICADA.
--
-- La 30 —«¿Qué paquete conviene crear según lo que más compran mis
-- clientes?»— necesita los paquetes prepagados del 15b, que todavía no
-- existen. Sembrarla hoy sería ponerle a la dirección un botón que no
-- puede contestar nada, que es peor que no tenerlo: se entra a la
-- semilla del 15b, con su diagnóstico.
--
-- Cada pregunta declara los diagnósticos que ejecuta y su permiso. El
-- permiso NO es decorativo: la §7 pide que «solo se muestren las
-- preguntas cuyo diagnóstico el usuario puede ver».
-- ---------------------------------------------------------------------
INSERT INTO agente_preguntas (tenant_id, codigo, texto, categoria, diagnosticos, parametros, permiso, contexto, orden)
VALUES
  -- Ventas y estacionalidad (1-6)
  (NULL, 'ventas_mes_contra_anio', '¿Cuánto vendí este mes y cómo voy contra el mismo mes del año pasado?',
   'ventas', ARRAY['ventas_del_mes'], '{"periodo":"mes"}'::jsonb, 'reportes.ver', '/reportes', 1),
  (NULL, 'por_que_bajaron_ventas', '¿Por qué bajaron las ventas este mes? ¿Es normal para la época?',
   'ventas', ARRAY['ventas_contra_estacionalidad','ventas_del_mes'], '{"periodo":"mes"}'::jsonb, 'ventas.analisis_ver', '/reportes', 2),
  (NULL, 'cuanto_voy_a_vender', '¿Cuánto voy a vender el mes que viene? ¿Con qué rango?',
   'ventas', ARRAY['pronostico_de_ventas'], '{}'::jsonb, 'ventas.analisis_ver', NULL, 3),
  (NULL, 'lineas_que_crecen', '¿Qué líneas crecen de verdad y cuáles solo tuvieron un buen mes?',
   'ventas', ARRAY['tendencia_por_linea'], '{}'::jsonb, 'ventas.analisis_ver', NULL, 4),
  (NULL, 'dias_y_horas_demanda', '¿Qué días y horas son los de más demanda y cuáles están vacíos?',
   'ventas', ARRAY['capacidad_por_franja'], '{}'::jsonb, 'ventas.analisis_ver', '/agenda', 5),
  (NULL, 'productos_de_epoca', '¿Qué productos suben en época lluviosa y cuánto?',
   'ventas', ARRAY['compra_estacional'], '{}'::jsonb, 'ventas.analisis_ver', '/inventario', 6),

  -- Rentabilidad (7-12)
  (NULL, 'margen_por_linea', '¿Qué línea de negocio me deja más margen y cuál menos?',
   'rentabilidad', ARRAY['margen_por_linea'], '{"periodo":"mes"}'::jsonb, 'finanzas.rentabilidad.ver', '/finanzas/gestion', 7),
  (NULL, 'no_rentables', '¿Qué servicios o productos no son rentables?',
   'rentabilidad', ARRAY['margen_negativo','sin_costo_cargado'], '{"periodo":"mes"}'::jsonb, 'finanzas.rentabilidad.ver', '/finanzas/gestion', 8),
  (NULL, 'costo_de_un_servicio', '¿Cuánto me cuesta realmente una castración?',
   'rentabilidad', ARRAY['costo_real_del_servicio'], '{}'::jsonb, 'finanzas.rentabilidad.ver', '/inventario/servicios', 9),
  (NULL, 'perdieron_margen', '¿Qué productos perdieron margen porque el proveedor subió el precio?',
   'rentabilidad', ARRAY['erosion_de_margen'], '{}'::jsonb, 'finanzas.rentabilidad.ver', '/inventario', 10),
  (NULL, 'descuentos_dados', '¿Cuánto di en descuentos este trimestre y quién los dio?',
   'rentabilidad', ARRAY['descuentos_dados'], '{"periodo":"trimestre"}'::jsonb, 'finanzas.rentabilidad.ver', NULL, 11),
  (NULL, 'punto_de_equilibrio', '¿Cuál es mi punto de equilibrio mensual?',
   'rentabilidad', ARRAY['punto_de_equilibrio'], '{"periodo":"mes"}'::jsonb, 'finanzas.rentabilidad.ver', '/finanzas/gestion', 12),

  -- Inventario (13-17)
  (NULL, 'que_pedir', '¿Qué tengo que pedir esta semana y cuánto?',
   'inventario', ARRAY['sugerencias_de_compra'], '{"periodo":"trimestre"}'::jsonb, 'inventario.ver', '/inventario', 13),
  (NULL, 'cuanto_comprar_estacional', '¿Cuánto antiparasitario debo comprar para el mes que viene?',
   'inventario', ARRAY['compra_estacional','sugerencias_de_compra'], '{}'::jsonb, 'inventario.ver', '/inventario', 14),
  (NULL, 'productos_parados', '¿Qué productos tengo parados y cuánto capital inmovilizan?',
   'inventario', ARRAY['stock_muerto'], '{"dias":90}'::jsonb, 'inventario.ver', '/inventario', 15),
  (NULL, 'que_se_vence', '¿Qué se me vence en los próximos 60 días?',
   'inventario', ARRAY['vencimientos'], '{"dias":60}'::jsonb, 'inventario.ver', '/inventario', 16),
  (NULL, 'ventas_perdidas', '¿Cuántas ventas perdí por quiebres de stock?',
   'inventario', ARRAY['quiebres'], '{"periodo":"trimestre"}'::jsonb, 'inventario.ver', '/inventario', 17),

  -- Clientes (18-22)
  (NULL, 'clientes_que_no_vuelven', '¿Qué clientes no han vuelto y desde cuándo?',
   'clientes', ARRAY['clientes_en_riesgo'], '{}'::jsonb, 'crm.ver', '/admin/crm', 18),
  (NULL, 'nuevos_y_regresaron', '¿Cuántos clientes nuevos llegaron este mes y cuántos regresaron?',
   'clientes', ARRAY['clientes_nuevos_y_retencion'], '{"periodo":"mes"}'::jsonb, 'reportes.ver', '/reportes', 19),
  (NULL, 'mejores_clientes', '¿Quiénes son mis mejores clientes y cuánto gastan al año?',
   'clientes', ARRAY['rentabilidad_por_cliente'], '{"periodo":"anio"}'::jsonb, 'finanzas.rentabilidad.ver', NULL, 20),
  (NULL, 'penetracion_entre_lineas', '¿Qué clientes de una línea nunca han usado otra?',
   'clientes', ARRAY['penetracion'], '{}'::jsonb, 'crm.ver', '/admin/crm', 21),
  (NULL, 'nps_y_detractores', '¿Cuál es mi NPS y de qué se quejan los detractores?',
   'clientes', ARRAY['nps','voz_del_cliente'], '{"periodo":"trimestre"}'::jsonb, 'fidelizacion.ver_tablero', '/admin/fidelizacion', 22),

  -- Simulación y decisiones (23-27)
  (NULL, 'caida_de_una_linea', '¿Qué pasa con mi resultado si las ventas de una línea caen un 10 %?',
   'simulacion', ARRAY['simulador'],
   '{"palancas":[{"tipo":"volumen","alcance":{"linea":"grooming"},"pct":-10}]}'::jsonb,
   'finanzas.simulador.usar', '/finanzas/gestion', 23),
  (NULL, 'subir_precio', '¿Y si subo un 5 % el precio de las vacunas?',
   'simulacion', ARRAY['simulador'],
   '{"palancas":[{"tipo":"precio","alcance":{"linea":"vacunacion"},"pct":5}]}'::jsonb,
   'finanzas.simulador.usar', '/finanzas/gestion', 24),
  (NULL, 'medico_nuevo', '¿Cuántas consultas más necesito para pagar un médico nuevo?',
   'simulacion', ARRAY['pregunta_inversa'], '{"costoFijoNuevo":1000000}'::jsonb,
   'finanzas.simulador.usar', '/finanzas/gestion', 25),
  (NULL, 'abrir_sabados', '¿Me conviene abrir los sábados?',
   'simulacion', ARRAY['capacidad_por_franja','simulador'], '{}'::jsonb,
   'finanzas.simulador.usar', NULL, 26),
  (NULL, 'proveedor_sube', '¿Qué pasa si el proveedor de alimento sube un 8 %?',
   'simulacion', ARRAY['simulador'],
   '{"palancas":[{"tipo":"costo_variable","alcance":{"linea":"pet_shop"},"pct":8}]}'::jsonb,
   'finanzas.simulador.usar', '/finanzas/gestion', 27),

  -- Mercadeo (28-29). La 30 entra con el 15b.
  (NULL, 'a_quien_campana', '¿A quién le mando una campaña este mes y con qué mensaje?',
   'mercadeo', ARRAY['clientes_en_riesgo','oportunidades'], '{}'::jsonb, 'crm.ver', '/admin/crm', 28),
  (NULL, 'rendimiento_campana', '¿Cuánto me generó la última campaña?',
   'mercadeo', ARRAY['margen_de_campanas'], '{"periodo":"trimestre"}'::jsonb, 'crm.ver', '/admin/crm', 29)
ON CONFLICT DO NOTHING;

-- =====================================================================
-- 8. LAS POLÍTICAS DEL ASESOR
-- =====================================================================

INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES
  (
    'asesor.respuesta_supuesto_conversion',
    'Tasa de respuesta supuesta cuando no hay historia',
    'Qué porcentaje de respuesta supone el asesor al estimar el valor de una campaña cuando la clínica todavía no tiene campañas medidas. Se muestra siempre junto a la estimación, con estas palabras: «supuesto: N % de respuesta».',
    'porcentaje', '15', '1', '100', 'agente', 120
  ),
  (
    'asesor.stock_muerto_dias',
    'Días sin movimiento para considerar un producto parado',
    'Cuántos días sin salir tiene que llevar un producto para aparecer como stock muerto. Noventa días es un trimestre completo: menos que eso marca productos de temporada como parados.',
    'dias', '90', '30', '365', 'inventario', 121
  )
ON CONFLICT (clave) DO NOTHING;
