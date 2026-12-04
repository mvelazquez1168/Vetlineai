-- =====================================================================
-- D-006 OTRA VEZ: 34 CLAVES FORANEAS SIN DIFERIR — punto 17 de la cola
-- =====================================================================
--
-- ---------------------------------------------------------------------
-- QUE PASA
-- ---------------------------------------------------------------------
--
-- `DELETE FROM tenants` no es UNA sentencia: la cascada la ejecutan
-- triggers internos de integridad referencial, cada rama como su propia
-- sentencia. Una clave foranea `NO ACTION` **no diferida** se verifica al
-- final de ESA sentencia, cuando la otra rama todavia no borro sus
-- filas. Por eso el orden entre ramas decide si la purga pasa o no, y
-- por eso falla de forma intermitente.
--
-- La migracion 092 difirio 42 claves por esto mismo, y la 177 diez mas
-- que habian vuelto. **Volvieron a aparecer 34**, todas en tablas
-- creadas despues: `ctl_*` (controlados), `mig_*` (migracion),
-- `fid_paquetes`, `vta_cuentas`, `cal_simulado_eventos`,
-- `fact_emision_bloqueada`, `receta_items`, `inv_servicios`,
-- `cuidados_preventivos.confirmada_por` y `tenants.envios_liberados_por`.
--
-- `verificar_purga_pendiente_produccion.ts` las informa desde que
-- existen. Nadie las difirio porque **ninguna migracion nueva sabe que
-- tiene que hacerlo**: es una regla del esquema que vivia en la cabeza de
-- quien escribio la 092.
--
-- Desde este punto hay un verificador —`verificar_fk_diferidas.ts`, en
-- `antes-del-despliegue`— que **falla** si una tabla nueva trae una clave
-- foranea sin diferir dentro de la familia que la purga borra. Esta es la
-- tercera vez que el mismo defecto vuelve; que vuelva una cuarta tiene
-- que costar una cadena roja, no una purga trabada en silencio.
--
-- ---------------------------------------------------------------------
-- QUE SE DIFIERE Y QUE NO
-- ---------------------------------------------------------------------
--
-- Solo las claves en las que **las dos puntas** se borran con el tenant.
-- Para una clave cuyo origen NO se borra, diferir no serviria: la fila
-- sobrevive al COMMIT y seguiria apuntando a un padre eliminado. Esas se
-- resuelven borrandolas a mano en `purga.ts`, y son las que ya estaban
-- contempladas.
--
-- LA REGLA NO SE AFLOJA, SOLO SE MUEVE CUANDO SE VERIFICA. Borrar un
-- medico que firmo una receta sigue fallando; el error aparece al
-- confirmar la transaccion en vez de en la sentencia, la transaccion se
-- aborta igual y el mensaje es el mismo.
--
-- Las 34 van escritas una por una, como las 42 de la 092 y por lo mismo:
-- una migracion tiene que hacer siempre lo mismo, y una que recorra el
-- esquema haria cosas distintas segun cuando se aplique.
-- =====================================================================

ALTER TABLE cal_simulado_eventos ALTER CONSTRAINT cal_simulado_eventos_cita_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> citas
ALTER TABLE ctl_arqueo_lineas ALTER CONSTRAINT ctl_arqueo_lineas_ajuste_libro_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> ctl_libro
ALTER TABLE ctl_arqueos ALTER CONSTRAINT ctl_arqueos_bodega_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> inv_bodegas
ALTER TABLE ctl_arqueos ALTER CONSTRAINT ctl_arqueos_iniciado_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE ctl_arqueos ALTER CONSTRAINT ctl_arqueos_testigo_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE ctl_configuracion ALTER CONSTRAINT ctl_configuracion_bodega_resguardo_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> inv_bodegas
ALTER TABLE ctl_configuracion ALTER CONSTRAINT ctl_configuracion_responsable_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE ctl_desechos_pendientes ALTER CONSTRAINT ctl_desechos_pendientes_libro_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> ctl_libro
ALTER TABLE ctl_desechos_pendientes ALTER CONSTRAINT ctl_desechos_pendientes_resuelto_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE ctl_desechos_pendientes ALTER CONSTRAINT ctl_desechos_pendientes_testigo_sugerido_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE ctl_envases ALTER CONSTRAINT ctl_envases_abierto_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE ctl_envases ALTER CONSTRAINT ctl_envases_cerrado_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE ctl_libro ALTER CONSTRAINT ctl_libro_atencion_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> atenciones
ALTER TABLE ctl_libro ALTER CONSTRAINT ctl_libro_bodega_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> inv_bodegas
ALTER TABLE ctl_libro ALTER CONSTRAINT ctl_libro_movimiento_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> inv_movimientos
ALTER TABLE ctl_libro ALTER CONSTRAINT ctl_libro_paciente_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> pacientes
ALTER TABLE ctl_libro ALTER CONSTRAINT ctl_libro_propietario_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> propietarios
ALTER TABLE ctl_libro ALTER CONSTRAINT ctl_libro_responsable_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE ctl_libro ALTER CONSTRAINT ctl_libro_testigo_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE ctl_sustancias ALTER CONSTRAINT ctl_sustancias_verificada_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE cuidados_preventivos ALTER CONSTRAINT cuidados_preventivos_confirmada_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE fact_emision_bloqueada ALTER CONSTRAINT fact_emision_bloqueada_bloqueado_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE fid_paquetes ALTER CONSTRAINT fid_paquetes_registrado_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE inv_servicios ALTER CONSTRAINT inv_servicios_reemplazado_por_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> inv_servicios
ALTER TABLE inv_servicio_unificaciones ALTER CONSTRAINT inv_servicio_unificaciones_hecho_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE mig_importaciones_diarias ALTER CONSTRAINT mig_importaciones_diarias_deshecha_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE mig_importaciones_diarias ALTER CONSTRAINT mig_importaciones_diarias_subida_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE mig_items_aplicacion ALTER CONSTRAINT mig_items_aplicacion_validado_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE mig_lotes ALTER CONSTRAINT mig_lotes_corrido_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE mig_pendientes ALTER CONSTRAINT mig_pendientes_lote_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> mig_lotes
ALTER TABLE mig_pendientes ALTER CONSTRAINT mig_pendientes_resuelto_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE receta_items ALTER CONSTRAINT receta_items_dispensado_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE tenants ALTER CONSTRAINT tenants_envios_liberados_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE vta_cuentas ALTER CONSTRAINT vta_cuentas_importacion_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> mig_importaciones_diarias
