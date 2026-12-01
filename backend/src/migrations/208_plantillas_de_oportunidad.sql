-- ---------------------------------------------------------------------
-- 208 — EL MENSAJE DE UNA OPORTUNIDAD, CONFIGURABLE Y EDITABLE
--       (§2 del paquete de la noche del 2026-11-30)
--
-- ---------------------------------------------------------------------
-- QUE ESTABA MAL
-- ---------------------------------------------------------------------
--
-- «Contactar» abria un modal que solo servia para decir que no se podia
-- hacer nada, con «Enviar» desactivado. Dos causas distintas, y las dos
-- reales:
--
--   1. UN TIPO SIN CORREO AUTOMATICO. `TIPO_POR_ORIGEN` cubre cuatro de
--      los ocho origenes; los otros cuatro —presupuesto sin convertir,
--      cambio de etapa, capacidad ociosa, inventario por vencer— caian
--      en «este caso se trabaja llamando».
--   2. UNA FILA SIN EL HECHO. Verificado en la base de demostracion: 2
--      de las 19 oportunidades abiertas de control sin agendar tienen
--      `datos` en NULL —son anteriores a la migracion 186—, y sin el
--      hecho la plantilla a medida no se puede armar.
--
-- Y una tercera que nadie habia reportado: el modal dejaba EDITAR el
-- mensaje y `contactarPorCorreo` ignoraba lo editado. Salia la plantilla
-- igual.
--
-- ---------------------------------------------------------------------
-- LA DECISION: LA CLINICA ESCRIBE EL MENSAJE, COMO EN LOS PROGRAMAS
-- ---------------------------------------------------------------------
--
-- El 15a ya resolvio este problema una vez: los seis correos de
-- fidelizacion comparten una plantilla que solo ENVUELVE el cuerpo, y el
-- cuerpo lo escribe la clinica con sus variables. Acá se usa el mismo
-- molde en vez de inventar otro.
--
--   · el catalogo nace con `tenant_id` NULL —la semilla de la
--     plataforma, patron de la 131—, y una clinica que lo edita se crea
--     su propia fila;
--   · las variables son las que el §2 pide: {{cliente}}, {{mascota}},
--     {{clinica}} y {{fecha}}. El enlace para agendar NO se incluye y no
--     es un olvido: hoy no existe una pagina publica donde el tutor
--     agende —es parte del prompt 05— y poner un enlace que lleve al
--     sistema interno seria mandarle al cliente una puerta cerrada. Se
--     anota como lo que falta en vez de inventarlo.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS crm_plantillas_oportunidad (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- NULL = la semilla de la plataforma, visible para todas las clinicas.
  tenant_id       UUID REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  origen          VARCHAR(40) NOT NULL,
  asunto          VARCHAR(200) NOT NULL,
  cuerpo          TEXT NOT NULL,
  activa          BOOLEAN NOT NULL DEFAULT true,
  actualizado_por UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Una por origen y por clinica; y una por origen para la plataforma.
CREATE UNIQUE INDEX IF NOT EXISTS crm_plantillas_oportunidad_tenant
  ON crm_plantillas_oportunidad (tenant_id, origen)
  WHERE tenant_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS crm_plantillas_oportunidad_plataforma
  ON crm_plantillas_oportunidad (origen)
  WHERE tenant_id IS NULL;

ALTER TABLE crm_plantillas_oportunidad ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_plantillas_oportunidad FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_plantillas_oportunidad_tenant ON crm_plantillas_oportunidad;
-- MISMA POLITICA QUE LOS CATALOGOS DE PLATAFORMA (vta_motivos_descuento):
-- se ve lo propio y lo de la plataforma; se escribe solo lo propio.
CREATE POLICY crm_plantillas_oportunidad_tenant ON crm_plantillas_oportunidad
  USING (tenant_id IS NULL OR tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

INSERT INTO crm_plantillas_oportunidad (tenant_id, origen, asunto, cuerpo)
SELECT * FROM (VALUES
  (NULL::uuid, 'control_no_agendado',
   'El control de {{mascota}}',
   E'Hola {{cliente}}.\n\nA {{mascota}} le corresponde su control desde el {{fecha}} y todavia no lo tenemos agendado. ¿Le buscamos un espacio esta semana?\n\nRespondanos a este correo o llamenos y lo coordinamos.'),
  (NULL::uuid, 'preventivo_por_vencer',
   'A {{mascota}} le toca su refuerzo',
   E'Hola {{cliente}}.\n\nA {{mascota}} le toca su refuerzo el {{fecha}}. Si quiere, le reservamos el espacio para esos dias.\n\nRespondanos a este correo o llamenos y lo coordinamos.'),
  (NULL::uuid, 'preventivo_vencido',
   'El refuerzo de {{mascota}} esta vencido',
   E'Hola {{cliente}}.\n\nA {{mascota}} le correspondia su refuerzo el {{fecha}} y todavia no lo aplicamos. Conviene ponerlo al dia; cuando guste lo coordinamos.'),
  (NULL::uuid, 'recompra',
   'Se le acaba el producto de {{mascota}}',
   E'Hola {{cliente}}.\n\nSegun lo que llevo la ultima vez, a {{mascota}} se le acaba su producto alrededor del {{fecha}}. Si quiere, se lo dejamos apartado.'),
  (NULL::uuid, 'presupuesto_sin_convertir',
   'Su presupuesto en {{clinica}}',
   E'Hola {{cliente}}.\n\nLe quedo pendiente el presupuesto que preparamos para {{mascota}}. Si tiene alguna duda sobre lo que incluye, con gusto se lo explicamos; y si prefiere hacerlo por partes, tambien se puede.'),
  (NULL::uuid, 'cambio_etapa_vida',
   '{{mascota}} entra en una etapa nueva',
   E'Hola {{cliente}}.\n\n{{mascota}} esta entrando en una etapa en la que conviene un chequeo distinto del de siempre. Cuando guste lo coordinamos y le explicamos que cambia.'),
  (NULL::uuid, 'inventario_por_vencer',
   'Una oferta para {{mascota}}',
   E'Hola {{cliente}}.\n\nTenemos una oferta en algo que {{mascota}} usa. Si le interesa, pase antes del {{fecha}}.')
) AS v(tenant_id, origen, asunto, cuerpo)
WHERE NOT EXISTS (
  SELECT 1 FROM crm_plantillas_oportunidad p
   WHERE p.tenant_id IS NULL AND p.origen = v.origen
);

-- ---------------------------------------------------------------------
-- EL TIPO DE CORREO NUEVO, EN LOS DOS CHECK
-- ---------------------------------------------------------------------
--
-- `notificaciones.tipo` y `correos_enviados.tipo` enumeran los tipos
-- permitidos. Olvidar uno de los dos ya costo un defecto (migracion
-- 050): el envio funcionaba y el registro fallaba.
--
-- EL CHECK SE REESCRIBE A PARTIR DEL QUE HAY, no a partir de una lista
-- escrita aca: copiar treinta y seis valores a mano es la forma segura
-- de perder uno y romper filas que ya existen. Esto lee la definicion
-- vigente, le agrega el valor nuevo y la vuelve a poner.
DO $$
DECLARE
  tabla text;
  nombre text;
  definicion text;
BEGIN
  FOREACH tabla IN ARRAY ARRAY['notificaciones', 'correos_enviados'] LOOP
    nombre := tabla || '_tipo_check';
    SELECT pg_get_constraintdef(oid) INTO definicion
      FROM pg_constraint
     WHERE conrelid = tabla::regclass AND conname = nombre;
    IF definicion IS NULL THEN
      RAISE EXCEPTION 'No encontre el CHECK % en %', nombre, tabla;
    END IF;
    IF position('oportunidad_contacto' IN definicion) > 0 THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', tabla, nombre);
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I %s',
      tabla,
      nombre,
      replace(
        definicion,
        'ARRAY[',
        'ARRAY[''oportunidad_contacto''::character varying, '
      )
    );
  END LOOP;
END $$;
