-- =====================================================================
-- Migración 308 — LA ACTIVIDAD ECONÓMICA, COMO ESTÁ INSCRITA
-- =====================================================================
--
-- Medicavet tiene inscrita la actividad **`7500.0`**: seis caracteres,
-- con un punto adentro. Hacienda se la acepta —está en la factura 2377
-- del 11/12/2026, aceptada, con `<CodigoActividadEmisor>7500.0</…>`— y
-- la base de Vetline la rechazaría: cuatro CHECK exigen `^[0-9]{6}$`.
--
-- O sea que hoy Medicavet **no puede ni guardar su propio código**. Y no
-- es un caso de borde: es el que va a usar desde enero.
--
-- LA REGLA DEL XSD ES «SEIS CARACTERES», NO «SEIS DÍGITOS». El esquema
-- v4.4 declara `CodigoActividadType` como un `xs:string` con
-- `length = 6`, sin `pattern`. Que los códigos del catálogo sean casi
-- todos numéricos es una costumbre, no la restricción, y la 137 ya lo
-- había escrito bien cuando creó `fact_emisor_actividades`
-- (`CHECK (length(codigo) = 6)`). Lo que quedó viejo son las cuatro de
-- las migraciones 091 y 100.
--
-- SE AFLOJA LO JUSTO: sigue exigiendo seis caracteres exactos. Un código
-- de cinco hace que Hacienda rechace el comprobante entero, así que esa
-- parte de la validación es la que importa y se queda.
-- =====================================================================

-- 1. El emisor.
ALTER TABLE fact_emisores
  DROP CONSTRAINT IF EXISTS fact_emisores_codigo_actividad_economica_check;
ALTER TABLE fact_emisores
  ADD CONSTRAINT fact_emisores_codigo_actividad_economica_check
  CHECK (length(codigo_actividad_economica) = 6);

-- 2. El comprobante, que guarda con qué actividad salió.
ALTER TABLE fact_comprobantes
  DROP CONSTRAINT IF EXISTS fact_comprobantes_codigo_actividad_emisor_check;
ALTER TABLE fact_comprobantes
  ADD CONSTRAINT fact_comprobantes_codigo_actividad_emisor_check
  CHECK (codigo_actividad_emisor IS NULL OR length(codigo_actividad_emisor) = 6);

ALTER TABLE fact_comprobantes
  DROP CONSTRAINT IF EXISTS fact_comprobantes_codigo_actividad_receptor_check;
ALTER TABLE fact_comprobantes
  ADD CONSTRAINT fact_comprobantes_codigo_actividad_receptor_check
  CHECK (codigo_actividad_receptor IS NULL OR length(codigo_actividad_receptor) = 6);

-- 3. El perfil de facturación del cliente (migración 100), que lleva la
--    actividad del RECEPTOR cuando el receptor la declara.
ALTER TABLE fact_perfiles_facturacion
  DROP CONSTRAINT IF EXISTS fact_perfiles_facturacion_codigo_actividad_check;
ALTER TABLE fact_perfiles_facturacion
  ADD CONSTRAINT fact_perfiles_facturacion_codigo_actividad_check
  CHECK (codigo_actividad IS NULL OR length(codigo_actividad) = 6);

COMMENT ON COLUMN fact_emisores.codigo_actividad_economica IS
  'La actividad por omisión, tal como está inscrita ante Tributación: SEIS CARACTERES, no '
  'seis dígitos. Medicavet usa «7500.0» y Hacienda se la acepta (factura 2377 del 11/12/2026). '
  'Las inscritas están en fact_emisor_actividades y la regla por línea de negocio en '
  'fact_actividad_por_linea (prompt 09b, B1).';
