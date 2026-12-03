-- =====================================================================
-- 226 — LAS FK NUEVAS, DIFERIDAS (D-006)
-- =====================================================================
--
-- `auditoriaRls.job` las encontró apenas se aplicaron las migraciones
-- 224 y 225, y tiene razón: catorce claves foráneas nuevas apuntan a
-- tablas que la purga de una clínica borra, sin `ON DELETE CASCADE` y
-- sin ser diferibles. El chequeo corre al final de la sentencia, así
-- que la rama que borra el destino puede ir antes que la que borra el
-- origen y la purga queda trabada.
--
-- Es exactamente el defecto D-006, que la migración 092 ya cerró para
-- las cuarenta y dos FK que existían entonces. Lo nuevo vuelve a
-- abrirlo si no se declara igual, y por eso el job existe.
--
-- `RESTRICT` se mantiene a propósito en el libro y en los envases: no
-- se borran porque se borre un producto. Lo que cambia es CUÁNDO se
-- comprueba, no la regla.
-- =====================================================================

ALTER TABLE ctl_arqueo_lineas
  ALTER CONSTRAINT ctl_arqueo_lineas_envase_id_fkey DEFERRABLE INITIALLY DEFERRED,
  ALTER CONSTRAINT ctl_arqueo_lineas_lote_id_fkey DEFERRABLE INITIALLY DEFERRED,
  ALTER CONSTRAINT ctl_arqueo_lineas_producto_id_fkey DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ctl_desechos_pendientes
  ALTER CONSTRAINT ctl_desechos_pendientes_envase_id_fkey DEFERRABLE INITIALLY DEFERRED,
  ALTER CONSTRAINT ctl_desechos_pendientes_lote_id_fkey DEFERRABLE INITIALLY DEFERRED,
  ALTER CONSTRAINT ctl_desechos_pendientes_producto_id_fkey DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ctl_envases
  ALTER CONSTRAINT ctl_envases_lote_id_fkey DEFERRABLE INITIALLY DEFERRED,
  ALTER CONSTRAINT ctl_envases_producto_id_fkey DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ctl_libro
  ALTER CONSTRAINT ctl_libro_envase_id_fkey DEFERRABLE INITIALLY DEFERRED,
  ALTER CONSTRAINT ctl_libro_lote_id_fkey DEFERRABLE INITIALLY DEFERRED,
  ALTER CONSTRAINT ctl_libro_producto_id_fkey DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE inv_productos
  ALTER CONSTRAINT inv_productos_sustancia_controlada_id_fkey DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE inv_servicio_unificaciones
  ALTER CONSTRAINT inv_servicio_unificaciones_absorbido_id_fkey DEFERRABLE INITIALLY DEFERRED,
  ALTER CONSTRAINT inv_servicio_unificaciones_sobreviviente_id_fkey DEFERRABLE INITIALLY DEFERRED;

-- `inv_servicios.reemplazado_por_id` es `ON DELETE SET NULL` y apunta a
-- su propia tabla: no traba la purga y por eso no está en la lista.
