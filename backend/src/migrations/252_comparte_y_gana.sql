-- =====================================================================
-- COMPARTE Y GANA — prompt 17b.
--
-- El reto: el cliente comparte las publicaciones de la clínica y, al
-- llegar a una meta en un período, gana un premio.
--
-- ---------------------------------------------------------------------
-- EL PREMIO NO ES UNA TABLA DE PREMIOS PARALELA
-- ---------------------------------------------------------------------
--
-- `fid_beneficios` ya es LA tabla de beneficios otorgados: la usan los
-- referidos del 15b (`rol` = refiere/referido) y los programas de
-- fidelización del 15a (`rol` = programa, agregado por la 205). La caja
-- sabe aplicarla, el tablero sabe sumarla y `costoDeBeneficios.ts` es el
-- único lugar que la cuenta.
--
-- Un premio de Comparte y gana es un beneficio más, con `rol = 'premio'`.
-- Lo que NO cabía ahí —el código QR, el período que lo ganó, los
-- compartidos que lo justifican, el vencimiento para canjear— vive en
-- `app_premios`, que apunta al beneficio. Así la caja no aprende un
-- camino nuevo y la trazabilidad no se pierde.
--
-- ---------------------------------------------------------------------
-- EL PERÍODO NO SE GUARDA EN UNA TABLA DE PERÍODOS
-- ---------------------------------------------------------------------
--
-- Se calcula de `periodo` y de la fecha, y se GUARDA en cada fila que
-- pertenece a un período (`periodo_inicio`). Una tabla de períodos
-- exigiría que alguien creara la fila del mes que viene antes de la
-- medianoche del 31, y nadie lo hace: el reto se quedaría quieto.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. EL RETO
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_retos (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                       DEFERRABLE INITIALLY DEFERRED,
  nombre             VARCHAR(80) NOT NULL,
  -- `compartir` es el reto del §2; `seguir_instagram` el del §3b. Son el
  -- mismo reto con otra forma de completarse: misma meta, mismo premio,
  -- misma máquina de cupos. Dos tablas habrían sido dos máquinas.
  clase              VARCHAR(20) NOT NULL DEFAULT 'compartir'
                       CHECK (clase IN ('compartir', 'seguir_instagram')),
  periodo            VARCHAR(12) NOT NULL
                       CHECK (periodo IN ('semanal', 'mensual', 'trimestral')),
  desde              DATE NOT NULL,
  hasta              DATE,
  meta               SMALLINT NOT NULL CHECK (meta > 0),
  publicaciones      VARCHAR(8) NOT NULL DEFAULT 'todas'
                       CHECK (publicaciones IN ('todas', 'lista')),

  -- EL PREMIO
  premio_tipo        VARCHAR(20) NOT NULL CHECK (premio_tipo IN (
                       'servicio', 'producto', 'descuento', 'credito'
                     )),
  premio_etiqueta    VARCHAR(60) NOT NULL,
  premio_servicio_id UUID REFERENCES inv_servicios(id) ON DELETE SET NULL
                       DEFERRABLE INITIALLY DEFERRED,
  premio_producto_id UUID REFERENCES inv_productos(id) ON DELETE SET NULL
                       DEFERRABLE INITIALLY DEFERRED,
  premio_unidades    SMALLINT,
  premio_patrocinio_id UUID,
  premio_porcentaje  NUMERIC(5, 2),
  premio_monto       NUMERIC(14, 2),

  cupo_periodo       SMALLINT CHECK (cupo_periodo IS NULL OR cupo_periodo > 0),
  tope_por_cliente   SMALLINT NOT NULL DEFAULT 1 CHECK (tope_por_cliente > 0),
  dias_para_canjear  SMALLINT NOT NULL DEFAULT 60 CHECK (dias_para_canjear > 0),
  -- Un premio vencido libera su cupo solo si la clínica lo dice.
  vencido_libera_cupo BOOLEAN NOT NULL DEFAULT false,

  participan         VARCHAR(10) NOT NULL DEFAULT 'todos'
                       CHECK (participan IN ('todos', 'segmento')),
  segmento_id        UUID REFERENCES crm_segmentos(id) ON DELETE SET NULL
                       DEFERRABLE INITIALLY DEFERRED,

  reglamento_texto   TEXT,
  reglamento_pdf     TEXT,
  reglamento_nombre  VARCHAR(120),

  activo             BOOLEAN NOT NULL DEFAULT false,
  creado_en          TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Que el premio traiga lo que su tipo necesita. En la base y no solo
  -- en la pantalla: un reto con premio «servicio» y sin servicio es un
  -- premio que no se puede canjear, y eso se descubriría el día que
  -- alguien gane.
  CONSTRAINT app_retos_premio_coherente CHECK (
    (premio_tipo = 'servicio'  AND premio_servicio_id IS NOT NULL) OR
    (premio_tipo = 'producto'  AND premio_producto_id IS NOT NULL
                               AND premio_unidades IS NOT NULL AND premio_unidades > 0) OR
    (premio_tipo = 'descuento' AND premio_porcentaje IS NOT NULL AND premio_porcentaje > 0) OR
    (premio_tipo = 'credito'   AND premio_monto IS NOT NULL AND premio_monto > 0)
  ),
  CONSTRAINT app_retos_segmento_coherente CHECK (
    participan <> 'segmento' OR segmento_id IS NOT NULL
  ),
  CONSTRAINT app_retos_vigencia CHECK (hasta IS NULL OR hasta >= desde),
  -- El reto de seguir en Instagram se cumple una vez: su meta es 1.
  CONSTRAINT app_retos_seguir_meta CHECK (clase <> 'seguir_instagram' OR meta = 1)
);
CREATE INDEX IF NOT EXISTS app_retos_activos
  ON app_retos (tenant_id, activo, desde);
ALTER TABLE app_retos ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_retos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_retos_tenant ON app_retos;
CREATE POLICY app_retos_tenant ON app_retos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 2. QUÉ PUBLICACIONES CUENTAN, CUANDO NO SON TODAS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_reto_publicaciones (
  reto_id   UUID NOT NULL REFERENCES app_retos(id) ON DELETE CASCADE
              DEFERRABLE INITIALLY DEFERRED,
  banner_id UUID NOT NULL REFERENCES app_banners(id) ON DELETE CASCADE
              DEFERRABLE INITIALLY DEFERRED,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
              DEFERRABLE INITIALLY DEFERRED,
  PRIMARY KEY (reto_id, banner_id)
);
ALTER TABLE app_reto_publicaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_reto_publicaciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_reto_publicaciones_tenant ON app_reto_publicaciones;
CREATE POLICY app_reto_publicaciones_tenant ON app_reto_publicaciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 3. EL PATROCINADOR Y SU STOCK
--
-- Un proveedor de Compras aporta N unidades de un producto. El premio
-- descuenta de ese cupo y NO es gasto de la clínica: finanzas tiene que
-- poder distinguirlo. El punto 15 de la cola dice explícitamente que
-- reutilizará lo que el 17b defina acá.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_patrocinios (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                       DEFERRABLE INITIALLY DEFERRED,
  proveedor_id       UUID NOT NULL REFERENCES inv_proveedores(id) ON DELETE RESTRICT
                       DEFERRABLE INITIALLY DEFERRED,
  producto_id        UUID NOT NULL REFERENCES inv_productos(id) ON DELETE RESTRICT
                       DEFERRABLE INITIALLY DEFERRED,
  unidades_aportadas INTEGER NOT NULL CHECK (unidades_aportadas > 0),
  unidades_usadas    INTEGER NOT NULL DEFAULT 0 CHECK (unidades_usadas >= 0),
  desde              DATE NOT NULL,
  hasta              DATE,
  nota               VARCHAR(200),
  creado_en          TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- No se puede gastar más de lo que el patrocinador aportó. En la base:
  -- el día que dos cajas canjeen a la vez, la cuenta tiene que salir.
  CONSTRAINT app_patrocinios_no_sobregira CHECK (unidades_usadas <= unidades_aportadas),
  CONSTRAINT app_patrocinios_vigencia CHECK (hasta IS NULL OR hasta >= desde)
);
CREATE INDEX IF NOT EXISTS app_patrocinios_vigentes
  ON app_patrocinios (tenant_id, producto_id, desde);
ALTER TABLE app_patrocinios ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_patrocinios FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_patrocinios_tenant ON app_patrocinios;
CREATE POLICY app_patrocinios_tenant ON app_patrocinios
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

ALTER TABLE app_retos
  DROP CONSTRAINT IF EXISTS app_retos_premio_patrocinio_fk;
ALTER TABLE app_retos
  ADD CONSTRAINT app_retos_premio_patrocinio_fk
  FOREIGN KEY (premio_patrocinio_id) REFERENCES app_patrocinios(id) ON DELETE SET NULL
  DEFERRABLE INITIALLY DEFERRED;

-- ---------------------------------------------------------------------
-- 4. LOS COMPARTIDOS Y SU VERIFICACIÓN
--
-- Tocar «Compartir» no prueba que se publicó. Un compartido nace
-- `esperando` y pasa a `verificado` cuando su enlace recibe la primera
-- visita de OTRA persona desde Instagram o WhatsApp.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_compartidos (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  reto_id        UUID NOT NULL REFERENCES app_retos(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  banner_id      UUID NOT NULL REFERENCES app_banners(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  periodo_inicio DATE NOT NULL,
  estado         VARCHAR(12) NOT NULL DEFAULT 'esperando'
                   CHECK (estado IN ('esperando', 'verificado', 'revision')),
  -- Por dónde se verificó: la visita al enlace, o una mención en una
  -- historia de Instagram.
  via            VARCHAR(12) CHECK (via IN ('enlace', 'mencion')),
  evento_id      UUID REFERENCES app_banner_eventos(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  verificado_en  TIMESTAMPTZ,
  -- LA HUELLA DEL DISPOSITIVO DEL PROPIO CLIENTE, calculada con la
  -- misma función que la del visitante. Sin esto no hay forma de
  -- cumplir «el dispositivo del propio cliente no cuenta»: las dos
  -- visitas se verían iguales.
  huella_cliente VARCHAR(32),
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- CADA PUBLICACIÓN SUMA UNA VEZ, POR CLIENTE Y POR PERÍODO. La regla
  -- del §1 del prompt, impuesta donde no se puede esquivar.
  CONSTRAINT app_compartidos_uno UNIQUE (reto_id, propietario_id, banner_id, periodo_inicio)
);
CREATE INDEX IF NOT EXISTS app_compartidos_progreso
  ON app_compartidos (tenant_id, reto_id, periodo_inicio, propietario_id, estado);
ALTER TABLE app_compartidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_compartidos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_compartidos_tenant ON app_compartidos;
CREATE POLICY app_compartidos_tenant ON app_compartidos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 4b. QUIÉN COMPARTIÓ EL ENLACE QUE SE VISITÓ
--
-- Hueco real del 17: una fila `visita_enlace` sabía de QUÉ banner era
-- y de dónde venía, pero no de quién era el enlace. `propietario_id`
-- no sirve y no se puede reinterpretar: en esa fila significa «el
-- cliente al que le pasó el evento» y en una visita no hay cliente,
-- porque quien abre el enlace es un desconocido —por eso queda NULL—.
--
-- Sin esta columna, «un compartido cuenta cuando alguien abre SU
-- enlace» no se puede comprobar: se sabría que el banner recibió
-- visitas, no de cuál de los treinta clientes que lo compartieron.
-- ---------------------------------------------------------------------
ALTER TABLE app_banner_eventos
  ADD COLUMN IF NOT EXISTS compartidor_id UUID
    REFERENCES propietarios(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

COMMENT ON COLUMN app_banner_eventos.compartidor_id IS
  'En una `visita_enlace`: el cliente DUEÑO del enlace que se abrió. El visitante es anónimo.';

CREATE INDEX IF NOT EXISTS app_banner_eventos_del_compartidor
  ON app_banner_eventos (tenant_id, compartidor_id, banner_id) WHERE tipo = 'visita_enlace';

-- ---------------------------------------------------------------------
-- 5. EL PREMIO GANADO
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_premios (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  reto_id        UUID NOT NULL REFERENCES app_retos(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  periodo_inicio DATE NOT NULL,
  -- El que se muestra y se dicta por teléfono. El QR lleva lo mismo.
  codigo         VARCHAR(12) NOT NULL,
  -- EL BENEFICIO ES EL DE SIEMPRE. La caja aplica `fid_beneficios` y no
  -- aprende nada nuevo.
  beneficio_id   UUID REFERENCES fid_beneficios(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  patrocinio_id  UUID REFERENCES app_patrocinios(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  estado         VARCHAR(10) NOT NULL DEFAULT 'emitido'
                   CHECK (estado IN ('emitido', 'canjeado', 'vencido')),
  vence_en       DATE NOT NULL,
  emitido_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
  canjeado_en    TIMESTAMPTZ,
  canjeado_por   UUID REFERENCES personas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  cargo_id       UUID REFERENCES vta_cargos(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT app_premios_codigo_unico UNIQUE (tenant_id, codigo)
);
CREATE INDEX IF NOT EXISTS app_premios_del_cliente
  ON app_premios (tenant_id, propietario_id, estado);
CREATE INDEX IF NOT EXISTS app_premios_del_periodo
  ON app_premios (tenant_id, reto_id, periodo_inicio, estado);
ALTER TABLE app_premios ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_premios FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_premios_tenant ON app_premios;
CREATE POLICY app_premios_tenant ON app_premios
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- Los compartidos que justificaron cada premio: la trazabilidad que el
-- §4 pide («qué compartidos lo ganaron»).
CREATE TABLE IF NOT EXISTS app_premio_compartidos (
  premio_id     UUID NOT NULL REFERENCES app_premios(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  compartido_id UUID NOT NULL REFERENCES app_compartidos(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  PRIMARY KEY (premio_id, compartido_id)
);
ALTER TABLE app_premio_compartidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_premio_compartidos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_premio_compartidos_tenant ON app_premio_compartidos;
CREATE POLICY app_premio_compartidos_tenant ON app_premio_compartidos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 6. EL MOTOR DE BENEFICIOS ACEPTA EL PREMIO Y EL PRODUCTO
--
-- Dos valores nuevos en dos CHECK, con el mismo criterio con que la 205
-- agregó `programa`. No se crea un motor paralelo.
-- ---------------------------------------------------------------------
ALTER TABLE fid_beneficios DROP CONSTRAINT IF EXISTS fid_beneficios_rol_check;
ALTER TABLE fid_beneficios
  ADD CONSTRAINT fid_beneficios_rol_check
  CHECK (rol IN ('refiere', 'referido', 'programa', 'premio'));

-- EL TIPO `producto_gratis` NO SE AGREGA ACÁ: ya lo agregó la 244
-- (referidos versionados), que corre antes. Esta migración escribía su
-- propio CHECK con `'producto'` —otro nombre para lo mismo— y, al
-- correr después, habría dejado afuera el valor que esa otra función
-- usa: su premio de producto habría dejado de poder emitirse.
--
-- Dos nombres para una cosa es el defecto; el número de la migración
-- solo decidió cuál de los dos ganaba. Gana el que ya está en la rama
-- de integración.
--
-- `producto_id` y `unidades` también los agrega la 244. Los
-- `IF NOT EXISTS` de abajo quedan por si esta migración corriera en una
-- base donde aquella no está: son el mismo dato con el mismo nombre.
ALTER TABLE fid_beneficios
  ADD COLUMN IF NOT EXISTS producto_id UUID
    REFERENCES inv_productos(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS unidades NUMERIC(14, 4),
  ADD COLUMN IF NOT EXISTS patrocinio_id UUID
    REFERENCES app_patrocinios(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS movimiento_id UUID
    REFERENCES inv_movimientos(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

COMMENT ON COLUMN fid_beneficios.producto_id IS
  'El producto que se regala, cuando el tipo es «producto». Prompt 17b.';
COMMENT ON COLUMN fid_beneficios.unidades IS
  'Cuántas unidades de ese producto.';
COMMENT ON COLUMN fid_beneficios.patrocinio_id IS
  'El aporte del patrocinador del que sale. NULL = lo pone la clínica y es gasto de mercadeo.';
COMMENT ON COLUMN fid_beneficios.movimiento_id IS
  'La salida de inventario que lo entregó. Se escribe al canjear.';

-- ---------------------------------------------------------------------
-- 7. INSTAGRAM (§3b)
--
-- La integración se construye adentro. Mientras Meta no apruebe la
-- revisión de la app, el reto de seguir y la verificación por mención
-- quedan apagados y la pantalla dice por qué: `revision_aprobada`.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_instagram_config (
  tenant_id         UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE
                      DEFERRABLE INITIALLY DEFERRED,
  ig_business_id    VARCHAR(40),
  usuario           VARCHAR(60),
  token             TEXT,
  revision_aprobada BOOLEAN NOT NULL DEFAULT false,
  conectado_en      TIMESTAMPTZ,
  actualizado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE app_instagram_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_instagram_config FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_instagram_config_tenant ON app_instagram_config;
CREATE POLICY app_instagram_config_tenant ON app_instagram_config
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

CREATE TABLE IF NOT EXISTS app_instagram_cuentas (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  igsid          VARCHAR(40) NOT NULL,
  usuario        VARCHAR(60),
  sigue          BOOLEAN,
  -- La referencia única que viaja en el enlace `ig.me` y vuelve en el
  -- webhook: es lo que permite saber QUIÉN escribió.
  referencia     VARCHAR(48) NOT NULL,
  vinculado_en   TIMESTAMPTZ,
  verificado_en  TIMESTAMPTZ,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- UNA CUENTA POR CLIENTE, Y UNA CUENTA NO SE LIGA A DOS CLIENTES. Las
  -- dos direcciones, porque el fraude evidente es que tres clientes
  -- declaren la misma cuenta de Instagram.
  CONSTRAINT app_instagram_un_cliente UNIQUE (tenant_id, propietario_id),
  CONSTRAINT app_instagram_una_cuenta UNIQUE (tenant_id, igsid),
  CONSTRAINT app_instagram_una_referencia UNIQUE (tenant_id, referencia)
);
ALTER TABLE app_instagram_cuentas ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_instagram_cuentas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_instagram_cuentas_tenant ON app_instagram_cuentas;
CREATE POLICY app_instagram_cuentas_tenant ON app_instagram_cuentas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- NO SE GUARDA EL CONTENIDO DE LA HISTORIA: solo el registro de que
-- hubo una mención. Lo exige Meta y lo dice la ayuda.
CREATE TABLE IF NOT EXISTS app_instagram_menciones (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID REFERENCES propietarios(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  igsid          VARCHAR(40) NOT NULL,
  mencion_id     VARCHAR(80) NOT NULL,
  recibida_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT app_instagram_mencion_unica UNIQUE (tenant_id, mencion_id)
);
ALTER TABLE app_instagram_menciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_instagram_menciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_instagram_menciones_tenant ON app_instagram_menciones;
CREATE POLICY app_instagram_menciones_tenant ON app_instagram_menciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 7b. EL RETO DE SEGUIR, CUMPLIDO
--
-- NO va en `app_compartidos`: esa tabla exige un `banner_id` y seguir
-- a la clínica no es compartir ninguna publicación. Inventarle un
-- banner dejaría una promoción con compartidos que nadie hizo.
--
-- Guarda la EVIDENCIA que el §3b pide: IGSID, usuario y fecha de la
-- consulta que dijo que sí sigue.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_seguimientos_instagram (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  reto_id        UUID NOT NULL REFERENCES app_retos(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  periodo_inicio DATE NOT NULL,
  igsid          VARCHAR(40) NOT NULL,
  usuario        VARCHAR(60),
  verificado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT app_seguimientos_instagram_uno UNIQUE (reto_id, propietario_id)
);
ALTER TABLE app_seguimientos_instagram ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_seguimientos_instagram FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_seguimientos_instagram_tenant ON app_seguimientos_instagram;
CREATE POLICY app_seguimientos_instagram_tenant ON app_seguimientos_instagram
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 8. EL LÍMITE DE AVISOS (§5c)
--
-- Como máximo un aviso de reto por cliente cada N días. Se guarda
-- cuándo se le avisó, no un contador: un contador no sabe decir
-- «¿cuándo fue el último?».
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_reto_avisos (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  propietario_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  reto_id        UUID REFERENCES app_retos(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  enviado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_reto_avisos_recientes
  ON app_reto_avisos (tenant_id, propietario_id, enviado_en DESC);
ALTER TABLE app_reto_avisos ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_reto_avisos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_reto_avisos_tenant ON app_reto_avisos;
CREATE POLICY app_reto_avisos_tenant ON app_reto_avisos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 9. PARÁMETROS DEL MÓDULO
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_retos_config (
  tenant_id        UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE
                     DEFERRABLE INITIALLY DEFERRED,
  dias_entre_avisos SMALLINT NOT NULL DEFAULT 7 CHECK (dias_entre_avisos > 0),
  rafaga_visitas   SMALLINT NOT NULL DEFAULT 8 CHECK (rafaga_visitas > 1),
  rafaga_minutos   SMALLINT NOT NULL DEFAULT 10 CHECK (rafaga_minutos > 0),
  actualizado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON COLUMN app_retos_config.rafaga_visitas IS
  'Cuántas visitas en `rafaga_minutos` dejan al compartido en revisión manual en vez de premiarlo.';

ALTER TABLE app_retos_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_retos_config FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_retos_config_tenant ON app_retos_config;
CREATE POLICY app_retos_config_tenant ON app_retos_config
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 10. EL PERMISO
--
-- El mismo criterio del 17: lo hereda quien ya puede publicar
-- promociones, porque es la misma decisión comercial.
-- ---------------------------------------------------------------------
INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
VALUES ('app_cliente.retos', 'Administrar Comparte y gana', 'crm', true, 61)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO rol_permisos (rol, permiso)
SELECT rp.rol, 'app_cliente.retos'
  FROM rol_permisos rp
 WHERE rp.permiso = 'app_cliente.banners'
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- 11. EL EVENTO EN LA FICHA DEL CLIENTE
-- ---------------------------------------------------------------------
INSERT INTO crm_tipos_evento (codigo, etiqueta, modulo, clinico, orden) VALUES
  ('premio_ganado',   'Ganó un premio de Comparte y gana', 'clientes', false, 48),
  ('premio_canjeado', 'Canjeó un premio',                  'clientes', false, 49)
ON CONFLICT (codigo) DO NOTHING;

-- ---------------------------------------------------------------------
-- 12. LA SALIDA DE INVENTARIO DE UN PREMIO
--
-- Un premio de producto descarga stock, y tenía que hacerlo por un tipo
-- propio: `consumo_interno` habría dicho que la clínica se lo gastó, y
-- `merma` que se perdió. Las dos serían mentira en el único lugar donde
-- alguien va a mirar para entender a dónde se fueron las latas.
--
-- Son dos catálogos, no dos esquemas: el tipo de movimiento y el motivo
-- del ajuste. La unión `TipoMovimiento` de `inventario/movimientos.ts`
-- se toca en el mismo cambio, por lo mismo que `crm_tipos_evento`.
-- ---------------------------------------------------------------------
INSERT INTO inv_tipos_movimiento (codigo, nombre, direccion, origen_tipico, orden)
VALUES ('premio', 'Premio entregado', 'salida',
        'Canje de un premio de Comparte y gana; si lo aporta un patrocinador, no es gasto de la clínica',
        125)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO inv_motivos (codigo, nombre, exige_detalle, orden)
VALUES ('premio_reto', 'Premio de Comparte y gana', false, 80)
ON CONFLICT (codigo) DO NOTHING;
