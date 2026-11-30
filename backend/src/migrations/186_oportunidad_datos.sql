-- ---------------------------------------------------------------------
-- 186 — LOS DATOS DE LA OPORTUNIDAD, PARA EL MENSAJE (prompt 14, §4)
--
-- Los tres recordatorios comerciales necesitan datos CONCRETOS: qué
-- producto se le acaba y cuándo, qué preventivo vence y qué día, qué
-- control quedó sin agendar. «A Toby se le está acabando algo» no es un
-- mensaje que el dueño pueda usar.
--
-- POR QUÉ UNA COLUMNA Y NO SACARLO DEL TÍTULO: el título es una frase
-- para una persona —«Toby: se le acaba Alimento Senior en 3 día(s)»— y
-- parsearla para armar un correo es exactamente la clase de acoplamiento
-- que se rompe el día que alguien mejora la redacción. Los datos viajan
-- aparte de su presentación.
--
-- ES `jsonb` Y NO SIETE COLUMNAS porque cada uno de los ocho orígenes
-- necesita datos distintos, y seis columnas nulas por fila para que el
-- séptimo origen tenga la suya no es un modelo: es una tabla ancha con
-- huecos. Lo que se guarda acá no se consulta ni se filtra, solo se lee
-- al armar el mensaje.
-- ---------------------------------------------------------------------
ALTER TABLE crm_oportunidades
  ADD COLUMN IF NOT EXISTS datos JSONB;

COMMENT ON COLUMN crm_oportunidades.datos IS
  'Los datos concretos del hecho que originó la oportunidad, para armar el mensaje: producto y fecha de agotamiento, preventivo y vencimiento, fecha del control. No se filtra por acá.';
