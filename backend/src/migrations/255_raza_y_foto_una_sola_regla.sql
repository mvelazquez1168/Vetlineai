-- ---------------------------------------------------------------------
-- LA RAZA Y LA FOTO DE UNA MASCOTA SE LEEN DE UNA SOLA FORMA
-- ---------------------------------------------------------------------
--
-- Dos datos que el sistema mostraba distinto según la pantalla.
--
-- ---------------------------------------------------------------------
-- LA RAZA: CATÁLOGO SI HAY, TEXTO SI NO
-- ---------------------------------------------------------------------
--
-- `pacientes` guarda la raza dos veces: `raza_id` apunta al catálogo y
-- `raza` es el texto libre que trae una importación o un alta rápida.
-- No es una duplicación nueva: es lo que deja migrar miles de fichas de
-- otro sistema, donde la raza venía escrita a mano.
--
-- El problema era que cada consulta elegía una. La app del cliente lee
-- `p.raza` y la ficha de la clínica leía `r.nombre`: Toby decía «Golden
-- Retriever» en el teléfono del dueño y «Desconocido» en la pantalla de
-- la doctora, el mismo día, el mismo paciente.
--
-- La regla ya existía escrita a mano en cinco archivos
-- —`COALESCE(r.nombre, pa.raza)`— y faltaba en diecisiete. Una regla
-- copiada veintidós veces no es una regla: es veintidós oportunidades
-- de que una quede vieja. Acá queda UNA, y las consultas la llaman.
--
-- ---------------------------------------------------------------------
-- LA FOTO: LA MISMA URL PARA TODOS
-- ---------------------------------------------------------------------
--
-- `GET /api/pacientes/:id/foto` existe desde la fase 1 de la app del
-- cliente y la ficha ya armaba su URL con la marca de tiempo. Ninguna
-- otra pantalla lo hacía, así que el dueño cambiaba la foto de su perro
-- desde el teléfono y en la clínica seguía el ícono de huellas.
--
-- La marca de tiempo NO es decoración: sin ella el navegador se queda
-- con la foto anterior hasta que suelte su caché, y «cambié la foto y
-- no se ve» es exactamente el reclamo que esto viene a cerrar.
-- ---------------------------------------------------------------------

-- `STABLE` y no `IMMUTABLE`: lee de `razas`, y esa tabla puede cambiar
-- dentro de la misma transacción.
CREATE OR REPLACE FUNCTION raza_visible(p_raza_id UUID, p_raza VARCHAR)
RETURNS VARCHAR
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    (SELECT r.nombre FROM razas r WHERE r.id = p_raza_id),
    NULLIF(btrim(p_raza), '')
  )::varchar;
$$;

COMMENT ON FUNCTION raza_visible(UUID, VARCHAR) IS
  'La raza que se le muestra a una persona: la del catálogo si la hay, '
  'el texto libre si no, y NULL si no hay ninguna de las dos. Llámela '
  'en vez de escribir el COALESCE otra vez.';

-- `IMMUTABLE` sí: solo arma una cadena con lo que recibe.
CREATE OR REPLACE FUNCTION foto_url_paciente(
  p_id UUID,
  p_foto_clave VARCHAR,
  p_foto_actualizada_en TIMESTAMPTZ
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_foto_clave IS NULL OR btrim(p_foto_clave) = '' THEN NULL
    ELSE '/api/pacientes/' || p_id::text || '/foto?v=' ||
         COALESCE(extract(epoch FROM p_foto_actualizada_en)::bigint, 0)::text
  END;
$$;

COMMENT ON FUNCTION foto_url_paciente(UUID, VARCHAR, TIMESTAMPTZ) IS
  'La URL de la foto de una mascota, con la marca de tiempo que obliga '
  'al navegador a recargarla cuando cambia. NULL si no tiene foto.';
