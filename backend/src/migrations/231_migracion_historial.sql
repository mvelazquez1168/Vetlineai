-- =====================================================================
-- 231 — EL HISTORIAL IMPORTADO (prompt 21b, etapa 2)
-- =====================================================================
--
-- Seis años de Medicavet: 4 522 consultas, 49 005 líneas de venta, y
-- las vacunas, estudios y recetas que salen de cruzar las dos cosas.
--
-- ---------------------------------------------------------------------
-- LA DECISIÓN DE FONDO: EL HISTORIAL VA EN LAS TABLAS DE SIEMPRE
-- ---------------------------------------------------------------------
--
-- Se consideró un juego de tablas aparte (`hist_atenciones`,
-- `hist_ventas`…) y se descartó. El historial existe para que el CRM
-- sepa cuándo vino el cliente por última vez, para que la
-- estacionalidad vea seis años en vez de dos semanas, para que el
-- expediente muestre la consulta de 2022 y para que el carné de vacunas
-- salga completo. Todo eso son lecturas que ya están escritas sobre
-- `atenciones`, `vta_cuentas` y `cuidados_preventivos`.
--
-- Con tablas aparte habría que duplicar cada una de esas lecturas, y el
-- día que una se olvide, el historial desaparece de esa pantalla sin
-- que nada falle. Lo que distingue a una fila importada no es dónde
-- vive: es que **lleva su origen escrito**, y eso basta para tratarla
-- distinto donde haga falta.
--
-- ---------------------------------------------------------------------
-- LO QUE UNA FILA IMPORTADA NO PUEDE HACER
-- ---------------------------------------------------------------------
--
-- · Una venta importada **no mueve inventario, no pasa por caja y no
--   emite comprobante**. No hace falta una guarda nueva: se carga sin
--   `sesion_id` y sin movimiento, y ya está cobrada.
-- · Una atención importada es de **solo lectura**: estado `cerrada` y
--   `origen_sistema` no nulo. Las pantallas lo respetan.
-- · Una receta importada es **histórica**: nunca activa, nunca genera
--   un recordatorio de dosis.
-- · Un vencimiento ya pasado **no genera recordatorio**. Eso no se
--   impone acá sino en el job, que ya filtra por fecha futura, y se
--   verifica.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. EL ORIGEN, EN CADA TABLA QUE RECIBE HISTORIAL
-- ---------------------------------------------------------------------
ALTER TABLE atenciones
  ADD COLUMN IF NOT EXISTS origen_sistema VARCHAR(40),
  ADD COLUMN IF NOT EXISTS origen_id VARCHAR(60),
  ADD COLUMN IF NOT EXISTS importado_en TIMESTAMPTZ,
  /* El nombre del médico tal como venía, cuando no se pudo mapear a una
     persona de Vetline. Sin esto, la consulta de 2022 aparecería sin
     médico y el dato —que la clínica tiene— se perdería. */
  ADD COLUMN IF NOT EXISTS medico_nombre_origen VARCHAR(160);

ALTER TABLE vta_cuentas
  ADD COLUMN IF NOT EXISTS origen_sistema VARCHAR(40),
  ADD COLUMN IF NOT EXISTS origen_id VARCHAR(60),
  ADD COLUMN IF NOT EXISTS importado_en TIMESTAMPTZ;

ALTER TABLE cuidados_preventivos
  ADD COLUMN IF NOT EXISTS origen_sistema VARCHAR(40),
  ADD COLUMN IF NOT EXISTS origen_id VARCHAR(60),
  ADD COLUMN IF NOT EXISTS importado_en TIMESTAMPTZ,
  /* De dónde salió la aplicación: de la venta, del texto del
     expediente, o de los dos cruzados. Es lo que decide la confianza. */
  ADD COLUMN IF NOT EXISTS origen_dato VARCHAR(20),
  /* `confirmada` = venta y expediente coinciden, o venta con una sola
     mascota posible. `probable` = solo una de las dos fuentes.
     La clínica confirma las probables en la próxima visita. */
  ADD COLUMN IF NOT EXISTS confianza VARCHAR(20),
  ADD COLUMN IF NOT EXISTS confirmada_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS confirmada_por UUID REFERENCES personas(id) ON DELETE SET NULL;

ALTER TABLE exp_estudios_lab
  ADD COLUMN IF NOT EXISTS origen_sistema VARCHAR(40),
  ADD COLUMN IF NOT EXISTS origen_id VARCHAR(60),
  ADD COLUMN IF NOT EXISTS importado_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS confianza VARCHAR(20);

ALTER TABLE recetas
  ADD COLUMN IF NOT EXISTS origen_sistema VARCHAR(40),
  ADD COLUMN IF NOT EXISTS origen_id VARCHAR(60),
  ADD COLUMN IF NOT EXISTS importado_en TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cuidados_preventivos_confianza_check'
  ) THEN
    ALTER TABLE cuidados_preventivos
      ADD CONSTRAINT cuidados_preventivos_confianza_check
      CHECK (confianza IS NULL OR confianza IN ('confirmada', 'probable'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cuidados_preventivos_origen_dato_check'
  ) THEN
    ALTER TABLE cuidados_preventivos
      ADD CONSTRAINT cuidados_preventivos_origen_dato_check
      CHECK (origen_dato IS NULL OR origen_dato IN ('venta', 'expediente', 'ambos'));
  END IF;
END $$;

-- La clave de la reejecución, igual que en la etapa 1: parciales,
-- porque solo valen para lo importado.
CREATE UNIQUE INDEX IF NOT EXISTS idx_atenciones_origen
  ON atenciones (tenant_id, origen_sistema, origen_id) WHERE origen_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_vta_cuentas_origen
  ON vta_cuentas (tenant_id, origen_sistema, origen_id) WHERE origen_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_cuidados_origen
  ON cuidados_preventivos (tenant_id, origen_sistema, origen_id) WHERE origen_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_estudios_origen
  ON exp_estudios_lab (tenant_id, origen_sistema, origen_id) WHERE origen_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_recetas_origen
  ON recetas (tenant_id, origen_sistema, origen_id) WHERE origen_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- 1b. UNA ATENCIÓN IMPORTADA NO TIENE CITA
-- ---------------------------------------------------------------------
--
-- `atenciones.cita_id` era NOT NULL, y con razón: en Vetline una
-- atención nace cuando alguien marca la llegada de una cita. Esa es la
-- regla del sistema vivo y no se afloja.
--
-- Pero una consulta de 2022 **ocurrió**, y no fue una cita de esta
-- agenda. Se evaluó crear una cita histórica por cada consulta —4 522—
-- y se descartó por una razón concreta: `citas.medico_id` también es
-- obligatorio, y una parte de las consultas trae un médico que no tiene
-- usuario en Vetline. Habría que inventar un médico para poder inventar
-- una cita. Eso es exactamente lo que esta migración no hace.
--
-- Así que la columna pasa a admitir nulos y la regla se conserva con un
-- CHECK: **o viene de una cita, o viene de otro sistema**. Una atención
-- nueva sin cita sigue siendo imposible.
ALTER TABLE atenciones ALTER COLUMN cita_id DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'atencion_tiene_cita_o_origen') THEN
    ALTER TABLE atenciones
      ADD CONSTRAINT atencion_tiene_cita_o_origen
      CHECK (cita_id IS NOT NULL OR origen_sistema IS NOT NULL);
  END IF;
END $$;

COMMENT ON COLUMN atenciones.cita_id IS
  'Nulo SOLO en atenciones importadas de otro sistema (prompt 21b). El CHECK atencion_tiene_cita_o_origen lo impone: una atención creada en Vetline sigue necesitando su cita.';

-- ---------------------------------------------------------------------
-- 1c. NADIE DE LA CLÍNICA REGISTRÓ UNA VACUNA DE 2021
-- ---------------------------------------------------------------------
--
-- Mismo caso que `cita_id`, y la misma respuesta.
-- `cuidados_preventivos.registrado_por` era obligatorio porque en
-- Vetline una vacuna la aplica y la registra una persona. Una vacuna
-- importada no la registró nadie de acá: poner al operador que corrió
-- el guion diría que él la aplicó, y poner al médico de la consulta
-- diría que la registró cuando quizá solo la mencionó.
--
-- La columna admite nulos y el CHECK conserva la regla: o lo registró
-- alguien, o vino de otro sistema. Lo mismo con el médico de una receta
-- histórica, que puede no tener usuario en Vetline.
ALTER TABLE cuidados_preventivos ALTER COLUMN registrado_por DROP NOT NULL;
ALTER TABLE recetas ALTER COLUMN medico_id DROP NOT NULL;
-- Y el médico de la atención, por el mismo motivo: una parte de las
-- consultas de Digital Vet las firmó alguien que hoy no trabaja en la
-- clínica. Su nombre va en `medico_nombre_origen`, que es el dato que
-- la clínica tiene de verdad.
ALTER TABLE atenciones ALTER COLUMN medico_id DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cuidado_registrado_o_importado') THEN
    ALTER TABLE cuidados_preventivos
      ADD CONSTRAINT cuidado_registrado_o_importado
      CHECK (registrado_por IS NOT NULL OR origen_sistema IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'atencion_con_medico_o_importada') THEN
    ALTER TABLE atenciones
      ADD CONSTRAINT atencion_con_medico_o_importada
      CHECK (medico_id IS NOT NULL OR origen_sistema IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receta_con_medico_o_importada') THEN
    ALTER TABLE recetas
      ADD CONSTRAINT receta_con_medico_o_importada
      CHECK (medico_id IS NOT NULL OR origen_sistema IS NOT NULL);
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 2. LA RECETA HISTÓRICA: UN ESTADO, NO UNA BANDERA
-- ---------------------------------------------------------------------
--
-- `recetas.estado` ya tiene borrador/validada/emitida. Una receta de
-- 2022 no es ninguna de las tres: no se va a validar ni a emitir, y
-- dejarla en `emitida` la haría aparecer como tratamiento en curso.
--
-- Se agrega `historica` al CHECK **reescribiéndolo a partir del que
-- hay**, que es el patrón de la migración 208: copiar la lista a mano
-- es la forma segura de perder un valor.
DO $$
DECLARE
  definicion TEXT;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO definicion
    FROM pg_constraint WHERE conname = 'recetas_estado_check';
  IF definicion IS NULL THEN
    RAISE EXCEPTION 'No encontré recetas_estado_check';
  END IF;
  IF position('historica' IN definicion) = 0 THEN
    ALTER TABLE recetas DROP CONSTRAINT recetas_estado_check;
    EXECUTE 'ALTER TABLE recetas ADD CONSTRAINT recetas_estado_check ' ||
            replace(definicion, 'ARRAY[', 'ARRAY[''historica''::character varying, ');
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 3. LOS ÍTEMS QUE SON UNA APLICACIÓN
-- ---------------------------------------------------------------------
--
-- «1035 VACUNA MULTIPLE» es una vacuna; «VACUNA ANUAL CANINA (MULTIPLE
-- + RABIA)» son DOS aplicaciones; «Bravecto» es una desparasitación
-- externa. Eso no se puede deducir del nombre con una regla general y
-- tampoco se puede dejar escrito en el código: cada clínica vende lo
-- suyo, y Medicavet tiene que poder corregir la lista.
--
-- Por eso es una tabla por clínica, que el guion siembra con lo que
-- encuentra y la clínica valida ANTES de aplicar la migración.
CREATE TABLE IF NOT EXISTS mig_items_aplicacion (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  /* El nombre del ítem tal como aparece en las ventas, normalizado. */
  item_normalizado TEXT NOT NULL,
  /* Cómo aparecía, para que la clínica lo reconozca. */
  item_origen   TEXT NOT NULL,
  /* Cuántas líneas de venta tienen este ítem: ordena la revisión. */
  veces         INTEGER NOT NULL DEFAULT 0,
  tipo          VARCHAR(20) NOT NULL
    CHECK (tipo IN ('vacunacion', 'desparasitacion', 'estudio', 'medicamento', 'otro')),
  subtipo       VARCHAR(20)
    CHECK (subtipo IS NULL OR subtipo IN ('interna', 'externa')),
  /* `VACUNA ANUAL CANINA (MULTIPLE + RABIA)` vale por dos. */
  aplicaciones  INTEGER NOT NULL DEFAULT 1 CHECK (aplicaciones >= 1),
  /* El nombre de la vacuna o del producto, para el carné. */
  etiqueta      TEXT,
  /* El producto del catálogo, cuando se pudo ligar. */
  producto_id   UUID,
  servicio_id   UUID,
  /* La clínica lo revisó. Hasta que no, el guion lo usa igual pero lo
     reporta: no se frena la migración esperando una revisión, se la
     informa. */
  validado_en   TIMESTAMPTZ,
  validado_por  UUID REFERENCES personas(id) ON DELETE SET NULL,
  creado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_mig_items_aplicacion
  ON mig_items_aplicacion (tenant_id, item_normalizado);

-- ---------------------------------------------------------------------
-- 4. RLS FORZADA
-- ---------------------------------------------------------------------
SET CONSTRAINTS ALL IMMEDIATE;

ALTER TABLE mig_items_aplicacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE mig_items_aplicacion FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mig_items_aplicacion_tenant ON mig_items_aplicacion;
CREATE POLICY mig_items_aplicacion_tenant ON mig_items_aplicacion
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE mig_items_aplicacion IS
  'Prompt 21b §3: qué ítem de venta es una vacuna, una desparasitación, un estudio o un medicamento. Lo siembra el guion leyendo las ventas y lo valida la clínica: ninguna regla general puede decidirlo, y escribirlo en el código serviría para una sola clínica.';
