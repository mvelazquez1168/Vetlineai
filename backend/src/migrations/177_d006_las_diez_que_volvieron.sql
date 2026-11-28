-- =====================================================================
-- VetPlatform — Migración 177
-- D-006 otra vez: diez FK nuevas, sin diferir, entre tablas que la purga
-- borra.
--
-- CÓMO APARECIÓ. Corriendo `npm run antes-del-despliegue` el 2026-11-28,
-- antes de la consolidación. El verificador que quedó de la 092 dijo
-- exactamente lo que tenía que decir: «10 FK sin diferir entre tablas
-- que la purga borra. La purga se va a seguir trabando».
--
-- LO QUE ESTO ENSEÑA, y es más importante que las diez líneas de abajo:
-- la 092 fue una pasada de una vez sobre 42 FK, y **cada tabla nueva
-- vuelve a traer el problema**. Entre la 092 y hoy se crearon siete
-- tablas (errores de cliente, enlaces de invitación copiados,
-- certificados de vacunas, firmas remotas, bitácora del calendario) y
-- una columna nueva en `cuidados_preventivos`; las diez FK que trajeron
-- entre todas bastan para trabar la purga de cualquier clínica que haya
-- usado esas funciones. Una de ellas la escribí yo misma esta mañana.
--
-- Por eso el verificador corre ANTES DE CADA DESPLIEGUE y no una vez: no
-- es una revisión que se hizo, es una compuerta que se cruza. Mientras
-- el chequeo exista, la próxima tanda se detecta igual que esta.
--
-- Las diez van escritas una por una, con el mismo criterio de la 092:
-- una migración tiene que hacer siempre lo mismo, y una que recorra el
-- esquema haría cosas distintas según cuándo se aplique.
--
-- QUÉ SE DIFIERE Y QUÉ NO: solo las FK en las que LAS DOS PUNTAS se
-- borran con el tenant. Las diez cumplen —todas apuntan a `personas`,
-- `citas`, `pacientes`, `propietarios`, `atenciones`, `inv_productos`,
-- `exp_consentimientos` o `exp_plantillas_consentimiento`, y todas
-- cuelgan de `tenants`—. La regla no se afloja: se verifica al COMMIT
-- en vez de al final de cada sentencia, así que fuera de la purga sigue
-- mordiendo igual.
-- =====================================================================

ALTER TABLE errores_cliente
  ALTER CONSTRAINT errores_cliente_persona_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE invitacion_enlace_copiado
  ALTER CONSTRAINT invitacion_enlace_copiado_persona_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE exp_certificados_vacunas
  ALTER CONSTRAINT exp_certificados_vacunas_emitido_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
ALTER TABLE cuidados_preventivos
  ALTER CONSTRAINT cuidados_preventivos_producto_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> inv_productos
ALTER TABLE cal_bitacora
  ALTER CONSTRAINT cal_bitacora_cita_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> citas
ALTER TABLE exp_firmas_remotas
  ALTER CONSTRAINT exp_firmas_remotas_atencion_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> atenciones
ALTER TABLE exp_firmas_remotas
  ALTER CONSTRAINT exp_firmas_remotas_consentimiento_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> exp_consentimientos
ALTER TABLE exp_firmas_remotas
  ALTER CONSTRAINT exp_firmas_remotas_plantilla_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> exp_plantillas_consentimiento
ALTER TABLE exp_firmas_remotas
  ALTER CONSTRAINT exp_firmas_remotas_propietario_id_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> propietarios
ALTER TABLE exp_firmas_remotas
  ALTER CONSTRAINT exp_firmas_remotas_solicitado_por_fkey DEFERRABLE INITIALLY DEFERRED;  -- -> personas
