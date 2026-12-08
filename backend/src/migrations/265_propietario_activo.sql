-- ---------------------------------------------------------------------
-- UN CLIENTE SE PUEDE DESACTIVAR SIN BORRARLO
-- ---------------------------------------------------------------------
--
-- El fichero de clientes de la demostración abría con filas así:
-- «Adriana Aguilar Elizondo», 0 mascotas, sin teléfono, sin cédula,
-- última visita «Nunca», riesgo «Sin historial». Son restos de la
-- importación: un nombre que apareció una vez en una venta y nunca más.
-- Con 2 943 clientes y el orden alfabético, las primeras pantallas del
-- fichero eran casi todas de esos.
--
-- Borrarlos no se puede: puede haber una venta vieja apuntándoles, y un
-- cliente borrado es historia que desaparece. Lo que hace falta es
-- poder sacarlos de la lista de todos los días sin perderlos.
--
-- `pacientes` ya tiene su `estado` para lo mismo. Esto es el equivalente
-- para el cliente, y a propósito es un booleano y no un `estado` con
-- cuatro valores: un paciente puede estar fallecido, extraviado o
-- transferido, y eso cambia qué avisos recibe. Un cliente, o está o no
-- está.
-- ---------------------------------------------------------------------

ALTER TABLE propietarios
  ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT true;

COMMENT ON COLUMN propietarios.activo IS
  'false = no aparece en el fichero por omisión. No borra nada: su historia, '
  'sus mascotas y sus ventas siguen ahí y se pueden consultar filtrando por '
  'inactivos. Se usa para los restos de una importación.';

-- El fichero filtra por esto en cada carga de la primera pantalla.
CREATE INDEX IF NOT EXISTS idx_propietarios_activo
  ON propietarios (tenant_id, activo) WHERE activo;
