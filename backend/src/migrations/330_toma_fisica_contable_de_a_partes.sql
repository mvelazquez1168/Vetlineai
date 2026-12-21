-- ---------------------------------------------------------------------
-- LA TOMA FÍSICA SE PUEDE HACER DE VERDAD — 21 de diciembre de 2026
-- ---------------------------------------------------------------------
--
-- LO QUE PASA HOY, con el número medido: Medicavet tiene **1 409
-- productos** y la pantalla del conteo los lista todos, sin buscador y
-- sin filtros. Contar así no es difícil: es imposible. Nadie recorre
-- 1 409 filas buscando «el antipulgas de gato» con la caja en la mano.
--
-- Esta migración agrega las dos cosas que el modelo no tenía y que la
-- pantalla necesita para resolverlo.
--
-- ---------------------------------------------------------------------
-- 1. QUIÉN CONTÓ CADA LÍNEA
-- ---------------------------------------------------------------------
--
-- `inv_conteo_lineas` guardaba la cantidad contada pero no quién la
-- anotó ni cuándo. Sin eso no existe «contados por mí», que es el filtro
-- que una persona necesita cuando dos están contando estantes distintos
-- al mismo tiempo: sin él, cada una tiene que acordarse de cuáles tocó.
--
-- Y sirve para algo más serio: al revisar las diferencias antes de pedir
-- el ajuste, poder ver quién contó esa fila es lo que permite
-- preguntarle a esa persona en vez de recontar todo.
ALTER TABLE inv_conteo_lineas
  ADD COLUMN IF NOT EXISTS contado_por UUID REFERENCES personas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS contado_en TIMESTAMPTZ;

COMMENT ON COLUMN inv_conteo_lineas.contado_por IS
  'Quién anotó la cantidad contada. Nulo mientras la línea está sin contar. Es lo que hace '
  'posible el filtro «contados por mí» y preguntarle a la persona correcta por una diferencia.';
COMMENT ON COLUMN inv_conteo_lineas.contado_en IS
  'Cuándo se anotó. Si se vuelve a anotar, se pisa: lo que vale es el último conteo.';

-- Para «solo sin contar» y para el avance, que se consultan en cada
-- tecleo del buscador.
CREATE INDEX IF NOT EXISTS idx_conteo_lineas_sin_contar
  ON inv_conteo_lineas(conteo_id) WHERE cantidad_contada_base IS NULL;

-- ---------------------------------------------------------------------
-- 2. EL CONTEO A CIEGAS, COMO DECISIÓN DE LA CLÍNICA
-- ---------------------------------------------------------------------
--
-- Contar viendo «Decía el sistema: 14» es contar sabiendo la respuesta.
-- La mano se va a 14 sin querer, y el conteo deja de medir lo que hay
-- para medir lo que el sistema cree. A ciegas, quien cuenta escribe lo
-- que ve, y el número del sistema aparece recién al revisar las
-- diferencias, antes de pedir el ajuste.
--
-- POR OMISIÓN APAGADO, que es como funciona hoy: ninguna clínica cambia
-- de comportamiento el día del despliegue. Medicavet lo enciende cuando
-- quiera, en Administración → Políticas → Inventario.
INSERT INTO politicas
  (clave, nombre, descripcion, tipo, valor_por_omision, modulo, columna_anterior, orden)
SELECT * FROM (VALUES
  ('inventario.conteo_a_ciegas',
   'Toma física a ciegas',
   'Esconde «Decía el sistema» mientras se cuenta. El número aparece al revisar las diferencias, antes de pedir el ajuste. Contar viendo la respuesta es contar sabiendo la respuesta.',
   'booleano', 'false', 'inventario',
   NULL, 60)
) AS v
WHERE NOT EXISTS (
  SELECT 1 FROM politicas WHERE clave = 'inventario.conteo_a_ciegas'
);
