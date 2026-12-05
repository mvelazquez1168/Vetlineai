-- ---------------------------------------------------------------------
-- LA CLAVE FORÁNEA DE LA PLANTILLA DE REPORTE, DIFERIDA (D-006)
--
-- `ctl_plantillas_reporte.validada_por -> personas` nació sin diferir en
-- la migración 250, de hoy mismo. Lo cazó el verificador `fk-diferidas`
-- —el que se escribió en el punto 17 justamente para esto— sobre código
-- escrito unas horas después que él.
--
-- Sin diferir, la purga de una clínica se traba: borrar `personas` y
-- `ctl_plantillas_reporte` en la misma transacción falla según el orden
-- en que la cascada los toque, y el mensaje no dice por qué.
-- ---------------------------------------------------------------------

ALTER TABLE ctl_plantillas_reporte
  ALTER CONSTRAINT ctl_plantillas_reporte_validada_por_fkey DEFERRABLE INITIALLY DEFERRED;
