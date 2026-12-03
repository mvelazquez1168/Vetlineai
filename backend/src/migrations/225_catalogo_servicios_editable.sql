-- =====================================================================
-- 225 — EL CATÁLOGO DE SERVICIOS SE PUEDE EDITAR
-- =====================================================================
--
-- Hasta hoy un servicio se creaba y no se podía tocar: al hacer clic en
-- una fila se abría la receta de insumos y nada más. Para corregir un
-- error de tipeo había que crear otro servicio, y de ahí salen los
-- duplicados que la clínica de demostración ya tiene («Consulta
-- general» con los códigos `S-CONSULTA` y `DEMO-CONS`).
--
-- LO QUE EL RELEVAMIENTO ENCONTRÓ, y por lo que editar es seguro: las
-- TRECE tablas que dependen de un servicio lo hacen **por id**:
--
--   com_reglas, exp_atencion_items, exp_estudios_lab,
--   exp_grooming_servicios, fid_beneficios, fid_paquete_componentes,
--   fid_paquete_consumos, inv_lista_precio_items, inv_servicio_insumos,
--   tipos_cita, vta_cargos, vta_presupuesto_lineas, vta_serie_dia.
--
-- Ninguna guarda el nombre ni el código como clave. Lo único que usa el
-- CÓDIGO son tres scripts de siembra y verificación, y para eso está el
-- alias que agrega esta migración.
-- =====================================================================

ALTER TABLE inv_servicios
  /* Para el cliente y para el asesor. */
  ADD COLUMN IF NOT EXISTS descripcion TEXT,
  /* Al unificar duplicados, el que se va apunta al que queda. NO se
     borra: los cargos, los comprobantes y las atenciones viejas siguen
     apuntando al id que usaron, y los reportes suman los dos siguiendo
     esta cadena. */
  ADD COLUMN IF NOT EXISTS reemplazado_por_id UUID
    REFERENCES inv_servicios(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reemplazado_en TIMESTAMPTZ,
  /* Los códigos que este servicio tuvo antes. Al cambiarle el código a
     un servicio, el viejo queda acá: una lista impresa o una
     importación que lo use lo sigue encontrando. Es el mismo recurso
     que `pacientes.numero_expediente_alias`. */
  ADD COLUMN IF NOT EXISTS codigo_alias TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now();

COMMENT ON COLUMN inv_servicios.reemplazado_por_id IS
  'Unificación de duplicados: el servicio absorbido apunta al que queda. El historial NO se reescribe; los reportes suman los dos siguiendo esta cadena.';

-- ---------------------------------------------------------------------
-- EL HISTORIAL DE PRECIOS DEL SERVICIO
-- ---------------------------------------------------------------------
--
-- `inv_precios_historial` existe desde la migración 159 y su trigger
-- estaba puesto SOLO en `inv_lista_precio_items`. El precio base de un
-- servicio se podía cambiar sin dejar rastro —bueno, no se podía
-- cambiar en absoluto, que es de lo que trata esta migración—, así que
-- el agujero no se notaba. Al volverlo editable hay que cerrarlo.
--
-- Hace falta una función aparte porque `inv_servicios` no tiene
-- `lista_id` ni `presentacion_id`, y la función de la 159 los lee de
-- `NEW`.
CREATE OR REPLACE FUNCTION inv_precio_servicio_cambio() RETURNS TRIGGER AS $$
DECLARE
  v_persona UUID;
BEGIN
  BEGIN
    v_persona := NULLIF(current_setting('app.persona_id', true), '')::uuid;
  EXCEPTION WHEN others THEN
    v_persona := NULL;
  END;

  IF TG_OP = 'UPDATE' AND NEW.precio IS NOT DISTINCT FROM OLD.precio THEN
    RETURN NULL;
  END IF;

  INSERT INTO inv_precios_historial
    (tenant_id, lista_id, presentacion_id, servicio_id,
     precio_anterior, precio_nuevo, cambiado_por)
  VALUES (
    COALESCE(NEW.tenant_id, OLD.tenant_id),
    NULL,
    NULL,
    COALESCE(NEW.id, OLD.id),
    CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.precio END,
    CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.precio END,
    v_persona
  );
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_inv_precio_servicio ON inv_servicios;
CREATE TRIGGER trg_inv_precio_servicio
  AFTER INSERT OR UPDATE OF precio ON inv_servicios
  FOR EACH ROW EXECUTE FUNCTION inv_precio_servicio_cambio();

-- ---------------------------------------------------------------------
-- LA UNIFICACIÓN, EN AUDITORÍA
-- ---------------------------------------------------------------------
--
-- Qué se unificó con qué, quién lo hizo, por qué y **cuántas filas se
-- movieron de cada cosa**. Sin el conteo, «se unificaron dos servicios»
-- no se puede comprobar después.
CREATE TABLE IF NOT EXISTS inv_servicio_unificaciones (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sobreviviente_id UUID NOT NULL REFERENCES inv_servicios(id) ON DELETE RESTRICT,
  absorbido_id   UUID NOT NULL REFERENCES inv_servicios(id) ON DELETE RESTRICT,
  /* `{"fid_paquete_componentes": 2, "inv_servicio_insumos": 5, …}` */
  movido         JSONB NOT NULL DEFAULT '{}'::jsonb,
  motivo         TEXT,
  hecho_por      UUID REFERENCES personas(id) ON DELETE SET NULL,
  hecho_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inv_servicio_unificaciones
  ON inv_servicio_unificaciones (tenant_id, hecho_en DESC);

ALTER TABLE inv_servicio_unificaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE inv_servicio_unificaciones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inv_servicio_unificaciones_tenant ON inv_servicio_unificaciones;
CREATE POLICY inv_servicio_unificaciones_tenant ON inv_servicio_unificaciones
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- EL CÓDIGO, ÚNICO SIN IMPORTAR MAYÚSCULAS
-- ---------------------------------------------------------------------
--
-- El índice que ya existe es `(tenant_id, codigo)` exacto: `S-CONSULTA`
-- y `s-consulta` conviven, y para una persona son el mismo código. No
-- se reemplaza el índice viejo —hacerlo sobre una tabla con datos pide
-- cuidado y no aporta—: se agrega el insensible a mayúsculas, que es el
-- que la validación va a mirar.
CREATE UNIQUE INDEX IF NOT EXISTS inv_servicios_codigo_insensible
  ON inv_servicios (tenant_id, lower(codigo));

-- Para buscar por un código viejo.
CREATE INDEX IF NOT EXISTS inv_servicios_alias
  ON inv_servicios USING gin (codigo_alias);
