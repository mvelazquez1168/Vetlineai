-- ---------------------------------------------------------------------
-- 191 — PAQUETES PREPAGADOS Y REFERIDOS (prompt 15b)
--
-- Dos programas que comparten una idea: el cliente paga o trae algo
-- ANTES de recibir el servicio, y el sistema le debe eso hasta que lo
-- entregue. Los dos son un PASIVO de la clínica, y esta migración está
-- escrita alrededor de eso.
--
-- ---------------------------------------------------------------------
-- LO QUE NO SE CREA, Y POR QUÉ
-- ---------------------------------------------------------------------
--
-- · NINGÚN MECANISMO DE SALDO A FAVOR NUEVO. El crédito a favor del
--   referido es un `vta_anticipos` con `sesion_id` nulo: la caja ya sabe
--   aplicar «anticipo» como medio interno, ya verifica que el cliente
--   tenga ese saldo y ya lo descuenta —el 08b cerró ese defecto—. Un
--   segundo saldo a favor sería un segundo lugar donde mirar cuánto se
--   le debe a un cliente, y el día que difieran nadie sabría cuál vale.
--   Lo único que le falta a `vta_anticipos` es el VENCIMIENTO, y se
--   agrega abajo.
-- · NINGUNA COLUMNA EN `vta_cargos`. El vínculo del consumo con su cargo
--   vive en `fid_paquete_consumos.cargo_id`: una columna más en la tabla
--   más caliente del sistema para algo que se consulta por el otro lado
--   no se paga.
-- · NINGUNA TABLA DE «INGRESO RECONOCIDO». Se deriva de los consumos,
--   que ya guardan su valor de referencia.
-- ---------------------------------------------------------------------

-- =====================================================================
-- 1. LAS CATEGORÍAS DE PAQUETE (§A1: «lista editable»)
-- =====================================================================

CREATE TABLE IF NOT EXISTS fid_paquete_categorias (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE
              DEFERRABLE INITIALLY DEFERRED,
  clave     VARCHAR(32) NOT NULL,
  etiqueta  VARCHAR(60) NOT NULL,
  activa    BOOLEAN NOT NULL DEFAULT true,
  orden     SMALLINT NOT NULL DEFAULT 100
);
CREATE UNIQUE INDEX IF NOT EXISTS fid_paquete_categorias_plataforma
  ON fid_paquete_categorias (clave) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS fid_paquete_categorias_tenant
  ON fid_paquete_categorias (tenant_id, clave) WHERE tenant_id IS NOT NULL;
ALTER TABLE fid_paquete_categorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_paquete_categorias FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_paquete_categorias_tenant ON fid_paquete_categorias;
CREATE POLICY fid_paquete_categorias_tenant ON fid_paquete_categorias
  USING (tenant_id IS NULL OR tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

INSERT INTO fid_paquete_categorias (tenant_id, clave, etiqueta, orden) VALUES
  (NULL, 'grooming',    'Grooming',    10),
  (NULL, 'preventivo',  'Preventivo',  20),
  (NULL, 'healthcheck', 'Healthcheck', 30),
  (NULL, 'dental',      'Dental',      40),
  (NULL, 'cachorro',    'Cachorro',    50),
  (NULL, 'senior',      'Senior',      60),
  (NULL, 'otra',        'Otra',        99)
ON CONFLICT DO NOTHING;

-- =====================================================================
-- 2. LAS PLANTILLAS, CON VERSIONES (§A1)
-- =====================================================================

-- ---------------------------------------------------------------------
-- UNA VERSIÓN ES UNA FILA, Y LOS PAQUETES VENDIDOS APUNTAN A LA SUYA.
--
-- «Un cambio de precio o componentes crea una versión nueva; los
-- paquetes ya vendidos conservan las condiciones con que se compraron».
-- Es la única forma de que un paquete vendido en marzo no cambie de
-- contenido en abril, y es también lo que hace que la rentabilidad por
-- plantilla se pueda comparar en el tiempo.
--
-- `codigo` identifica la familia y `version` la fila. El índice parcial
-- garantiza UNA vigente por código: la que se vende hoy.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fid_paquete_plantillas (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  codigo          VARCHAR(32) NOT NULL,
  version         SMALLINT NOT NULL DEFAULT 1,
  vigente         BOOLEAN NOT NULL DEFAULT true,
  nombre          VARCHAR(120) NOT NULL,
  descripcion     TEXT,
  categoria       VARCHAR(32) NOT NULL DEFAULT 'otra',
  color           VARCHAR(16),

  -- PRECIO. `precio` es lo que se cobra; `descuento_pct` existe cuando
  -- el precio se calculó como «la suma de los componentes menos un
  -- porcentaje», y se guarda para poder mostrar el ahorro.
  precio          NUMERIC(14, 2) NOT NULL CHECK (precio >= 0),
  descuento_pct   NUMERIC(5, 2) CHECK (descuento_pct IS NULL OR (descuento_pct >= 0 AND descuento_pct <= 100)),
  -- El margen quedó debajo del mínimo de la política y la dirección lo
  -- autorizó. Sin esto, el margen mínimo del 04 sería una sugerencia.
  margen_autorizado_por UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  margen_autorizado_en  TIMESTAMPTZ,

  -- A QUIÉN APLICA.
  alcance         VARCHAR(16) NOT NULL DEFAULT 'una_mascota'
                    CHECK (alcance IN ('una_mascota', 'compartido', 'cualquier_mascota')),
  -- Las restricciones, juntas y en jsonb porque son opcionales y de
  -- formas distintas: especies, edad mínima y máxima, etapa de vida,
  -- peso mínimo y máximo. Seis columnas nulas en la mayoría de las
  -- plantillas no dicen más que esto.
  restricciones   JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- VIGENCIA.
  vigencia_dias   INTEGER NOT NULL DEFAULT 180 CHECK (vigencia_dias > 0),
  vigencia_desde  VARCHAR(16) NOT NULL DEFAULT 'compra'
                    CHECK (vigencia_desde IN ('compra', 'primer_uso')),
  -- AL VENCER: se pierde, se convierte en crédito (total o parcial) o
  -- hay gracia.
  al_vencer       VARCHAR(16) NOT NULL DEFAULT 'se_pierde'
                    CHECK (al_vencer IN ('se_pierde', 'credito', 'gracia')),
  al_vencer_pct   NUMERIC(5, 2) CHECK (al_vencer_pct IS NULL OR (al_vencer_pct >= 0 AND al_vencer_pct <= 100)),
  gracia_dias     INTEGER CHECK (gracia_dias IS NULL OR gracia_dias >= 0),

  -- BENEFICIOS MIENTRAS ESTÉ VIGENTE (§A1), en jsonb: una lista de
  -- {linea|servicioId|familiaId, porcentaje}.
  beneficios      JSONB NOT NULL DEFAULT '[]'::jsonb,

  -- REGLAS DE VENTA.
  activa          BOOLEAN NOT NULL DEFAULT true,
  venta_desde     DATE,
  venta_hasta     DATE,
  cupo_maximo     INTEGER CHECK (cupo_maximo IS NULL OR cupo_maximo > 0),
  vender_en_atencion BOOLEAN NOT NULL DEFAULT true,
  permite_congelar   BOOLEAN NOT NULL DEFAULT true,
  permite_transferir BOOLEAN NOT NULL DEFAULT false,
  cancelacion       VARCHAR(16) NOT NULL DEFAULT 'con_cargo'
                    CHECK (cancelacion IN ('sin_reembolso', 'con_cargo', 'completo')),
  cancelacion_cargo_pct NUMERIC(5, 2) NOT NULL DEFAULT 10
                    CHECK (cancelacion_cargo_pct >= 0 AND cancelacion_cargo_pct <= 100),

  -- FACTURACIÓN. El momento es de la clínica y la pantalla le dice que
  -- lo confirme con su contador: las dos opciones son defendibles y la
  -- consecuencia fiscal no la decide un sistema.
  factura_al      VARCHAR(16) NOT NULL DEFAULT 'vender'
                    CHECK (factura_al IN ('vender', 'consumir')),
  codigo_cabys    VARCHAR(16),
  codigo_tarifa_iva VARCHAR(4),
  linea_negocio   VARCHAR(32) REFERENCES lineas_negocio(codigo)
                    DEFERRABLE INITIALLY DEFERRED,

  creado_por      UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, codigo, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS fid_plantillas_una_vigente
  ON fid_paquete_plantillas (tenant_id, codigo) WHERE vigente;
ALTER TABLE fid_paquete_plantillas ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_paquete_plantillas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_plantillas_tenant ON fid_paquete_plantillas;
CREATE POLICY fid_plantillas_tenant ON fid_paquete_plantillas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- LOS COMPONENTES: QUÉ CUBRE CADA LÍNEA.
--
-- Tres formas, y el CHECK las hace excluyentes: un producto concreto, un
-- servicio concreto, o CUALQUIERA DE UN GRUPO. El grupo es lo que
-- permite «cualquier vacuna de esta lista» y «el baño del tamaño que
-- corresponda», que es el pedido textual del prompt y lo que hace que el
-- paquete sea paramétrico de verdad.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fid_paquete_componentes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  plantilla_id    UUID NOT NULL REFERENCES fid_paquete_plantillas(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  orden           SMALLINT NOT NULL DEFAULT 1,
  etiqueta        VARCHAR(120) NOT NULL,
  presentacion_id UUID REFERENCES inv_presentaciones(id) ON DELETE RESTRICT
                    DEFERRABLE INITIALLY DEFERRED,
  servicio_id     UUID REFERENCES inv_servicios(id) ON DELETE RESTRICT
                    DEFERRABLE INITIALLY DEFERRED,
  -- El grupo: {"servicios": [...], "presentaciones": [...]}. Cuando
  -- viene, el componente cubre cualquiera de esos.
  grupo           JSONB,
  CONSTRAINT fid_componente_una_forma CHECK (
    (presentacion_id IS NOT NULL)::int + (servicio_id IS NOT NULL)::int
    + (grupo IS NOT NULL)::int = 1
  ),
  cantidad        NUMERIC(10, 2) NOT NULL CHECK (cantidad > 0),
  intervalo_min_dias INTEGER CHECK (intervalo_min_dias IS NULL OR intervalo_min_dias >= 0),
  -- El calendario sugerido: {"tipo":"edad_semanas","valores":[8,12,16]}
  -- o {"tipo":"cada_dias","valor":30}. Genera los recordatorios.
  calendario      JSONB,
  -- EL VALOR DE REFERENCIA POR UNIDAD es la pieza contable del paquete:
  -- con él se reconoce el ingreso al consumir y se calcula el reembolso.
  -- Por omisión, el precio de lista prorrateado con el descuento; se
  -- puede editar, y por eso es una columna y no un cálculo.
  valor_referencia NUMERIC(14, 2) NOT NULL CHECK (valor_referencia >= 0),
  codigo_cabys    VARCHAR(16),
  codigo_tarifa_iva VARCHAR(4)
);
ALTER TABLE fid_paquete_componentes ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_paquete_componentes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_componentes_tenant ON fid_paquete_componentes;
CREATE POLICY fid_componentes_tenant ON fid_paquete_componentes
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 3. LOS PAQUETES VENDIDOS Y SU SALDO (§A2)
-- =====================================================================

CREATE TABLE IF NOT EXISTS fid_paquetes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  plantilla_id    UUID NOT NULL REFERENCES fid_paquete_plantillas(id) ON DELETE RESTRICT
                    DEFERRABLE INITIALLY DEFERRED,
  propietario_id  UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  -- NULO cuando el paquete es del cliente y no de una mascota: es el
  -- alcance «compartido» o «cualquier mascota» de la plantilla.
  paciente_id     UUID REFERENCES pacientes(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  precio_cobrado  NUMERIC(14, 2) NOT NULL CHECK (precio_cobrado >= 0),
  cargo_id        UUID REFERENCES vta_cargos(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  estado          VARCHAR(16) NOT NULL DEFAULT 'vigente' CHECK (estado IN (
                    'vigente', 'agotado', 'vencido', 'congelado', 'cancelado'
                  )),
  comprado_en     DATE NOT NULL DEFAULT CURRENT_DATE,
  primer_uso_en   DATE,
  vence_en        DATE NOT NULL,
  congelado_desde DATE,
  -- LAS CONDICIONES CON LAS QUE SE COMPRÓ, congeladas. La versión de la
  -- plantilla ya las conserva; esto guarda además lo que se resolvió al
  -- vender (el tamaño de la mascota para el baño, por ejemplo).
  condiciones     JSONB NOT NULL DEFAULT '{}'::jsonb,
  vendido_por     UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fid_paquetes_cliente
  ON fid_paquetes (tenant_id, propietario_id) WHERE estado IN ('vigente', 'congelado');
CREATE INDEX IF NOT EXISTS fid_paquetes_por_vencer
  ON fid_paquetes (tenant_id, vence_en) WHERE estado = 'vigente';
ALTER TABLE fid_paquetes ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_paquetes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_paquetes_tenant ON fid_paquetes;
CREATE POLICY fid_paquetes_tenant ON fid_paquetes
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- EL SALDO ES UNA FILA POR COMPONENTE, Y LA BASE LO CUIDA.
--
-- `usado <= total` es un CHECK, no una validación del código: el
-- consumo de un paquete pasa por la caja y por la atención, y una regla
-- de stock que viva solo en TypeScript se saltea el día que alguien
-- agregue un tercer camino. Es la misma decisión que el inventario tomó
-- con sus triggers.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fid_paquete_saldos (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  paquete_id      UUID NOT NULL REFERENCES fid_paquetes(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  componente_id   UUID NOT NULL REFERENCES fid_paquete_componentes(id) ON DELETE RESTRICT
                    DEFERRABLE INITIALLY DEFERRED,
  total           NUMERIC(10, 2) NOT NULL CHECK (total > 0),
  usado           NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (usado >= 0),
  valor_referencia NUMERIC(14, 2) NOT NULL,
  ultimo_uso_en   DATE,
  CONSTRAINT fid_saldo_no_sobregira CHECK (usado <= total),
  UNIQUE (paquete_id, componente_id)
);
ALTER TABLE fid_paquete_saldos ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_paquete_saldos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_saldos_tenant ON fid_paquete_saldos;
CREATE POLICY fid_saldos_tenant ON fid_paquete_saldos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- CADA CONSUMO, CON SU VALOR RECONOCIDO.
--
-- Es el libro del que sale todo lo contable del §A7: el pasivo es lo
-- cobrado menos lo reconocido, y el ingreso por consumo es la suma de
-- `valor_reconocido`. Por eso el valor se CONGELA acá y no se recalcula
-- desde la plantilla: si la plantilla cambia de precio, lo ya reconocido
-- no cambia.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fid_paquete_consumos (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  paquete_id      UUID NOT NULL REFERENCES fid_paquetes(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  componente_id   UUID NOT NULL REFERENCES fid_paquete_componentes(id) ON DELETE RESTRICT
                    DEFERRABLE INITIALLY DEFERRED,
  -- El cargo a ₡0 que quedó en la cuenta. El vínculo vive acá y no en
  -- `vta_cargos`.
  cargo_id        UUID REFERENCES vta_cargos(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  paciente_id     UUID REFERENCES pacientes(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  atencion_id     UUID REFERENCES atenciones(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  cantidad        NUMERIC(10, 2) NOT NULL CHECK (cantidad > 0),
  valor_reconocido NUMERIC(14, 2) NOT NULL CHECK (valor_reconocido >= 0),
  -- Qué se entregó de verdad: con un componente de grupo, cuál de los
  -- del grupo se usó.
  presentacion_id UUID REFERENCES inv_presentaciones(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  servicio_id     UUID REFERENCES inv_servicios(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  autorizado_por  UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  autorizacion_motivo VARCHAR(160),
  creado_por      UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fid_consumos_cargo ON fid_paquete_consumos (cargo_id);
CREATE INDEX IF NOT EXISTS fid_consumos_paquete ON fid_paquete_consumos (paquete_id, creado_en);
ALTER TABLE fid_paquete_consumos ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_paquete_consumos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_consumos_tenant ON fid_paquete_consumos;
CREATE POLICY fid_consumos_tenant ON fid_paquete_consumos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- Las operaciones sobre un paquete vendido (§A5), con su motivo. Es un
-- libro de asientos: nada se edita, todo se agrega.
CREATE TABLE IF NOT EXISTS fid_paquete_operaciones (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  paquete_id  UUID NOT NULL REFERENCES fid_paquetes(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  tipo        VARCHAR(16) NOT NULL CHECK (tipo IN (
                'congelar', 'reactivar', 'extender', 'transferir', 'cancelar', 'ajustar', 'vencer'
              )),
  motivo      VARCHAR(200) NOT NULL,
  datos       JSONB NOT NULL DEFAULT '{}'::jsonb,
  persona_id  UUID REFERENCES personas(id) ON DELETE SET NULL
                DEFERRABLE INITIALLY DEFERRED,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE fid_paquete_operaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_paquete_operaciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_operaciones_tenant ON fid_paquete_operaciones;
CREATE POLICY fid_operaciones_tenant ON fid_paquete_operaciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 4. REFERIDOS (§B)
-- =====================================================================

CREATE TABLE IF NOT EXISTS fid_referidos_config (
  tenant_id        UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE
                     DEFERRABLE INITIALLY DEFERRED,
  activo           BOOLEAN NOT NULL DEFAULT false,
  -- Los dos beneficios, cada uno {tipo, monto|porcentaje|servicioId}.
  -- `tipo` ∈ credito | descuento | servicio_gratis | sesion_extra | ninguno.
  beneficio_refiere JSONB NOT NULL DEFAULT '{"tipo":"credito","monto":10000}'::jsonb,
  beneficio_referido JSONB NOT NULL DEFAULT '{"tipo":"descuento","porcentaje":20}'::jsonb,
  -- La condición para calificar: primera visita pagada, con monto
  -- mínimo opcional, dentro de N días del registro del código.
  monto_minimo     NUMERIC(14, 2),
  dias_para_calificar INTEGER NOT NULL DEFAULT 90 CHECK (dias_para_calificar > 0),
  beneficio_vence_dias INTEGER NOT NULL DEFAULT 180 CHECK (beneficio_vence_dias > 0),
  tope_anual       INTEGER NOT NULL DEFAULT 10 CHECK (tope_anual > 0),
  -- Si dos clientes comparten teléfono o dirección, ¿se rechaza?
  rechazar_mismo_contacto BOOLEAN NOT NULL DEFAULT true,
  texto_para_compartir TEXT,
  actualizado_por  UUID REFERENCES personas(id) ON DELETE SET NULL
                     DEFERRABLE INITIALLY DEFERRED,
  actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE fid_referidos_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_referidos_config FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_referidos_config_tenant ON fid_referidos_config;
CREATE POLICY fid_referidos_config_tenant ON fid_referidos_config
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- EL CÓDIGO DE CADA CLIENTE.
--
-- Único por clínica y estable: es lo que el cliente comparte. Se genera
-- con su nombre y cuatro dígitos (LAURA-4821) y se guarda; regenerarlo
-- al vuelo haría que el código que alguien compartió por WhatsApp
-- dejara de existir.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fid_codigos_referido (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  codigo         VARCHAR(32) NOT NULL,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, codigo),
  UNIQUE (tenant_id, propietario_id)
);
ALTER TABLE fid_codigos_referido ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_codigos_referido FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_codigos_tenant ON fid_codigos_referido;
-- LECTURA SIN ALCANCE PARA LA PÁGINA PÚBLICA, igual que `pub_tokens`
-- del 15a: el enlace del referido se abre sin sesión y el tenant se
-- resuelve desde el código.
CREATE POLICY fid_codigos_tenant ON fid_codigos_referido
  USING (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)::uuid
  )
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

CREATE TABLE IF NOT EXISTS fid_referidos (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  quien_refiere_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  referido_id     UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  codigo          VARCHAR(32) NOT NULL,
  estado          VARCHAR(16) NOT NULL DEFAULT 'pendiente' CHECK (estado IN (
                    'pendiente', 'calificado', 'premiado', 'vencido', 'rechazado'
                  )),
  motivo_rechazo  VARCHAR(160),
  registrado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  califica_hasta  DATE NOT NULL,
  calificado_en   TIMESTAMPTZ,
  premiado_en     TIMESTAMPTZ,
  -- La venta que lo calificó: es la prueba, y es lo que permite medir
  -- cuánto generó cada referido.
  cobro_id        UUID REFERENCES vta_cobros(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  -- NADIE SE REFIERE A SÍ MISMO, y lo impide la base.
  CONSTRAINT fid_referido_no_es_el_mismo CHECK (quien_refiere_id <> referido_id),
  -- UN CLIENTE SE REFIERE UNA SOLA VEZ: el beneficio se otorga una vez
  -- por referido, y este UNIQUE es lo que lo garantiza aunque dos
  -- pantallas lo intenten a la vez.
  UNIQUE (tenant_id, referido_id)
);
ALTER TABLE fid_referidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_referidos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_referidos_tenant ON fid_referidos;
CREATE POLICY fid_referidos_tenant ON fid_referidos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- LOS BENEFICIOS OTORGADOS.
--
-- El crédito a favor NO vive acá: vive en `vta_anticipos`, que es donde
-- la caja ya sabe buscarlo. Esta tabla guarda el beneficio como
-- DERECHO —con su tipo, su vencimiento y su estado— y, cuando es
-- crédito, apunta al anticipo que lo materializa.
--
-- Los descuentos y los servicios gratis sí viven acá hasta que caja los
-- aplique: no son plata, son una promesa sobre un cobro futuro.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fid_beneficios (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  referido_id    UUID REFERENCES fid_referidos(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  rol            VARCHAR(16) NOT NULL CHECK (rol IN ('refiere', 'referido')),
  tipo           VARCHAR(20) NOT NULL CHECK (tipo IN (
                   'credito', 'descuento', 'servicio_gratis', 'sesion_extra'
                 )),
  monto          NUMERIC(14, 2),
  porcentaje     NUMERIC(5, 2),
  servicio_id    UUID REFERENCES inv_servicios(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  linea_negocio  VARCHAR(32) REFERENCES lineas_negocio(codigo)
                   DEFERRABLE INITIALLY DEFERRED,
  paquete_id     UUID REFERENCES fid_paquetes(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  anticipo_id    UUID REFERENCES vta_anticipos(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  estado         VARCHAR(16) NOT NULL DEFAULT 'pendiente' CHECK (estado IN (
                   'pendiente', 'aplicado', 'vencido'
                 )),
  vence_en       DATE,
  aplicado_en    TIMESTAMPTZ,
  cargo_id       UUID REFERENCES vta_cargos(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fid_beneficios_pendientes
  ON fid_beneficios (tenant_id, propietario_id) WHERE estado = 'pendiente';
ALTER TABLE fid_beneficios ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_beneficios FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_beneficios_tenant ON fid_beneficios;
CREATE POLICY fid_beneficios_tenant ON fid_beneficios
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 5. EL VENCIMIENTO DEL SALDO A FAVOR
-- =====================================================================

-- ---------------------------------------------------------------------
-- `vta_anticipos` NO TENÍA VENCIMIENTO, y el crédito del referido lo
-- necesita: «vencimiento del beneficio otorgado» (§B1).
--
-- Se agrega NULLABLE a propósito: un anticipo que el cliente entregó en
-- efectivo **no vence** —es su plata— y seguirá con `vence_en` nulo. Lo
-- que vence es un beneficio que la clínica regaló.
--
-- Y se agrega el estado `vencido` al CHECK, con el bloque de siempre:
-- el CHECK es cerrado y es la quinta vez que se queda corto.
-- ---------------------------------------------------------------------
ALTER TABLE vta_anticipos ADD COLUMN IF NOT EXISTS vence_en DATE;

DO $$
DECLARE
  valores TEXT;
BEGIN
  SELECT string_agg(quote_literal(v), ', ')
    INTO valores
    FROM (
      SELECT DISTINCT unnest(regexp_matches(
               pg_get_constraintdef(oid), '''([a-z_]+)''::character varying', 'g'
             )) AS v
        FROM pg_constraint
       WHERE conrelid = 'vta_anticipos'::regclass
         AND conname = 'vta_anticipos_estado_check'
    ) t;

  IF valores IS NULL THEN
    valores := '''disponible'', ''aplicado'', ''devuelto''';
  END IF;

  IF position('''vencido''' in valores) = 0 THEN
    valores := valores || ', ''vencido''';
  END IF;

  EXECUTE 'ALTER TABLE vta_anticipos DROP CONSTRAINT IF EXISTS vta_anticipos_estado_check';
  EXECUTE 'ALTER TABLE vta_anticipos ADD CONSTRAINT vta_anticipos_estado_check CHECK (estado IN ('
           || valores || '))';
END $$;

-- =====================================================================
-- 6. LOS PERMISOS (§C)
-- =====================================================================

INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
SELECT * FROM (VALUES
  ('paquetes.configurar',       'Crear y editar plantillas de paquete',       'fidelizacion', false, 130),
  ('paquetes.vender',           'Vender un paquete prepagado',                'fidelizacion', true,  131),
  ('paquetes.congelar_extender','Congelar o extender un paquete vendido',     'fidelizacion', true,  132),
  ('paquetes.transferir',       'Transferir un paquete a otra mascota o cliente', 'fidelizacion', false, 133),
  ('paquetes.cancelar',         'Cancelar un paquete y calcular su reembolso','fidelizacion', false, 134),
  ('paquetes.ajustar',          'Ajustar a mano el saldo de un paquete',      'fidelizacion', false, 135),
  ('referidos.configurar',      'Configurar el programa de referidos',        'fidelizacion', false, 136),
  ('referidos.gestionar',       'Gestionar referidos y sus beneficios',       'fidelizacion', true,  137)
) AS v(codigo, nombre, modulo, configurable, orden)
WHERE NOT EXISTS (SELECT 1 FROM permisos p WHERE p.codigo = v.codigo);

INSERT INTO rol_permisos (rol, permiso)
SELECT * FROM (VALUES
  ('admin_clinica', 'paquetes.configurar'),
  ('admin_clinica', 'paquetes.vender'),
  ('admin_clinica', 'paquetes.congelar_extender'),
  ('admin_clinica', 'paquetes.transferir'),
  ('admin_clinica', 'paquetes.cancelar'),
  ('admin_clinica', 'paquetes.ajustar'),
  ('admin_clinica', 'referidos.configurar'),
  ('admin_clinica', 'referidos.gestionar'),
  -- VENDER UN PAQUETE ES UNA VENTA: caja y recepción lo hacen.
  ('caja',          'paquetes.vender'),
  ('recepcion',     'paquetes.vender'),
  -- Y registrar un referido es parte de dar de alta a un cliente, que
  -- es trabajo de recepción.
  ('recepcion',     'referidos.gestionar')
) AS v(rol, permiso)
WHERE NOT EXISTS (
  SELECT 1 FROM rol_permisos rp WHERE rp.rol = v.rol AND rp.permiso = v.permiso
);

-- =====================================================================
-- 7. LAS POLÍTICAS Y LOS AVISOS
-- =====================================================================

INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES
  (
    'paquetes.aviso_saldo_bajo',
    'Cuántas sesiones quedan para avisar',
    'Cuando a un componente del paquete le queda esta cantidad o menos, el cliente recibe un aviso de servicio. Con 1, el aviso sale cuando queda la última.',
    'numero', '1', '0', '10', 'fidelizacion', 140
  ),
  (
    'paquetes.aviso_por_vencer_dias',
    'Días antes de vencer para avisar',
    'Cuántos días antes del vencimiento se le avisa al cliente que le quedan sesiones sin usar. Avisar el mismo día no le da tiempo de venir.',
    'dias', '15', '1', '90', 'fidelizacion', 141
  ),
  (
    'referidos.alerta_abuso_mes',
    'Referidos en un mes que levantan una alerta',
    'Más de estos referidos de un mismo cliente en treinta días aparecen como posible abuso del programa. No se bloquean: se revisan.',
    'numero', '5', '1', '50', 'fidelizacion', 142
  )
ON CONFLICT (clave) DO NOTHING;
