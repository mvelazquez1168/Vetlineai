-- ---------------------------------------------------------------------
-- EL NOMBRE DE UNA PERSONA, POR PARTES, Y CÓMO QUIERE QUE LA LLAMEN
-- ---------------------------------------------------------------------
--
-- Al entrar, la Dra. Melany Velásquez Chaves leía «Bienvenida, Dra.
-- Chaves»: el saludo tomaba **la última palabra** del nombre
-- (`saludoMedico.ts`). En Latinoamérica —salvo Brasil— el apellido con
-- el que se trata a alguien es el PRIMERO. «Dra. Velásquez».
--
-- No es un defecto de formato: es que el nombre estaba guardado como una
-- sola cadena y la última palabra es lo único que se puede adivinar de
-- ahí. Con las partes separadas no hay nada que adivinar.
--
-- ---------------------------------------------------------------------
-- UNA SOLA FUENTE: LAS PARTES. `nombre` LO MANTIENE UN TRIGGER
-- ---------------------------------------------------------------------
--
-- `personas.nombre` se lee en decenas de lugares —correos, PDF, menciones
-- del chat, listados— y se escribe en varios. Quitarla era reescribir
-- medio sistema; dejarla al lado de las partes, sin más, era garantizar
-- que un día digan cosas distintas.
--
-- Entonces: las partes son la fuente, y `nombre` se arma de ellas en un
-- trigger. Y al revés también, porque hay código que todavía escribe
-- solo `nombre`: si llega un nombre nuevo y nadie tocó las partes, se
-- parten con esta misma función. Las dos direcciones, un solo lugar.
--
-- ---------------------------------------------------------------------
-- NO HAY `personas.sexo`, Y EL TÍTULO NO SE INVENTA
-- ---------------------------------------------------------------------
--
-- El pedido dice «título según el sexo registrado». **Ese dato no
-- existe** en `personas` —se verificó columna por columna— y agregarlo
-- significa que cada clínica tenga que declarar el sexo de cada
-- empleado para poder saludarlo.
--
-- No hace falta: el título YA ESTÁ en el nombre, escrito por quien
-- cargó a la persona. De las 11 personas de producción, 5 de los 8
-- médicos lo tienen («Dra. Melany Velásquez Chaves», «Dra. Carolina
-- Ugalde Soto»), y de ahí sale «Dra.» sin inventar nada. A los 3 que no
-- lo tienen se les sugiere el apellido sin título, y cualquiera puede
-- escribir el tratamiento que prefiera en un campo editable — que es lo
-- que el pedido pide igual.
-- ---------------------------------------------------------------------

ALTER TABLE personas
  ADD COLUMN IF NOT EXISTS nombre_pila      TEXT,
  ADD COLUMN IF NOT EXISTS primer_apellido  TEXT,
  ADD COLUMN IF NOT EXISTS segundo_apellido TEXT,
  ADD COLUMN IF NOT EXISTS tratamiento      TEXT;

COMMENT ON COLUMN personas.nombre_pila IS
  'Uno o dos nombres de pila, sin titulo. Fuente: personas.nombre se arma de aca.';
COMMENT ON COLUMN personas.primer_apellido IS
  'El apellido con el que se trata a la persona en Latinoamerica.';
COMMENT ON COLUMN personas.tratamiento IS
  'Como prefiere que la llamen: «Dra. Velasquez», «Dra. Melany», «Kevin». '
  'Si esta en nulo, se usa persona_tratamiento_sugerido().';

-- ---------------------------------------------------------------------
-- PARTIR UN NOMBRE COMPLETO
-- ---------------------------------------------------------------------
--
-- La regla que pidió Miguel, con las partículas respetadas:
--
--   4 palabras → 2 nombres + 2 apellidos
--   3 palabras → 1 nombre  + 2 apellidos
--   2 palabras → nombre + apellido
--   1 palabra  → solo nombre
--
-- Las partículas («de», «del», «de la», «los», «van», «von»…) **no
-- cuentan como palabra propia**: se pegan al apellido que les sigue.
-- «María de los Ángeles Peña Soto» no son cinco apellidos.
--
-- Está en SQL y no en TypeScript porque la usan tres cosas que no se
-- pueden permitir partir distinto: esta migración, el trigger que
-- sostiene `nombre`, y cualquier importación futura.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION persona_titulo_del_nombre(completo TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
           WHEN btrim(coalesce(completo, '')) ~* '^dra\.?(\s|$)' THEN 'Dra.'
           WHEN btrim(coalesce(completo, '')) ~* '^dr\.?(\s|$)'  THEN 'Dr.'
           ELSE NULL
         END
$$;

COMMENT ON FUNCTION persona_titulo_del_nombre(TEXT) IS
  'El «Dr.»/«Dra.» que ya viene escrito en el nombre, con punto o sin el. '
  'NO se infiere de nada: si no esta escrito, devuelve nulo.';

CREATE OR REPLACE FUNCTION persona_partes_del_nombre(completo TEXT)
RETURNS TABLE (nombre_pila TEXT, primer_apellido TEXT, segundo_apellido TEXT)
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  sin_titulo TEXT;
  crudas     TEXT[];
  juntas     TEXT[] := ARRAY[]::TEXT[];
  acumulado  TEXT := '';
  palabra    TEXT;
  n          INT;
  corte      INT;
BEGIN
  -- El título no es parte del nombre: se saca antes de contar palabras.
  sin_titulo := btrim(regexp_replace(coalesce(completo, ''), '^(dra|dr)\.?\s*', '', 'i'));
  IF sin_titulo = '' THEN
    RETURN QUERY SELECT NULL::TEXT, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  crudas := regexp_split_to_array(sin_titulo, '\s+');

  -- LAS PARTÍCULAS SE PEGAN A LO QUE SIGUE. Se acumulan hasta que
  -- aparece una palabra que no es partícula, y ahí sale una sola pieza.
  FOREACH palabra IN ARRAY crudas LOOP
    IF lower(palabra) IN ('de', 'del', 'la', 'las', 'los', 'y', 'da', 'das', 'dos',
                          'di', 'van', 'von', 'san', 'santa') THEN
      acumulado := btrim(acumulado || ' ' || palabra);
    ELSE
      juntas := juntas || btrim(acumulado || ' ' || palabra);
      acumulado := '';
    END IF;
  END LOOP;
  -- Una partícula colgando al final no se pierde: se pega a la última
  -- pieza. Es un dato raro, pero perder texto del nombre de alguien no
  -- es una opción.
  IF acumulado <> '' AND array_length(juntas, 1) IS NOT NULL THEN
    juntas[array_length(juntas, 1)] := juntas[array_length(juntas, 1)] || ' ' || acumulado;
  ELSIF acumulado <> '' THEN
    juntas := ARRAY[acumulado];
  END IF;

  n := coalesce(array_length(juntas, 1), 0);

  IF n = 0 THEN
    RETURN QUERY SELECT NULL::TEXT, NULL::TEXT, NULL::TEXT;
  ELSIF n = 1 THEN
    RETURN QUERY SELECT juntas[1], NULL::TEXT, NULL::TEXT;
  ELSIF n = 2 THEN
    RETURN QUERY SELECT juntas[1], juntas[2], NULL::TEXT;
  ELSIF n = 3 THEN
    RETURN QUERY SELECT juntas[1], juntas[2], juntas[3];
  ELSE
    -- CUATRO O MÁS: dos nombres y el resto apellidos. Con cinco piezas
    -- el tercer apellido se pega al segundo en vez de tirarse: es un
    -- nombre raro, no un error, y recortarlo sería perder el dato.
    corte := 2;
    RETURN QUERY SELECT
      array_to_string(juntas[1:corte], ' '),
      juntas[corte + 1],
      array_to_string(juntas[corte + 2:n], ' ');
  END IF;
END $$;

COMMENT ON FUNCTION persona_partes_del_nombre(TEXT) IS
  'Parte un nombre completo en nombre de pila, primer y segundo apellido, '
  'con la regla de 4/3/2 palabras y respetando las particulas. La usan la '
  'migracion 269 y el trigger que sostiene personas.nombre.';

-- ---------------------------------------------------------------------
-- EL TRATAMIENTO SUGERIDO
-- ---------------------------------------------------------------------
--
-- Título (solo si la persona es médica Y el título está escrito en su
-- nombre) + PRIMER apellido. Sin apellido cargado, el nombre de pila:
-- «Kevin» es un saludo; «Dra.» a secas no es nada.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION persona_tratamiento_sugerido(
  completo TEXT, nombre_pila TEXT, primer_apellido TEXT, es_medico BOOLEAN
)
RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT btrim(
    concat_ws(
      ' ',
      CASE WHEN coalesce(es_medico, false) THEN persona_titulo_del_nombre(completo) END,
      coalesce(nullif(btrim(coalesce(primer_apellido, '')), ''),
               nullif(btrim(coalesce(nombre_pila, '')), ''))
    )
  )
$$;

COMMENT ON FUNCTION persona_tratamiento_sugerido(TEXT, TEXT, TEXT, BOOLEAN) IS
  'El valor por omision de «Como prefiere que lo llamen»: titulo (solo '
  'medicos, y solo si ya estaba escrito en el nombre) + PRIMER apellido.';

-- ---------------------------------------------------------------------
-- EL TRIGGER QUE SOSTIENE LAS DOS DIRECCIONES
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION personas_sostener_nombre()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  partes RECORD;
  titulo TEXT;
BEGIN
  -- CASO 1: alguien escribió las partes. `nombre` se arma de ellas, con
  -- el título que ya tenía (o el que venga en el propio nombre nuevo).
  IF TG_OP = 'UPDATE' AND (
       NEW.nombre_pila      IS DISTINCT FROM OLD.nombre_pila OR
       NEW.primer_apellido  IS DISTINCT FROM OLD.primer_apellido OR
       NEW.segundo_apellido IS DISTINCT FROM OLD.segundo_apellido
     ) THEN
    titulo := persona_titulo_del_nombre(coalesce(NEW.nombre, OLD.nombre));
    NEW.nombre := btrim(concat_ws(' ', titulo, NEW.nombre_pila,
                                  NEW.primer_apellido, NEW.segundo_apellido));

  -- CASO 2: llegó un `nombre` nuevo (o las partes están vacías) y nadie
  -- tocó las partes. Se parten acá, con la misma función.
  ELSIF NEW.nombre_pila IS NULL
        OR (TG_OP = 'UPDATE' AND NEW.nombre IS DISTINCT FROM OLD.nombre) THEN
    SELECT * INTO partes FROM persona_partes_del_nombre(NEW.nombre);
    NEW.nombre_pila      := partes.nombre_pila;
    NEW.primer_apellido  := partes.primer_apellido;
    NEW.segundo_apellido := partes.segundo_apellido;
  END IF;

  -- El tratamiento se sugiere solo si nadie lo escribió. Una vez que la
  -- persona eligió cómo quiere que la llamen, no se le vuelve a tocar.
  IF NEW.tratamiento IS NULL OR btrim(NEW.tratamiento) = '' THEN
    NEW.tratamiento := nullif(
      persona_tratamiento_sugerido(NEW.nombre, NEW.nombre_pila,
                                   NEW.primer_apellido, NEW.es_medico), '');
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_personas_sostener_nombre ON personas;
CREATE TRIGGER trg_personas_sostener_nombre
  BEFORE INSERT OR UPDATE ON personas
  FOR EACH ROW
  EXECUTE FUNCTION personas_sostener_nombre();

-- ---------------------------------------------------------------------
-- LAS PERSONAS QUE YA EXISTEN
-- ---------------------------------------------------------------------
--
-- Se parten con la misma función. El trigger de arriba ya haría el
-- trabajo, pero un UPDATE que no cambia nada no lo dispara con el
-- criterio del caso 2, así que se escribe explícito.
-- ---------------------------------------------------------------------

UPDATE personas p
   SET nombre_pila      = x.nombre_pila,
       primer_apellido  = x.primer_apellido,
       segundo_apellido = x.segundo_apellido
  FROM persona_partes_del_nombre(p.nombre) x
 WHERE p.nombre_pila IS NULL;

UPDATE personas
   SET tratamiento = nullif(
         persona_tratamiento_sugerido(nombre, nombre_pila, primer_apellido, es_medico), '')
 WHERE tratamiento IS NULL OR btrim(tratamiento) = '';

-- ---------------------------------------------------------------------
-- LO QUE MIGUEL PIDIÓ EXPLÍCITAMENTE PARA LA DRA. MELANY
-- ---------------------------------------------------------------------
--
-- Su nombre está guardado SIN la tilde («Velasquez»). El pedido dice
-- primer apellido «Velásquez» y saludo «Dra. Velásquez», así que la
-- tilde entra acá. Es el único registro de datos reales de Medicavet
-- que esta migración toca, y lo toca porque está pedido por nombre.
--
-- Se identifica por el correo y no por el nombre: el nombre es justo lo
-- que se está cambiando.
-- ---------------------------------------------------------------------

UPDATE personas
   SET nombre_pila      = 'Melany',
       primer_apellido  = 'Velásquez',
       segundo_apellido = 'Chaves',
       tratamiento      = 'Dra. Velásquez'
 WHERE lower(email) = 'medicavetcr@gmail.com'
    OR (lower(nombre) LIKE '%melany%' AND lower(nombre) LIKE '%velasquez%');
