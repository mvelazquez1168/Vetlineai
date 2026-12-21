-- =====================================================================
-- Migración 313 — LA LIMPIEZA DENTAL ES UN PREVENTIVO
-- =====================================================================
--
-- Punto 27 de la cola. Miguel, 16/12: «para Miguel son ventas», y las dos
-- decisiones que faltaban:
--
--   · **se repiten cada 12 meses, configurable por clínica**;
--   · **las extracciones NO cuentan** como limpieza, pero «TX periodontal
--     + extracción» SÍ, porque el tratamiento periodontal incluye la
--     limpieza.
--
-- La medición que lo precede está en
-- `docs/reportes/limpiezas-dentales-como-preventivo-2026-12-16.md`:
-- 321 cargos, 174 clientes, y 78 asignables sin inventar nada.
--
-- ---------------------------------------------------------------------
-- LO QUE **NO** HIZO FALTA TOCAR, Y VALE LA PENA DECIRLO
-- ---------------------------------------------------------------------
--
-- `preventivos_vigentes` ya sirve para el tipo nuevo sin cambiarla: su
-- rama `ELSE` agrupa por `COALESCE(subtipo_desparasitacion,'')`, que para
-- una limpieza dental es la cadena vacía, y «la última aplicación de cada
-- serie» con una sola serie es «la última limpieza». Lo mismo
-- `prev_serie_de_aplicacion`. Se comprobó leyendo las dos definiciones,
-- no suponiéndolo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. EL TERCER TIPO, CON EL PATRÓN DE LA 295
-- ---------------------------------------------------------------------
--
-- Se agrega al conjunto existente en vez de reescribir la lista. Hoy son
-- tres valores y escribirlos a mano parece inofensivo; es exactamente así
-- como se perdió uno en `correos_enviados.tipo`.
ALTER TABLE cuidados_preventivos DROP CONSTRAINT IF EXISTS cuidados_preventivos_tipo_check;

DO $$
DECLARE
  tipos text[];
BEGIN
  SELECT array_agg(DISTINCT t) INTO tipos
    FROM (
      SELECT unnest(ARRAY['limpieza_dental']) AS t
      UNION
      SELECT DISTINCT tipo::text FROM cuidados_preventivos
      UNION
      SELECT unnest(ARRAY['vacunacion', 'desparasitacion'])
    ) x;
  EXECUTE format(
    'ALTER TABLE cuidados_preventivos ADD CONSTRAINT cuidados_preventivos_tipo_check '
    'CHECK (tipo::text = ANY (%L))',
    tipos
  );
END $$;

COMMENT ON CONSTRAINT cuidados_preventivos_tipo_check ON cuidados_preventivos IS
  'Los tipos de cuidado preventivo. Se amplía agregando al conjunto, nunca reescribiendo la lista. '
  '«limpieza_dental» entró el 16/12/2026: es un procedimiento que se repite, tiene vencimiento y '
  'genera demanda, que es la definición de preventivo en este sistema.';

-- ---------------------------------------------------------------------
-- 2. CADA CUÁNTO SE REPITE, CONFIGURABLE POR CLÍNICA
-- ---------------------------------------------------------------------
--
-- Va al catálogo de políticas —el mismo lugar que el tope de antigüedad y
-- la tanda diaria— y no a una columna nueva de
-- `configuracion_notificaciones`: lo que se configura acá es CLÍNICO
-- («cada cuánto hay que limpiarle los dientes a un perro»), no un
-- parámetro de envío, y la pantalla de políticas ya existe.
--
-- MÍNIMO 3 Y MÁXIMO 60 por el mismo motivo que los otros tres: 0 meses
-- haría vencer la limpieza el mismo día y 999 la apagaría en silencio.
-- Seis meses es el intervalo que se usa en razas pequeñas braquicéfalas,
-- así que el mínimo no puede ser 12.
INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES (
  'recordatorios.meses_entre_limpiezas_dentales',
  'Cada cuántos meses se repite una limpieza dental',
  'Cuánto se espera entre una limpieza dental y la siguiente para calcular el próximo vencimiento. '
  'Por omisión 12 meses, que es lo que se usa en la mayoría de los pacientes; en razas pequeñas '
  'braquicéfalas suele ser cada 6. Cambiar este valor NO recalcula las limpiezas ya registradas: '
  'afecta a las que se registren a partir de entonces.',
  'numero',
  '12',
  '3',
  '60',
  'recordatorios',
  40
)
ON CONFLICT (clave) DO NOTHING;

-- ---------------------------------------------------------------------
-- 3. EL INTERRUPTOR Y LA VENTANA DE AVISO DEL TIPO NUEVO
-- ---------------------------------------------------------------------
--
-- Los otros dos tipos tienen los suyos (`vacunacion_activo`,
-- `dias_aviso_vacunacion`) y la consulta de la cola los lee con un CASE
-- por tipo cuyo `ELSE` es `false`: sin estas dos columnas, una limpieza
-- dental no saldría nunca y el motivo sería invisible.
--
-- QUINCE DÍAS Y NO SIETE: una limpieza dental hay que agendarla, muchas
-- veces con ayuno previo y con el día libre del dueño. Siete días de
-- aviso para un procedimiento que ocupa una mañana es avisar tarde.
ALTER TABLE configuracion_notificaciones
  ADD COLUMN IF NOT EXISTS limpieza_dental_activo BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS dias_aviso_limpieza_dental INTEGER NOT NULL DEFAULT 15;

COMMENT ON COLUMN configuracion_notificaciones.dias_aviso_limpieza_dental IS
  'Con cuántos días de anticipación se avisa que toca la limpieza dental. 15 y no 7 como los otros '
  'preventivos: una limpieza se agenda, a veces con ayuno previo, y el dueño necesita elegir el día.';

-- ---------------------------------------------------------------------
-- 4. LA AUDITORÍA DE LA ASIGNACIÓN
-- ---------------------------------------------------------------------
--
-- Las 78 limpiezas se asignan por una REGLA —«el cliente tiene una sola
-- mascota activa»— y no porque alguien lo haya mirado. Si mañana aparece
-- una mal asignada, hay que poder decir de qué cargo salió y por qué se
-- eligió esa mascota, y hay que poder deshacerla.
--
-- Misma forma que `preventivos_eliminados` (migración 306): la fila
-- entera en jsonb, para que una columna nueva entre sola.
CREATE TABLE IF NOT EXISTS limpiezas_dentales_asignadas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
    DEFERRABLE INITIALLY DEFERRED,
  cuidado_id UUID NOT NULL,
  paciente_id UUID NOT NULL,
  propietario_id UUID NOT NULL,
  -- El cargo de venta del que salió. Es la prueba de que no se inventó.
  cargo_id UUID,
  descripcion_cargo TEXT NOT NULL,
  fecha_cargo DATE NOT NULL,
  fecha_proxima DATE NOT NULL,
  meses_intervalo INTEGER NOT NULL,
  regla TEXT NOT NULL,
  asignado_por UUID REFERENCES personas(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED,
  asignado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_limpiezas_asignadas_tenant
  ON limpiezas_dentales_asignadas (tenant_id, asignado_en DESC);

COMMENT ON TABLE limpiezas_dentales_asignadas IS
  'De qué cargo de venta salió cada limpieza dental registrada por la asignación automática del '
  '16/12/2026, y con qué regla. Permite deshacerla: borrando el cuidado_preventivo y esta fila '
  'queda como antes. No se usa para las limpiezas que la clínica registre a mano.';

ALTER TABLE limpiezas_dentales_asignadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE limpiezas_dentales_asignadas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS limpiezas_dentales_asignadas_tenant ON limpiezas_dentales_asignadas;
CREATE POLICY limpiezas_dentales_asignadas_tenant ON limpiezas_dentales_asignadas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 5. LOS ÍTEMS QUE SON UNA LIMPIEZA, EN LA TABLA QUE YA DECIDE ESO
-- ---------------------------------------------------------------------
--
-- `mig_items_aplicacion.tipo` es la tabla donde la clínica ya validó qué
-- ítem de Digital Vet es una vacuna y cuál una desparasitación. Las
-- limpiezas estaban ahí como «otro». Marcarlas acá —y no en una lista
-- aparte— es lo que hace que la cola «por asignar» y la ficha las traten
-- igual que a las otras aplicaciones, sin un tercer camino.
--
-- LA REGLA DE MIGUEL, LITERAL:
--   · «LIMPIEZA DENTAL …» → sí;
--   · «TX PERIODONTAL … + EXTRACCIÓN …» → sí (el TX periodontal incluye
--     la limpieza);
--   · «EXTRACCION PIEZA DENTAL» y «EXTRACCIÓN DE 1 A 5 PIEZAS» → no.
--
-- Los productos de mostrador —VEGGIDENT, pasta, enjuague, cepillos— no
-- entran: no son procedimientos. El patrón pide «LIMPIEZA DENTAL» o «TX
-- PERIODONTAL», que ninguno de ellos tiene.
--
-- ESTA TABLA TIENE SU PROPIO CHECK, y hay que extenderlo primero.
--
-- Lo encontró correr la migración contra una COPIA RESTAURADA DE
-- PRODUCCIÓN, no contra la base de desarrollo: en desarrollo el UPDATE de
-- abajo no afecta ninguna fila —no hay limpiezas cargadas— así que el
-- CHECK nunca se evalúa y la migración pasa en verde. En producción hay
-- seis descripciones que coinciden, y habría fallado a mitad del
-- despliegue. Es el motivo por el que el ensayo se hace sobre los datos
-- de verdad y no sobre la base vacía.
ALTER TABLE mig_items_aplicacion DROP CONSTRAINT IF EXISTS mig_items_aplicacion_tipo_check;

DO $$
DECLARE
  tipos text[];
BEGIN
  SELECT array_agg(DISTINCT t) INTO tipos
    FROM (
      SELECT unnest(ARRAY['limpieza_dental']) AS t
      UNION
      SELECT DISTINCT tipo::text FROM mig_items_aplicacion WHERE tipo IS NOT NULL
      UNION
      SELECT unnest(ARRAY['vacunacion','desparasitacion','estudio','medicamento','otro'])
    ) x;
  EXECUTE format(
    'ALTER TABLE mig_items_aplicacion ADD CONSTRAINT mig_items_aplicacion_tipo_check '
    'CHECK (tipo::text = ANY (%L))',
    tipos
  );
END $$;

UPDATE mig_items_aplicacion
   SET tipo = 'limpieza_dental'
 WHERE tipo = 'otro'
   AND (
     item_normalizado LIKE '%limpieza dental%'
     OR (item_normalizado LIKE '%periodontal%' AND item_normalizado LIKE '%extracc%')
   );
