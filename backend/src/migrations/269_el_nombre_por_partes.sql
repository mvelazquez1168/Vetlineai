-- ---------------------------------------------------------------------
-- EL NOMBRE POR PARTES, EL TÍTULO APARTE, Y CÓMO QUIERE QUE LA LLAMEN
-- ---------------------------------------------------------------------
--
-- Al entrar, la Dra. Melany Velásquez Chaves leía «Bienvenida, Dra.
-- Chaves»: el saludo tomaba **la última palabra** del nombre
-- (`saludoMedico.ts`). En Latinoamérica —salvo Brasil— el apellido con
-- el que se trata a alguien es el PRIMERO. «Dra. Velásquez».
--
-- No era un defecto de formato: el nombre estaba guardado como una sola
-- cadena, y de una cadena lo único que se puede adivinar es la última
-- palabra. Con las partes separadas no hay nada que adivinar.
--
-- ---------------------------------------------------------------------
-- EL TÍTULO ES UN CAMPO, NO UN PREFIJO DEL NOMBRE
-- ---------------------------------------------------------------------
--
-- Estaba escrito adentro del nombre: «Dra. Melany Velásquez Chaves».
-- Eso obliga a cada pantalla que quiere el nombre a decidir si le quita
-- el título o no, y obliga a cada cálculo de apellido a saltearlo
-- primero. Ya se habían escrito dos expresiones regulares distintas
-- para lo mismo.
--
-- Ahora `personas.titulo` lo guarda («Dr.», «Dra.» o nada, elegible) y
-- **se le quita al nombre**. `nombre` pasa a ser el nombre de la
-- persona; el título, un dato suyo; y el tratamiento, cómo se la llama.
--
-- NO se infiere de nada. No hay `personas.sexo` —se verificó columna por
-- columna— y Miguel decidió no agregarlo: el título se completa con el
-- que YA estaba escrito en el nombre, y quien no lo tenga lo elige.
-- De las 11 personas de producción, 5 de los 8 médicos lo tienen.
--
-- ---------------------------------------------------------------------
-- UNA SOLA FUENTE: LAS PARTES. `nombre` LO MANTIENE UN TRIGGER
-- ---------------------------------------------------------------------
--
-- `personas.nombre` se lee en decenas de lugares —correos, PDF,
-- menciones del chat, listados— y se escribe en varios. Quitarla era
-- reescribir medio sistema; dejarla al lado de las partes, sin más, era
-- garantizar que un día digan cosas distintas.
--
-- Entonces: las partes son la fuente, y `nombre` se arma de ellas en un
-- trigger. Y al revés también, porque hay código que todavía escribe
-- solo `nombre`: si llega un nombre nuevo y nadie tocó las partes, se
-- parte con esta misma función —y si trae título, se le extrae—. Las dos
-- direcciones, un solo lugar.
-- ---------------------------------------------------------------------

ALTER TABLE personas
  ADD COLUMN IF NOT EXISTS titulo           TEXT,
  ADD COLUMN IF NOT EXISTS nombre_pila      TEXT,
  ADD COLUMN IF NOT EXISTS primer_apellido  TEXT,
  ADD COLUMN IF NOT EXISTS segundo_apellido TEXT,
  ADD COLUMN IF NOT EXISTS tratamiento      TEXT;

-- La lista es cerrada y corta a propósito: son las dos que se usan en
-- una clínica veterinaria. `NOT VALID` para no pelear con filas viejas
-- si alguna trajera otra cosa; se valida después de normalizar.
ALTER TABLE personas DROP CONSTRAINT IF EXISTS personas_titulo_conocido;
ALTER TABLE personas ADD CONSTRAINT personas_titulo_conocido
  CHECK (titulo IS NULL OR titulo IN ('Dr.', 'Dra.')) NOT VALID;

COMMENT ON COLUMN personas.titulo IS
  'Dr., Dra. o nada. Lo elige la persona; NO se infiere del nombre ni del sexo.';
COMMENT ON COLUMN personas.nombre_pila IS
  'Uno o dos nombres de pila. personas.nombre se arma de las partes, sin titulo.';
COMMENT ON COLUMN personas.primer_apellido IS
  'El apellido con el que se trata a la persona en Latinoamerica.';
COMMENT ON COLUMN personas.tratamiento IS
  'Como prefiere que la llamen: «Dra. Velasquez», «Dra. Melany», «Kevin». '
  'En nulo, se usa persona_tratamiento_sugerido().';

-- ---------------------------------------------------------------------
-- EL TÍTULO QUE YA VIENE ESCRITO EN UN NOMBRE
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION persona_titulo_del_nombre(completo TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  -- CON PUNTO, es titulo pase lo que pase detras: «Dr.Roger Flores» está
  -- así, pegado, en la base real —lo dejó dicho el comentario viejo de
  -- `saludoMedico.ts`—. SIN punto, hace falta el espacio: «Dra Isabel»
  -- es un titulo y «Draco Malfoy» no lo es.
  SELECT CASE
           WHEN btrim(coalesce(completo, '')) ~* '^dra(\.|\s)' THEN 'Dra.'
           WHEN btrim(coalesce(completo, '')) ~* '^dr(\.|\s)'  THEN 'Dr.'
           ELSE NULL
         END
$$;

COMMENT ON FUNCTION persona_titulo_del_nombre(TEXT) IS
  'El «Dr.»/«Dra.» que viene escrito al principio de un nombre, con punto '
  'o sin el. Si no esta escrito devuelve nulo: no se infiere de nada.';

-- ---------------------------------------------------------------------
-- PARTIR UN NOMBRE COMPLETO
-- ---------------------------------------------------------------------
--
-- La regla que pidió Miguel:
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
BEGIN
  -- El título no es parte del nombre: se saca antes de contar palabras.
  -- El mismo criterio que `persona_titulo_del_nombre`: con punto alcanza,
  -- sin punto hace falta el espacio. Si no, «Draco» perdería su «Dra».
  sin_titulo := btrim(regexp_replace(coalesce(completo, ''), '^(dra|dr)(\.\s*|\s+)', '', 'i'));
  IF sin_titulo = '' THEN
    RETURN QUERY SELECT NULL::TEXT, NULL::TEXT, NULL::TEXT;
    RETURN;
  END IF;

  crudas := regexp_split_to_array(sin_titulo, '\s+');

  -- LAS PARTÍCULAS SE PEGAN A LO QUE SIGUE. Se acumulan hasta que
  -- aparece una palabra que no es partícula, y ahí sale una sola pieza.
  FOREACH palabra IN ARRAY crudas LOOP
    -- `der`, `den`, `ter` y `du` entran porque las partículas se
    -- ENCADENAN: «van der Berg» son tres palabras y un solo apellido, y
    -- con solo «van» en la lista el resultado era pila «Ana van der» y
    -- apellido «Berg». Ninguna de las cuatro es un nombre ni un
    -- apellido por sí sola en español, así que no se tragan nada real.
    IF lower(palabra) IN ('de', 'del', 'la', 'las', 'los', 'y', 'da', 'das', 'dos',
                          'di', 'van', 'von', 'der', 'den', 'ter', 'du',
                          'san', 'santa') THEN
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
    -- CUATRO O MÁS: dos nombres, el tercero es el primer apellido y el
    -- resto se junta en el segundo. Con cinco piezas, recortar seria
    -- perder parte del nombre de alguien.
    RETURN QUERY SELECT
      array_to_string(juntas[1:2], ' '),
      juntas[3],
      nullif(array_to_string(juntas[4:n], ' '), '');
  END IF;
END $$;

COMMENT ON FUNCTION persona_partes_del_nombre(TEXT) IS
  'Parte un nombre completo en nombre de pila, primer y segundo apellido, '
  'con la regla de 4/3/2 palabras y respetando las particulas. La usan la '
  'migracion 269 y el trigger que sostiene personas.nombre.';

-- ---------------------------------------------------------------------
-- EL TRATAMIENTO SUGERIDO: TÍTULO + PRIMER APELLIDO
-- ---------------------------------------------------------------------
--
-- No pregunta por `es_medico`: el título ya es la compuerta. Quien no
-- tiene título sugerido queda con su primer apellido —«Mora»— y puede
-- escribir lo que prefiera. Sin apellido cargado, el nombre de pila:
-- «Kevin» es un saludo, «Dra.» a secas no es nada.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION persona_tratamiento_sugerido(
  titulo TEXT, nombre_pila TEXT, primer_apellido TEXT
)
RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT nullif(btrim(concat_ws(
    ' ',
    nullif(btrim(coalesce(titulo, '')), ''),
    coalesce(nullif(btrim(coalesce(primer_apellido, '')), ''),
             nullif(btrim(coalesce(nombre_pila, '')), ''))
  )), '')
$$;

COMMENT ON FUNCTION persona_tratamiento_sugerido(TEXT, TEXT, TEXT) IS
  'El valor por omision de «Como prefiere que lo llamen»: titulo (si lo '
  'tiene) + PRIMER apellido. Nunca la ultima palabra del nombre.';

-- ---------------------------------------------------------------------
-- EL TRIGGER QUE SOSTIENE LAS DOS DIRECCIONES
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION personas_sostener_nombre()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  partes RECORD;
  venia  TEXT;
BEGIN
  -- CASO 1: alguien escribió las partes. `nombre` se arma de ellas, SIN
  -- título: el título vive en su columna.
  IF TG_OP = 'UPDATE' AND (
       NEW.nombre_pila      IS DISTINCT FROM OLD.nombre_pila OR
       NEW.primer_apellido  IS DISTINCT FROM OLD.primer_apellido OR
       NEW.segundo_apellido IS DISTINCT FROM OLD.segundo_apellido
     ) THEN
    NEW.nombre := btrim(concat_ws(' ', NEW.nombre_pila,
                                  NEW.primer_apellido, NEW.segundo_apellido));

  -- CASO 2: llegó un `nombre` nuevo (o las partes están vacías) y nadie
  -- tocó las partes. Se parte acá; si trae título adelante, se le pasa a
  -- la columna —solo si la columna está vacía, para no pisar lo que la
  -- persona eligió— y se le quita al nombre.
  ELSIF NEW.nombre_pila IS NULL
        OR (TG_OP = 'UPDATE' AND NEW.nombre IS DISTINCT FROM OLD.nombre) THEN
    venia := persona_titulo_del_nombre(NEW.nombre);
    IF venia IS NOT NULL AND (NEW.titulo IS NULL OR btrim(NEW.titulo) = '') THEN
      NEW.titulo := venia;
    END IF;
    SELECT * INTO partes FROM persona_partes_del_nombre(NEW.nombre);
    NEW.nombre_pila      := partes.nombre_pila;
    NEW.primer_apellido  := partes.primer_apellido;
    NEW.segundo_apellido := partes.segundo_apellido;
    NEW.nombre := btrim(concat_ws(' ', partes.nombre_pila,
                                  partes.primer_apellido, partes.segundo_apellido));
  END IF;

  -- El tratamiento se sugiere solo si nadie lo escribió. Una vez que la
  -- persona eligió cómo quiere que la llamen, no se le vuelve a tocar.
  IF NEW.tratamiento IS NULL OR btrim(NEW.tratamiento) = '' THEN
    NEW.tratamiento := persona_tratamiento_sugerido(
      NEW.titulo, NEW.nombre_pila, NEW.primer_apellido);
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
-- Tres pasos, en orden: el título sale del nombre, el nombre se parte y
-- queda sin título, y el tratamiento se sugiere de lo anterior. Se
-- escriben explícitos porque el trigger no dispara con un UPDATE que no
-- cambia nada.
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- LA RESTRICCIÓN DE COLEGIATURA SE SUELTA Y SE VUELVE A PONER IGUAL
-- ---------------------------------------------------------------------
--
-- `colegiatura_medico_obligatoria` está `NOT VALID` desde que se creó,
-- justamente porque hay **14 médicos preexistentes sin colegiatura** y
-- ese dato no se puede inventar. `NOT VALID` perdona las filas que ya
-- estaban… pero **no perdona un UPDATE sobre ellas**: Postgres
-- revalida la fila que se escribe.
--
-- Resultado, que es un defecto en sí mismo y quedó anotado como D-023:
-- esos 14 médicos **no se pueden editar en nada** —ni el nombre, ni el
-- correo, ni el teléfono— y el mensaje habla de la colegiatura, que no
-- es lo que se estaba cambiando.
--
-- Acá se suelta y se vuelve a poner **exactamente igual** (`NOT VALID`),
-- así que el estado al terminar es el mismo que al empezar: no se
-- debilita nada, solo se deja pasar esta corrección de nombres.
-- ---------------------------------------------------------------------

ALTER TABLE personas DROP CONSTRAINT IF EXISTS colegiatura_medico_obligatoria;

UPDATE personas
   SET titulo = persona_titulo_del_nombre(nombre)
 WHERE titulo IS NULL
   AND persona_titulo_del_nombre(nombre) IS NOT NULL;

-- EL `FROM` DE UN UPDATE NO PUEDE LLAMAR A UNA FUNCIÓN CON UNA COLUMNA
-- DE LA TABLA QUE SE ACTUALIZA. Postgres contesta «invalid reference to
-- FROM-clause entry for table "p"». La partición se arma antes, en una
-- derivada con CROSS JOIN LATERAL, y el UPDATE se une a ella por id.
UPDATE personas p
   SET nombre_pila      = d.nombre_pila,
       primer_apellido  = d.primer_apellido,
       segundo_apellido = d.segundo_apellido,
       -- El nombre queda SIN título: ahora vive en su columna.
       nombre = btrim(concat_ws(' ', d.nombre_pila, d.primer_apellido, d.segundo_apellido))
  FROM (
    SELECT q.id, x.nombre_pila, x.primer_apellido, x.segundo_apellido
      FROM personas q
      CROSS JOIN LATERAL persona_partes_del_nombre(q.nombre) x
     WHERE q.nombre_pila IS NULL
  ) d
 WHERE d.id = p.id
   AND d.nombre_pila IS NOT NULL;

UPDATE personas
   SET tratamiento = persona_tratamiento_sugerido(titulo, nombre_pila, primer_apellido)
 WHERE tratamiento IS NULL OR btrim(tratamiento) = '';

-- Ahora que no hay títulos sueltos, la restricción del título se valida.
ALTER TABLE personas VALIDATE CONSTRAINT personas_titulo_conocido;

-- ---------------------------------------------------------------------
-- LO QUE MIGUEL PIDIÓ EXPLÍCITAMENTE PARA LA DRA. MELANY
-- ---------------------------------------------------------------------
--
-- Su nombre está guardado SIN la tilde («Velasquez»). El pedido dice
-- primer apellido «Velásquez» y saludo «Dra. Velásquez», así que la
-- tilde entra acá. Es el único registro de datos reales de Medicavet
-- que esta migración toca por su nombre, y lo toca porque está pedido.
--
-- Se identifica por el correo y no por el nombre: el nombre es justo lo
-- que se está cambiando.
-- ---------------------------------------------------------------------

UPDATE personas
   SET titulo           = 'Dra.',
       nombre_pila      = 'Melany',
       primer_apellido  = 'Velásquez',
       segundo_apellido = 'Chaves',
       nombre           = 'Melany Velásquez Chaves',
       tratamiento      = 'Dra. Velásquez'
 WHERE lower(email) = 'medicavetcr@gmail.com';

-- La restricción de colegiatura vuelve tal como estaba: `NOT VALID`,
-- perdonando a los 14 de siempre. Lo que hay que arreglar de verdad es
-- D-023, y no es con esta migración.
ALTER TABLE personas ADD CONSTRAINT colegiatura_medico_obligatoria
  CHECK (es_medico = false OR (colegiatura IS NOT NULL AND colegiatura <> '')) NOT VALID;
