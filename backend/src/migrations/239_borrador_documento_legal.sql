-- =====================================================================
-- Vetline — Migración 239
-- UN DOCUMENTO LEGAL PUEDE ESTAR EN BORRADOR
--
-- `documentos_legales` tenía dos estados posibles y ninguna forma de
-- decir «esto está escrito pero todavía no rige»:
--
--   · `activo = true`  → es la versión vigente, la que ve el público;
--   · `activo = false` → es una versión vieja, reemplazada por otra.
--
-- Y el único camino para escribir un texto nuevo era **publicarlo**: el
-- endpoint del administrador desactiva la vigente e inserta la nueva ya
-- activa, en la misma transacción. No había manera de dejar un texto
-- redactado a la espera de que alguien lo revise.
--
-- Hace falta porque un texto legal no lo aprueba quien lo redacta. La
-- política de privacidad con la sección de Google Calendar la escribió
-- esta sesión; **publicarla sin que Miguel la lea sería ponerle a la
-- empresa una obligación que nadie revisó**.
--
-- `es_borrador` separa «vieja» de «todavía no rige»: las dos tienen
-- `activo = false` y son cosas distintas. Un borrador no lo devuelve
-- nunca el endpoint público —ese sigue pidiendo `activo = true`— y la
-- pantalla del administrador lo muestra aparte, con su botón de publicar.
-- =====================================================================

ALTER TABLE documentos_legales
  ADD COLUMN IF NOT EXISTS es_borrador BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN documentos_legales.es_borrador IS
  'El texto está escrito y NO rige: espera revisión. Distinto de '
  'activo = false sin borrador, que es una versión reemplazada. El '
  'endpoint público nunca devuelve un borrador.';

-- UN SOLO BORRADOR POR TIPO. Dos borradores del mismo documento serían
-- dos textos compitiendo por ser el próximo, y la pantalla tendría que
-- elegir uno: el índice convierte eso en un error de la base en vez de
-- en una decisión silenciosa. Guardar otra vez reemplaza el que había.
CREATE UNIQUE INDEX IF NOT EXISTS idx_documentos_legales_un_borrador
  ON documentos_legales (tipo)
  WHERE es_borrador;

-- Y UN BORRADOR NO PUEDE ESTAR ACTIVO. Es la contradicción que el
-- nombre de la columna promete que no existe, impuesta en la base y no
-- solo en el código que escribe.
ALTER TABLE documentos_legales
  DROP CONSTRAINT IF EXISTS borrador_no_rige;
ALTER TABLE documentos_legales
  ADD CONSTRAINT borrador_no_rige CHECK (NOT (es_borrador AND activo));
