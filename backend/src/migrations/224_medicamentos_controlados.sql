-- =====================================================================
-- 224 — MEDICAMENTOS CONTROLADOS (prompt 19)
-- =====================================================================
--
-- Psicotrópicos y estupefacientes con trazabilidad completa: quién lo
-- recibió, quién lo administró, a qué paciente, cuánto, de qué lote y de
-- qué envase, con un libro que no se puede alterar.
--
-- ---------------------------------------------------------------------
-- LAS TRES DECISIONES QUE ORDENAN TODO EL MODELO
-- ---------------------------------------------------------------------
--
-- 1. **QUÉ ES CONTROLADO ES CONFIGURACIÓN, NO CÓDIGO.** La lista de
--    sustancias vive en una tabla por país y la edita la clínica. Un
--    `CHECK` con nombres de principios activos adentro sería una
--    migración cada vez que una autoridad cambia una lista, en un
--    producto que va a venderse en más de un país.
--
-- 2. **EL LIBRO ES SOLO DE INSERCIÓN, Y LO IMPONE LA BASE.** Un trigger
--    rechaza `UPDATE` y `DELETE`. No alcanza con "la aplicación no lo
--    hace": el valor de un libro de control es que *no se pueda*
--    cambiar, y eso solo lo garantiza quien guarda los datos. Las
--    correcciones son asientos nuevos de tipo `ajuste`.
--
-- 3. **EL SALDO Y EL HASH LOS CALCULA LA BASE, NO LA APLICACIÓN.** Un
--    `BEFORE INSERT` lee el asiento anterior de ese producto y lote,
--    suma, rechaza el negativo y encadena el hash. Si lo calculara la
--    aplicación, un `INSERT` directo —un script de mantenimiento, una
--    migración futura— rompería la cadena sin que nada avisara, que es
--    exactamente lo que la cadena existe para impedir.
--
-- ---------------------------------------------------------------------
-- LO QUE ESTE MODELO **NO** HACE, y está dicho en el informe
-- ---------------------------------------------------------------------
--
-- · No se conecta con el Ministerio de Salud ni con ninguna autoridad.
-- · No da por válida ninguna lista de sustancias: la semilla de Costa
--   Rica queda marcada «por verificar» y la clínica la confirma.
-- · No reemplaza el formulario oficial de la Junta de Vigilancia de
--   Drogas: guarda su número.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. EL CATÁLOGO DE SUSTANCIAS (§2)
-- ---------------------------------------------------------------------

-- Por país y, opcionalmente, por clínica.
--
-- `tenant_id NULL` = sustancia de plataforma, la misma para todas las
-- clínicas de ese país; con `tenant_id` = una que la clínica agregó.
-- Es el mismo patrón de los catálogos del 04: la plataforma siembra y
-- la clínica extiende, sin que una clínica pueda tocar la lista de otra.
CREATE TABLE IF NOT EXISTS ctl_sustancias (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID REFERENCES tenants(id) ON DELETE CASCADE,
  pais_codigo    CHAR(2) NOT NULL,
  nombre         VARCHAR(120) NOT NULL,
  clase          VARCHAR(20) NOT NULL
    CHECK (clase IN ('psicotropico', 'estupefaciente')),
  /* La lista o el anexo de la norma donde aparece: «Lista II», «Anexo
     I». Es texto porque cada país la nombra a su manera. */
  lista          VARCHAR(60),
  /* Cuánto se puede recetar de una vez, en la unidad de control. NULL =
     sin tope definido. */
  maximo_por_receta NUMERIC(14,4),
  activa         BOOLEAN NOT NULL DEFAULT true,
  /* FALSE hasta que alguien de la clínica confirme contra la norma
     vigente. La pantalla lo muestra: una lista que el sistema afirma
     como cierta sin que nadie la haya verificado es peor que no
     tenerla. */
  verificada     BOOLEAN NOT NULL DEFAULT false,
  verificada_por UUID REFERENCES personas(id) ON DELETE SET NULL,
  verificada_en  TIMESTAMPTZ,
  notas          TEXT,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- El nombre no se repite dentro del mismo país y dueño. Dos índices
-- parciales porque `tenant_id` es NULL en las de plataforma y en SQL
-- NULL no es igual a NULL.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ctl_sustancias_plataforma
  ON ctl_sustancias (pais_codigo, lower(nombre)) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_ctl_sustancias_tenant
  ON ctl_sustancias (tenant_id, pais_codigo, lower(nombre)) WHERE tenant_id IS NOT NULL;

COMMENT ON TABLE ctl_sustancias IS
  'Principios activos controlados por país (prompt 19 §2). `verificada = false` significa que NADIE confirmó la sustancia contra la norma vigente: la pantalla lo dice.';

-- ---------------------------------------------------------------------
-- 2. EL PRODUCTO CONTROLADO (§2)
-- ---------------------------------------------------------------------

ALTER TABLE inv_productos
  ADD COLUMN IF NOT EXISTS sustancia_controlada_id UUID
    REFERENCES ctl_sustancias(id) ON DELETE RESTRICT,
  /* Cuánta sustancia hay por unidad base. Un frasco de ketamina al
     5 % es 50 mg por cada mL: concentración 50, unidad de control mg,
     unidad base mL. */
  ADD COLUMN IF NOT EXISTS concentracion NUMERIC(14,4),
  ADD COLUMN IF NOT EXISTS unidad_control VARCHAR(10);

COMMENT ON COLUMN inv_productos.sustancia_controlada_id IS
  'Si tiene sustancia, el producto ES controlado. No hay una bandera `es_controlado` aparte: dos datos para lo mismo se desincronizan, y el día que no coincidan nadie sabe cuál manda.';
COMMENT ON COLUMN inv_productos.unidad_control IS
  'La unidad en la que se lleva el libro: mg o mL. Puede no ser la unidad base del producto; `concentracion` convierte entre las dos.';

-- `ON DELETE RESTRICT` y no CASCADE: borrar una sustancia no puede
-- llevarse por delante la marca de un producto que tiene movimientos en
-- el libro. Para sacarla de circulación está `activa = false`.

-- ---------------------------------------------------------------------
-- 3. LA CONFIGURACIÓN DE LA CLÍNICA (§2)
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS ctl_configuracion (
  tenant_id      UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  pais_codigo    CHAR(2) NOT NULL DEFAULT 'CR',
  /* En Costa Rica, sí: el reglamento 37111-S pide el formulario oficial
     de la Junta de Vigilancia de Drogas. Vetline no lo reemplaza;
     guarda su número. */
  requiere_formulario_oficial BOOLEAN NOT NULL DEFAULT true,
  /* Cada cuántos días toca arquear. */
  frecuencia_arqueo_dias INTEGER NOT NULL DEFAULT 30
    CHECK (frecuencia_arqueo_dias BETWEEN 1 AND 365),
  /* Cuántos días puede estar abierto un frasco multidosis antes de que
     el sobrante se deseche. */
  dias_envase_abierto INTEGER NOT NULL DEFAULT 28
    CHECK (dias_envase_abierto BETWEEN 1 AND 365),
  /* Dónde se guardan bajo llave. NO hay tabla de sedes en este sistema:
     la bodega ES la ubicación, y por eso el resguardo cuelga de una
     bodega y no de una sede inventada para esto. */
  bodega_resguardo_id UUID REFERENCES inv_bodegas(id) ON DELETE SET NULL,
  responsable_id UUID REFERENCES personas(id) ON DELETE SET NULL,
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 4. LOS ENVASES ABIERTOS (§6)
-- ---------------------------------------------------------------------
--
-- POR QUÉ UNA TABLA Y NO LAS COLUMNAS DE APERTURA DE `inv_lotes`: un
-- lote de diez frascos puede tener DOS abiertos a la vez, cada uno con
-- su resto. `inv_lotes.fecha_apertura` alcanza para «este lote está
-- fraccionado» —que es lo que el inventario necesita— y no alcanza para
-- «al frasco número 2 le quedan 3,5 mL», que es lo que exige un libro
-- de control.
CREATE TABLE IF NOT EXISTS ctl_envases (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  producto_id    UUID NOT NULL REFERENCES inv_productos(id) ON DELETE RESTRICT,
  lote_id        UUID NOT NULL REFERENCES inv_lotes(id) ON DELETE RESTRICT,
  /* Un número corto para nombrarlo en voz alta: «el frasco 3». */
  codigo         VARCHAR(30) NOT NULL,
  /* En unidad de control. */
  contenido_inicial NUMERIC(14,4) NOT NULL CHECK (contenido_inicial > 0),
  contenido_restante NUMERIC(14,4) NOT NULL CHECK (contenido_restante >= 0),
  abierto_por    UUID REFERENCES personas(id) ON DELETE SET NULL,
  abierto_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
  /* Hasta cuándo se puede usar: la apertura más los días configurados,
     o el vencimiento del lote si es antes. */
  vence_en       DATE,
  estado         VARCHAR(20) NOT NULL DEFAULT 'abierto'
    CHECK (estado IN ('abierto', 'cerrado')),
  cerrado_en     TIMESTAMPTZ,
  cerrado_por    UUID REFERENCES personas(id) ON DELETE SET NULL,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (lote_id, codigo)
);

CREATE INDEX IF NOT EXISTS idx_ctl_envases_abiertos
  ON ctl_envases (tenant_id, producto_id) WHERE estado = 'abierto';

-- ---------------------------------------------------------------------
-- 5. EL LIBRO DE CONTROL (§4)
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS ctl_libro (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  /* NUNCA `ON DELETE CASCADE` hacia el producto: el libro no se borra
     porque alguien borre un producto. Es la razón de ser de un libro. */
  producto_id    UUID NOT NULL REFERENCES inv_productos(id) ON DELETE RESTRICT,
  lote_id        UUID REFERENCES inv_lotes(id) ON DELETE RESTRICT,
  envase_id      UUID REFERENCES ctl_envases(id) ON DELETE RESTRICT,
  bodega_id      UUID REFERENCES inv_bodegas(id) ON DELETE SET NULL,
  tipo           VARCHAR(20) NOT NULL
    CHECK (tipo IN ('entrada', 'administracion', 'dispensa', 'desecho', 'ajuste', 'arqueo')),
  /* Con signo: positivo entra, negativo sale. En unidad de control. */
  cantidad       NUMERIC(14,4) NOT NULL,
  unidad         VARCHAR(10) NOT NULL,
  /* El saldo de ESE producto y ESE lote después del asiento. Lo calcula
     el trigger. */
  saldo          NUMERIC(14,4) NOT NULL,
  responsable_id UUID REFERENCES personas(id) ON DELETE SET NULL,
  testigo_id     UUID REFERENCES personas(id) ON DELETE SET NULL,
  atencion_id    UUID REFERENCES atenciones(id) ON DELETE SET NULL,
  paciente_id    UUID REFERENCES pacientes(id) ON DELETE SET NULL,
  propietario_id UUID REFERENCES propietarios(id) ON DELETE SET NULL,
  movimiento_id  UUID REFERENCES inv_movimientos(id) ON DELETE SET NULL,
  /* El respaldo en papel: la factura de la compra, el número del
     formulario oficial de la receta. */
  documento      VARCHAR(120),
  formulario_oficial VARCHAR(60),
  motivo         TEXT,
  /* La cadena. `hash_anterior` es el del último asiento del tenant, y
     `hash` resume este asiento junto con aquel. */
  hash_anterior  CHAR(64),
  hash           CHAR(64) NOT NULL,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ctl_libro_producto
  ON ctl_libro (tenant_id, producto_id, lote_id, creado_en);
CREATE INDEX IF NOT EXISTS idx_ctl_libro_tenant_fecha
  ON ctl_libro (tenant_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_ctl_libro_responsable
  ON ctl_libro (tenant_id, responsable_id, creado_en DESC);

COMMENT ON TABLE ctl_libro IS
  'El libro de control (prompt 19 §4). SOLO DE INSERCIÓN: un trigger rechaza UPDATE y DELETE. El saldo y el hash los calcula la base, no la aplicación.';

-- ---------------------------------------------------------------------
-- 5a. El trigger que calcula saldo y hash, y prohíbe el negativo
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ctl_libro_antes_de_insertar() RETURNS TRIGGER AS $$
DECLARE
  saldo_previo NUMERIC(14,4);
  hash_previo  CHAR(64);
BEGIN
  -- El saldo anterior de ESE producto y ESE lote. `FOR UPDATE` serializa
  -- dos asientos simultáneos del mismo lote: sin eso, dos salidas a la
  -- vez leerían el mismo saldo y las dos lo encontrarían suficiente.
  SELECT l.saldo INTO saldo_previo
    FROM ctl_libro l
   WHERE l.tenant_id = NEW.tenant_id
     AND l.producto_id = NEW.producto_id
     AND l.lote_id IS NOT DISTINCT FROM NEW.lote_id
   ORDER BY l.creado_en DESC, l.id DESC
   LIMIT 1
     FOR UPDATE;

  -- Un `arqueo` no mueve existencias: deja constancia de lo contado. Su
  -- cantidad es la diferencia encontrada y el saldo no cambia; lo que
  -- corrige el saldo es el `ajuste` que se escribe después, con su
  -- motivo y su permiso.
  IF NEW.tipo = 'arqueo' THEN
    NEW.saldo := COALESCE(saldo_previo, 0);
  ELSE
    NEW.saldo := COALESCE(saldo_previo, 0) + NEW.cantidad;
  END IF;

  IF NEW.saldo < 0 THEN
    RAISE EXCEPTION 'El libro de controlados no puede quedar en negativo: hay % y se intentan sacar %.',
      COALESCE(saldo_previo, 0), abs(NEW.cantidad)
      USING ERRCODE = 'check_violation';
  END IF;

  -- La cadena es POR CLÍNICA: el último asiento de este tenant, sea del
  -- producto que sea. Así, alterar o quitar cualquier asiento rompe
  -- todos los que vinieron después.
  SELECT l.hash INTO hash_previo
    FROM ctl_libro l
   WHERE l.tenant_id = NEW.tenant_id
   ORDER BY l.creado_en DESC, l.id DESC
   LIMIT 1;

  NEW.hash_anterior := hash_previo;
  NEW.hash := encode(
    digest(
      COALESCE(hash_previo, '') || '|' ||
      NEW.tenant_id::text || '|' ||
      NEW.producto_id::text || '|' ||
      COALESCE(NEW.lote_id::text, '') || '|' ||
      NEW.tipo || '|' ||
      to_char(NEW.cantidad, 'FM999999999990.0000') || '|' ||
      to_char(NEW.saldo, 'FM999999999990.0000') || '|' ||
      COALESCE(NEW.responsable_id::text, '') || '|' ||
      COALESCE(NEW.testigo_id::text, '') || '|' ||
      COALESCE(NEW.motivo, ''),
      'sha256'
    ),
    'hex'
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ctl_libro_antes ON ctl_libro;
CREATE TRIGGER trg_ctl_libro_antes
  BEFORE INSERT ON ctl_libro
  FOR EACH ROW EXECUTE FUNCTION ctl_libro_antes_de_insertar();

-- ---------------------------------------------------------------------
-- 5b. El libro no se edita ni se borra
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ctl_libro_es_inmutable() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION
    'El libro de medicamentos controlados no se puede % . Una corrección se escribe como un asiento de ajuste, con su motivo y su responsable.',
    lower(TG_OP)
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ctl_libro_inmutable ON ctl_libro;
CREATE TRIGGER trg_ctl_libro_inmutable
  BEFORE UPDATE OR DELETE ON ctl_libro
  FOR EACH ROW EXECUTE FUNCTION ctl_libro_es_inmutable();

-- ---------------------------------------------------------------------
-- 6. LOS ARQUEOS (§8)
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS ctl_arqueos (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bodega_id      UUID REFERENCES inv_bodegas(id) ON DELETE SET NULL,
  estado         VARCHAR(20) NOT NULL DEFAULT 'abierto'
    CHECK (estado IN ('abierto', 'cerrado', 'anulado')),
  iniciado_por   UUID REFERENCES personas(id) ON DELETE SET NULL,
  iniciado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  testigo_id     UUID REFERENCES personas(id) ON DELETE SET NULL,
  cerrado_en     TIMESTAMPTZ,
  /* Cuántas líneas no coincidieron. Se guarda para poder listar los
     arqueos con diferencia sin recorrer sus líneas. */
  lineas_con_diferencia INTEGER NOT NULL DEFAULT 0,
  observaciones  TEXT,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ctl_arqueo_lineas (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  arqueo_id      UUID NOT NULL REFERENCES ctl_arqueos(id) ON DELETE CASCADE,
  producto_id    UUID NOT NULL REFERENCES inv_productos(id) ON DELETE RESTRICT,
  lote_id        UUID REFERENCES inv_lotes(id) ON DELETE RESTRICT,
  envase_id      UUID REFERENCES ctl_envases(id) ON DELETE RESTRICT,
  /* Lo que dice el libro en el momento del conteo. */
  saldo_libro    NUMERIC(14,4) NOT NULL,
  /* Lo que se contó. NULL mientras no se haya contado esa línea. */
  contado        NUMERIC(14,4),
  diferencia     NUMERIC(14,4),
  justificacion  TEXT,
  /* El asiento de ajuste que corrigió la diferencia, si hubo. */
  ajuste_libro_id UUID REFERENCES ctl_libro(id) ON DELETE SET NULL,
  UNIQUE (arqueo_id, producto_id, lote_id, envase_id)
);

-- ---------------------------------------------------------------------
-- 7. LOS DESECHOS QUE ESPERAN TESTIGO (§6)
-- ---------------------------------------------------------------------
--
-- Un desecho sin testigo NO escribe en el libro: queda acá, pendiente y
-- visible como alerta. Escribirlo y «completarlo» después obligaría a
-- editar un asiento, y el libro no se edita.
CREATE TABLE IF NOT EXISTS ctl_desechos_pendientes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  producto_id    UUID NOT NULL REFERENCES inv_productos(id) ON DELETE RESTRICT,
  lote_id        UUID REFERENCES inv_lotes(id) ON DELETE RESTRICT,
  envase_id      UUID REFERENCES ctl_envases(id) ON DELETE RESTRICT,
  cantidad       NUMERIC(14,4) NOT NULL CHECK (cantidad > 0),
  unidad         VARCHAR(10) NOT NULL,
  motivo         TEXT NOT NULL,
  solicitado_por UUID NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
  solicitado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  /* A quién se le pidió ser testigo. NULL = a cualquiera con el
     permiso. */
  testigo_sugerido_id UUID REFERENCES personas(id) ON DELETE SET NULL,
  estado         VARCHAR(20) NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'confirmado', 'rechazado')),
  resuelto_por   UUID REFERENCES personas(id) ON DELETE SET NULL,
  resuelto_en    TIMESTAMPTZ,
  libro_id       UUID REFERENCES ctl_libro(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_ctl_desechos_pendientes
  ON ctl_desechos_pendientes (tenant_id) WHERE estado = 'pendiente';

-- ---------------------------------------------------------------------
-- 8. LA RECETA: el número del formulario oficial (§7)
-- ---------------------------------------------------------------------

ALTER TABLE receta_items
  ADD COLUMN IF NOT EXISTS formulario_oficial VARCHAR(60),
  ADD COLUMN IF NOT EXISTS dispensado_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS dispensado_por UUID REFERENCES personas(id) ON DELETE SET NULL;

COMMENT ON COLUMN receta_items.formulario_oficial IS
  'El número del formulario oficial de la autoridad (en Costa Rica, la Junta de Vigilancia de Drogas). Vetline NO reemplaza ese formulario: registra su número para poder cruzarlo.';

-- ---------------------------------------------------------------------
-- 9. PERMISOS (§3)
-- ---------------------------------------------------------------------

INSERT INTO permisos (codigo, nombre, modulo, configurable, orden) VALUES
  ('controlados.recibir',    'Recibir medicamentos controlados',            'controlados', true, 10),
  ('controlados.prescribir', 'Prescribir medicamentos controlados',         'controlados', true, 20),
  ('controlados.administrar','Administrar medicamentos controlados',        'controlados', true, 30),
  ('controlados.dispensar',  'Entregar controlados al cliente',             'controlados', true, 40),
  ('controlados.testigo',    'Ser testigo de desechos y arqueos',           'controlados', true, 50),
  ('controlados.arquear',    'Hacer arqueos de controlados',                'controlados', true, 60),
  ('controlados.ver_libro',  'Ver el libro de control',                     'controlados', true, 70),
  ('controlados.ajustar',    'Ajustar el libro de control',                 'controlados', true, 80),
  ('controlados.configurar', 'Configurar sustancias y resguardo',           'controlados', true, 90)
ON CONFLICT (codigo) DO NOTHING;

-- Quién los tiene de fábrica.
--
-- `prescribir` y `administrar` SOLO para médicos, y además el código
-- exige colegiatura vigente: el permiso dice qué puede hacer el rol y la
-- colegiatura dice si esa persona puede hacerlo. Son dos cosas
-- distintas y las dos tienen que cumplirse.
--
-- `ajustar` es de la dirección: es el único camino para corregir un
-- saldo, y por eso no lo tiene quien cuenta.
INSERT INTO rol_permisos (rol, permiso)
SELECT r.codigo, p.permiso
  FROM (VALUES
    ('medico', 'controlados.prescribir'),
    ('medico', 'controlados.administrar'),
    ('medico', 'controlados.testigo'),
    ('medico', 'controlados.ver_libro'),
    ('admin_clinica', 'controlados.recibir'),
    ('admin_clinica', 'controlados.dispensar'),
    ('admin_clinica', 'controlados.testigo'),
    ('admin_clinica', 'controlados.arquear'),
    ('admin_clinica', 'controlados.ver_libro'),
    ('admin_clinica', 'controlados.ajustar'),
    ('admin_clinica', 'controlados.configurar')
  ) AS p(rol, permiso)
  JOIN roles r ON r.codigo = p.rol
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- 10. LA SEMILLA DE COSTA RICA (§2) — TODA «POR VERIFICAR»
-- ---------------------------------------------------------------------
--
-- Principios activos de uso veterinario frecuente. NINGUNO queda
-- marcado como verificado: el reglamento 37111-S y sus listas los
-- confirma la clínica con la Junta de Vigilancia de Drogas y con el
-- Colegio. Un catálogo que el sistema afirma como cierto sin que nadie
-- lo haya mirado es peor que no tenerlo, porque nadie lo revisa.
INSERT INTO ctl_sustancias (tenant_id, pais_codigo, nombre, clase, lista, verificada, notas) VALUES
  (NULL, 'CR', 'Ketamina',      'psicotropico',   'Por verificar', false, 'Anestésico disociativo de uso veterinario frecuente.'),
  (NULL, 'CR', 'Diazepam',      'psicotropico',   'Por verificar', false, 'Benzodiacepina: sedación y control de convulsiones.'),
  (NULL, 'CR', 'Midazolam',     'psicotropico',   'Por verificar', false, 'Benzodiacepina de acción corta.'),
  (NULL, 'CR', 'Fenobarbital',  'psicotropico',   'Por verificar', false, 'Antiepiléptico de uso crónico.'),
  (NULL, 'CR', 'Butorfanol',    'estupefaciente', 'Por verificar', false, 'Analgésico opioide.'),
  (NULL, 'CR', 'Buprenorfina',  'estupefaciente', 'Por verificar', false, 'Analgésico opioide de acción prolongada.'),
  (NULL, 'CR', 'Fentanilo',     'estupefaciente', 'Por verificar', false, 'Opioide potente; uso hospitalario.'),
  (NULL, 'CR', 'Morfina',       'estupefaciente', 'Por verificar', false, 'Opioide de referencia para dolor agudo.'),
  (NULL, 'CR', 'Metadona',      'estupefaciente', 'Por verificar', false, 'Opioide sintético.'),
  (NULL, 'CR', 'Tramadol',      'psicotropico',   'Por verificar', false, 'Analgésico de acción central; su clasificación varía por país.')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- 11. EL MÓDULO, POR CLÍNICA
-- ---------------------------------------------------------------------
--
-- Medicavet maneja controlados; las demás clínicas lo activan si lo
-- necesitan. Nace APAGADO para todas: encender solo un módulo de
-- cumplimiento sin que nadie lo pida llena las pantallas de una clínica
-- que no maneja controlados.
--
-- No se siembran filas: `tenant_modulos` no tiene fila = módulo
-- apagado, que es el criterio que ya usa el resto del sistema.

-- ---------------------------------------------------------------------
-- 12. RLS FORZADA
-- ---------------------------------------------------------------------
SET CONSTRAINTS ALL IMMEDIATE;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ctl_configuracion', 'ctl_envases', 'ctl_libro', 'ctl_arqueos',
    'ctl_desechos_pendientes'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_tenant', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (tenant_id = current_setting(''app.tenant_id'', true)::uuid)',
      t || '_tenant', t
    );
  END LOOP;
END $$;

-- `ctl_sustancias` es MIXTA: las de plataforma (`tenant_id IS NULL`) las
-- ve todo el mundo y las propias solo su clínica. Es el mismo criterio
-- que los catálogos clínicos del anexo 07-03.
ALTER TABLE ctl_sustancias ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctl_sustancias FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ctl_sustancias_tenant ON ctl_sustancias;
CREATE POLICY ctl_sustancias_tenant ON ctl_sustancias
  USING (tenant_id IS NULL OR tenant_id = current_setting('app.tenant_id', true)::uuid);

-- `ctl_arqueo_lineas` no lleva `tenant_id`: cuelga de un arqueo que ya
-- está aislado. Un `tenant_id` redundante es un dato que se puede
-- desincronizar del padre, y eso es peor que no tenerlo.
