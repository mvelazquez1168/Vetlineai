-- =====================================================================
-- 233 — LAS PREGUNTAS QUE LE FALTABAN A LAS PANTALLAS DE TODOS LOS DÍAS
--
-- Hallazgo de la prueba en navegador del 2026-12-02: en Inicio, al
-- desplegar «Preguntas sugeridas», no aparecía NADA. No era un defecto
-- del panel: era que el catálogo no tenía ni una pregunta con
-- `contexto = '/inicio'`, y la pantalla que más gente abre es
-- justamente esa.
--
-- El relevamiento de las 29 opciones del menú, hecho con esta misma
-- migración en la mano, dio esto:
--
--   CON preguntas propias ya: /inventario (7), /finanzas/gestion (7),
--   /reportes/analisis (5), /crm (4), /reportes (3),
--   /admin/fidelizacion (2), /agenda (1), /inventario/servicios (1).
--   SIN ninguna: /inicio, /pacientes, /ventas (Caja), /finanzas,
--   /chat, /admin/propietarios, /facturacion, /workspace, /admin/casos,
--   /admin/casos-sin-actividad, /admin/agentes, /admin/iniciativas,
--   /admin/personas, /admin/clinica, /admin/administracion,
--   /admin/calidad-datos, /admin/importar-ventas, /admin/migracion,
--   /admin/plan, /clinic, /reportes/ventas-estacionalidad.
--   Y cinco preguntas sin contexto, que solo salen en el panel.
--
-- Acá entran las pantallas de trabajo diario que el prompt pide:
-- Inicio, Agenda, Pacientes, Caja y Finanzas. CRM e Inventario ya
-- tenían las suyas (ver el cierre de esta migración). Las de
-- configuración (Personas, Clínica, Catálogos, Plan) se dejan sin
-- preguntas a propósito: el asesor contesta sobre el negocio, no sobre
-- cómo se configura el sistema; para eso está el agente de ayuda.
--
-- ---------------------------------------------------------------------
-- DOS PREGUNTAS PUEDEN COMPARTIR UN DIAGNÓSTICO, Y NO ES UNA COPIA
-- ---------------------------------------------------------------------
--
-- «¿Qué clientes no han vuelto?» (en CRM) y «¿Qué clientes debería
-- llamar esta semana?» (en Inicio) ejecutan el mismo `clientes_en_riesgo`.
-- La respuesta sale de un solo lugar —el diagnóstico, que está en
-- código—; lo que cambia es cómo lo pregunta alguien según dónde está
-- parado. Ya pasaba antes de esta migración: `clientes_en_riesgo` lo
-- usan `clientes_que_no_vuelven` y `a_quien_campana`. No hay dos verdades
-- posibles, así que no hay nada que pueda divergir.
-- =====================================================================

INSERT INTO agente_preguntas
  (tenant_id, codigo, texto, categoria, diagnosticos, parametros, permiso, contexto, orden)
VALUES
  -- ------------------------------------------------------------------
  -- INICIO (las cuatro del prompt)
  -- ------------------------------------------------------------------
  --
  -- EL PERÍODO `dia` ES NUEVO y se agrega en el mismo commit
  -- (`periodoDesdeParametros`). Sin él, «¿Cómo va la clínica HOY?»
  -- habría contestado con el mes entero: el nombre de la pregunta
  -- prometería una cosa y el número sería otra.
  (NULL, 'inicio_como_va_hoy',
   '¿Cómo va la clínica hoy?',
   'ventas', ARRAY['ventas_del_mes', 'cargos_fugados']::varchar[],
   '{"periodo":"dia"}'::jsonb, 'reportes.ver', '/inicio', 1),

  (NULL, 'inicio_lo_mas_urgente',
   '¿Qué es lo más urgente hoy?',
   'ventas', ARRAY['cargos_fugados', 'preventivos_vencidos', 'controles_no_agendados']::varchar[],
   '{"periodo":"mes"}'::jsonb, 'reportes.ver', '/inicio', 2),

  (NULL, 'inicio_mes_contra_anio',
   '¿Cómo voy este mes contra el mismo mes del año pasado?',
   'ventas', ARRAY['ventas_del_mes']::varchar[],
   '{"periodo":"mes"}'::jsonb, 'reportes.ver', '/inicio', 3),

  (NULL, 'inicio_a_quien_llamar',
   '¿Qué clientes debería llamar esta semana?',
   'clientes', ARRAY['clientes_en_riesgo', 'oportunidades']::varchar[],
   '{}'::jsonb, 'crm.ver', '/inicio', 4),

  -- ------------------------------------------------------------------
  -- AGENDA (tenía una sola: «¿Qué días y horas son los de más demanda?»)
  -- ------------------------------------------------------------------
  (NULL, 'agenda_controles_sin_agendar',
   '¿Qué controles se indicaron en consulta y nadie agendó?',
   'clientes', ARRAY['controles_no_agendados']::varchar[],
   '{}'::jsonb, 'expediente.ver', '/agenda', 6),

  (NULL, 'agenda_a_quien_vacunar',
   '¿A quién hay que llamar por una vacuna o desparasitación vencida?',
   'clientes', ARRAY['preventivos_vencidos']::varchar[],
   '{}'::jsonb, 'expediente.ver', '/agenda', 7),

  -- ------------------------------------------------------------------
  -- PACIENTES (no tenía ninguna)
  -- ------------------------------------------------------------------
  (NULL, 'pacientes_preventivos_vencidos',
   '¿Qué pacientes tienen preventivos vencidos?',
   'clientes', ARRAY['preventivos_vencidos']::varchar[],
   '{}'::jsonb, 'expediente.ver', '/pacientes', 1),

  (NULL, 'pacientes_dejaron_de_venir',
   '¿Qué pacientes dejaron de venir y desde cuándo?',
   'clientes', ARRAY['clientes_en_riesgo']::varchar[],
   '{}'::jsonb, 'crm.ver', '/pacientes', 2),

  (NULL, 'pacientes_controles_pendientes',
   '¿Qué controles quedaron pendientes de agendar?',
   'clientes', ARRAY['controles_no_agendados']::varchar[],
   '{}'::jsonb, 'expediente.ver', '/pacientes', 3),

  -- ------------------------------------------------------------------
  -- CAJA (no tenía ninguna)
  -- ------------------------------------------------------------------
  (NULL, 'caja_sin_cobrar_hoy',
   '¿Qué se hizo hoy y todavía no se cobró?',
   'ventas', ARRAY['cargos_fugados']::varchar[],
   '{"periodo":"dia"}'::jsonb, 'reportes.ver', '/ventas', 1),

  (NULL, 'caja_cuanto_deben',
   '¿Cuánto le deben a la clínica y desde cuándo?',
   'ventas', ARRAY['por_cobrar']::varchar[],
   '{}'::jsonb, 'finanzas.ver', '/ventas', 2),

  (NULL, 'caja_diferencias_de_arqueo',
   '¿Se descuadró la caja este mes?',
   'ventas', ARRAY['diferencias_de_arqueo']::varchar[],
   '{"periodo":"mes"}'::jsonb, 'caja.ver', '/ventas', 3),

  -- ------------------------------------------------------------------
  -- FINANZAS (las siete que había viven en `/finanzas/gestion`, que es
  -- otra entrada del menú: `/finanzas` no heredaba ninguna)
  -- ------------------------------------------------------------------
  (NULL, 'finanzas_por_cobrar',
   '¿Cuánto me deben los clientes y desde cuándo?',
   'rentabilidad', ARRAY['por_cobrar']::varchar[],
   '{}'::jsonb, 'finanzas.ver', '/finanzas', 1),

  (NULL, 'finanzas_cargos_sin_cobrar',
   '¿Cuánto trabajo se hizo este mes y no se cobró?',
   'rentabilidad', ARRAY['cargos_fugados']::varchar[],
   '{"periodo":"mes"}'::jsonb, 'reportes.ver', '/finanzas', 2)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- CRM E INVENTARIO NO RECIBEN NINGUNA, y se dice por qué: ya tienen
-- cuatro y siete respectivamente. El §7 del 16b fijó que una pantalla
-- muestra 3 o 4 preguntas; agregarle más a esas dos no las haría más
-- útiles, solo empujaría las que ya están fuera de la lista.
-- ---------------------------------------------------------------------
