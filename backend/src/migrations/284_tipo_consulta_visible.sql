-- 284 — el tipo de consulta que se le muestra a una persona
--
-- QUÉ PASABA
--
-- En Reportes → Atenciones cerradas, la columna «Tipo» decía
-- `consulta_general`. Es la clave interna, no una etiqueta: el nombre
-- que se le muestra a una persona vive en `exp_plantillas_atencion`
-- («Consulta general», «Dermatología», «Vacunación»…).
--
-- Y donde alguien lo intentó arreglar, lo hizo en la pantalla con
-- `String(tipo).replace(/_/g, " ")`, que da «consulta general»: sin
-- mayúscula y sin tilde en «Dermatología». Dos pantallas lo hacen así
-- hoy. Es la tercera forma de escribir lo mismo.
--
-- POR QUÉ UNA FUNCIÓN Y NO UN JOIN EN CADA CONSULTA
--
-- Porque es exactamente el caso de `raza_visible` y de
-- `persona_nombre_con_titulo`: un dato que se muestra en muchos lugares
-- y cuya regla —el catálogo si está, un respaldo legible si no— no puede
-- vivir repetida. La casa ya eligió este patrón dos veces.
--
-- LAS PLANTILLAS SON DE PLATAFORMA, y la de la clínica gana.
--
-- Escribí la función filtrando `pl.tenant_id = p_tenant_id` y no
-- devolvía nada: las seis plantillas tienen `tenant_id IS NULL` porque
-- son de la plataforma. La regla de verdad ya está en
-- `expediente/atencion.ts::aplicarPlantilla`: buscar por tipo entre las
-- activas y preferir la de la clínica sobre la de plataforma. Se copia
-- ESA, no una propia.
--
-- EL RESPALDO IMPORTA. Una atención importada puede traer un
-- `tipo_consulta` que ninguna plantilla declara. En ese caso la función
-- devuelve el texto con los guiones bajos cambiados por espacios y
-- SOLO la primera letra en mayúscula —`initcap` daba «Tipo Raro
-- Importado», que en español está mal—. No es perfecto, pero es legible
-- y nunca deja la clave cruda en pantalla.
CREATE OR REPLACE FUNCTION tipo_consulta_visible(p_tenant_id UUID, p_tipo VARCHAR)
RETURNS VARCHAR
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    (SELECT pl.nombre
       FROM exp_plantillas_atencion pl
      WHERE pl.tipo_consulta = p_tipo
        AND pl.activo
        AND (pl.tenant_id = p_tenant_id OR pl.tenant_id IS NULL)
      ORDER BY (pl.tenant_id IS NOT NULL) DESC
      LIMIT 1),
    NULLIF(
      upper(left(replace(btrim(COALESCE(p_tipo, '')), '_', ' '), 1))
        || substr(replace(btrim(COALESCE(p_tipo, '')), '_', ' '), 2),
      ''
    )
  )::varchar;
$$;

COMMENT ON FUNCTION tipo_consulta_visible(UUID, VARCHAR) IS
  'El tipo de consulta como se le muestra a una persona: el nombre de la '
  'plantilla de esa clínica si existe, y si no el código con los guiones '
  'bajos cambiados por espacios y en mayúscula inicial. Devuelve NULL '
  'cuando no hay tipo. Llámela en vez de escribir el replace otra vez.';
