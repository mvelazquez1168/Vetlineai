-- =====================================================================
-- 275 — EL NOMBRE CON SU TÍTULO, EN UN SOLO LUGAR
--
-- ---------------------------------------------------------------------
-- QUÉ SE ROMPIÓ, Y POR QUÉ ERA PREVISIBLE
-- ---------------------------------------------------------------------
--
-- La migración 269 separó el nombre en partes y **sacó el «Dr./Dra.» del
-- campo `nombre`** para ponerlo en `titulo`, que es lo que Miguel pidió:
-- el título es un dato, no parte del nombre.
--
-- Consecuencia que no estaba cubierta: **todas las listas de personal
-- perdieron el título**. Lo encontró la cadena de verificadores, en la
-- tarjeta del agente de IA:
--
--     esperaba   «Dra. de prueba»
--     devolvió   «de prueba»
--
-- La tarjeta lee `personas.nombre` directo, y hace bien: el defecto no
-- es de la tarjeta, es que **no había forma de pedir «el nombre como se
-- escribe»**. Cada lista tendría que concatenar el título a mano, y ahí
-- es donde las copias empiezan a divergir.
--
-- ---------------------------------------------------------------------
-- DOS FUNCIONES, PORQUE SON DOS COSAS DISTINTAS
-- ---------------------------------------------------------------------
--
-- Ya existía `persona_tratamiento_sugerido`, que da **«Dra. Velásquez»**:
-- es cómo se le HABLA a alguien —el saludo, una mención en el chat, un
-- correo—.
--
-- Esta da **«Dra. Melany Velásquez Chaves»**: es cómo se la NOMBRA en
-- una lista, donde hace falta el nombre completo para distinguirla de
-- otra Velásquez.
--
-- Confundirlas sería el defecto: una lista de personal que dijera «Dra.
-- Velásquez» tres veces no sirve para elegir.
--
-- Sin título devuelve el nombre tal cual, sin espacio de más.
-- =====================================================================

CREATE OR REPLACE FUNCTION persona_nombre_con_titulo(p_titulo TEXT, p_nombre TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
           WHEN COALESCE(btrim(p_titulo), '') = '' THEN COALESCE(p_nombre, '')
           ELSE btrim(p_titulo) || ' ' || COALESCE(p_nombre, '')
         END;
$$;

COMMENT ON FUNCTION persona_nombre_con_titulo(TEXT, TEXT) IS
  'Cómo se NOMBRA a una persona en una lista: «Dra. Melany Velásquez Chaves». Distinto de '
  'persona_tratamiento_sugerido, que da «Dra. Velásquez» y es cómo se le HABLA. Una lista de '
  'personal con el tratamiento diría «Dra. Velásquez» tres veces y no serviría para elegir.';
