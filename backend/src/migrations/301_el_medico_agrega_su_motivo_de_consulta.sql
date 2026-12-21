-- ---------------------------------------------------------------------
-- EL MÉDICO AGREGA UN MOTIVO DE CONSULTA SIN SER ADMINISTRADOR
-- Pedido de Miguel del 15 de diciembre.
-- ---------------------------------------------------------------------
--
-- Miguel abrió la pantalla de catálogos con el usuario médico de la demo
-- y no pudo agregar «Gastroenterología». Está bien que no pudiera: los
-- catálogos piden `catalogos.editar`, y ese permiso lo tienen el
-- administrador y farmacia.
--
-- Lo que NO está bien es la única salida que había: darle al médico
-- `catalogos.editar` completo. Ese permiso abre familias, marcas,
-- bodegas, servicios, insumos por servicio, categorías de gasto, tipos
-- de cliente, zonas, fuentes de referencia, plantillas de documento y
-- plantillas de mensaje. Un médico que necesita escribir un motivo de
-- consulta no necesita poder redefinir qué insume cada servicio.
--
-- ---------------------------------------------------------------------
-- QUÉ ABRE ESTE PERMISO, Y POR QUÉ ESE CORTE
-- ---------------------------------------------------------------------
--
-- Los **catálogos clínicos**: los que viven en `exp_catalogos_clinicos`.
--
--   motivo_consulta, corte_grooming, caracter, pelaje, habitat,
--   tipo_dieta, motivo_baja, via_administracion, frecuencia,
--   duracion_receta, unidad_dosis, categoria_equipo
--
-- El corte no es «motivos de consulta» a secas porque un permiso por
-- ítem de catálogo es un permiso que nadie va a mantener: son doce
-- listas que el médico llena **mientras atiende** —la vía de una receta,
-- la frecuencia, el carácter del animal— y todas tienen el mismo dueño
-- real. Partirlo más fino daría doce permisos y la misma respuesta.
--
-- Y el corte está donde está porque la tabla ya lo marca: `TABLAS` en
-- `clinica/catalogos.ts` separa `exp_catalogos_clinicos` del resto desde
-- antes de este cambio. No se inventa una categoría nueva: se usa la que
-- el modelo ya tenía.
--
-- ---------------------------------------------------------------------
-- NO REEMPLAZA A `catalogos.editar`
-- ---------------------------------------------------------------------
--
-- Quien tiene `catalogos.editar` sigue pudiendo todo, incluidos los
-- clínicos: este permiso **suma**, no sustituye. Si lo reemplazara,
-- habría que acordarse de dárselo al administrador y a farmacia, y el
-- día que alguien lo olvide el administrador pierde los catálogos
-- clínicos sin que nada falle de forma visible.
-- ---------------------------------------------------------------------

INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
SELECT * FROM (VALUES
  (
    'catalogos.clinicos.editar',
    'Agregar y editar los catálogos clínicos (motivos de consulta, vías, frecuencias)',
    'admin',
    -- CONFIGURABLE: una clínica puede querer que solo el administrador
    -- toque las listas, y tiene que poder quitárselo al médico sin que
    -- eso le quite nada más.
    true,
    100
  )
) AS v(codigo, nombre, modulo, configurable, orden)
WHERE NOT EXISTS (SELECT 1 FROM permisos p WHERE p.codigo = v.codigo);

INSERT INTO rol_permisos (rol, permiso)
SELECT * FROM (VALUES
  -- Los dos que Miguel pidió. El administrador también, explícito: ya
  -- puede por `catalogos.editar`, pero si una clínica le quita ese
  -- permiso amplio no tiene por qué perder las listas clínicas.
  ('admin_clinica', 'catalogos.clinicos.editar'),
  ('medico', 'catalogos.clinicos.editar')
) AS v(rol, permiso)
WHERE NOT EXISTS (
  SELECT 1 FROM rol_permisos rp WHERE rp.rol = v.rol AND rp.permiso = v.permiso
);
