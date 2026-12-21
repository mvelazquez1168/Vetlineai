-- ---------------------------------------------------------------------
-- EL GASTO QUE SE REPITE, Y CADA CUÁNTO — 18 de diciembre de 2026
-- ---------------------------------------------------------------------
--
-- EL DEFECTO, dicho como lo dijo Miguel: «gastos recurrentes a medias».
-- La pantalla de Finanzas → Gastos tiene el botón «Generar los
-- recurrentes del mes (N)» desde la migración 151, y **no hay ninguna
-- forma de crear un recurrente**: ni formulario, ni lista, ni nada. El
-- contador que aprieta ese botón genera siempre cero, porque la lista de
-- la que genera no se puede llenar desde ningún lado. Es la misma
-- patología que la bandeja de devoluciones a la que no llegaba nada.
--
-- Y UN SEGUNDO FALTANTE, que es el de esta migración: la tabla solo sabe
-- repetir **todos los meses**. `dia_del_mes` dice qué día, y nada dice
-- cada cuánto. La póliza que se paga una vez al año y el mantenimiento
-- trimestral del equipo no se pueden anotar: anotarlos como mensuales
-- multiplicaría el gasto por doce o por tres y el estado de resultados
-- mentiría todos los meses menos uno.
--
-- ---------------------------------------------------------------------
-- CÓMO SE MODELA, y por qué así
-- ---------------------------------------------------------------------
--
-- `frecuencia` + `mes_ancla`. El ancla es el mes en el que toca, y de ahí
-- se deriva el resto:
--
--   · mensual    → todos los meses. `mes_ancla` se ignora.
--   · trimestral → el mes del ancla y cada tres: ancla 2 (febrero) toca
--                  en febrero, mayo, agosto y noviembre.
--   · anual      → solo el mes del ancla.
--
-- SE GUARDA EL ANCLA Y NO LA LISTA DE MESES porque la lista es derivable
-- y una lista guardada se desincroniza: alguien cambiaría el ancla y los
-- meses quedarían como estaban. Es la regla de «una sola fuente» que ya
-- costó tres tablas de MIME y dos tamaños de logo.
--
-- EL DEFAULT ES 'mensual' Y EL ANCLA 1: es lo que las filas existentes
-- significan hoy --todas se generan todos los meses-- así que el relleno
-- no cambia el comportamiento de ninguna clínica. No hay nada que migrar
-- más allá de la columna.
-- ---------------------------------------------------------------------

ALTER TABLE fin_gastos_recurrentes
  ADD COLUMN IF NOT EXISTS frecuencia VARCHAR(12) NOT NULL DEFAULT 'mensual'
    CHECK (frecuencia IN ('mensual', 'trimestral', 'anual')),
  ADD COLUMN IF NOT EXISTS mes_ancla SMALLINT NOT NULL DEFAULT 1
    CHECK (mes_ancla BETWEEN 1 AND 12);

COMMENT ON COLUMN fin_gastos_recurrentes.frecuencia IS
  'Cada cuánto toca: mensual, trimestral o anual.';
COMMENT ON COLUMN fin_gastos_recurrentes.mes_ancla IS
  'El mes en que toca (1-12). En «mensual» no se usa; en «trimestral» marca el '
  'punto de partida del ciclo de tres meses; en «anual» es el único mes.';

-- ---------------------------------------------------------------------
-- QUÉ MESES LE TOCAN, EN LA BASE
-- ---------------------------------------------------------------------
--
-- La decisión vive acá y no en el backend porque la usan dos lugares --el
-- generador del mes y la pantalla, que muestra «próxima vez»-- y dos
-- copias de una regla de calendario es la forma de que la pantalla diga
-- un mes y el generador haga otro.
CREATE OR REPLACE FUNCTION fin_recurrente_toca_en(
  p_frecuencia VARCHAR, p_mes_ancla SMALLINT, p_mes DATE
) RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_frecuencia
    WHEN 'mensual' THEN true
    WHEN 'anual' THEN EXTRACT(MONTH FROM p_mes)::int = p_mes_ancla
    -- MOD POSITIVO: en Postgres `mod(-2, 3)` es -2, así que un mes
    -- anterior al ancla daría distinto de cero y se saltearía. El `+ 12`
    -- antes del `%` lo evita sin casos especiales.
    WHEN 'trimestral' THEN
      ((EXTRACT(MONTH FROM p_mes)::int - p_mes_ancla + 12) % 3) = 0
    ELSE false
  END;
$$;

COMMENT ON FUNCTION fin_recurrente_toca_en(VARCHAR, SMALLINT, DATE) IS
  'Si a un gasto recurrente le toca en el mes dado. Única definición: la usan el '
  'generador del mes y la pantalla.';
