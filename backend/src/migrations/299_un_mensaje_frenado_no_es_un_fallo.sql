-- ---------------------------------------------------------------------
-- UN MENSAJE QUE NO SALIÓ POR LA PLANTILLA NO ES UN FALLO
-- Decisión de Miguel del 15 de diciembre, punto 20.
-- ---------------------------------------------------------------------
--
-- Regla nueva: si una plantilla tiene una variable que no se resuelve, el
-- mensaje **no se envía** y queda registrado el motivo. Ni con «{{fecha}}»
-- a la vista ni con una frase rota.
--
-- `correos_enviados.resultado` ya distingue «frenado» de «fallido» desde
-- la migración 282. `notificaciones.estado` NO: sus valores eran
-- simulada, enviada, fallida, encolada, vencida y asistida. Sin este
-- cambio, un aviso frenado por su plantilla aterrizaría como **«fallida»**
-- —justo lo que el pedido dice que no puede pasar—, mezclado con los que
-- fallaron de verdad: un correo rechazado por el proveedor y una
-- plantilla mal escrita se arreglan de formas distintas y por personas
-- distintas.
--
-- ---------------------------------------------------------------------
-- POR QUÉ UN ESTADO Y NO UN MOTIVO DENTRO DE «fallida»
-- ---------------------------------------------------------------------
--
-- Porque la diferencia tiene consecuencias, no es una etiqueta:
--
--  · «fallida» NO reintenta y cuenta como intento gastado;
--  · «frenada» tampoco reintenta, pero **no es un intento**: la clínica
--    corrige la plantilla y el aviso del día siguiente sale normal;
--  · el antirrepetido ya trata distinto los estados que llegaron al
--    cliente de los que no (`verificar_no_dos_avisos_en_siete_dias`), y
--    «frenada» pertenece al segundo grupo sin ninguna duda.
--
-- Meterlo adentro de «fallida» habría obligado a mirar el texto del
-- motivo para saber cuál es cuál, y un criterio que vive en una cadena de
-- texto es un criterio que un día se escribe distinto.
-- ---------------------------------------------------------------------

ALTER TABLE notificaciones DROP CONSTRAINT IF EXISTS notificaciones_estado_check;
ALTER TABLE notificaciones
  ADD CONSTRAINT notificaciones_estado_check
  CHECK (estado IN (
    'simulada',
    'enviada',
    'fallida',
    'encolada',
    'vencida',
    'asistida',
    -- NUEVO: no salió porque su plantilla no se pudo resolver. El motivo
    -- va en `error`, con la variable que faltó.
    'frenada'
  ));

COMMENT ON COLUMN notificaciones.estado IS
  'enviada/asistida = le llegó al cliente. encolada = espera la franja horaria. '
  'vencida = se encoló y dejó de tener sentido. fallida = se intentó y el proveedor lo rechazó. '
  'frenada = NO se intentó: su plantilla tenía una variable sin resolver, y el motivo está en '
  'la columna error. simulada = ambiente local, no salió a ningún proveedor.';

-- ---------------------------------------------------------------------
-- EL AVISO AL ADMINISTRADOR CUANDO EL MISMO TIPO FALLA DOS VECES
-- ---------------------------------------------------------------------
--
-- «Si el mismo tipo de aviso falla dos veces seguidas por la misma
-- variable, que aparezca un aviso al administrador en la campana.»
--
-- Para saber si son DOS SEGUIDAS hay que poder contarlas, y para eso hace
-- falta guardar **qué variable** falló, no solo que falló. El motivo en
-- texto no sirve: contar agrupando por una frase es contar por cómo está
-- redactada.
ALTER TABLE notificaciones
  ADD COLUMN IF NOT EXISTS plantilla_variable_faltante VARCHAR(60);

COMMENT ON COLUMN notificaciones.plantilla_variable_faltante IS
  'La primera variable que no se pudo resolver, sin las llaves. Solo con estado = frenada. '
  'Existe para contar fallos seguidos del MISMO tipo por la MISMA variable sin agrupar por '
  'el texto del motivo.';

-- El índice que hace barata la pregunta «¿este tipo falló por esta misma
-- variable la vez anterior?», que se hace en cada envío frenado.
CREATE INDEX IF NOT EXISTS notificaciones_frenadas_por_tipo
  ON notificaciones (tenant_id, tipo, plantilla_variable_faltante, creado_en DESC)
  WHERE estado = 'frenada';
