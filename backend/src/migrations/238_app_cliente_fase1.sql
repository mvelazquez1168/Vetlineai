-- =====================================================================
-- 238 — LA APP DEL CLIENTE, FASE 1: acceso y mascotas
--
-- Las decisiones de esta migración están tomadas en la fase 0
-- (`docs/reportes/app-cliente-fase-0-relevamiento-2026-12-04.md`) y
-- aprobadas en el encabezado del prompt. Acá va el porqué de lo que el
-- esquema hace distinto de lo obvio.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. EL MÓDULO `app_cliente`
--
-- El CHECK y la lista `MODULOS` de `tenantModulos.ts` son espejo: el
-- comentario de ese archivo dice «se toca la migración y esta lista,
-- nunca una sola de las dos». Esta es la mitad de la base.
-- ---------------------------------------------------------------------
ALTER TABLE tenant_modulos DROP CONSTRAINT IF EXISTS tenant_modulos_modulo_check;
ALTER TABLE tenant_modulos ADD CONSTRAINT tenant_modulos_modulo_check
  CHECK (modulo IN ('expediente', 'inventario', 'ventas', 'facturacion', 'crm',
                    'finanzas', 'app_cliente'));


-- ---------------------------------------------------------------------
-- 2. `tenants.slug` — LA DIRECCIÓN DE LA APP
--
-- La app vive en `app.vetlineai.com/c/<slug>`. Hasta hoy la clínica se
-- resolvía SIEMPRE desde el token de Keycloak y no existía ninguna
-- forma de nombrarla en una URL: el único `slug` del esquema era el de
-- `agentes`.
--
-- POR QUÉ UN DISPARADOR Y NO `NOT NULL`.
--
-- Se relevó quién crea clínicas: `registro.routes.ts`,
-- `platform.routes.ts`, `operacion/arranqueMedicavet.ts` y **más de
-- veinte guiones de verificación**, cada uno con su propio
-- `INSERT INTO tenants (...)`. Una columna obligatoria los rompe todos
-- y, peor, la próxima clínica creada desde un lugar nuevo nacería sin
-- dirección y nadie se enteraría hasta que alguien intentara abrirle la
-- app.
--
-- El slug SE DERIVA del nombre: no es un dato que alguien elija. Y lo
-- que se deriva se calcula en un solo lugar. Acá ese lugar es un
-- disparador, que es el único punto por el que pasan los veinticinco
-- `INSERT`.
--
-- SIN `unaccent`: la extensión no está instalada en esta base y pedirla
-- obligaría a un `CREATE EXTENSION` con permisos de superusuario en
-- producción. `translate()` hace el trabajo y es explícito sobre qué
-- letras cubre.
-- ---------------------------------------------------------------------
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS slug VARCHAR(60);

COMMENT ON COLUMN tenants.slug IS
  'Nombre de la clínica en la URL de la app del cliente (app.vetlineai.com/c/<slug>). Derivado del nombre por el disparador tenants_slug_automatico: nadie lo escribe a mano.';

CREATE OR REPLACE FUNCTION slug_desde_nombre(p_nombre TEXT) RETURNS TEXT AS $$
DECLARE
  v TEXT;
BEGIN
  v := lower(coalesce(p_nombre, ''));
  v := translate(v,
        'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
        'aaaaaeeeeiiiiooooouuuuncAAAAAEEEEIIIIOOOOOUUUUNC');
  -- Todo lo que no sea letra o dígito se vuelve un guion, y los guiones
  -- repetidos colapsan. El resultado es lo que se puede escribir en una
  -- barra de direcciones sin que el navegador lo escape.
  v := regexp_replace(v, '[^a-z0-9]+', '-', 'g');
  v := btrim(v, '-');
  -- 50 y no 60: deja margen para el sufijo numérico de la desambiguación.
  v := left(v, 50);
  IF v = '' THEN v := 'clinica'; END IF;
  RETURN v;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

/**
 * El slug libre para esta clínica.
 *
 * Dos clínicas pueden llamarse igual —en esta base hay tres «QA Cobros
 * — Autorecarga» y tres «Clinica Prueba Registro»—, así que el primero
 * se queda con el nombre y los demás llevan sufijo. El `excluir_id`
 * existe para que recalcular el slug de una clínica que ya lo tiene no
 * choque consigo misma.
 */
CREATE OR REPLACE FUNCTION slug_libre(p_nombre TEXT, p_excluir_id UUID)
RETURNS TEXT AS $$
DECLARE
  v_base TEXT := slug_desde_nombre(p_nombre);
  v_intento TEXT := v_base;
  v_n INTEGER := 1;
BEGIN
  WHILE EXISTS (
    SELECT 1 FROM tenants
     WHERE slug = v_intento
       AND (p_excluir_id IS NULL OR id <> p_excluir_id)
  ) LOOP
    v_n := v_n + 1;
    v_intento := v_base || '-' || v_n;
  END LOOP;
  RETURN v_intento;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION tenants_slug_automatico() RETURNS trigger AS $$
BEGIN
  -- Solo si no vino uno. Que alguien pueda fijarlo a mano algún día
  -- (una clínica que pide su propia dirección) no cuesta nada y no es
  -- el camino normal.
  IF NEW.slug IS NULL OR btrim(NEW.slug) = '' THEN
    NEW.slug := slug_libre(NEW.nombre, NEW.id);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tenants_slug_automatico ON tenants;
CREATE TRIGGER tenants_slug_automatico
  BEFORE INSERT ON tenants
  FOR EACH ROW EXECUTE FUNCTION tenants_slug_automatico();

-- Las clínicas que ya existen. `creado_en` ordena para que, entre dos
-- homónimas, la más vieja se quede con el slug sin sufijo: es la que
-- probablemente ya tenga datos.
DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN SELECT id, nombre FROM tenants WHERE slug IS NULL ORDER BY creado_en LOOP
    UPDATE tenants SET slug = slug_libre(f.nombre, f.id) WHERE id = f.id;
  END LOOP;
END $$;

-- ÚNICO, que es el punto: el slug resuelve una clínica y una sola.
CREATE UNIQUE INDEX IF NOT EXISTS tenants_slug_unico ON tenants (slug);


-- ---------------------------------------------------------------------
-- 3. LA CLÍNICA DE DEMOSTRACIÓN, MARCADA
--
-- «Clinica Demo Vetline» es la del prompt 21c, cargada en producción con
-- los datos anonimizados de Medicavet. El bloqueo de correos del punto 8
-- depende de `es_demostracion`, así que la marca tiene que existir antes
-- de que el bloqueo rija.
--
-- POR ID Y NO POR NOMBRE: un nombre se edita desde la pantalla de
-- configuración, y un `WHERE nombre = '...'` que un día no coincide deja
-- a una clínica de demostración mandando correos a direcciones
-- anonimizadas que podrían existir de verdad.
--
-- En la base LOCAL este UPDATE no toca nada (esa clínica no está) y la
-- marcada es otra: es correcto, cada ambiente tiene su demostración.
-- ---------------------------------------------------------------------
UPDATE tenants SET es_demostracion = true
 WHERE id = '8e2ce86d-dc24-4571-898f-d4d0b99e927b';


-- ---------------------------------------------------------------------
-- 4. EL MÓDULO ENCENDIDO EN LAS CLÍNICAS DE DEMOSTRACIÓN
--
-- El prompt pide encendido en la Clínica Demo Vetline y **apagado en
-- Medicavet**. Se escribe como «las clínicas de demostración» y no como
-- un id, para que el ambiente local —donde la demostración es otra
-- clínica— quede igual de probable sin un paso manual.
--
-- Medicavet no es de demostración, así que no entra. Ninguna otra
-- clínica real tampoco.
--
-- NO ARRASTRA OTROS MÓDULOS a propósito: `cambiarModulo()` arrastra en
-- cascada cuando lo pide una persona, y una migración no es una persona.
-- ---------------------------------------------------------------------
INSERT INTO tenant_modulos (tenant_id, modulo, estado, habilitado_en)
SELECT id, 'app_cliente', 'habilitado', now() FROM tenants WHERE es_demostracion
ON CONFLICT (tenant_id, modulo) DO NOTHING;


-- ---------------------------------------------------------------------
-- 5. EL CÓDIGO DE ACCESO
--
-- Seis dígitos que vencen en diez minutos. **El código no se guarda**:
-- se guarda su SHA-256, igual que el token del certificado de vacunas y
-- el de la firma a distancia. Quien lea la base no puede entrar como un
-- cliente.
--
-- `propietario_id` ES NULO cuando el correo no corresponde a ningún
-- cliente, Y LA FILA SE ESCRIBE IGUAL. Eso no es un descuido: los topes
-- («5 códigos por correo por hora») se cuentan sobre esta tabla, y si
-- los correos desconocidos no dejaran fila, alguien podría probar mil
-- direcciones por hora sin tope para averiguar quién es cliente de la
-- clínica — exactamente lo que el punto 2 del prompt existe para evitar.
--
-- POR QUÉ LOS TOPES NO VIVEN EN MEMORIA: el backend se reinicia. Un
-- contador en memoria se vacía con cada despliegue, y el despliegue es
-- justo el momento en que nadie está mirando.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_codigos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  -- Nulo = el correo no es de nadie en esta clínica. Ver arriba.
  propietario_id UUID REFERENCES propietarios(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  -- Minúsculas y sin espacios: es la forma con la que se compara, y
  -- tenerla normalizada acá evita que el tope dependa de cómo escribió
  -- el correo quien lo tipeó.
  email VARCHAR(200) NOT NULL,
  codigo_hash CHAR(64) NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  vence_en TIMESTAMPTZ NOT NULL,
  intentos SMALLINT NOT NULL DEFAULT 0,
  usado_en TIMESTAMPTZ,
  -- Cuándo se bloqueó por intentos fallidos. La espera de 15 minutos se
  -- mide desde acá, no desde `creado_en`: el que falla cinco veces
  -- espera desde su último intento.
  bloqueado_en TIMESTAMPTZ,
  ip VARCHAR(64)
);

-- El índice del tope por hora y del «¿hay un código vivo para este
-- correo?». Los dos preguntan por (clínica, correo, cuándo).
CREATE INDEX IF NOT EXISTS app_cli_codigos_email_idx
  ON app_cli_codigos (tenant_id, email, creado_en DESC);

ALTER TABLE app_cli_codigos ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_codigos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_codigos_tenant ON app_cli_codigos;
CREATE POLICY app_cli_codigos_tenant ON app_cli_codigos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE app_cli_codigos IS
  'Los códigos de 6 dígitos de la app del cliente. Guarda el SHA-256, nunca el código. La fila se escribe también cuando el correo no es de ningún cliente: si no, los topes no cubrirían el sondeo de direcciones.';


-- ---------------------------------------------------------------------
-- 6. LA SESIÓN DEL CLIENTE
--
-- Token opaco de 32 bytes, guardado hasheado, NO un JWT. La diferencia
-- que importa: «cerrar sesión» es una fila, no esperar a que expire
-- algo que ya se emitió. Y treinta días de sesión en un teléfono es
-- demasiado tiempo como para no poder cortarla.
--
-- `propietario_id` ES LA IDENTIDAD. El cliente no es una persona de la
-- clínica y no tiene fila en `personas`: no tiene roles, no tiene
-- permisos, y no hay ningún camino por el que pueda obtenerlos.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_sesiones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  token_hash CHAR(64) NOT NULL UNIQUE,
  creada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  vence_en TIMESTAMPTZ NOT NULL,
  ultimo_uso_en TIMESTAMPTZ,
  cerrada_en TIMESTAMPTZ,
  -- Para que el cliente pueda reconocer sus dispositivos cuando la
  -- fase 3 traiga «Mi cuenta». Recortado: no es un registro de rastreo.
  agente VARCHAR(200)
);

CREATE INDEX IF NOT EXISTS app_cli_sesiones_propietario_idx
  ON app_cli_sesiones (propietario_id, creada_en DESC);

ALTER TABLE app_cli_sesiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_sesiones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_sesiones_tenant ON app_cli_sesiones;
CREATE POLICY app_cli_sesiones_tenant ON app_cli_sesiones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE app_cli_sesiones IS
  'Sesiones de la app del cliente: 30 días, token opaco guardado hasheado. Un cliente NO es una persona de la clínica — acá no hay rol ni permiso que obtener.';


-- ---------------------------------------------------------------------
-- 7. LOS TÉRMINOS QUE REDACTA LA CLÍNICA, Y QUIÉN LOS ACEPTÓ
--
-- Mismo modelo que `documentos_legales` (migración 006), que resuelve
-- este problema a nivel plataforma: tipo, contenido, versión, vigencia.
-- La diferencia es que acá hay `tenant_id` —los redacta cada clínica— y
-- que el resumen se guarda aparte del texto completo, porque la pantalla
-- 2 muestra el resumen y enlaza el texto.
--
-- LA VERSIÓN LA LLEVA LA BASE Y NO LA PANTALLA: quien publica una
-- versión nueva no tiene que acordarse del número. Y el número es lo
-- que decide si un cliente tiene que volver a aceptar.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_terminos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  version INTEGER NOT NULL,
  -- Los cuatro puntos del resumen que ve el cliente, uno por línea.
  resumen TEXT NOT NULL,
  terminos TEXT NOT NULL,
  privacidad TEXT NOT NULL,
  vigente_desde DATE NOT NULL,
  publicado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  publicado_por UUID REFERENCES personas(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  -- Un borrador no obliga a nadie a aceptar nada. Publicar es el acto
  -- que hace que la app pida la aceptación de nuevo.
  publicado BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (tenant_id, version)
);

CREATE INDEX IF NOT EXISTS app_cli_terminos_vigente_idx
  ON app_cli_terminos (tenant_id, version DESC) WHERE publicado;

ALTER TABLE app_cli_terminos ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_terminos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_terminos_tenant ON app_cli_terminos;
CREATE POLICY app_cli_terminos_tenant ON app_cli_terminos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE app_cli_terminos IS
  'Términos y política de privacidad de la app, redactados por cada clínica. Una fila por versión; publicar una versión nueva hace que la app vuelva a pedir la aceptación.';

CREATE TABLE IF NOT EXISTS app_cli_aceptaciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  terminos_id UUID NOT NULL REFERENCES app_cli_terminos(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  -- La versión, repetida acá a propósito y no leída por la FK: es el
  -- dato que hay que poder mostrar dentro de dos años, cuando el texto
  -- de esa versión ya no esté. No es una copia que pueda divergir — la
  -- fila de aceptación no se edita nunca.
  version INTEGER NOT NULL,
  aceptado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip VARCHAR(64),
  UNIQUE (propietario_id, terminos_id)
);

ALTER TABLE app_cli_aceptaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_cli_aceptaciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_cli_aceptaciones_tenant ON app_cli_aceptaciones;
CREATE POLICY app_cli_aceptaciones_tenant ON app_cli_aceptaciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE app_cli_aceptaciones IS
  'Quién aceptó los términos de la app, qué versión y cuándo. No se edita ni se borra: es la constancia.';


-- ---------------------------------------------------------------------
-- 8. LA LISTA DE DIRECCIONES DE PRUEBA
--
-- La ÚNICA excepción al bloqueo de correos de una clínica de
-- demostración, y solo para el código de acceso. Es de PLATAFORMA —sin
-- `tenant_id`— porque es una decisión nuestra sobre a qué casillas
-- nuestras puede llegar un correo de una clínica de mentira, no una
-- decisión de la clínica.
--
-- Sin RLS, igual que `documentos_legales` y `paises`: no pertenece a
-- ningún tenant y la escribe el panel de plataforma.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_cli_correos_prueba (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(200) NOT NULL UNIQUE,
  nota VARCHAR(200),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  creado_por UUID REFERENCES staff_plataforma(id) ON DELETE SET NULL
);

COMMENT ON TABLE app_cli_correos_prueba IS
  'Direcciones a las que SÍ puede llegar el código de acceso de una clínica de demostración. Única excepción al bloqueo de correos de esas clínicas, y solo para ese correo.';

INSERT INTO app_cli_correos_prueba (email, nota)
VALUES ('vamzz2026@gmail.com', 'Miguel — prueba de la app del cliente (fase 1)')
ON CONFLICT (email) DO NOTHING;


-- ---------------------------------------------------------------------
-- 9. LA FOTO DE LA MASCOTA
--
-- No existía: `pacientes` no tenía ninguna columna de foto y no había
-- una sola mención en el backend.
--
-- Se guarda la CLAVE del almacenamiento, no una URL. Es la lección de
-- `tenants.logo_url`, que guardó las dos cosas en momentos distintos y
-- necesitó `claveLogoDesdeValorGuardado()` para convivir con su propio
-- pasado.
--
-- Y va al ámbito PRIVADO del almacenamiento: la foto de la mascota de
-- un cliente es un dato personal, no un logo. El ámbito público existe
-- para lo que un cliente de correo tiene que poder cargar sin sesión.
-- ---------------------------------------------------------------------
ALTER TABLE pacientes ADD COLUMN IF NOT EXISTS foto_clave VARCHAR(300);
ALTER TABLE pacientes ADD COLUMN IF NOT EXISTS foto_actualizada_en TIMESTAMPTZ;

COMMENT ON COLUMN pacientes.foto_clave IS
  'Clave del objeto en el almacenamiento PRIVADO (no una URL). La sube el cliente desde la app o la clínica desde la ficha; se sirve por un endpoint con sesión, nunca por URL directa.';


-- ---------------------------------------------------------------------
-- 10. EL QR DEL CARNÉ, REVOCABLE
--
-- El certificado de vacunas ya tenía token hasheado y página pública
-- (migración 174), pero NO había forma de cortar un enlace que ya
-- circuló. Con el carné en manos del cliente eso deja de ser un detalle:
-- el prompt pide poder revocarlo desde la ficha de la clínica.
--
-- El disparador de inmutabilidad de la 174 es
-- `BEFORE UPDATE OF paciente_id, huella, contenido, token_hash,
-- emitido_en`, así que estas dos columnas se pueden escribir sin
-- tocarlo: el certificado sigue siendo inmutable en lo que dice, y lo
-- que cambia es si su enlace sirve.
-- ---------------------------------------------------------------------
ALTER TABLE exp_certificados_vacunas ADD COLUMN IF NOT EXISTS revocado_en TIMESTAMPTZ;
ALTER TABLE exp_certificados_vacunas ADD COLUMN IF NOT EXISTS revocado_por UUID
  REFERENCES personas(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

COMMENT ON COLUMN exp_certificados_vacunas.revocado_en IS
  'Cuándo se cortó el enlace del QR. El certificado NO se borra —es un documento emitido— y la página pública deja de mostrarlo.';


-- ---------------------------------------------------------------------
-- 11. EL TIPO DE CORREO NUEVO
--
-- `codigo_acceso_app`. El CHECK de `correos_enviados.tipo` ya se olvidó
-- dos veces (migración 050 y la del 15a) y el síntoma siempre es el
-- mismo: el correo se arma, sale, y el INSERT del registro falla
-- después. O sea que el cliente recibe el código y el sistema cree que
-- no lo mandó.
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
    'resumen_preventivos',
    -- El de esta fase.
    'codigo_acceso_app'
  ));

-- Y el motivo, para cuando el envío se frena por ser una clínica de
-- demostración: `correos_enviados.error` ya existe y es donde va, con el
-- resultado en 'fallido'. No hace falta un estado nuevo — un correo que
-- no salió es un correo que no salió, y el motivo lo explica.
