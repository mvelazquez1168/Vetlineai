-- ---------------------------------------------------------------------
-- EL COSTO DE LOS BENEFICIOS, MEDIBLE — revisión de la tarde del
-- 2026-11-30, cierre de la §9 del prompt 15a.
--
-- ---------------------------------------------------------------------
-- QUÉ ESTABA ROTO, Y NO ERA SOLO EL NÚMERO
-- ---------------------------------------------------------------------
--
-- El tablero de fidelización mostraba `costoBeneficios: null` con esta
-- explicación: «la caja todavía no marca el beneficio». Al ir a
-- conectarlo aparecieron DOS cosas peores que un número faltante:
--
--   1. El beneficio que la clínica configura en un programa
--      —«10 % en la consulta de chequeo» en la bienvenida, «15 % en un
--      baño» en el cumpleaños— viaja en la plantilla como la variable
--      `{{beneficio}}`, y `aplicar()` del job BORRABA las variables que
--      no sabía resolver. `{{beneficio}}` no estaba entre las que
--      resuelve. Resultado: el cliente recibía el correo sin el
--      beneficio, y la clínica creía que lo estaba ofreciendo.
--
--   2. Aun si el texto hubiera salido, nada quedaba registrado. El
--      cliente llegaba con el correo en la mano y el cajero le hacía un
--      descuento a mano, indistinguible de cualquier otro. Por eso el
--      costo no se podía medir: no era que faltara una columna, era que
--      el beneficio del programa no existía como dato.
--
-- ---------------------------------------------------------------------
-- LA DECISIÓN: EL BENEFICIO DEL PROGRAMA ES UN BENEFICIO DE VERDAD
-- ---------------------------------------------------------------------
--
-- `fid_beneficios` ya era la tabla de los beneficios de referidos, con
-- su estado, su vencimiento y —desde la §5 de hoy— su aplicación real en
-- la caja. Un beneficio de programa es la misma cosa, así que va en la
-- misma tabla en vez de en una nueva:
--
--   · `rol` suma 'programa' a 'refiere' y 'referido';
--   · `inscripcion_id` dice de qué inscripción salió, y por eso el
--     tablero puede sumar el costo POR TIPO DE PROGRAMA;
--   · un índice único parcial sobre `inscripcion_id` garantiza UNO por
--     inscripción: el job corre todos los días y el paso puede
--     reintentarse.
--
-- `monto_aplicado` es el costo real, en colones, de lo que se aplicó.
-- NO se puede derivar del porcentaje: el 10 % de qué depende de la
-- línea a la que el cajero lo aplicó. Y no se deriva del descuento del
-- cargo, porque una línea puede llevar el beneficio más otro descuento.
-- Se escribe cuando se aplica, que es el único momento en que se sabe.
-- ---------------------------------------------------------------------

ALTER TABLE fid_beneficios
  ADD COLUMN IF NOT EXISTS monto_aplicado NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS inscripcion_id UUID
    REFERENCES fid_inscripciones(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

COMMENT ON COLUMN fid_beneficios.monto_aplicado IS
  'Lo que costó de verdad, en moneda, al aplicarlo en la caja. NULL mientras está pendiente.';
COMMENT ON COLUMN fid_beneficios.inscripcion_id IS
  'La inscripción del programa que lo otorgó. NULL en los beneficios de referido.';

ALTER TABLE fid_beneficios DROP CONSTRAINT IF EXISTS fid_beneficios_rol_check;
ALTER TABLE fid_beneficios
  ADD CONSTRAINT fid_beneficios_rol_check
  CHECK (rol IN ('refiere', 'referido', 'programa'));

-- UNO POR INSCRIPCIÓN. El job de fidelización corre todos los días y un
-- paso puede reintentarse; sin esto, el mismo cliente acumularía un
-- beneficio por corrida.
CREATE UNIQUE INDEX IF NOT EXISTS fid_beneficios_uno_por_inscripcion
  ON fid_beneficios (inscripcion_id)
  WHERE inscripcion_id IS NOT NULL;

-- Para el tablero: el costo por período y por tipo de programa.
CREATE INDEX IF NOT EXISTS fid_beneficios_aplicados
  ON fid_beneficios (tenant_id, estado, aplicado_en);

-- ---------------------------------------------------------------------
-- EL MOTIVO DE DESCUENTO DEL PROGRAMA
-- ---------------------------------------------------------------------
--
-- Mismo criterio que el «Beneficio de referido» de la 204: cobrar menos
-- que la lista lleva su motivo y su código de Hacienda. Código 06,
-- «otros descuentos», que es el que corresponde a un descuento comercial
-- otorgado por un programa de la clínica.
INSERT INTO vta_motivos_descuento (tenant_id, etiqueta, codigo_hacienda, exige_autorizacion,
                                   activo, orden)
-- CON `tenant_id` NULL: es el catalogo DE LA PLATAFORMA, el mismo patron
-- de la semilla de la 131. Sembrarlo por tenant —como estaba— dejaba a
-- toda clinica creada despues de esta migracion sin el motivo, y el
-- beneficio se volvia imposible de aplicar en su caja.
SELECT NULL::uuid, 'Beneficio de fidelización', '06', false, true, 91
 WHERE NOT EXISTS (
   SELECT 1 FROM vta_motivos_descuento m
    WHERE m.tenant_id IS NULL AND m.etiqueta = 'Beneficio de fidelización'
 );
