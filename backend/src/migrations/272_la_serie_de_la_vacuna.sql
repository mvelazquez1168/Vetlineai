-- =====================================================================
-- 272 — LA SERIE DE LA VACUNA NO ES SU NOMBRE ESCRITO A MANO
--
-- ---------------------------------------------------------------------
-- EL DEFECTO, CON LOS NÚMEROS QUE LO ENCONTRARON
-- ---------------------------------------------------------------------
--
-- La migración 234 dejó una sola definición de «qué preventivo cuenta»:
-- la última aplicación de cada serie de un paciente activo. La regla es
-- correcta. El problema es **cuál es la serie de una vacuna**: ahí quedó
--
--     lower(trim(coalesce(vacuna, '')))
--
-- o sea, el texto que alguien tecleó. Medido en Medicavet el 9 de
-- diciembre: **72 textos distintos** para unas seis vacunas reales.
--
--     325  vacuna rabia                              ──┐ la misma
--      23  1036 vacuna rabia                           │ vacuna,
--       1  vacuna de rabia                           ──┘ tres series
--
--     321  1035 vacuna multiple                      ──┐
--     194  vacuna multiple canina (canigen-novibac)    │ la misma,
--       1  primer vacuna multiple                    ──┘ tres series
--
--     296  vacuna anual (multiple+tos+rabia)         ──┐ cubren TRES
--     237  vacuna anual canina (multiple + rabia)      │ vacunas cada
--      84  vacuna anual canina (multiple + tos+ rabia) │ una, y no
--       8  ...(multiple + rabia) domicilio           ──┘ cerraban ninguna
--
-- Consecuencia: un perro vacunado en 2025 bajo «vacuna anual canina
-- (multiple + rabia)» seguía teniendo vencida su «1035 vacuna multiple»
-- de 2021, porque para la vista eran dos series que nada tienen que ver.
-- De ahí los 1 197 vencidos de vacuna, con 173 aplicaciones de 2021 o
-- antes que ya se repusieron.
--
-- Y hay un tercer grupo: 141 filas dicen solo «vacunación», y otras
-- cuarenta son NOTAS DE CONSULTA que cayeron en la columna `vacuna` al
-- importar de Digital Vet —«viene a vacunas pero se quedó prensada una
-- uña al subirse al carro»—. No nombran ninguna vacuna.
--
-- ---------------------------------------------------------------------
-- POR QUÉ NO UNA TABLA DE ALIAS
-- ---------------------------------------------------------------------
--
-- Fue lo primero que pensé, por el molde de `razas_alias_documento` y
-- `farmacos_equivalencias`. No sirve acá: haría falta una fila por cada
-- una de las 72 redacciones, y mañana la recepcionista escribe la 73.ª.
-- Peor: una tabla de alias asigna UNA serie por texto, y «vacuna anual
-- (multiple+tos+rabia)» son TRES.
--
-- Lo que distingue a estos textos no es su forma, es **qué vacunas
-- nombran**. Así que la función busca los nombres de vacuna dentro del
-- texto y devuelve el conjunto. «vacuna anual (multiple+tos+rabia)» da
-- {multiple, tos, rabia} sin que nadie la haya dado de alta, y lo mismo
-- cualquier redacción futura que use esas palabras.
--
-- ---------------------------------------------------------------------
-- CUÁNDO UNA APLICACIÓN CIERRA OTRA
-- ---------------------------------------------------------------------
--
-- Una aplicación anterior queda CERRADA si una posterior cubre **todas**
-- sus series. En SQL es el operador de contención de arreglos:
--
--     series(anterior) <@ series(posterior)
--
--   · {multiple} <@ {multiple,tos,rabia}  →  sí, la cierra.
--   · {multiple,rabia} <@ {rabia}         →  NO: la múltiple sigue
--     debiéndose, y es correcto que siga apareciendo.
--
-- Y el caso de las notas de consulta sale gratis: en Postgres el arreglo
-- vacío está contenido en cualquiera, así que `{} <@ {rabia}` es cierto
-- y una aplicación que no nombra vacuna la cierra la siguiente, sea cual
-- sea. Al revés no: `{rabia} <@ {}` es falso, una nota posterior no
-- cierra una vacuna real anterior.
--
-- No se inventa el dato: las filas sin vacuna reconocible quedan
-- listadas para Calidad de datos, y la clínica dice qué eran.
--
-- ---------------------------------------------------------------------
-- LA DESPARASITACIÓN NO CAMBIA
-- ---------------------------------------------------------------------
--
-- Ahí la serie es el SUBTIPO (interna o externa), que es un catálogo
-- cerrado y ya funcionaba. El argumento está en la 234 y sigue valiendo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- QUÉ VACUNAS NOMBRA UN TEXTO
-- ---------------------------------------------------------------------
--
-- IMMUTABLE porque se usa dentro de la vista y de su índice: sin eso,
-- Postgres no puede cachear el resultado por fila y la vista se vuelve
-- cara. `inmutable_unaccent` es el envoltorio de la migración 090, que
-- existe justamente para poder indexar texto sin acentos.
CREATE OR REPLACE FUNCTION prev_series_de_vacuna(texto text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  WITH t AS (SELECT inmutable_unaccent(lower(COALESCE(texto, ''))) AS s)
  SELECT COALESCE(array_agg(serie ORDER BY serie), '{}')
    FROM (
      -- RABIA
      SELECT 'rabia'::text AS serie FROM t WHERE s ~ 'rabia'
      UNION
      -- MÚLTIPLE CANINA. «multiple» y «polivalente» son la misma; las
      -- marcas se nombran solas en los textos de Medicavet.
      SELECT 'multiple_canina' FROM t
       WHERE s ~ 'multiple|polivalente|canigen|novibac dhppi' OR s ~ '\mpuppy\M|cachorro'
      UNION
      -- «PUPPY» NO ES UNA SERIE APARTE, y la decision importa: la de
      -- cachorro es una multiple canina para cachorros. Si fuera su
      -- propia serie nadie la cerraria nunca --a nadie se le vuelve a
      -- poner una vacuna de cachorro-- y quedaria vencida para siempre.
      -- Por eso «canigen puppy» entra arriba, por «canigen».
      --
      -- TRIPLE FELINA. «triple» a secas es la felina: la canina se
      -- escribe «multiple» en todos los 3 184 registros revisados.
      SELECT 'triple_felina' FROM t WHERE s ~ 'triple|feligen'
      UNION
      -- TOS DE LAS PERRERAS. Cuatro nombres para una: bordetella, tos,
      -- perreras y «kc» (kennel cough).
      SELECT 'tos_bordetella' FROM t
       WHERE s ~ 'bordetella|perreras|\mkc\M' OR s ~ '\mtos\M'
      UNION
      SELECT 'leucemia_felina' FROM t WHERE s ~ 'leucemia'
      UNION
      SELECT 'giardia' FROM t WHERE s ~ 'giardia'
      UNION
      SELECT 'coronavirus' FROM t WHERE s ~ 'coronavirus'
    ) AS encontradas;
$$;

COMMENT ON FUNCTION prev_series_de_vacuna(text) IS
  'Qué vacunas nombra un texto libre, como conjunto. «vacuna anual (multiple+tos+rabia)» '
  'devuelve {multiple_canina,rabia,tos_bordetella}; una nota de consulta devuelve {}. '
  'Es la ÚNICA forma de resolver la serie de una vacuna: nadie la calcula por su cuenta.';

-- ---------------------------------------------------------------------
-- LA VISTA, CON LA REGLA DE CONTENCIÓN
-- ---------------------------------------------------------------------
--
-- `security_invoker = true` NO ES OPCIONAL y el porqué está en la 234:
-- sin eso la vista leería con los permisos de su dueño y una clínica
-- vería los preventivos de otra.
-- SE BORRA Y SE VUELVE A CREAR, no «CREATE OR REPLACE»: Postgres no deja
-- insertar una columna en medio de una vista existente («cannot change
-- name of view column serie to series»). Nada en la base depende de
-- ella --los veinte consumidores son codigo de la aplicacion-- y la
-- migracion corre en una transaccion, asi que no hay un instante en que
-- la vista falte.
DROP VIEW IF EXISTS preventivos_vigentes;

CREATE VIEW preventivos_vigentes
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
       -- LAS SERIES QUE CUBRE, expuestas: quien explique por qué una
       -- aplicación cuenta y otra no usa este mismo valor.
       CASE WHEN cp.tipo = 'vacunacion'
            THEN prev_series_de_vacuna(cp.vacuna)
            ELSE ARRAY[COALESCE(cp.subtipo_desparasitacion, '')]
       END AS series,
       -- `serie` se conserva como texto porque la leen el verificador de
       -- la 234 y la pantalla de preventivos importados. Para una vacuna
       -- combinada es la lista separada por «+», que es como la clínica
       -- la escribe.
       CASE WHEN cp.tipo = 'vacunacion'
            THEN array_to_string(prev_series_de_vacuna(cp.vacuna), '+')
            ELSE COALESCE(cp.subtipo_desparasitacion, '')
       END AS serie
  FROM cuidados_preventivos cp
  JOIN pacientes pa ON pa.id = cp.paciente_id
 WHERE pa.estado = 'activo'
   -- NO EXISTE UNA POSTERIOR QUE LA CUBRA. Es la regla de la 234 —solo
   -- la última de cada serie— pero con la serie resuelta de verdad.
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

COMMENT ON VIEW preventivos_vigentes IS
  'La ÚNICA definición de qué preventivo cuenta: la aplicación que NINGUNA posterior '
  'cubre, de un paciente activo. Para vacunas la cobertura se resuelve por las vacunas '
  'que el texto nombra (prev_series_de_vacuna), no por el texto literal: Medicavet tiene '
  '72 redacciones para seis vacunas. Para desparasitación, por subtipo. Todo lo que '
  'calcule vencidos o próximos a vencer lee de acá y no de cuidados_preventivos.';

-- El índice de la 234 sigue sirviendo: el NOT EXISTS busca por
-- (paciente, tipo, fecha). Se agrega el de tenant para los conteos por
-- clínica, que son los que hacen las doce alertas.
CREATE INDEX IF NOT EXISTS idx_cuidados_tenant_proxima
  ON cuidados_preventivos (tenant_id, fecha_proxima_recomendada);
