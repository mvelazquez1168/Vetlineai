-- =====================================================================
-- 236 — CAMBIAR DE DUEÑO, DEJAR SIN DUEÑO, Y PODER DESHACERLO
--
-- ---------------------------------------------------------------------
-- EL DEFECTO
-- ---------------------------------------------------------------------
--
-- El único lugar del sistema que cambiaba el dueño de una mascota era
-- la cola «Pacientes por asignar dueño» de la migración
-- (`migracion/estado.ts`), con **un solo clic y sin confirmación**: en
-- Medicavet esa cola tiene 964 filas, y un error de dedo mandaba la
-- mascota a otro cliente sin forma de volver atrás.
--
-- No había «cambiar de dueño» en ninguna parte. Ni para corregir el
-- error, ni para el caso normal —la mascota pasa a otro miembro de la
-- familia—.
--
-- ---------------------------------------------------------------------
-- POR QUÉ UNA TABLA Y NO UNA COLUMNA
-- ---------------------------------------------------------------------
--
-- Se podría haber guardado «dueño anterior» en `pacientes` y alcanzaría
-- para deshacer UNA vez. No alcanza para lo demás que el cambio tiene
-- que dejar: quién, cuándo, con qué motivo y en qué orden. Una mascota
-- que pasó por tres dueños en un mes es exactamente el caso donde
-- alguien va a preguntar qué pasó.
--
-- Y el registro NO ES SOLO AUDITORÍA: es de donde sale el «Deshacer».
--
-- ---------------------------------------------------------------------
-- EL MOTIVO ES UN CONJUNTO CERRADO
-- ---------------------------------------------------------------------
--
-- Tres valores, y la diferencia importa: `error_asignacion` dice que el
-- cambio corrige algo nuestro, `cambio_de_dueno` que es un hecho real
-- del cliente. Con texto libre, la mitad diría «corrección» y la otra
-- «se lo dio a la hija», y no se podría contar ni uno.
-- =====================================================================

CREATE TABLE IF NOT EXISTS paciente_cambios_dueno (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  paciente_id UUID NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  -- EL ANTERIOR PUEDE SER NULL en teoría (una mascota sin dueño no
  -- existe hoy en el modelo), pero la columna lo admite para no inventar
  -- un dueño si algún día existe.
  propietario_anterior_id UUID REFERENCES propietarios(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  propietario_nuevo_id UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  motivo VARCHAR(30) NOT NULL
    CHECK (motivo IN ('error_asignacion', 'cambio_de_dueno', 'sin_identificar', 'otro')),
  -- Obligatoria cuando el motivo es «otro»: lo exige el backend, no un
  -- CHECK, porque el mensaje de error tiene que ser una frase y no una
  -- violación de restricción.
  nota TEXT,
  -- SI VINO DE LA COLA, cuál fila. Es lo que permite que «Deshacer»
  -- devuelva también la fila a pendiente y no solo la mascota.
  pendiente_id UUID REFERENCES mig_pendientes(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  persona_id UUID REFERENCES personas(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Cuándo se deshizo, si se deshizo. Un cambio deshecho NO SE BORRA:
  -- que alguien asignó mal y lo corrigió es parte de la historia.
  deshecho_en TIMESTAMPTZ,
  deshecho_por UUID REFERENCES personas(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED
);

-- El índice que usa el «Deshacer» de 7 días: el último cambio de cada
-- paciente, y los de la cola.
CREATE INDEX IF NOT EXISTS idx_cambios_dueno_paciente
  ON paciente_cambios_dueno (paciente_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_cambios_dueno_pendiente
  ON paciente_cambios_dueno (pendiente_id) WHERE pendiente_id IS NOT NULL;

ALTER TABLE paciente_cambios_dueno ENABLE ROW LEVEL SECURITY;
ALTER TABLE paciente_cambios_dueno FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS paciente_cambios_dueno_tenant ON paciente_cambios_dueno;
CREATE POLICY paciente_cambios_dueno_tenant ON paciente_cambios_dueno
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE paciente_cambios_dueno IS
  'Cada vez que una mascota cambió de dueño: quién, cuándo, de quién a quién y con qué motivo. No es solo auditoría: de acá sale el «Deshacer» de 7 días de la cola de la migración y el aviso inmediato después de asignar.';

-- ---------------------------------------------------------------------
-- EL EVENTO EN LA LÍNEA DE TIEMPO DEL PACIENTE
-- ---------------------------------------------------------------------
--
-- `crm_interacciones.tipo` tiene FK contra este catálogo, así que sin
-- esta fila el evento no se puede escribir. Ya pasó dos veces que un
-- tipo nuevo se agregara a la unión de TypeScript y no acá (el 109 y
-- `documento_adjunto`): el registro fallaba en silencio, porque
-- `registrarInteraccion` atrapa su propio error para no tumbar la
-- operación que lo llamó.
--
-- `clinico = false`: quién es el dueño de una mascota no es información
-- clínica, y la recepción tiene que poder verlo.
-- ---------------------------------------------------------------------
INSERT INTO crm_tipos_evento (codigo, etiqueta, modulo, clinico, orden)
VALUES ('dueno_cambiado', 'Cambio de dueño', 'cliente', false, 25)
ON CONFLICT (codigo) DO NOTHING;
