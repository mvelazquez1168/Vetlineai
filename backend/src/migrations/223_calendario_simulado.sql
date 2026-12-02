-- =====================================================================
-- 223 — El calendario SIMULADO, que es el que corre en desarrollo
-- =====================================================================
--
-- El prompt 05 §3 pide una interfaz de calendario con dos
-- implementaciones: la simulada —la de omisión en desarrollo y en los
-- verificadores— y la real de Google.
--
-- POR QUÉ EL SIMULADO NECESITA UNA TABLA Y NO UN `Map` EN MEMORIA.
--
-- La verificación del §4 exige poder «mover en el calendario simulado
-- una cita de Vetline» y comprobar que la cita se mueve en Vetline y
-- dispara el aviso al cliente. Eso es un cambio que entra DESDE AFUERA:
-- lo hace otro proceso (el verificador, o la pantalla del médico) y lo
-- tiene que leer el job de sincronización. Con un `Map` de módulo, el
-- verificador escribiría en su propia copia y el job leería la suya: la
-- prueba pasaría sin probar nada, que es el defecto que acabo de
-- encontrar en el verificador de pantallas.
--
-- Esta tabla ES el calendario externo, del lado de afuera. Por eso
-- guarda lo que guardaría Google —título incluido— y no se parece a
-- `cal_eventos`, que es nuestro mapeo cita ↔ evento.
-- =====================================================================

CREATE TABLE IF NOT EXISTS cal_simulado_eventos (
  /* El id que el «proveedor» le asigna al evento. Es la contraparte del
     `evento_id` de Google, y por eso es TEXT y no UUID: nadie debe
     poder suponer su forma. */
  evento_id   TEXT PRIMARY KEY,
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  conexion_id UUID NOT NULL REFERENCES cal_conexiones(id) ON DELETE CASCADE,
  /* La cita de Vetline que el evento representa, si lo pusimos
     nosotros. NULL = evento propio del médico (el dentista), que la
     disponibilidad toma como bloque ocupado y NUNCA se convierte en
     cita. */
  cita_id     UUID REFERENCES citas(id) ON DELETE SET NULL,
  titulo      TEXT,
  descripcion TEXT,
  desde       TIMESTAMPTZ NOT NULL,
  hasta       TIMESTAMPTZ NOT NULL CHECK (hasta > desde),
  todo_el_dia BOOLEAN NOT NULL DEFAULT false,
  /* `transparente` es el «disponible» de Google: un evento marcado así
     NO ocupa al médico. Se respeta, porque un médico que marca un
     recordatorio como disponible está diciendo justamente eso. */
  transparente BOOLEAN NOT NULL DEFAULT false,
  cancelado   BOOLEAN NOT NULL DEFAULT false,
  /* Sube en cada cambio. Es el reloj del calendario simulado: la
     sincronización incremental pide «lo que cambió después de N», que es
     lo que hace el `syncToken` de Google. */
  version     BIGINT NOT NULL,
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cal_simulado_conexion
  ON cal_simulado_eventos (conexion_id, version);
CREATE INDEX IF NOT EXISTS idx_cal_simulado_cita
  ON cal_simulado_eventos (cita_id) WHERE cita_id IS NOT NULL;

/* El reloj es GLOBAL y no por conexión: una secuencia alcanza y evita
   que dos escrituras simultáneas se asignen la misma versión, que es lo
   que dejaría un cambio invisible para la sincronización incremental. */
CREATE SEQUENCE IF NOT EXISTS cal_simulado_version_seq;

ALTER TABLE cal_simulado_eventos
  ALTER COLUMN version SET DEFAULT nextval('cal_simulado_version_seq');

COMMENT ON TABLE cal_simulado_eventos IS
  'El calendario externo simulado (prompt 05 §3). Está del lado de AFUERA: representa lo que vive en los servidores del proveedor, no nuestro mapeo. Es la implementación por omisión en desarrollo y la que usan los verificadores.';

-- RLS forzada igual que el resto: aunque sea un doble del mundo
-- exterior, vive en nuestra base y cuelga de un tenant.
ALTER TABLE cal_simulado_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE cal_simulado_eventos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cal_simulado_eventos_tenant ON cal_simulado_eventos;
CREATE POLICY cal_simulado_eventos_tenant ON cal_simulado_eventos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- Lo que le faltaba a `cal_conexiones` para la sincronización entrante
-- ---------------------------------------------------------------------

-- Hasta dónde llegó la sincronización incremental del simulado. En
-- Google eso es el `sync_token` (opaco) que ya existe; acá es un número
-- y hace falta una columna propia para no guardar un número en una
-- columna que el proveedor real llena con otra cosa.
ALTER TABLE cal_conexiones
  ADD COLUMN IF NOT EXISTS version_vista BIGINT NOT NULL DEFAULT 0;

COMMENT ON COLUMN cal_conexiones.version_vista IS
  'Reloj del calendario simulado ya procesado. El proveedor real usa sync_token: son dos mecanismos distintos y por eso son dos columnas, no una que signifique dos cosas según el proveedor.';

-- Cuándo se reconcilió por última vez, que es distinto de cuándo se
-- sincronizó: la reconciliación es la red de seguridad del §4 y su
-- atraso es lo que hay que poder ver.
ALTER TABLE cal_conexiones
  ADD COLUMN IF NOT EXISTS ultima_reconciliacion_en TIMESTAMPTZ;
