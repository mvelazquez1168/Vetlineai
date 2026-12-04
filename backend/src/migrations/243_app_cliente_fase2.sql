-- =====================================================================
-- 243 — LA APP DEL CLIENTE, FASE 2: después de la visita
--
-- ---------------------------------------------------------------------
-- EL PRINCIPIO, Y POR QUÉ DEFINE EL ESQUEMA
-- ---------------------------------------------------------------------
--
-- «El cliente solo ve lo que el médico decidió publicar. Nada sale del
-- expediente a la app por defecto.»
--
-- Eso se puede implementar de dos formas, y la diferencia importa:
--
--   (a) una columna `publicado_en` en cada tabla que se publique
--       —`atenciones`, `archivos`, `exp_lab_interpretaciones`—, o
--   (b) UNA tabla que diga qué puede ver el cliente, sea de donde sea.
--
-- Acá es (b), `app_cli_publicaciones`, y el motivo es el que se repite
-- en este proyecto: con (a), la pregunta «¿qué puede ver este cliente?»
-- se contesta en tres lugares, y el día que se agregue el cuarto tipo
-- —la factura de la fase 4— van a ser cuatro. La API de la app hace UN
-- join, el panel «Para la app del cliente» lee UNA tabla, y el
-- verificador comprueba UNA regla.
--
-- EL LABORATORIO YA TENÍA SU PUBLICACIÓN (prompt 07e,
-- `exp_lab_interpretaciones.explicacion_publicada_en`) y NO se toca. Son
-- dos hechos distintos y conviene no confundirlos:
--
--   · `explicacion_publicada_en` = **el correo salió** hacia el dueño;
--   · la fila de `app_cli_publicaciones` = **se ve en la app**.
--
-- Un correo que ya salió no se puede desenviar; una publicación sí se
-- puede retirar. Si fueran la misma columna, «retirar» tendría que
-- mentir sobre el correo.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. QUÉ PUEDE VER EL CLIENTE
--
-- `estado` tiene TRES valores y no dos, y el tercero es el que el
-- prompt pide por su nombre:
--
--   · `borrador`  — existe, el médico todavía no lo publicó;
--   · `publicado` — el cliente lo ve;
--   · `retenido`  — «no publicar hasta conversarlo con el dueño». NO es
--     lo mismo que un borrador: un borrador es trabajo a medias y un
--     retenido es una DECISIÓN, la de dar una mala noticia en persona.
--     Con un solo estado para los dos, el panel de la clínica no podría
--     distinguir «me falta escribirlo» de «lo escribí y decidí no
--     mandarlo», que son dos listas distintas de cosas por hacer.
--
-- `retirado_en` es aparte del estado: una pieza retirada vuelve a
-- `borrador` pero conserva CUÁNDO se retiró, que es lo que hay que poder
-- mirar cuando un cliente diga «ayer lo veía».
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_publicaciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  tipo VARCHAR(20) NOT NULL CHECK (tipo IN ('informe', 'documento', 'resultado')),
  -- A QUÉ APUNTA. Sin FK, y es deliberado: son tres tablas distintas
  -- (`app_cli_informes`, `archivos`, `exp_lab_interpretaciones`) y una
  -- FK polimórfica no existe en Postgres. El borrado lo cubre
  -- `paciente_id`, que sí tiene cascada: si se borra el paciente, se van
  -- sus publicaciones.
  referencia_id UUID NOT NULL,
  paciente_id UUID NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID REFERENCES propietarios(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  estado VARCHAR(20) NOT NULL DEFAULT 'borrador'
    CHECK (estado IN ('borrador', 'publicado', 'retenido')),
  publicado_en TIMESTAMPTZ,
  publicado_por UUID REFERENCES personas(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  retirado_en TIMESTAMPTZ,
  retirado_por UUID REFERENCES personas(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  /** Por qué se retuvo. Lo lee el panel de la clínica. */
  nota_interna TEXT,
  /** Cuándo lo ABRIÓ el cliente. Es lo que pinta el «Nuevo». */
  visto_en TIMESTAMPTZ,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, tipo, referencia_id)
);

-- El índice de la consulta de la app: lo publicado de este cliente, lo
-- más nuevo primero.
CREATE INDEX IF NOT EXISTS app_cli_publicaciones_cliente_idx
  ON app_cli_publicaciones (propietario_id, estado, publicado_en DESC);
CREATE INDEX IF NOT EXISTS app_cli_publicaciones_paciente_idx
  ON app_cli_publicaciones (paciente_id, tipo);

ALTER TABLE app_cli_publicaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_publicaciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_publicaciones_tenant ON app_cli_publicaciones;
CREATE POLICY app_cli_publicaciones_tenant ON app_cli_publicaciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE app_cli_publicaciones IS
  'LA ÚNICA respuesta a «¿qué puede ver este cliente en su app?». Un informe, un documento o un resultado solo llegan a la app si tienen una fila acá en estado publicado.';


-- ---------------------------------------------------------------------
-- 2. EL INFORME DE LA VISITA, EN LENGUAJE SIMPLE
--
-- Cuatro bloques y no un texto suelto, porque son los cuatro que el
-- prompt nombra y los cuatro que el diseño dibuja. Con un solo campo de
-- texto, el médico tendría que acordarse del orden y la app no podría
-- destacar «Llame a la clínica si…», que es el único bloque que puede
-- salvar una vida.
--
-- NO ES UNA COPIA DE LA ATENCIÓN. La atención tiene `evaluacion`,
-- `plan_tratamiento` e `indicaciones_cliente` escritas para un médico;
-- esto es su traducción, que el modelo propone y el médico corrige. Si
-- fuera la misma columna, corregir la traducción cambiaría el
-- expediente.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_informes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  atencion_id UUID NOT NULL REFERENCES atenciones(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  paciente_id UUID NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  que_encontramos TEXT NOT NULL DEFAULT '',
  que_hacemos TEXT NOT NULL DEFAULT '',
  cuando_llamar TEXT NOT NULL DEFAULT '',
  /** El próximo control, en palabras. La cita, si la hay, sale aparte. */
  proximo_control TEXT NOT NULL DEFAULT '',
  /** `true` si el borrador lo escribió el modelo. Se dice en el informe. */
  generado_con_ia BOOLEAN NOT NULL DEFAULT false,
  /** Quién lo revisó: es el nombre que la app muestra al pie. */
  revisado_por UUID REFERENCES personas(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  revisado_nombre VARCHAR(200),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (atencion_id)
);

ALTER TABLE app_cli_informes ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_informes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_informes_tenant ON app_cli_informes;
CREATE POLICY app_cli_informes_tenant ON app_cli_informes
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE app_cli_informes IS
  'El informe de la visita en lenguaje simple, para el cliente. Es la TRADUCCIÓN de la atención, no la atención: corregirla no toca el expediente.';


-- ---------------------------------------------------------------------
-- 3. LOS HORARIOS DE LAS DOSIS, Y QUÉ SE DIO
--
-- POR QUÉ LOS HORARIOS SON FILAS Y NO UN CAMPO DE LA RECETA. Porque el
-- cliente los mueve: «cada 8 horas» lo propone la clínica como 8:00,
-- 16:00 y 24:00, y en esa casa se dan a las 7, las 15 y las 23. Con un
-- campo de texto, mover uno obligaría a reescribir los tres.
--
-- LAS TOMAS SE GUARDAN POR (horario, día). No se guarda «la dosis 14 de
-- 21»: se guarda que el martes a las 8:00 se dio. Así, saltarse un día
-- no corre la numeración de todos los siguientes, que es el defecto
-- clásico de los contadores de dosis.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_dosis_horarios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  receta_item_id UUID NOT NULL REFERENCES receta_items(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  /** Hora local de la clínica. Sin zona: es «las ocho de la mañana». */
  hora TIME NOT NULL,
  orden SMALLINT NOT NULL DEFAULT 0,
  UNIQUE (receta_item_id, hora)
);

ALTER TABLE app_cli_dosis_horarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_dosis_horarios FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_dosis_horarios_tenant ON app_cli_dosis_horarios;
CREATE POLICY app_cli_dosis_horarios_tenant ON app_cli_dosis_horarios
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

CREATE TABLE IF NOT EXISTS app_cli_dosis_tomas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  horario_id UUID NOT NULL REFERENCES app_cli_dosis_horarios(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  /** El día, en la zona de la clínica. */
  dia DATE NOT NULL,
  marcada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (horario_id, dia)
);

ALTER TABLE app_cli_dosis_tomas ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_dosis_tomas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_dosis_tomas_tenant ON app_cli_dosis_tomas;
CREATE POLICY app_cli_dosis_tomas_tenant ON app_cli_dosis_tomas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- EL INTERRUPTOR DE LOS RECORDATORIOS, por receta.
--
-- Va en `recetas` y no en una tabla aparte porque es un dato de la
-- receta: una sola fila, un solo booleano, y la receta ya se lee entera
-- en todos los caminos que lo necesitan.
--
-- Viene en `false`: un tratamiento no empieza a mandar correos porque
-- sí. Lo enciende el cliente desde su app o el médico al emitirla.
ALTER TABLE recetas ADD COLUMN IF NOT EXISTS recordar_dosis BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN recetas.recordar_dosis IS
  'Si se le recuerdan las dosis al cliente por correo. Nace apagado: un tratamiento no empieza a escribirle a nadie sin que alguien lo pida.';


-- ---------------------------------------------------------------------
-- 4. EL SEGUIMIENTO
--
-- `exp_seguimientos` NO existe: lo que había era
-- `configuracion_notificaciones.seguimiento_posterior_activo`, un
-- interruptor de clínica entera con sus días. Esto es lo que el prompt
-- pide además: **por tipo de atención**, y con la respuesta guardada.
--
-- `respuesta` es un conjunto cerrado de tres. Con texto libre, la mitad
-- diría «mejor» y la otra «va mejorando», y no se podría contar ni uno
-- —el mismo motivo por el que el motivo de un cambio de dueño es
-- cerrado (migración 236)—.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_seguimiento_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  /** El código de `atenciones.tipo_consulta`. */
  tipo_consulta VARCHAR(60) NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT true,
  dias SMALLINT NOT NULL DEFAULT 3 CHECK (dias BETWEEN 1 AND 60),
  UNIQUE (tenant_id, tipo_consulta)
);

ALTER TABLE app_cli_seguimiento_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_seguimiento_config FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_seguimiento_config_tenant ON app_cli_seguimiento_config;
CREATE POLICY app_cli_seguimiento_config_tenant ON app_cli_seguimiento_config
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

CREATE TABLE IF NOT EXISTS app_cli_seguimientos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  atencion_id UUID NOT NULL REFERENCES atenciones(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  paciente_id UUID NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID REFERENCES propietarios(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  /** El día en que se le pregunta. Lo calcula el cierre de la atención. */
  pedir_en DATE NOT NULL,
  /** Cuándo se le avisó. NULL = el job todavía no llegó a este. */
  avisado_en TIMESTAMPTZ,
  respondido_en TIMESTAMPTZ,
  respuesta VARCHAR(10) CHECK (respuesta IN ('mejor', 'igual', 'peor')),
  nota TEXT,
  /** La tarea urgente que generó un «peor». */
  tarea_id UUID REFERENCES crm_tareas(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (atencion_id)
);

CREATE INDEX IF NOT EXISTS app_cli_seguimientos_pendientes_idx
  ON app_cli_seguimientos (tenant_id, pedir_en) WHERE respondido_en IS NULL;

ALTER TABLE app_cli_seguimientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_seguimientos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_seguimientos_tenant ON app_cli_seguimientos;
CREATE POLICY app_cli_seguimientos_tenant ON app_cli_seguimientos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE app_cli_seguimientos IS
  'La pregunta «¿cómo sigue?» de los días después de una visita, y su respuesta. Un «peor» abre una tarea urgente para la clínica.';


-- ---------------------------------------------------------------------
-- 5. LOS TIPOS DE CORREO NUEVOS
--
-- Tres, y el CHECK de `correos_enviados.tipo` ya se olvidó dos veces. El
-- síntoma siempre es el mismo: el correo sale y el INSERT del registro
-- falla después, así que el cliente lo recibe y el sistema cree que no.
--
--   · `recordatorio_dosis` — la dosis de hoy;
--   · `seguimiento_app` — «¿cómo sigue?». NO se reusa
--     `seguimiento_posterior_consulta`: ese es el aviso de texto que ya
--     existe, y este lleva al cliente a una pantalla donde responde;
--   · `documento_compartido` — la doctora le compartió un documento.
--
-- `informe_disponible` ya existe y se reusa tal cual: es exactamente
-- este aviso.
-- ---------------------------------------------------------------------
ALTER TABLE correos_enviados DROP CONSTRAINT IF EXISTS correos_enviados_tipo_check;
ALTER TABLE correos_enviados ADD CONSTRAINT correos_enviados_tipo_check
  CHECK (tipo IN (
    'enviado', 'fallido', 'oportunidad_contacto', 'agenda_dia_siguiente',
    'aniversario_cliente', 'autorecarga', 'autorecarga_fallida', 'bienvenida',
    'bienvenida_cliente', 'cambio_etapa_vida', 'cambio_plan', 'certificado_vacunas',
    'cita_cancelada_o_reprogramada', 'cobro_fallido', 'comprobante_electronico',
    'condolencia', 'confirmacion_cita', 'consentimiento_a_firmar',
    'consentimiento_firmado', 'contrasena_cambiada', 'control_no_agendado',
    'cuenta_bloqueada', 'cuenta_no_operativa', 'cuenta_suspendida',
    'cuenta_suspendida_manual', 'cumpleanos', 'desparasitacion_proxima',
    'encuesta_satisfaccion', 'entrada_ventana_cierre', 'exportacion_lista',
    'informe_disponible', 'invitacion_medico', 'pago_recibido', 'paquete_agotado',
    'paquete_por_vencer', 'paquete_saldo_bajo', 'paquete_sesion_programada',
    'preventivo_por_vencer', 'prueba_por_terminar', 'prueba_terminada',
    'purga_aviso', 'purga_recordatorio', 'recarga_credito', 'receta_emitida',
    'recompra_sugerida', 'recordatorio_cita', 'recordatorio_eliminacion',
    'recordatorio_saldo', 'recuperacion_cliente', 'referido_premiado',
    'restablecer_contrasena', 'restablecimiento_contrasena', 'resultado_laboratorio',
    'saldo_proveedor_bajo', 'seguimiento_faltante', 'seguimiento_posterior_consulta',
    'suspension', 'tarjeta_por_vencer', 'vacunacion_proxima', 'verificacion_correo',
    'resumen_preventivos', 'codigo_acceso_app',
    -- Los tres de la fase 2.
    'recordatorio_dosis', 'seguimiento_app', 'documento_compartido'
  ));

-- Y EL MISMO CHECK EN `notificaciones.tipo`, que es la otra mitad y la
-- que de verdad corta: `emitirNotificacion` escribe el registro interno
-- AUNQUE el correo no salga, así que un tipo que no esté permitido ahí
-- pierde el aviso entero —no solo el correo—. El CHECK se vuelve a
-- escribir completo con los tres nuevos; NO se elimina.
ALTER TABLE notificaciones DROP CONSTRAINT IF EXISTS notificaciones_tipo_check;
ALTER TABLE notificaciones ADD CONSTRAINT notificaciones_tipo_check
  CHECK (tipo IN (
    'oportunidad_contacto', 'agenda_dia_siguiente', 'aniversario_cliente',
    'bienvenida_cliente', 'cambio_etapa_vida', 'certificado_vacunas',
    'cita_cancelada_o_reprogramada', 'comprobante_electronico', 'condolencia',
    'confirmacion_cita', 'consentimiento_a_firmar', 'consentimiento_firmado',
    'control_no_agendado', 'cumpleanos', 'desparasitacion_proxima',
    'encuesta_satisfaccion', 'informe_disponible', 'paquete_agotado',
    'paquete_por_vencer', 'paquete_saldo_bajo', 'paquete_sesion_programada',
    'preventivo_por_vencer', 'receta_emitida', 'recompra_sugerida',
    'recordatorio_cita', 'recordatorio_saldo', 'recuperacion_cliente',
    'referido_premiado', 'resultado_laboratorio', 'seguimiento_faltante',
    'seguimiento_posterior_consulta', 'vacunacion_proxima', 'resumen_preventivos',
    -- Los tres de la fase 2 de la app del cliente.
    'recordatorio_dosis', 'seguimiento_app', 'documento_compartido'
  ));


-- ---------------------------------------------------------------------
-- 6. EL TIPO DE EVENTO DE LA LÍNEA DE TIEMPO
--
-- `crm_tipos_evento` y la unión `TipoInteraccion` de
-- `crm/interacciones.ts` son el MISMO dato en dos lugares, y el
-- comentario de ese archivo ya dice que dos tipos quedaron una vez en
-- uno solo. Se tocan juntos, en el mismo cambio.
-- ---------------------------------------------------------------------
INSERT INTO crm_tipos_evento (codigo, etiqueta, modulo, clinico, orden)
VALUES ('seguimiento_respondido', 'Respondió el seguimiento', 'expediente', true, 46)
ON CONFLICT (codigo) DO NOTHING;
