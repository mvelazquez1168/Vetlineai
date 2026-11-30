-- ---------------------------------------------------------------------
-- 202 — Las oportunidades se pueden trabajar: valor de verdad, llamadas
-- registradas y acciones en bloque.
-- Revisión de la tarde del 2026-11-30, §3.
--
-- ---------------------------------------------------------------------
-- 1. «SIN ESTIMAR» NO ES CERO
-- ---------------------------------------------------------------------
--
-- `valor_estimado` era `NOT NULL DEFAULT 0`, y los detectores escribían
-- 0 cuando no encontraban precio. Son dos cosas distintas metidas en el
-- mismo número:
--
--   · «esta oportunidad vale ₡0» (no existe: nadie trabaja algo que no
--     vale nada), y
--   · «no sé cuánto vale».
--
-- La consecuencia se veía en la pantalla: 55 oportunidades abiertas por
-- ₡0, que es la clase de número que enseña a no mirar el total. Con
-- `NULL` el total suma lo que sabe y dice cuántas no sabe.
--
-- `valor_origen` existe para poder explicarlo y auditarlo, igual que
-- `PrecioResuelto.origen` en `inventario/precios.ts`: un número sin su
-- procedencia no se puede discutir.
--
-- NO SE CONVIERTEN LOS CEROS QUE YA ESTÁN. Un 0 de una fila vieja puede
-- ser un precio real; y la detección es idempotente por
-- `clave_dedupe`, así que la próxima corrida los reescribe con su
-- origen. Convertirlos a mano sería inventar.
-- ---------------------------------------------------------------------

ALTER TABLE crm_oportunidades
  ALTER COLUMN valor_estimado DROP NOT NULL,
  ALTER COLUMN valor_estimado DROP DEFAULT,
  ADD COLUMN IF NOT EXISTS valor_origen VARCHAR(24);

COMMENT ON COLUMN crm_oportunidades.valor_estimado IS
  'Cuánto vale si se cierra. NULL = no se sabe (no hay precio cargado), que NO es cero.';
COMMENT ON COLUMN crm_oportunidades.valor_origen IS
  'De dónde salió el número: lista_precio, precio_base, presupuesto, cargo_historico. NULL cuando el valor es NULL.';

-- ---------------------------------------------------------------------
-- 2. LA LLAMADA, CON SU RESULTADO
-- ---------------------------------------------------------------------
--
-- El §3 pide «llamar y registrar el resultado (contestó, agendó, no le
-- interesa, número equivocado, no contesta)». Hasta hoy el CRM solo
-- podía marcar «contactada», que mete en la misma bolsa un cliente que
-- dijo «no me interesa» y uno que no contestó el teléfono. Son dos
-- trabajos distintos: al segundo se lo vuelve a llamar.
--
-- TABLA PROPIA Y NO UNA COLUMNA EN LA OPORTUNIDAD: a un cliente se lo
-- llama tres veces antes de darlo por perdido, y «el último resultado»
-- borraría los dos anteriores. Lo que la recepción necesita saber es
-- «ya lo llamé dos veces y no contesta», y eso es una lista.
--
-- `numero_equivocado` NO cierra la oportunidad por sí mismo: cierra el
-- CANAL. El dato malo es el teléfono, y eso se arregla en la ficha del
-- cliente, no descartando la oportunidad.
CREATE TABLE IF NOT EXISTS crm_llamadas (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  oportunidad_id  UUID REFERENCES crm_oportunidades(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  propietario_id  UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  resultado       VARCHAR(24) NOT NULL CHECK (resultado IN (
                    'contesto', 'agendo', 'no_le_interesa', 'numero_equivocado', 'no_contesta'
                  )),
  nota            TEXT,
  llamada_por     UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  llamada_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS crm_llamadas_oportunidad
  ON crm_llamadas (oportunidad_id, llamada_en DESC);
CREATE INDEX IF NOT EXISTS crm_llamadas_cliente
  ON crm_llamadas (tenant_id, propietario_id, llamada_en DESC);

ALTER TABLE crm_llamadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_llamadas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_llamadas_tenant ON crm_llamadas;
CREATE POLICY crm_llamadas_tenant ON crm_llamadas
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

-- ---------------------------------------------------------------------
-- 3. QUÉ SERVICIO ES «LA CONSULTA DE CONTROL»
-- ---------------------------------------------------------------------
--
-- El valor de una oportunidad de «control sin agendar» es el precio de
-- la consulta de control, y el sistema no tenía forma de saber cuál de
-- los servicios del catálogo es esa. Antes de crear una política para
-- que la clínica lo configure —un campo más que nadie llena—, se
-- resuelve por lo que la clínica YA HIZO: el servicio de la línea
-- «consulta» que más veces cobró en los últimos doce meses.
--
-- Esta bandera es el escape para cuando eso no alcanza: una clínica que
-- cobra dos tipos de consulta parecidos puede marcar cuál es la de
-- control. Nace en NULL para todos y nadie tiene que tocarla.
ALTER TABLE inv_servicios
  ADD COLUMN IF NOT EXISTS es_consulta_de_control BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN inv_servicios.es_consulta_de_control IS
  'Marca el servicio que el CRM usa para valorar un «control sin agendar». Sin ninguno marcado, se usa el servicio de consulta más cobrado del último año. Revisión de la tarde del 2026-11-30, §3.';

CREATE UNIQUE INDEX IF NOT EXISTS inv_servicios_una_consulta_control
  ON inv_servicios (tenant_id) WHERE es_consulta_de_control;
