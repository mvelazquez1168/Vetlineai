-- =====================================================================
-- Migración 306 — LA MISMA APLICACIÓN CARGADA HASTA CUATRO VECES
-- =====================================================================
--
-- La importación de Digital Vet escribió la misma aplicación varias
-- veces: misma mascota, mismo tipo, misma serie de vacuna y **la misma
-- fecha de aplicación**. En producción son 516 grupos y 527 filas de
-- más sobre 267 mascotas (medido el 15/12 con lecturas).
--
-- Pasó porque la deduplicación de la carga era por `origen_id` —el
-- documento de venta y la línea—, y la misma dosis aparece en dos
-- documentos distintos: la venta y el expediente, o dos líneas de la
-- misma factura. El `ON CONFLICT DO NOTHING` sobre `idx_cuidados_origen`
-- hacía su trabajo; lo que faltaba era preguntar por la APLICACIÓN, no
-- por el papel de donde salió.
--
-- Esta migración NO borra nada. Crea el lugar donde queda registrado lo
-- que se borre, que es la condición que puso Miguel: «la tabla de
-- auditoría con cada fila eliminada completa». Borrar un registro
-- clínico sin poder reconstruirlo no es una opción.
-- =====================================================================

-- ---------------------------------------------------------------------
-- preventivos_eliminados — la fila completa, no un resumen
-- ---------------------------------------------------------------------
--
-- `fila` es el `row_to_json` de la fila entera. Es a propósito más que
-- las columnas de al lado: las columnas sirven para contar y buscar sin
-- abrir el jsonb, y el jsonb es lo que permite volver a insertarla tal
-- cual si mañana resulta que no era un duplicado. Si se agrega una
-- columna a `cuidados_preventivos`, el jsonb la trae sola; una lista de
-- columnas escrita a mano se habría quedado vieja sin avisar.
CREATE TABLE IF NOT EXISTS preventivos_eliminados (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                      DEFERRABLE INITIALLY DEFERRED,
  -- El id que tenía. SIN clave foránea: la fila ya no existe, ese es el
  -- punto.
  cuidado_id        UUID NOT NULL,
  -- LA QUE SE QUEDÓ. Tampoco lleva clave foránea, por la misma razón por
  -- la que la purga de la clínica difiere las suyas: una limpieza
  -- posterior no puede quedar trabada por la auditoría de la anterior.
  sobreviviente_id  UUID NOT NULL,
  paciente_id       UUID NOT NULL,
  tipo              VARCHAR(30) NOT NULL,
  serie             TEXT NOT NULL,
  fecha_aplicacion  DATE NOT NULL,
  -- CUÁNTAS REFERENCIAS SE MOVIERON A LA SOBREVIVIENTE, por tabla. Sin
  -- esto no habría forma de saber si al deshacer hay que devolver algo.
  referencias       JSONB NOT NULL DEFAULT '{}'::jsonb,
  fila              JSONB NOT NULL,
  motivo            VARCHAR(40) NOT NULL DEFAULT 'duplicado_de_la_importacion',
  eliminado_por     UUID REFERENCES personas(id),
  eliminado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_preventivos_eliminados_tenant
  ON preventivos_eliminados (tenant_id, eliminado_en DESC);
-- Para poder preguntar «¿qué se borró de esta mascota?» desde la ficha.
CREATE INDEX IF NOT EXISTS idx_preventivos_eliminados_paciente
  ON preventivos_eliminados (paciente_id);

ALTER TABLE preventivos_eliminados ENABLE ROW LEVEL SECURITY;
ALTER TABLE preventivos_eliminados FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS preventivos_eliminados_tenant ON preventivos_eliminados;
CREATE POLICY preventivos_eliminados_tenant ON preventivos_eliminados
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE preventivos_eliminados IS
  'Cada aplicación de cuidados_preventivos que se eliminó por duplicada, con la fila '
  'completa en jsonb para poder volver a insertarla, cuál quedó en su lugar y cuántas '
  'referencias se le movieron. La importación de Digital Vet cargó la misma aplicación '
  'hasta cuatro veces y la limpieza borra registros clínicos: sin esta tabla no habría '
  'vuelta atrás.';

-- ---------------------------------------------------------------------
-- LA SERIE DE UNA APLICACIÓN, EN UN SOLO LUGAR
-- ---------------------------------------------------------------------
--
-- Qué series cubre una aplicación ya estaba resuelto dentro de la vista
-- `preventivos_vigentes` (migración 272), con un CASE escrito ahí
-- adentro. La limpieza necesita exactamente el mismo criterio —si
-- agrupara distinto, borraría lo que la vista considera otra cosa— y
-- repetir el CASE en el código es la forma de que los dos diverjan sin
-- que nada se rompa.
--
-- Se extrae a una función y la vista pasa a usarla. No cambia ni una
-- fila: es el mismo CASE, movido.
CREATE OR REPLACE FUNCTION prev_serie_de_aplicacion(
  p_tipo    TEXT,
  p_vacuna  TEXT,
  p_subtipo TEXT
) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_tipo = 'vacunacion'
              THEN array_to_string(prev_series_de_vacuna(p_vacuna), '+')
              ELSE COALESCE(p_subtipo, '')
         END
$$;

COMMENT ON FUNCTION prev_serie_de_aplicacion(TEXT, TEXT, TEXT) IS
  'La serie que cubre una aplicación, como texto: para una vacuna, las vacunas que el '
  'texto nombra separadas por «+» (72 redacciones para seis vacunas en Medicavet); para '
  'una desparasitación, su subtipo. La usan la vista preventivos_vigentes y la limpieza '
  'de duplicados, que tienen que agrupar por lo mismo.';

-- La vista pasa a usarla. `CREATE OR REPLACE` y no `DROP`+`CREATE`: las
-- columnas son las mismas, con el mismo nombre, tipo y orden, así que no
-- hace falta tumbarla ni hay un instante en que falte.
CREATE OR REPLACE VIEW preventivos_vigentes
  WITH (security_invoker = true) AS
SELECT cp.id,
       cp.tenant_id,
       cp.paciente_id,
       cp.tipo,
       cp.fecha_aplicacion,
       cp.fecha_proxima_recomendada,
       cp.vacuna,
       cp.producto_desparasitacion,
       cp.subtipo_desparasitacion,
       cp.lote,
       cp.producto_id,
       cp.historico,
       cp.origen_sistema,
       cp.confianza,
       CASE WHEN cp.tipo = 'vacunacion'
            THEN prev_series_de_vacuna(cp.vacuna)
            ELSE ARRAY[COALESCE(cp.subtipo_desparasitacion, '')]
       END AS series,
       -- El `::varchar` NO es decorativo: la columna de la vista nació
       -- varchar porque el CASE viejo devolvia `subtipo_desparasitacion`,
       -- que lo es, y `CREATE OR REPLACE VIEW` no deja cambiarle el tipo a
       -- una columna. Sin el casteo la migracion falla entera.
       prev_serie_de_aplicacion(cp.tipo, cp.vacuna, cp.subtipo_desparasitacion)::varchar AS serie
  FROM cuidados_preventivos cp
  JOIN pacientes pa ON pa.id = cp.paciente_id
 WHERE pa.estado = 'activo'
   AND NOT EXISTS (
     SELECT 1
       FROM cuidados_preventivos c2
      WHERE c2.paciente_id = cp.paciente_id
        AND c2.tipo = cp.tipo
        AND c2.id <> cp.id
        AND c2.fecha_aplicacion > cp.fecha_aplicacion
        AND (CASE WHEN cp.tipo = 'vacunacion'
                  THEN prev_series_de_vacuna(cp.vacuna)
                         <@ prev_series_de_vacuna(c2.vacuna)
                  ELSE COALESCE(c2.subtipo_desparasitacion, '')
                         = COALESCE(cp.subtipo_desparasitacion, '')
             END)
   );
