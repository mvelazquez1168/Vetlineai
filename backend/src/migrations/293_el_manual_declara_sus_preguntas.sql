-- ---------------------------------------------------------------------
-- EL MANUAL DECLARA QUÉ PREGUNTAS CONTESTA — punto 7 del 14/12
-- ---------------------------------------------------------------------
--
-- El buscador del manual pone primero la página equivocada. Lo encontró
-- `verificar_ayuda_16a.ts` el 12 de diciembre: 54 de 59 preguntas del
-- banco pasan, y las cinco que fallan son todas de ORDEN, no de
-- cobertura. La página correcta existe y aparece, pero detrás de otra:
--
--   «¿Cómo aplico un descuento?» ....... referidos.md (2,6) antes que
--                                        descuentos.md (1,8), porque los
--                                        referidos premian CON descuentos
--                                        y la palabra pesa más ahí
--   «¿Cómo creo una familia?» .......... catalogo-de-productos antes que
--                                        catalogos-y-clasificacion
--   «¿por qué las cuentas por cobrar
--    no cambian con el período?» ....... reportes-dashboards ni aparece
--   «¿Cómo cargo el historial que
--    trajo el cliente?» ................ imagenes-y-documentos tampoco
--
-- El puntaje es por palabras sueltas y no mira DE QUÉ HABLA la página.
-- Una página que menciona «descuento» quince veces de pasada le gana a la
-- que trata de descuentos.
--
-- Esta columna es la mitad declarativa del arreglo: cada página escribe
-- las preguntas que contesta, en un metadato, y esas preguntas pesan como
-- el título. La otra mitad --subir el peso del título sobre el cuerpo--
-- va en `agenteAyuda.ts`.
--
-- POR QUÉ DECLARARLO Y NO SOLO AFINAR PESOS: afinar pesos arregla estos
-- cuatro casos y rompe otros; es adivinar. Una página que dice «yo
-- contesto cómo aplicar un descuento» no se desacomoda cuando mañana
-- entre una página nueva que también habla de descuentos. El costo es que
-- hay que escribirlo, y por eso NO es obligatorio: sin el metadato, la
-- página sigue encontrándose como hasta hoy.
-- ---------------------------------------------------------------------

ALTER TABLE ayuda_paginas
  ADD COLUMN IF NOT EXISTS preguntas TEXT NOT NULL DEFAULT '';

COMMENT ON COLUMN ayuda_paginas.preguntas IS
  'Las preguntas que esta página declara contestar, en el metadato <!-- ayuda preguntas=... -->. '
  'Pesan como el título en el ranking. Vacío = la página no declara ninguna, y se busca como antes.';
