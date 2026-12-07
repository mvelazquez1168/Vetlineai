-- =====================================================================
-- UN pg_restore NO PUEDE PERDER FILAS Y TERMINAR DICIENDO QUE SALIÓ BIEN
--
-- `invitaciones_medico` tiene un CHECK que llama a `roles_existen()`, y
-- esa función consultaba `roles` sin decir el esquema. `pg_restore`
-- corre con `search_path = ''`, así que `roles` no resolvía, el CHECK
-- reventaba durante el COPY, **la tabla quedaba vacía** y la clave
-- foránea que la referencia no se podía crear:
--
--     COPY failed for table "invitaciones_medico":
--       ERROR: relation "roles" does not exist
--       CONTEXT: SQL function "roles_existen" during inlining
--     could not execute query: ... invitacion_enlace_copiado_invitacion_id_fkey ...
--
-- Lo peor no es el error: es que `pg_restore` sigue adelante («errors
-- ignored on restore: 2») y **termina con código 0**. Una restauración
-- desde un respaldo de producción se vería exitosa y habría perdido
-- todas las invitaciones de médicos más una FK. No es hipotético: pasó
-- al copiar la base para la rama de sedes (hallazgo H1).
--
-- ---------------------------------------------------------------------
-- POR QUÉ SOLO ESTA FUNCIÓN
-- ---------------------------------------------------------------------
--
-- Se midió contra la base: de las 136 funciones de `public`, **una
-- sola** la usan un CHECK o un DEFAULT, y es esta. Las otras 30 que
-- nombran tablas sin calificar son funciones de trigger, y un
-- `pg_restore` crea los triggers DESPUÉS de cargar los datos, así que no
-- corren durante el COPY. Quedan anotadas en el informe; no se tocan acá
-- para no cambiar 30 funciones por un riesgo que no se midió.
--
-- Lo que sí queda es la regla, en `verificar_restauracion_limpia`: si
-- mañana alguien escribe un CHECK o un DEFAULT que llame a una función
-- sin `search_path` fijo, la cadena lo para antes de desplegar.
-- =====================================================================

-- `SET search_path = public` en vez de escribir `public.roles` en el
-- cuerpo: así la función queda a salvo **en todas** sus consultas, las de
-- hoy y las que alguien le agregue, en vez de depender de que quien la
-- edite se acuerde de calificar cada tabla.
--
-- `pg_catalog` va explícito porque fijar `search_path` también lo saca
-- del camino implícito, y la función usa `unnest`.
CREATE OR REPLACE FUNCTION roles_existen(codigos varchar[]) RETURNS boolean AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM unnest(codigos) AS c(codigo)
     WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.codigo = c.codigo)
  );
$$ LANGUAGE sql STABLE SET search_path = public, pg_catalog;

COMMENT ON FUNCTION roles_existen(varchar[]) IS
  'Valida los códigos de rol de una invitación. Lleva search_path fijo porque la usa un CHECK y los CHECK se evalúan durante el COPY de un pg_restore, que corre con search_path vacío.';
