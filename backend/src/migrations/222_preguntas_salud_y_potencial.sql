-- ---------------------------------------------------------------------
-- 222 — LAS CINCO PREGUNTAS DEL 16c
--
-- «¿Cómo está realmente el negocio?» y «¿cuánto podríamos crecer?» son
-- las dos preguntas que la dueña hace de verdad, y hasta ahora el
-- asesor no las podía contestar: contestaba las puntuales —ventas del
-- mes, inventario, rentabilidad de un servicio—.
--
-- ---------------------------------------------------------------------
-- LA CATEGORÍA ES `clientes`, NO UNA NUEVA
-- ---------------------------------------------------------------------
--
-- El prompt dice «categoría clientes y crecimiento». El CHECK de
-- `agente_preguntas` admite seis categorías y agregar «crecimiento» como
-- séptima significaría una solapa nueva en el panel para cinco
-- preguntas, cuatro de las cuales son sobre clientes —retención,
-- pérdida, frecuencia—. En el panel rediseñado del 16b las categorías
-- son fichas de color: una ficha con una sola pregunta adentro no ayuda
-- a nadie.
--
-- Las cuatro de clientes van en `clientes`; la del potencial, en
-- `simulacion`, que es donde están las preguntas de «¿qué pasaría
-- si…?». Queda dicho acá en vez de en un comentario suelto.
--
-- ---------------------------------------------------------------------
-- EL CONTEXTO ES `/reportes/analisis`
-- ---------------------------------------------------------------------
--
-- Ahí vive la pantalla nueva de Salud del negocio. El chequeo
-- `verificar_pantallas_prometidas` exige que todo contexto sea una ruta
-- real, así que si la pantalla se mueve, esto falla en vez de dejar la
-- pregunta inalcanzable —que es el defecto que ese chequeo encontró en
-- `paquetes_pasivo_y_consumo`—.
-- ---------------------------------------------------------------------

INSERT INTO agente_preguntas
  (tenant_id, codigo, texto, categoria, diagnosticos, parametros, permiso, contexto, orden)
VALUES
  (NULL, 'como_esta_el_negocio',
   '¿Cómo está realmente el negocio?',
   'clientes', ARRAY['salud_del_negocio']::varchar[], '{}'::jsonb,
   'reportes.ver', '/reportes/analisis', 1),

  (NULL, 'cuanto_podriamos_crecer',
   '¿Cuánto podríamos crecer y con qué?',
   'simulacion', ARRAY['potencial_de_crecimiento']::varchar[], '{}'::jsonb,
   'reportes.ver', '/reportes/analisis', 2),

  (NULL, 'a_quien_estamos_perdiendo',
   '¿A quién estamos perdiendo?',
   'clientes', ARRAY['clientes_perdidos']::varchar[], '{}'::jsonb,
   'crm.ver', '/reportes/analisis', 3),

  (NULL, 'por_que_bajaron_las_ventas_del_anio',
   '¿Por qué bajaron las ventas este año?',
   'clientes', ARRAY['salud_del_negocio', 'ventas_contra_estacionalidad']::varchar[], '{}'::jsonb,
   'reportes.ver', '/reportes/analisis', 4),

  (NULL, 'que_metrica_vigilar',
   '¿Qué métrica debo vigilar?',
   'clientes', ARRAY['salud_del_negocio']::varchar[], '{}'::jsonb,
   'reportes.ver', '/reportes/analisis', 5)
ON CONFLICT DO NOTHING;
