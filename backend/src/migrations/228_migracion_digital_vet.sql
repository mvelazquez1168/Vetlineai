-- =====================================================================
-- 228 — MIGRACIÓN DESDE DIGITAL VET (prompts 21 y 21b)
-- =====================================================================
--
-- Medicavet usa Digital Vet desde 2020. Sin ese historial, el CRM, la
-- fidelización, la estacionalidad y el asesor arrancan «sin historial
-- suficiente».
--
-- ---------------------------------------------------------------------
-- LAS CUATRO DECISIONES DEL MODELO
-- ---------------------------------------------------------------------
--
-- 1. **TABLAS INTERMEDIAS ANTES QUE NADA.** Lo leído se guarda crudo
--    —la fila entera como JSON— antes de interpretarlo. Sin eso, un
--    error de interpretación obliga a volver a pedirle los archivos a
--    la clínica; con esto, se corrige el código y se vuelve a procesar
--    lo que ya está cargado.
--
-- 2. **LA CLAVE ES (origen_sistema, origen_id).** Es lo que hace que
--    correr la migración dos veces no duplique nada. El hash de la fila
--    dice si el origen cambió desde la última vez.
--
-- 3. **LA MARCA DE MIGRACIÓN APAGA TODO ENVÍO.** Al cargar 2 800
--    clientes reales con sus mascotas, los trabajos nocturnos tendrían
--    de golpe cumpleaños que saludar, vacunas vencidas que recordar y
--    clientes «nuevos» a los que dar la bienvenida. Eso no puede pasar,
--    y no puede depender de que alguien se acuerde de apagar algo: la
--    marca viaja con la clínica y la levanta una persona, a mano, con
--    una confirmación que dice a cuántos clientes podría escribirles.
--
-- 4. **LO QUE NO SE PUDO RESOLVER VA A UNA COLA, NO AL OLVIDO.** Un
--    paciente cuyo dueño no se pudo identificar, una identificación de
--    siete dígitos, un servicio sin CABYS: todo eso se carga igual y
--    queda en `mig_pendientes`, que es lo que la pantalla de Calidad de
--    datos muestra. Descartar en silencio es perder al cliente.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. EL LOTE
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mig_lotes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  origen_sistema VARCHAR(40) NOT NULL DEFAULT 'digital_vet',
  etapa         VARCHAR(20) NOT NULL CHECK (etapa IN ('etapa1', 'etapa2')),
  /* `ensayo` = se calculó todo y no se escribió nada. */
  modo          VARCHAR(10) NOT NULL CHECK (modo IN ('ensayo', 'aplicado')),
  archivos      JSONB NOT NULL DEFAULT '[]'::jsonb,
  resumen       JSONB NOT NULL DEFAULT '{}'::jsonb,
  corrido_por   UUID REFERENCES personas(id) ON DELETE SET NULL,
  empezado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  terminado_en  TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_mig_lotes_tenant ON mig_lotes (tenant_id, empezado_en DESC);

-- ---------------------------------------------------------------------
-- 2. LO LEÍDO, CRUDO
-- ---------------------------------------------------------------------
--
-- Una sola tabla y no tres (`mig_dv_clientes`, `mig_dv_pacientes`,
-- `mig_dv_servicios`) como decía el prompt: las tres tendrían las
-- mismas seis columnas y se diferenciarían por el contenido de un
-- JSON. Tres tablas idénticas son tres lugares donde corregir el mismo
-- índice. `entidad` dice de cuál se trata.
CREATE TABLE IF NOT EXISTS mig_filas (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  lote_id       UUID NOT NULL REFERENCES mig_lotes(id) ON DELETE CASCADE,
  entidad       VARCHAR(20) NOT NULL
    CHECK (entidad IN ('cliente', 'paciente', 'servicio', 'consulta', 'venta')),
  /* El id del registro en Digital Vet. Puede faltar —el reporte de
     pacientes no trae el id del cliente— y por eso no es obligatorio. */
  origen_id     VARCHAR(60),
  /* La fila entera, tal como vino. Es lo que permite reprocesar sin
     volver a pedirle los archivos a la clínica. */
  cruda         JSONB NOT NULL,
  /* sha256 del contenido. Si cambia, el origen cambió. */
  hash          CHAR(64) NOT NULL,
  leida_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mig_filas_lote ON mig_filas (lote_id, entidad);
CREATE INDEX IF NOT EXISTS idx_mig_filas_origen
  ON mig_filas (tenant_id, entidad, origen_id);

-- ---------------------------------------------------------------------
-- 3. LAS COLAS DE CALIDAD DE DATOS
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mig_pendientes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  lote_id       UUID REFERENCES mig_lotes(id) ON DELETE SET NULL,
  /* Qué hay que resolver. Cada valor es una cola de la pantalla. */
  cola          VARCHAR(40) NOT NULL CHECK (cola IN (
    'identificacion_por_revisar',
    'posible_duplicado',
    'paciente_sin_dueno',
    'servicio_sin_cabys',
    'precio_por_revisar',
    'raza_sin_mapear',
    'telefono_invalido',
    'aplicacion_por_asignar',
    'item_sin_catalogo',
    'conflicto_editado'
  )),
  entidad       VARCHAR(20) NOT NULL,
  origen_id     VARCHAR(60),
  /* A qué registro de Vetline corresponde, si ya se creó. */
  destino_id    UUID,
  /* Qué pasa, en castellano, listo para mostrar. SIN DATOS
     PERSONALES en el informe: acá sí puede haber un nombre porque esto
     se ve en la pantalla de la clínica, que es su propio dato. */
  detalle       TEXT NOT NULL,
  /* Los candidatos, cuando hay que elegir: dueños posibles, mascotas
     posibles, el otro registro del duplicado. */
  candidatos    JSONB NOT NULL DEFAULT '[]'::jsonb,
  estado        VARCHAR(20) NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'resuelto', 'descartado')),
  resuelto_por  UUID REFERENCES personas(id) ON DELETE SET NULL,
  resuelto_en   TIMESTAMPTZ,
  creado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mig_pendientes_cola
  ON mig_pendientes (tenant_id, cola) WHERE estado = 'pendiente';

-- ---------------------------------------------------------------------
-- 4. EL ORIGEN, EN LOS REGISTROS REALES
-- ---------------------------------------------------------------------
--
-- Sin esto no hay reejecución segura: la segunda corrida no sabría que
-- este cliente ya se cargó. Y en la ficha permite mostrar «Importado de
-- Digital Vet», que es lo que le dice al médico que ese dato no lo
-- escribió nadie de la clínica.
ALTER TABLE propietarios
  ADD COLUMN IF NOT EXISTS origen_sistema VARCHAR(40),
  ADD COLUMN IF NOT EXISTS origen_id VARCHAR(60),
  ADD COLUMN IF NOT EXISTS importado_en TIMESTAMPTZ;

ALTER TABLE pacientes
  ADD COLUMN IF NOT EXISTS origen_sistema VARCHAR(40),
  ADD COLUMN IF NOT EXISTS origen_id VARCHAR(60),
  ADD COLUMN IF NOT EXISTS importado_en TIMESTAMPTZ,
  /* El número de expediente de Digital Vet cuando choca con uno que ya
     existe en Vetline: se asigna uno nuevo y el viejo queda visible. */
  ADD COLUMN IF NOT EXISTS expediente_anterior VARCHAR(40);

ALTER TABLE inv_servicios
  ADD COLUMN IF NOT EXISTS origen_sistema VARCHAR(40),
  ADD COLUMN IF NOT EXISTS origen_id VARCHAR(60),
  ADD COLUMN IF NOT EXISTS importado_en TIMESTAMPTZ,
  /* El precio salió de dividir el acumulado del período entre las
     unidades: es un promedio que puede incluir descuentos. */
  ADD COLUMN IF NOT EXISTS precio_por_revisar BOOLEAN NOT NULL DEFAULT false;

-- La clave de la reejecución. Parciales porque solo aplican a lo
-- importado: dos clientes creados a mano en la pantalla no tienen
-- origen y no deben chocar entre sí.
CREATE UNIQUE INDEX IF NOT EXISTS idx_propietarios_origen
  ON propietarios (tenant_id, origen_sistema, origen_id)
  WHERE origen_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_pacientes_origen
  ON pacientes (tenant_id, origen_sistema, origen_id)
  WHERE origen_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_servicios_origen
  ON inv_servicios (tenant_id, origen_sistema, origen_id)
  WHERE origen_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- 5. LA MARCA DE MIGRACIÓN: TODO ENVÍO APAGADO
-- ---------------------------------------------------------------------
ALTER TABLE tenants
  /* Mientras esté en `true`, NINGÚN mensaje sale hacia un cliente y
     ningún trabajo nocturno genera avisos ni oportunidades. */
  ADD COLUMN IF NOT EXISTS migracion_en_curso BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS migracion_activada_en TIMESTAMPTZ,
  /* Quién levantó la marca y cuándo. Es una decisión con consecuencias
     —a partir de ahí la clínica le escribe a gente de verdad— y tiene
     que tener nombre. */
  ADD COLUMN IF NOT EXISTS envios_liberados_por UUID REFERENCES personas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS envios_liberados_en TIMESTAMPTZ;

COMMENT ON COLUMN tenants.migracion_en_curso IS
  'Prompt 21 §1: con esto en true no sale ningún mensaje al cliente ni se generan oportunidades. Lo levanta una persona desde Administración, con una confirmación que dice a cuántos clientes podría escribirles.';

-- ---------------------------------------------------------------------
-- 6. RLS FORZADA
-- ---------------------------------------------------------------------
SET CONSTRAINTS ALL IMMEDIATE;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['mig_lotes', 'mig_filas', 'mig_pendientes'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_tenant', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (tenant_id = current_setting(''app.tenant_id'', true)::uuid)',
      t || '_tenant', t
    );
  END LOOP;
END $$;
