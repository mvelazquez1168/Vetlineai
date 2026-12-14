-- ---------------------------------------------------------------------
-- QUIÉN APORTA EL PATROCINIO — punto 5 de la cola del 14 de diciembre
-- ---------------------------------------------------------------------
--
-- El campo de la pantalla decía «Marca que aporta» y se llenaba con
-- `inv_proveedores`. AgroVet del Valle y BioLab son PROVEEDORES; el
-- catálogo Marcas se veía vacío porque es otra tabla, `inv_marcas`, y
-- nadie escribía ahí. Medido en producción el 11 de diciembre:
--
--   clínica                 proveedores   marcas   productos con marca
--   Medicavet                        51        0                     0
--   Clínica Demo Vetline              6        0                     0
--
-- Es el mismo defecto de siempre: el nombre no describe lo real. Y acá
-- no alcanzaba con renombrar el campo a «Proveedor», porque un
-- patrocinio de verdad lo pone una MARCA --Bayer, Hill's-- que muchas
-- veces no es el proveedor que factura. Las dos cosas son legítimas, así
-- que las dos tienen que poder aportar.
--
-- POR QUÉ NO SE REEMPLAZA `proveedor_id` POR UNO SOLO GENÉRICO. Un
-- `aportante_id` con un `aportante_tipo` al lado pierde la clave
-- foránea: nada impediría guardar el id de un proveedor diciendo que es
-- una marca, ni borrar la marca que un patrocinio vigente usa. Con dos
-- columnas, cada una con su FK y su ON DELETE RESTRICT, la base sigue
-- sosteniendo lo que la pantalla promete.
--
-- Los patrocinios que ya existen no se tocan: siguen siendo de su
-- proveedor, que es lo que alguien cargó y es verdad.
-- ---------------------------------------------------------------------

ALTER TABLE app_patrocinios
  ADD COLUMN IF NOT EXISTS marca_id UUID REFERENCES inv_marcas(id) ON DELETE RESTRICT
    DEFERRABLE INITIALLY DEFERRED;

-- `proveedor_id` deja de ser obligatorio: ahora puede aportar la marca.
ALTER TABLE app_patrocinios ALTER COLUMN proveedor_id DROP NOT NULL;

-- EXACTAMENTE UNO DE LOS DOS. Ni ninguno --un patrocinio sin
-- patrocinador no es nada-- ni los dos --y entonces el reporte al
-- patrocinador no sabría a quién va dirigido--.
ALTER TABLE app_patrocinios DROP CONSTRAINT IF EXISTS app_patrocinios_un_aportante;
ALTER TABLE app_patrocinios
  ADD CONSTRAINT app_patrocinios_un_aportante
  CHECK ((proveedor_id IS NOT NULL) <> (marca_id IS NOT NULL));

CREATE INDEX IF NOT EXISTS app_patrocinios_marca
  ON app_patrocinios (tenant_id, marca_id)
  WHERE marca_id IS NOT NULL;

COMMENT ON COLUMN app_patrocinios.marca_id IS
  'La marca que aporta, cuando el patrocinador es una marca y no el proveedor que factura. '
  'Excluyente con proveedor_id: lo impone app_patrocinios_un_aportante.';
