-- =====================================================================
-- 244 — LA APP DEL CLIENTE, FASE 3: citas y cuenta
--
-- ---------------------------------------------------------------------
-- LO QUE ESTA MIGRACIÓN *NO* CREA, Y ES LO MÁS IMPORTANTE
-- ---------------------------------------------------------------------
--
-- NO hay una agenda nueva. El prompt lo dice con todas las letras —«no
-- crees una agenda paralela»— y acá se cumple así: una cita pedida
-- desde la app es una fila de `citas`, igual que cualquier otra. Pasa
-- por `crearCita()`, la valida `sePuedeCitar()`, la sincroniza el mismo
-- trabajo de Google Calendar y dispara los mismos avisos. Lo único que
-- la distingue es una bandera, `citas.pedida_desde_app`.
--
-- Tampoco hay un catálogo de servicios nuevo: lo reservable en línea es
-- un subconjunto de `tipos_cita`, que ya tiene su duración, su sala, su
-- margen y su línea de negocio. Lo que se agrega es *qué* tipo se
-- muestra en la app, con qué profesionales y en qué franjas.
--
-- ---------------------------------------------------------------------
-- LO QUE SÍ CREA
-- ---------------------------------------------------------------------
--
--   1. la configuración de reservas en línea, por clínica;
--   2. qué tipos de cita se reservan, con quién y en qué franjas;
--   3. las SOLICITUDES, que son el modo en que la hora queda retenida
--      mientras recepción decide;
--   4. las citas SUGERIDAS por la clínica, que todavía no tienen hora;
--   5. el consentimiento por GRUPO de aviso, que es lo que hacen los
--      cuatro interruptores de «Mi cuenta»;
--   6. el código para cambiar el correo, que es el que da acceso.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. LA CONFIGURACIÓN DE RESERVAS EN LÍNEA
--
-- Una fila por clínica, y NACE APAGADA. Encender las reservas en línea
-- es una decisión de la clínica sobre su propia agenda: que el módulo
-- `app_cliente` esté habilitado no quiere decir que cualquiera pueda
-- meterse en la agenda de la doctora.
--
-- `modo` tiene dos valores y el que viene por omisión es `solicitud`,
-- el más conservador: la hora queda retenida y recepción decide. Una
-- clínica que confíe en sus clientes lo pasa a `automatica`.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_reservas_config (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE
              DEFERRABLE INITIALLY DEFERRED,
  activo    BOOLEAN NOT NULL DEFAULT false,
  modo      VARCHAR(20) NOT NULL DEFAULT 'solicitud'
              CHECK (modo IN ('automatica', 'solicitud')),
  /* Cuántas horas antes, como mínimo, se puede pedir una cita. Protege
     a la clínica de la reserva para dentro de diez minutos. */
  antelacion_minima_horas SMALLINT NOT NULL DEFAULT 12
              CHECK (antelacion_minima_horas BETWEEN 0 AND 720),
  /* Hasta cuántos días adelante se puede reservar. */
  dias_a_futuro SMALLINT NOT NULL DEFAULT 30
              CHECK (dias_a_futuro BETWEEN 1 AND 365),
  /* La ventana para cancelar o cambiar por su cuenta. Fuera de ella el
     cliente tiene que llamar: no es un castigo, es que a dos horas de
     la cita la clínica ya reservó el espacio y el material. */
  ventana_cancelacion_horas SMALLINT NOT NULL DEFAULT 24
              CHECK (ventana_cancelacion_horas BETWEEN 0 AND 720),
  /* Cuánto vive una solicitud sin respuesta antes de soltar la hora. */
  retencion_minutos SMALLINT NOT NULL DEFAULT 240
              CHECK (retencion_minutos BETWEEN 15 AND 10080),
  /* Contra el abuso: cuántas citas o solicitudes abiertas puede tener
     un mismo cliente a la vez. */
  max_pendientes_por_cliente SMALLINT NOT NULL DEFAULT 3
              CHECK (max_pendientes_por_cliente BETWEEN 1 AND 50),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE app_cli_reservas_config IS
  'Reservas en línea de la app del cliente (fase 3, punto 4). Nace apagada: el módulo habilitado no abre la agenda por sí solo.';
COMMENT ON COLUMN app_cli_reservas_config.retencion_minutos IS
  'En modo solicitud, cuánto se le guarda la hora al cliente mientras recepción no responde. Vencido, la hora vuelve a estar libre y al cliente se le avisa.';

ALTER TABLE app_cli_reservas_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_reservas_config FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_aislado ON app_cli_reservas_config;
CREATE POLICY tenant_aislado ON app_cli_reservas_config
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);


-- ---------------------------------------------------------------------
-- 2. QUÉ SE RESERVA EN LÍNEA
--
-- Una fila por `tipo_cita` que la clínica abre. NO se duplica nada del
-- tipo de cita: la duración, el color, la sala y el margen siguen
-- viviendo ahí. Lo que esta tabla agrega es lo que solo tiene sentido
-- de cara al cliente:
--
--   · `etiqueta` — cómo se llama en la app. El tipo puede llamarse
--     «CONS-GASTRO» adentro y «Gastroenterología y endoscopia» afuera;
--   · `indicaciones` — «traiga exámenes previos si los tiene», que es
--     lo que el diseño muestra debajo del nombre;
--   · `duracion_minutos` — NULL salvo que la cita pedida en línea dure
--     distinto que la misma cita agendada por teléfono.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_reservas_servicios (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                 DEFERRABLE INITIALLY DEFERRED,
  tipo_cita_id UUID NOT NULL REFERENCES tipos_cita(id) ON DELETE CASCADE
                 DEFERRABLE INITIALLY DEFERRED,
  etiqueta     VARCHAR(80) NOT NULL,
  indicaciones VARCHAR(300),
  duracion_minutos SMALLINT CHECK (duracion_minutos IS NULL OR duracion_minutos > 0),
  activo       BOOLEAN NOT NULL DEFAULT true,
  orden        SMALLINT NOT NULL DEFAULT 100,
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, tipo_cita_id)
);

ALTER TABLE app_cli_reservas_servicios ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_reservas_servicios FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_aislado ON app_cli_reservas_servicios;
CREATE POLICY tenant_aislado ON app_cli_reservas_servicios
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);


-- CON QUÉ PROFESIONALES. Sin ninguna fila, el servicio NO se ofrece:
-- una lista vacía es «todavía no decidieron quién atiende esto», y
-- ofrecerlo con cualquier médico sería elegir por la clínica.
CREATE TABLE IF NOT EXISTS app_cli_reservas_medicos (
  servicio_id UUID NOT NULL REFERENCES app_cli_reservas_servicios(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  medico_id   UUID NOT NULL REFERENCES personas(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  PRIMARY KEY (servicio_id, medico_id)
);

ALTER TABLE app_cli_reservas_medicos ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_reservas_medicos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_aislado ON app_cli_reservas_medicos;
CREATE POLICY tenant_aislado ON app_cli_reservas_medicos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);


-- ---------------------------------------------------------------------
-- EN QUÉ FRANJAS SE ABRE LA AGENDA AL PÚBLICO
--
-- Esta tabla es la diferencia entre «el médico atiende» y «el cliente
-- puede reservarlo solo», y el prompt la pide por su nombre: «solo se
-- muestran las horas que la clínica abrió para reservas en línea».
--
-- Sin ninguna franja para un servicio, NO se ofrece ninguna hora. Es
-- deliberado y es la parte conservadora del diseño: si la ausencia de
-- franjas significara «todo el horario», encender el módulo abriría la
-- agenda entera de la clínica sin que nadie lo decidiera.
--
-- `medico_id` NULL = la franja vale para todos los profesionales de ese
-- servicio.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_reservas_franjas (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  servicio_id UUID NOT NULL REFERENCES app_cli_reservas_servicios(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  medico_id   UUID REFERENCES personas(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  dia_semana  SMALLINT NOT NULL CHECK (dia_semana BETWEEN 0 AND 6),
  desde       TIME NOT NULL,
  hasta       TIME NOT NULL,
  CONSTRAINT franja_coherente CHECK (desde < hasta)
);

CREATE INDEX IF NOT EXISTS idx_reservas_franjas_servicio
  ON app_cli_reservas_franjas (servicio_id, dia_semana);

ALTER TABLE app_cli_reservas_franjas ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_reservas_franjas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_aislado ON app_cli_reservas_franjas;
CREATE POLICY tenant_aislado ON app_cli_reservas_franjas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);


-- ---------------------------------------------------------------------
-- 3. LAS SOLICITUDES
--
-- POR QUÉ EXISTE ESTA TABLA Y NO ALCANZA UN ESTADO MÁS EN `citas`.
--
-- Una solicitud NO es una cita. Es una hora reservada mientras alguien
-- decide, y tiene datos que una cita no tiene: hasta cuándo se la
-- guarda, qué contestó recepción, qué otra hora propuso. Meterla en
-- `citas` con un estado `solicitada` obligaría a que TODO el resto del
-- sistema —el calendario del día, la sincronización con Google, los
-- reportes, el check-in— aprenda a ignorar un estado nuevo, y cada
-- lugar que se olvide mostraría una cita que todavía no existe.
--
-- LA HORA SÍ QUEDA OCUPADA: eso lo resuelve el cálculo de
-- disponibilidad, que mira esta tabla además de `citas`. Es un lugar
-- más que mira, no un estado más que todos tienen que ignorar.
--
-- Cuando recepción confirma, nace la cita de verdad y `cita_id` apunta
-- a ella.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_solicitudes_cita (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  paciente_id    UUID NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  servicio_id    UUID REFERENCES app_cli_reservas_servicios(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  medico_id      UUID NOT NULL REFERENCES personas(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  fecha          DATE NOT NULL,
  hora_inicio    TIME NOT NULL,
  duracion_minutos SMALLINT NOT NULL CHECK (duracion_minutos > 0),
  nota_cliente   VARCHAR(500),
  estado         VARCHAR(20) NOT NULL DEFAULT 'retenida'
                   CHECK (estado IN ('retenida', 'confirmada', 'rechazada', 'vencida',
                                     'cancelada', 'otra_hora')),
  /* Hasta cuándo se le guarda la hora. Pasado esto, el trabajo diario
     la marca vencida y le avisa al cliente. */
  retener_hasta  TIMESTAMPTZ NOT NULL,
  cita_id        UUID REFERENCES citas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  /* Lo que recepción contesta. `respuesta` es para el cliente. */
  respuesta      VARCHAR(500),
  respondido_por UUID REFERENCES personas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  respondido_en  TIMESTAMPTZ,
  /* Cuando recepción propone otra hora, va acá hasta que el cliente la
     acepte: proponerla NO mueve la solicitud original. */
  propuesta_fecha DATE,
  propuesta_hora  TIME,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_solicitudes_pendientes
  ON app_cli_solicitudes_cita (tenant_id, estado, fecha);
CREATE INDEX IF NOT EXISTS idx_solicitudes_del_cliente
  ON app_cli_solicitudes_cita (propietario_id, estado);
-- Para el cálculo de disponibilidad: las retenidas de un médico un día.
CREATE INDEX IF NOT EXISTS idx_solicitudes_ocupan
  ON app_cli_solicitudes_cita (medico_id, fecha) WHERE estado = 'retenida';

ALTER TABLE app_cli_solicitudes_cita ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_solicitudes_cita FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_aislado ON app_cli_solicitudes_cita;
CREATE POLICY tenant_aislado ON app_cli_solicitudes_cita
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);


-- ---------------------------------------------------------------------
-- 4. LAS CITAS QUE LA CLÍNICA SUGIERE, SIN HORA
--
-- «Vacuna antirrábica · Sugerida por la clínica · sin hora todavía», y
-- el botón «Elegir hora». Es el puente entre lo que el sistema ya sabe
-- —la vacuna vence, el médico indicó un control— y una cita de verdad.
--
-- NO es una cita con hora nula: una cita sin hora no se puede dibujar
-- en una agenda, no se puede sincronizar y no se puede cancelar. Es
-- otra cosa: una recomendación con un botón.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_citas_sugeridas (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  paciente_id    UUID NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  servicio_id    UUID REFERENCES app_cli_reservas_servicios(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  titulo         VARCHAR(120) NOT NULL,
  motivo         VARCHAR(300),
  /* Para cuándo se recomienda. Orienta el calendario que se le abre al
     cliente; no obliga. */
  sugerida_para  DATE,
  origen         VARCHAR(20) NOT NULL DEFAULT 'manual'
                   CHECK (origen IN ('preventivo', 'control', 'manual')),
  /* De dónde salió exactamente, para no sugerir dos veces lo mismo. */
  origen_id      UUID,
  estado         VARCHAR(20) NOT NULL DEFAULT 'abierta'
                   CHECK (estado IN ('abierta', 'agendada', 'descartada')),
  cita_id        UUID REFERENCES citas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  /* La misma sugerencia no se repite: una vacuna vencida genera UNA
     fila, no una por cada vez que corre el trabajo diario. */
  UNIQUE (tenant_id, paciente_id, origen, origen_id)
);

CREATE INDEX IF NOT EXISTS idx_sugeridas_del_cliente
  ON app_cli_citas_sugeridas (propietario_id, estado);

ALTER TABLE app_cli_citas_sugeridas ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_citas_sugeridas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_aislado ON app_cli_citas_sugeridas;
CREATE POLICY tenant_aislado ON app_cli_citas_sugeridas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);


-- ---------------------------------------------------------------------
-- 5. DE DÓNDE VINO LA CITA
--
-- El punto 4 pide que las citas pedidas desde la app se distingan en la
-- agenda. `citas` no tiene `origen_sistema` —otras tablas sí, esta
-- no— así que se agrega la bandera y nada más: una columna booleana con
-- valor por omisión no toca ninguna fila existente ni ninguna consulta
-- que ya ande.
-- ---------------------------------------------------------------------
ALTER TABLE citas
  ADD COLUMN IF NOT EXISTS pedida_desde_app BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN citas.pedida_desde_app IS
  'La pidió el dueño desde la app del cliente (fase 3). La agenda la muestra distinto; en todo lo demás es una cita igual a las otras.';


-- ---------------------------------------------------------------------
-- 6. EL CONSENTIMIENTO POR GRUPO DE AVISO
--
-- EL PROBLEMA, Y POR QUÉ NO SE RESUELVE CON UNA TABLA DEL MÓDULO.
--
-- «Mi cuenta» tiene cuatro interruptores: dosis, vacunas y
-- desparasitación, citas, promociones. El CRM tiene DOS finalidades:
-- `salud` y `promociones`. Los tres primeros interruptores caen todos
-- dentro de `salud`, así que con el modelo de hoy, apagar «dosis»
-- apagaría también la vacuna y la cita.
--
-- El prompt es explícito: «cada interruptor es el consentimiento del
-- CRM de ese tipo de aviso, NO una copia: lo que el cliente apaga aquí
-- la clínica lo ve apagado y `puedeEnviar()` lo respeta». Una tabla
-- propia del módulo `app_cliente` sería exactamente la copia que el
-- prompt prohíbe: dos lugares donde vive «si este cliente quiere este
-- aviso», que un día dirían cosas distintas.
--
-- Así que el consentimiento del CRM gana una dimensión más, acá, en su
-- propia tabla: `grupo`. NULL es lo que había —el consentimiento de
-- toda la finalidad— y sigue mandando como antes. Una fila CON grupo es
-- un ajuste más fino DENTRO de esa finalidad.
--
-- LA REGLA, en `puedeEnviar()`: primero la finalidad; si pasa, el grupo
-- del mensaje. Un cliente que apagó «dosis» sigue recibiendo la vacuna.
-- Un cliente que apagó `salud` entero no recibe nada, aunque tenga
-- «citas» encendido: lo general manda sobre lo particular, porque el
-- «no me escriban» más amplio es el que hay que respetar.
-- ---------------------------------------------------------------------
ALTER TABLE crm_consentimientos
  ADD COLUMN IF NOT EXISTS grupo VARCHAR(20)
    CHECK (grupo IS NULL OR grupo IN ('dosis', 'preventivos', 'citas', 'promociones'));

COMMENT ON COLUMN crm_consentimientos.grupo IS
  'Ajuste fino DENTRO de la finalidad (fase 3 de la app del cliente). NULL = el consentimiento de toda la finalidad, que es como funcionaba antes. Con grupo, vale solo para ese tipo de aviso.';

-- El UNIQUE viejo era (propietario_id, canal, finalidad) y no dejaba
-- más de una fila por finalidad. Se reemplaza por uno que incluya el
-- grupo. `NULLS NOT DISTINCT` para que siga habiendo UNA sola fila sin
-- grupo por (propietario, canal, finalidad): sin eso, dos filas con
-- grupo NULL serían distintas entre sí y el ON CONFLICT dejaría de
-- funcionar.
-- Se cubren las DOS formas en que ese nombre puede existir —como
-- restricción o como índice suelto— porque las dos impiden guardar más
-- de una fila por finalidad, y la segunda apareció de verdad: en el
-- ambiente de desarrollo, donde dos ramas comparten una base, el índice
-- volvió con el mismo nombre pero sin su restricción.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'crm_consentimientos_propietario_id_canal_finalidad_key'
  ) THEN
    ALTER TABLE crm_consentimientos
      DROP CONSTRAINT crm_consentimientos_propietario_id_canal_finalidad_key;
  END IF;
END $$;

DROP INDEX IF EXISTS crm_consentimientos_propietario_id_canal_finalidad_key;

-- Y EL NOMBRE NUEVO TAMBIEN SE TIRA ANTES DE CREARLO.
--
-- `CREATE UNIQUE INDEX IF NOT EXISTS` mira el NOMBRE, no la definicion:
-- si ya existe un indice asi llamado sobre otras columnas, no hace nada
-- y no se queja. Paso de verdad en la base de desarrollo compartida, y
-- el sintoma fue un «there is no unique or exclusion constraint
-- matching the ON CONFLICT specification» horas despues, lejos de aca.
--
-- Tirarlo y crearlo es barato —la tabla tiene miles de filas, no
-- millones— y deja la definicion que este archivo dice que deja.
DROP INDEX IF EXISTS crm_consentimientos_unico;

CREATE UNIQUE INDEX crm_consentimientos_unico
  ON crm_consentimientos (propietario_id, canal, finalidad, grupo) NULLS NOT DISTINCT;

-- El historial acompaña: sin esto, el registro de quién cambió qué no
-- podría decir de qué interruptor se trataba.
ALTER TABLE crm_consentimiento_historial
  ADD COLUMN IF NOT EXISTS grupo VARCHAR(20);


-- ---------------------------------------------------------------------
-- 7. CAMBIAR EL CORREO
--
-- El correo es LA LLAVE de la app: con él se pide el código de acceso.
-- Cambiarlo sin confirmar el nuevo sería dejar a alguien afuera de su
-- propia cuenta por un dedazo, o —peor— dejar entrar a quien escribió
-- mal el suyo y cayó en una casilla ajena.
--
-- Se reusa `app_cli_codigos`, que ya sabe generar, limitar y bloquear
-- códigos de seis dígitos —y ya tiene `propietario_id`— con UNA columna
-- más: para qué es el código. Un código de cambio de correo NO abre
-- sesión; el `proposito` es lo que lo impide, y lo comprueba el
-- verificador.
--
-- El código se manda a la dirección NUEVA, y por eso la fila se escribe
-- con esa dirección en `email`: es la que hay que probar que existe y
-- que es de quien dice.
-- ---------------------------------------------------------------------
ALTER TABLE app_cli_codigos
  ADD COLUMN IF NOT EXISTS proposito VARCHAR(20) NOT NULL DEFAULT 'entrar'
    CHECK (proposito IN ('entrar', 'cambiar_correo'));

COMMENT ON COLUMN app_cli_codigos.proposito IS
  'Un código de `cambiar_correo` NO abre sesión: lo rechaza `validarCodigo`. Son dos cosas distintas con el mismo formato.';


-- ---------------------------------------------------------------------
-- 8. LOS TIPOS DE AVISO NUEVOS
--
-- Seis: la solicitud recibida, la confirmada, la rechazada, la otra
-- hora propuesta, la solicitud vencida y el código para el correo
-- nuevo.
--
-- Y SE AGREGAN SIN VOLVER A ESCRIBIR LA LISTA. El CHECK de
-- `correos_enviados.tipo` ya va por su tercera copia completa —la 050,
-- la 243, y esta sería la cuarta—, y cada copia es una oportunidad de
-- perder un valor en el camino. Acá se lee la definición que la base
-- tiene y se le agregan los seis: no hay una lista que mantener, así
-- que no hay una lista que pueda divergir.
--
-- Es idempotente (si el valor ya está, no hace nada) y falla fuerte si
-- la forma del CHECK no es la esperada, en vez de dejar la tabla sin
-- restricción.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  nuevos TEXT[] := ARRAY['cita_solicitada', 'cita_confirmada_app',
                         'cita_rechazada_app', 'cita_otra_hora',
                         'solicitud_vencida', 'correo_nuevo_codigo'];
  restricciones TEXT[] := ARRAY['correos_enviados_tipo_check',
                                'notificaciones_tipo_check'];
  tabla     TEXT;
  nombre    TEXT;
  def       TEXT;
  valor     TEXT;
  agregados TEXT;
BEGIN
  FOREACH nombre IN ARRAY restricciones LOOP
    SELECT pg_get_constraintdef(c.oid), c.conrelid::regclass::text
      INTO def, tabla
      FROM pg_constraint c WHERE c.conname = nombre;
    IF def IS NULL THEN
      RAISE EXCEPTION 'No existe la restriccion %: el esquema no es el esperado.', nombre;
    END IF;
    IF position('])::text[])))' IN def) = 0 THEN
      RAISE EXCEPTION 'La restriccion % no tiene la forma esperada: %', nombre, def;
    END IF;

    agregados := '';
    FOREACH valor IN ARRAY nuevos LOOP
      IF position(quote_literal(valor) IN def) = 0 THEN
        agregados := agregados || ', ' || quote_literal(valor) || '::character varying';
      END IF;
    END LOOP;

    IF agregados <> '' THEN
      def := replace(def, '])::text[])))', agregados || '])::text[])))');
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', tabla, nombre);
      EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', tabla, nombre, def);
    END IF;
  END LOOP;

  -- Y SE COMPRUEBA QUE QUEDÓ. Una migración que dice que agregó algo y
  -- no lo agregó es peor que una que falla.
  FOREACH nombre IN ARRAY restricciones LOOP
    SELECT pg_get_constraintdef(c.oid) INTO def FROM pg_constraint c WHERE c.conname = nombre;
    FOREACH valor IN ARRAY nuevos LOOP
      IF position(quote_literal(valor) IN def) = 0 THEN
        RAISE EXCEPTION 'El valor % no quedo en %.', valor, nombre;
      END IF;
    END LOOP;
  END LOOP;
END $$;


COMMENT ON TABLE app_cli_solicitudes_cita IS
  'Una hora retenida mientras recepción decide (fase 3, punto 2). No es una cita: cuando se confirma, nace la cita de verdad y `cita_id` apunta a ella.';
