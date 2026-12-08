-- ---------------------------------------------------------------------
-- «¿CÓMO ESTÁ MI CLÍNICA HOY?» — LA PREGUNTA QUE ESTÁ EN TODAS PARTES
-- ---------------------------------------------------------------------
--
-- El catálogo tenía dos preguntas parecidas y cada una vivía en una sola
-- pantalla: «¿Cómo va la clínica hoy?» en Inicio, que mira las ventas
-- del día, y «¿Cómo está realmente el negocio?» en Análisis, que es la
-- síntesis integral del 16c. Desde Rentabilidad, o desde Caja, o desde
-- la agenda, no había ninguna de las dos.
--
-- La pregunta que cualquiera le hace primero a un asesor no depende de
-- en qué pantalla esté parado. Esta no tiene contexto —vale en todas— y
-- responde con la lectura integral: `preguntasDeLaPantalla` la pone
-- siempre de primera.
--
-- Las otras dos quedan: «¿Cómo va la clínica hoy?» sigue siendo la del
-- día en Inicio, que es una pregunta distinta y más corta.
-- ---------------------------------------------------------------------

INSERT INTO agente_preguntas (tenant_id, codigo, texto, categoria, diagnosticos, parametros, permiso, contexto, activa, orden)
VALUES (
  NULL,
  'clinica_hoy',
  '¿Cómo está mi clínica hoy?',
  'clientes',
  ARRAY['salud_del_negocio'],
  '{}'::jsonb,
  'reportes.ver',
  NULL,
  true,
  0
)
ON CONFLICT DO NOTHING;
