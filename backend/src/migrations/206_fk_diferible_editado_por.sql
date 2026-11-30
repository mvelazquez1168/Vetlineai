-- ---------------------------------------------------------------------
-- 206 — LA FK QUE VOLVIA A TRABAR LA PURGA
--
-- La migracion 200 agrego `vta_cargos.editado_por -> personas(id)` sin
-- `DEFERRABLE INITIALLY DEFERRED`, y el chequeo previo al despliegue lo
-- encontro:
--
--   «La migracion 092 NO esta aplicada todavia: 1 FK sin diferir entre
--    tablas que la purga borra.»
--
-- El mensaje confunde —la 092 si esta aplicada; lo que pasa es que el
-- chequeo cuenta FK sin diferir entre tablas que la purga toca, y esta
-- es nueva—, y el fondo es cierto: la purga de una clinica borra
-- `personas` y `vta_cargos` en la misma transaccion, y una FK no
-- diferible la traba. Es el defecto D-006, que costo encontrar 42 veces.
--
-- Es exactamente lo que la 092 vino a arreglar, asi que toda columna
-- nueva que apunte a una tabla que la purga borra tiene que nacer
-- diferible. Queda anotado en el informe para el proximo que agregue
-- una.
-- ---------------------------------------------------------------------

ALTER TABLE vta_cargos DROP CONSTRAINT IF EXISTS vta_cargos_editado_por_fkey;
ALTER TABLE vta_cargos
  ADD CONSTRAINT vta_cargos_editado_por_fkey
  FOREIGN KEY (editado_por) REFERENCES personas(id)
  DEFERRABLE INITIALLY DEFERRED;
