-- ---------------------------------------------------------------------
-- PERMISO PARA REPARTIR LAS LLAMADAS DE RECUPERACIÓN — cola C, punto 22
-- ---------------------------------------------------------------------
--
-- «Por recuperar» pasa a poder repartir las llamadas entre el equipo, y
-- eso necesita un permiso propio.
--
-- ---------------------------------------------------------------------
-- POR QUÉ UNO NUEVO Y NO `crm.oportunidades.asignar`
-- ---------------------------------------------------------------------
--
-- Ese permiso ya existe y se llama «Asignar oportunidades». Reusarlo
-- para las llamadas haría que su nombre dejara de describir lo que
-- hace: pasaría a significar «repartir cualquier trabajo del CRM»
-- mientras la pantalla de permisos sigue diciendo «oportunidades».
--
-- Es el defecto que ya costó tres veces en este repo —una columna o una
-- etiqueta que sugiere algo que el código no hace— y la conclusión fue
-- que el defecto es el nombre, no la falta de un comentario. Un permiso
-- mal nombrado es peor que uno más: quien configura los roles decide
-- con la etiqueta.
--
-- ---------------------------------------------------------------------
-- QUIÉN LO TIENE
-- ---------------------------------------------------------------------
--
-- El administrador de la clínica, y nadie más por omisión. Repartir
-- llamadas le pone trabajo a otra persona: anotar el resultado de la
-- llamada que uno mismo hizo sigue siendo de la recepción con
-- `crm.ver`, y eso no cambia.
--
-- Es configurable, así que una clínica que quiera que su recepción
-- reparta puede dárselo desde la pantalla de roles.
-- ---------------------------------------------------------------------

INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
VALUES ('crm.llamadas.asignar', 'Repartir las llamadas de recuperación', 'crm', true, 66)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO rol_permisos (rol, permiso)
VALUES ('admin_clinica', 'crm.llamadas.asignar')
ON CONFLICT DO NOTHING;
