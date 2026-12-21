-- ---------------------------------------------------------------------
-- CONTAR NO ES APROBAR — decisión de Miguel del 2026-12-21.
--
-- La 329 le dio a recepción `inventario.ver` para que pudiera entrar a
-- Inventario y ver el kárdex. Al intentar que además CONTARA apareció el
-- problema de fondo: `inventario.ajustar` se llamaba, textualmente,
-- «Ajustar existencias y cerrar conteos», es decir, **una sola llave
-- para dos actos distintos**: cargar lo que hay en el estante, y decidir
-- que el sistema se corrija con ese número.
--
-- Darle esa llave a recepción habría significado que quien cuenta
-- aprueba su propia diferencia. Eso no es un control de inventario: es
-- un inventario que dice lo que diga la última persona que contó.
--
-- Lo que había antes de esta migración, medido en producción:
--
--     permiso                roles
--     inventario.ver         admin_clinica, medico, caja, farmacia,
--                            asistente, contador, recepcion
--     inventario.ajustar     admin_clinica, farmacia
--
-- y `POST /inventario/conteos/:id/cerrar` **sin ningún permiso exigido**:
-- cualquiera del personal con el módulo encendido podía cerrar una toma
-- física de 1 409 líneas y disparar sus dos ajustes.
--
-- Queda partido en tres actos, que es como ocurre en la clínica:
--
--   1. `inventario.contar`         cargar cantidades en un conteo abierto
--   2. `inventario.conteo_cerrar`  cerrar la toma y aprobar su ajuste
--   3. `inventario.ajustar`        ajustar existencias fuera de un conteo
--                                  (la merma, el vencido, el quebrado)
--
-- El 3 se queda donde estaba —farmacia necesita dar de baja un frasco
-- quebrado sin esperar a nadie—; el 2 es **solo del administrador**, por
-- decisión explícita.
--
-- Y una regla que ningún permiso puede dar: **quien contó no cierra**.
-- Se impone en `cerrarConteo`, no acá, porque depende de quién tocó qué
-- líneas y no de qué rol tiene. Un administrador que además contó queda
-- alcanzado por ella, que es el punto.
-- ---------------------------------------------------------------------

-- El orden es el de la pantalla de permisos: contar va entre «registrar
-- entradas y salidas» y «ajustar existencias», que es su lugar real en
-- la secuencia de trabajo.
-- El corrimiento solo si los permisos nuevos todavía no están: el resto
-- de la migración es idempotente por `WHERE NOT EXISTS`, y un `orden + 2`
-- suelto no lo sería.
UPDATE permisos SET orden = orden + 2
 WHERE modulo = 'inventario' AND orden >= 52
   AND NOT EXISTS (SELECT 1 FROM permisos WHERE codigo = 'inventario.contar');

INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
SELECT * FROM (VALUES
  ('inventario.contar',        'Contar en una toma física',             'inventario', false, 52),
  ('inventario.conteo_cerrar', 'Cerrar la toma física y aprobar su ajuste', 'inventario', false, 53)
) AS v(codigo, nombre, modulo, configurable, orden)
WHERE NOT EXISTS (SELECT 1 FROM permisos p WHERE p.codigo = v.codigo);

-- `inventario.ajustar` deja de prometer lo que ya no hace. El nombre era
-- el defecto: decía «y cerrar conteos» cuando cerrar conteos pasó a ser
-- otro permiso.
UPDATE permisos
   SET nombre = 'Ajustar existencias fuera de un conteo'
 WHERE codigo = 'inventario.ajustar';

-- ---------------------------------------------------------------------
-- QUIÉN CUENTA: recepción —el pedido concreto—, más quienes ya podían
-- hacerlo cuando contar y ajustar eran lo mismo (administrador y
-- farmacia), más el asistente técnico, que es quien en la práctica
-- recorre el estante con la planilla.
--
-- No se le da a `contador` —solo lectura, es el punto de ese rol— ni a
-- `estetica`.
-- ---------------------------------------------------------------------
INSERT INTO rol_permisos (rol, permiso)
SELECT * FROM (VALUES
  ('admin_clinica', 'inventario.contar'),
  ('farmacia',      'inventario.contar'),
  ('recepcion',     'inventario.contar'),
  ('asistente',     'inventario.contar'),
  ('caja',          'inventario.contar'),
  -- CERRAR Y APROBAR: SOLO EL ADMINISTRADOR. Farmacia conserva
  -- `inventario.ajustar` para la merma de todos los días, pero ya no
  -- puede dar por buena una toma física entera.
  ('admin_clinica', 'inventario.conteo_cerrar')
) AS v(rol, permiso)
WHERE NOT EXISTS (
  SELECT 1 FROM rol_permisos rp WHERE rp.rol = v.rol AND rp.permiso = v.permiso
);

-- Recepción también necesita poder ANOTAR en el conteo lo que ve, y eso
-- ya lo cubre `inventario.contar`. Lo que sigue sin tener —a propósito—
-- es `inventario.mover`: una toma física no es una entrada ni una salida.

COMMENT ON TABLE permisos IS
  'Las acciones que un rol puede tener. `configurable` marca las que cada clínica puede activar o desactivar por rol (prompt 04). Contar, cerrar la toma y ajustar fuera de un conteo son tres permisos distintos desde la 331: quien cuenta no aprueba su propia diferencia.';
