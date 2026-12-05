-- ---------------------------------------------------------------------
-- CONTROLADOS: UNA SOLA FUENTE PARA CADA COSA (punto 23 de la cola)
--
-- La migración 224 dejó el modelo del libro de control construido y sin
-- un solo llamador. Al retomarlo (prompt 19, lo que falta) aparecieron
-- tres datos con dos fuentes cada uno. Esta migración los deja en una.
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 1. «CUÁNTA SUSTANCIA HAY POR UNIDAD BASE» NO CABÍA EN `concentracion`
-- ---------------------------------------------------------------------
--
-- La 224 escribió:
--
--     ADD COLUMN IF NOT EXISTS concentracion NUMERIC(14,4)
--
-- y la columna YA EXISTÍA, como `VARCHAR`, con el texto que se imprime
-- en el catálogo y en la receta: «500 mg», «50 mg». El `IF NOT EXISTS`
-- no avisó nada y no hizo nada.
--
-- Resultado: `controlados/libro.ts` lee ese campo con `Number(...)` para
-- convertir mL a mg. `Number('500 mg')` es **NaN**, y un NaN en la
-- cantidad del libro es un asiento que no se puede guardar —o peor, un
-- número inventado en el libro de una autoridad—. No se vio nunca
-- porque la función no tenía llamadores.
--
-- Las dos cosas son legítimas y distintas, así que son dos columnas con
-- nombres que dicen lo que son: `concentracion` sigue siendo el texto
-- del producto, y lo que el libro necesita vive acá.
ALTER TABLE inv_productos
  ADD COLUMN IF NOT EXISTS sustancia_por_unidad_base NUMERIC(14,4)
    CHECK (sustancia_por_unidad_base IS NULL OR sustancia_por_unidad_base > 0);

COMMENT ON COLUMN inv_productos.sustancia_por_unidad_base IS
  'Cuánta sustancia controlada hay en una unidad base del producto, en la unidad de control. '
  'Un frasco de ketamina al 5 % son 50 mg por cada mL: 50 acá, mg en unidad_control, mL en '
  'unidad_base. Es un NÚMERO, a diferencia de `concentracion`, que es el texto que se imprime.';

COMMENT ON COLUMN inv_productos.concentracion IS
  'El texto de la concentración tal como se imprime en el catálogo y en la receta («500 mg»). '
  'Para convertir unidades en el libro de controlados NO sirve: eso es sustancia_por_unidad_base.';

-- ---------------------------------------------------------------------
-- 2. «ES CONTROLADO» SE DERIVA DE LA SUSTANCIA, NO SE MARCA APARTE
-- ---------------------------------------------------------------------
--
-- La 224 dejó escrito en su comentario: «No hay una bandera
-- `es_controlado` aparte: dos datos para lo mismo se desincronizan».
-- **La bandera existía**, es editable desde la ficha del producto, y es
-- la que usa el resto del sistema: la vista del libro de
-- Administración, el filtro de la toma física de controlados, el
-- catálogo y la ficha del producto.
--
-- Así que había exactamente el problema que ese comentario describía:
-- un producto podía tener sustancia y no estar marcado, o estar marcado
-- sin sustancia —y entonces el libro no sabría en qué unidad llevarlo—.
--
-- LA SOLUCIÓN ES UNA COLUMNA GENERADA, no borrar la bandera: los ocho
-- lectores que ya existen siguen funcionando sin tocarlos, y la
-- divergencia pasa a ser imposible porque la base la calcula.
--
-- Se puede dropear sin pérdida: medido antes de escribir esto, hay
-- CERO productos con la bandera puesta en desarrollo (de 1789) y cero
-- productos en producción. Si hubiera habido alguno, esta migración
-- tendría que haberle creado su sustancia primero.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM inv_productos WHERE es_controlado AND sustancia_controlada_id IS NULL
  ) THEN
    RAISE EXCEPTION
      'Hay productos marcados como controlados sin sustancia asignada. Hay que asignarles su sustancia antes de esta migración: la marca pasa a derivarse de ella.';
  END IF;
END $$;

ALTER TABLE inv_productos DROP COLUMN IF EXISTS es_controlado;
ALTER TABLE inv_productos
  ADD COLUMN es_controlado BOOLEAN
    GENERATED ALWAYS AS (sustancia_controlada_id IS NOT NULL) STORED;

COMMENT ON COLUMN inv_productos.es_controlado IS
  'DERIVADA: el producto es controlado si tiene sustancia. No se escribe —la base la calcula—, '
  'y existe para que los lectores de siempre (catálogo, ficha, toma física) sigan preguntando '
  'lo mismo sin conocer el modelo de controlados.';

-- ---------------------------------------------------------------------
-- 3. UN SOLO PERMISO PARA VER EL LIBRO
-- ---------------------------------------------------------------------
--
-- Había dos familias de permisos de controlados, de dos prompts
-- distintos: `controlados.registrar` y `controlados.firmar_cierre` del
-- módulo «admin» (prompt 11), y los nueve del módulo «controlados»
-- (prompt 19). Para la MISMA pantalla del libro convivían
-- `controlados.registrar` y `controlados.ver_libro`.
--
-- Gana `controlados.ver_libro`, que es el que dice lo que hace. Quien
-- tenía `registrar` —incluida farmacia, que no tenía `ver_libro`— lo
-- conserva: primero se copia el reparto y después se borra el permiso.
INSERT INTO rol_permisos (rol, permiso)
SELECT rol, 'controlados.ver_libro' FROM rol_permisos WHERE permiso = 'controlados.registrar'
ON CONFLICT DO NOTHING;

-- Y lo que cada clínica haya cambiado a mano, también.
INSERT INTO tenant_rol_permiso (tenant_id, rol, permiso, concedido)
SELECT tenant_id, rol, 'controlados.ver_libro', concedido
  FROM tenant_rol_permiso WHERE permiso = 'controlados.registrar'
ON CONFLICT DO NOTHING;

-- `rol_permisos.permiso` es FK con ON DELETE CASCADE, así que esto se
-- lleva su reparto viejo.
DELETE FROM tenant_rol_permiso WHERE permiso = 'controlados.registrar';
DELETE FROM permisos WHERE codigo = 'controlados.registrar';

-- Y el cierre firmado del libro es de controlados, no de «admin»: así
-- la pantalla de permisos los muestra juntos y no en dos grupos.
UPDATE permisos SET modulo = 'controlados', orden = 100
 WHERE codigo = 'controlados.firmar_cierre';
