-- ---------------------------------------------------------------------
-- LA PREGUNTA 30 DEL ASESOR: los paquetes prepagados.
--
-- El catálogo del 16b quedó con 29 preguntas porque el 15b todavía no
-- existía: no había de dónde sacar la respuesta. Ahora sí, así que la
-- pregunta entra con sus dos herramientas (`pasivo_de_paquetes` y
-- `rentabilidad_de_paquetes`, en `asesor/herramientas.ts`).
--
-- EL PERMISO ES EL DE RESULTADOS y no el de rentabilidad, que es el más
-- restrictivo de los dos que la respuesta usa: el asesor ya salta la
-- herramienta que la persona no puede ver y lo dice en la respuesta. Con
-- el permiso más restrictivo, la dirección vería la pregunta y el
-- contador no, aunque el contador sí puede ver el pasivo —que es
-- justamente lo que a un contador le importa de esto—.
--
-- ES IDEMPOTENTE: `ON CONFLICT DO NOTHING` sobre el índice único de
-- `codigo` para las preguntas de plataforma.
-- ---------------------------------------------------------------------

INSERT INTO agente_preguntas
  (tenant_id, codigo, texto, categoria, diagnosticos, parametros, permiso, contexto, orden)
VALUES
  (NULL, 'paquetes_pasivo_y_consumo',
   '¿Cuánto debo en paquetes vendidos y qué paquete no se está usando?',
   -- LA CATEGORÍA ES «rentabilidad» Y NO UNA NUEVA: el CHECK admite seis
   -- y la pregunta encaja en una de ellas. Agregar «finanzas» como
   -- séptima habría sido inventar una categoría para una sola pregunta,
   -- y en la pantalla del asesor las categorías son las solapas: una
   -- solapa con un solo elemento no ayuda a nadie.
   'rentabilidad',
   ARRAY['pasivo_de_paquetes', 'rentabilidad_de_paquetes'],
   '{"periodo":"mes"}'::jsonb,
   'finanzas.resultados.ver',
   '/fidelizacion',
   30)
ON CONFLICT DO NOTHING;
