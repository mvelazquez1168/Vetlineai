-- =====================================================================
-- «ENVIADO» SOLO SI SALIO DE VERDAD — punto 18, 2026-12-04
-- =====================================================================
--
-- `correos_enviados.resultado` admitia `enviado` o `fallido`, y el
-- codigo escribia `enviado` tambien cuando el envio se habia SIMULADO
-- —ambiente local sin `ENVIOS_REALES=1`, o `CORREOS_APAGADOS=1` en
-- produccion—.
--
-- Costo concreto: los tres intentos de «¿Olvido su contrasena?» de la
-- demostracion del 4 de diciembre figuran como `enviado` en esta tabla y
-- ninguno salio del servidor. El registro afirmaba justo lo contrario de
-- lo que habia pasado, y eso es lo que hizo que el diagnostico empezara
-- buscando en Keycloak.
--
-- LAS FILAS VIEJAS NO SE REESCRIBEN. No se puede saber, fila por fila,
-- cual salio y cual no: la variable cambio de valor en el camino. Se
-- deja el dato como esta y el estado nuevo rige desde aca.
-- =====================================================================

ALTER TABLE correos_enviados DROP CONSTRAINT IF EXISTS correos_enviados_resultado_check;
ALTER TABLE correos_enviados
  ADD CONSTRAINT correos_enviados_resultado_check
  CHECK (resultado IN ('enviado', 'simulado', 'fallido'));
