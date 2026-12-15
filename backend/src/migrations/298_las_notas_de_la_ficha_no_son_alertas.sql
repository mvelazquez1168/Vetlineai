-- ---------------------------------------------------------------------
-- LAS NOTAS DE LA FICHA NO SON UNA ALERTA DE MANEJO
-- Defecto reportado por Miguel el 14 de diciembre. Bali, N.º 2148.
-- ---------------------------------------------------------------------
--
-- La carga de Digital Vet escribió «[Digital Vet] Tamaño: MEDIANO» en
-- `pacientes.alerta_manejo`, y la ficha dibuja ese campo como **franja
-- roja de «Alerta de manejo»**. Resultado: casi todas las mascotas
-- migradas aparecen con una alerta que no existe, y una alerta que está
-- en todas no la lee nadie —que es lo contrario de para qué sirve—.
--
-- Medido en producción antes de tocar nada (Medicavet, 14/12):
--
--     fichas con SOLO el texto de la carga ..... 1 257
--     fichas con alerta real + texto de carga ..     1  (Omelette)
--     fichas con la alerta vacía ...............   262
--
-- ---------------------------------------------------------------------
-- LA DECISIÓN QUE ESTUVO MAL, Y ERA MÍA
-- ---------------------------------------------------------------------
--
-- El cargador lo dice con todas las letras: «Va a `alerta_manejo` --el
-- campo de texto libre que la ficha ya muestra-- y no a un campo nuevo
-- por cada cosa: crear seis columnas que nada lee es exactamente lo que
-- no hay que hacer».
--
-- La primera mitad del razonamiento era correcta --no hacen falta seis
-- columnas-- y la segunda estaba mal: hacía falta **una**. Reusar un
-- campo porque «ya se muestra» ignora **cómo** se muestra, y acá se
-- muestra en rojo con la palabra «Alerta». Es el defecto de siempre: el
-- nombre del campo decía lo que el contenido no era.
--
-- ---------------------------------------------------------------------
-- UNA COLUMNA, NO SEIS
-- ---------------------------------------------------------------------
--
-- `notas` es texto libre a propósito. Lo que Digital Vet trae ahí
-- --tamaño, características especiales, lo que la clínica haya escrito--
-- no tiene forma fija, y partirlo en columnas obligaría a decidir hoy
-- qué campos existen para siempre. El tamaño tendrá su columna cuando
-- Grooming cobre por talla, que es lo que ya quedó anotado en la cola.
-- ---------------------------------------------------------------------

ALTER TABLE pacientes ADD COLUMN IF NOT EXISTS notas TEXT;

COMMENT ON COLUMN pacientes.notas IS
  'Texto libre de la ficha: lo que la clínica anota del paciente y lo que vino de otro sistema. '
  'NO es una alerta: la ficha lo muestra como nota, sin color ni franja. Lo que debe leerse antes '
  'de tocar al animal va en alerta_manejo, que la franja de alertas sí destaca.';

COMMENT ON COLUMN pacientes.alerta_manejo IS
  'SOLO lo que hay que saber ANTES de tocar al animal: muerde, no se deja sujetar, '
  'contraindicaciones. La ficha lo dibuja como franja de alerta. Una alerta que está en todas '
  'las fichas no la lee nadie: las notas del paciente van en notas.';
