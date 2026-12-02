-- =====================================================================
-- El contexto de una pregunta del asesor tiene que ser una ruta REAL.
--
-- Hallazgo del 2026-12-01, relevando el panel del 16b: la pregunta
-- `paquetes_pasivo_y_consumo` tenía `contexto = '/fidelizacion'`, y esa
-- pantalla vive en `/admin/fidelizacion`. El panel elige las preguntas
-- «De esta pantalla» con `pathname.startsWith(contexto)`, así que esa
-- pregunta NO APARECÍA NUNCA en ninguna pantalla: ni en fidelización, ni
-- en otra. Estaba en el catálogo y era inalcanzable salvo buscándola.
--
-- El resto de los 25 contextos sí son rutas reales; lo comprueba
-- `verificar_pantallas_prometidas.ts`, que de ahora en más falla si
-- alguien agrega una pregunta con un contexto que no existe.
-- =====================================================================

UPDATE agente_preguntas
   SET contexto = '/admin/fidelizacion'
 WHERE contexto = '/fidelizacion';
