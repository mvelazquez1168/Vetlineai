-- ---------------------------------------------------------------------
-- LA CONDICIÓN CORPORAL, CON SU ESCALA — 20 de diciembre de 2026
-- ---------------------------------------------------------------------
--
-- LO QUE PASÓ, con los números medidos el 17/12 en la bitácora del
-- expediente: Gabriela escribe **«3/5»** porque Medicavet usa la escala
-- de 1 a 5, y el sistema valida de 1 a 9 con enteros. Lo medido en los
-- rechazos: 42 veces `3/5`, 33 veces `2.5/5`, 10 veces `4.5`.
--
-- O sea, dos cosas a la vez: **otra escala** y **medios puntos**. Desde
-- el 17/12 el valor se rechaza solo, sin tumbar el resto del guardado,
-- así que lo que pasa hoy es que la condición corporal **no se está
-- registrando**.
--
-- ---------------------------------------------------------------------
-- POR QUÉ CADA VALOR GUARDA SU ESCALA
-- ---------------------------------------------------------------------
--
-- Un 3 en escala de 5 es un animal en su peso; un 3 en escala de 9 es un
-- animal delgado. **No son el mismo 3.** Si la escala viviera solo en la
-- política de la clínica, el día que alguien la cambie todo el histórico
-- se reinterpretaría hacia atrás --un 3/5 pasaría a leerse como 3/9--, y
-- eso es exactamente lo que la guía llama «reinterpretar en vez de
-- renombrar».
--
-- Así que la escala se guarda JUNTO AL VALOR, en la misma fila. La
-- política dice con qué escala se captura de ahora en más; la columna
-- dice con cuál se capturó cada atención.
--
-- ---------------------------------------------------------------------
-- LOS DATOS QUE YA ESTÁN
-- ---------------------------------------------------------------------
--
-- `condicion_corporal` era SMALLINT con rango 1–9 en la validación del
-- código. Lo que haya guardado se escribió con esa escala, así que el
-- relleno es 9 y no hay nada que adivinar.
-- ---------------------------------------------------------------------

-- SET CONSTRAINTS ALL IMMEDIATE ANTES DEL ALTER, igual que en la 321:
-- esta base tiene las claves foraneas diferidas desde la 092 (la purga
-- trabada por 42 FK), asi que Postgres se niega con «cannot ALTER TABLE
-- ... because it has pending trigger events». Esto los procesa ahora,
-- dentro de la misma transaccion.
SET CONSTRAINTS ALL IMMEDIATE;

ALTER TABLE atenciones
  ALTER COLUMN condicion_corporal TYPE NUMERIC(2,1)
    USING condicion_corporal::numeric;

ALTER TABLE atenciones
  ADD COLUMN IF NOT EXISTS condicion_corporal_escala SMALLINT
    CHECK (condicion_corporal_escala IN (5, 9));

COMMENT ON COLUMN atenciones.condicion_corporal IS
  'La condición corporal, con medios puntos. SIEMPRE se lee junto a '
  '`condicion_corporal_escala`: un 3 de 5 no es un 3 de 9.';
COMMENT ON COLUMN atenciones.condicion_corporal_escala IS
  'Con qué escala se capturó ESTE valor (5 o 9). Se guarda por fila a propósito: '
  'cambiar la política de la clínica no puede reinterpretar el histórico.';

-- LO QUE YA ESTABA SE MARCA COMO ESCALA 9, que es con la que se validó.
UPDATE atenciones
   SET condicion_corporal_escala = 9
 WHERE condicion_corporal IS NOT NULL AND condicion_corporal_escala IS NULL;

-- Y NO PUEDE HABER VALOR SIN ESCALA de acá en adelante.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'atenciones_cc_con_escala'
  ) THEN
    ALTER TABLE atenciones
      ADD CONSTRAINT atenciones_cc_con_escala
      CHECK (condicion_corporal IS NULL OR condicion_corporal_escala IS NOT NULL);
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- LA POLÍTICA: con qué escala captura esta clínica
-- ---------------------------------------------------------------------
--
-- POR OMISIÓN 9, que es lo que el sistema validaba hasta hoy: una
-- clínica que no toque nada sigue viendo lo mismo. Medicavet pasa a 5 en
-- el mismo movimiento, que es lo que su médica ya usa.
INSERT INTO politicas
  (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo,
   columna_anterior, orden)
SELECT * FROM (VALUES
  ('expediente.condicion_corporal_escala',
   'Escala de condición corporal',
   'Con cuántos puntos se mide la condición corporal: 5 o 9. Cada valor guarda la escala con la que se capturó, así que cambiarla NO reinterpreta lo ya escrito.',
   'numero', '9', 5, 9, 'expediente',
   NULL, 70)
) AS v
WHERE NOT EXISTS (
  SELECT 1 FROM politicas WHERE clave = 'expediente.condicion_corporal_escala'
);
