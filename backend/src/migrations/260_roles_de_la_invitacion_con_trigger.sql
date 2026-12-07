-- =====================================================================
-- UN CHECK NO PUEDE PREGUNTARLE A OTRA TABLA
--
-- La migración 259 le puso `search_path` fijo a `roles_existen()` y eso
-- arregló el primer error del `pg_restore` —«relation "roles" does not
-- exist"»—. Al probar la restauración de verdad apareció el segundo, que
-- es el de fondo:
--
--     COPY failed for table "invitaciones_medico":
--       ERROR: new row violates check constraint "invitaciones_medico_roles_check"
--
-- Ahora la función encuentra la tabla `roles`… **y está vacía**.
-- `pg_restore` carga los datos tabla por tabla en orden alfabético:
-- `invitaciones_medico` entra antes que `roles`, así que el CHECK
-- evalúa contra un catálogo que todavía no se cargó. **Nunca va a
-- pasar**, con cualquier `search_path`.
--
-- Esto no es una rareza de este caso: Postgres lo dice en su manual. Un
-- CHECK tiene que depender solo de la fila que se está escribiendo. El
-- que mira otra tabla «funciona» mientras nadie restaure, se recalcule
-- o cambie el orden de carga — y falla justo el día del respaldo, que
-- es el peor día para descubrirlo.
--
-- ---------------------------------------------------------------------
-- LA FORMA CORRECTA: UN TRIGGER
-- ---------------------------------------------------------------------
--
-- Un trigger da **la misma garantía en el día a día** —no deja insertar
-- ni actualizar una invitación con un rol que no existe— y no corre
-- durante la carga de datos de una restauración, porque `pg_restore`
-- crea los triggers DESPUÉS del COPY. Que es justo lo que se necesita:
-- validar lo que escribe la aplicación, no lo que ya estaba validado y
-- se está volviendo a poner en su lugar.
--
-- La regla sigue viviendo en `roles_existen()`: el trigger la llama. Un
-- solo lugar donde dice qué es un rol válido.
-- =====================================================================

ALTER TABLE invitaciones_medico
  DROP CONSTRAINT IF EXISTS invitaciones_medico_roles_check;

-- Lo que SÍ puede quedar como CHECK: que haya al menos un rol. Eso
-- depende únicamente de la fila.
ALTER TABLE invitaciones_medico
  DROP CONSTRAINT IF EXISTS invitaciones_medico_roles_no_vacio;
ALTER TABLE invitaciones_medico
  ADD CONSTRAINT invitaciones_medico_roles_no_vacio
  CHECK (array_length(roles, 1) >= 1);

CREATE OR REPLACE FUNCTION invitaciones_medico_roles_validos() RETURNS trigger AS $$
BEGIN
  IF NOT roles_existen(NEW.roles) THEN
    RAISE EXCEPTION 'La invitación tiene un rol que no existe: %', NEW.roles
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_catalog;

DROP TRIGGER IF EXISTS trg_invitaciones_medico_roles ON invitaciones_medico;
CREATE TRIGGER trg_invitaciones_medico_roles
  BEFORE INSERT OR UPDATE OF roles ON invitaciones_medico
  FOR EACH ROW EXECUTE FUNCTION invitaciones_medico_roles_validos();

COMMENT ON FUNCTION invitaciones_medico_roles_validos() IS
  'Los roles de una invitación tienen que existir en `roles`. Es un trigger y no un CHECK porque un CHECK que consulta otra tabla no sobrevive a un pg_restore: el COPY de invitaciones_medico corre antes que el de roles.';
