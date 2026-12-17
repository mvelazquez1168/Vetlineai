-- =====================================================================
-- Migración 316 — UN FRENO NO ES UN FALLO, TAMPOCO HACIA ATRÁS
-- =====================================================================
--
-- Punto 2 de la cola del 16/12: «los que no salieron por un freno se
-- muestran como "frenada" (también los anteriores)».
--
-- ---------------------------------------------------------------------
-- LO QUE SE MIDIÓ EN PRODUCCIÓN ANTES DE ESCRIBIR ESTO
-- ---------------------------------------------------------------------
--
--   notificaciones por estado:  enviada 42 · fallida 296 · frenada 0
--
-- Y de esas 296 «fallidas»:
--
--   279  resumen_preventivos   «No se envió: Migración en curso: los
--                               envíos de esta clínica están apagados…»
--    15  confirmacion_cita     el mismo motivo
--     2  recordatorio_cita     «inconsistent types deduced for parameter $2»
--
-- **294 de 296 no fallaron**: el sistema decidió no mandarlas. Las otras
-- 2 sí son un fallo de verdad —un error de tipos de SQL— y ese es el
-- punto: con 294 falsos en rojo, **los 2 reales no los ve nadie**.
--
-- Un freno no se reintenta y no hay nada que arreglar; un fallo sí.
-- Pintarlos iguales es pedirle a la clínica que adivine cuál es cuál.
--
-- El código ya quedó corregido (`notificaciones.ts`): de ahora en más un
-- bloqueo de `puedeEnviar` escribe `frenada`. Esto arregla las de antes.
-- =====================================================================

-- EL CRITERIO ES EL TEXTO, y hay que decir por qué se puede confiar en
-- él: «No se envió: » lo escribe UN SOLO punto del código —el bloque de
-- `puedeEnviar` en `emitirNotificacion`— y ningún error de proveedor ni
-- excepción de JavaScript empieza así. Los fallos de verdad traen el
-- mensaje del proveedor o el de la excepción.
--
-- NO SE TOCAN las que no empiezan con ese prefijo: son los fallos
-- reales, y perderlos de vista sería cambiar un problema por otro.
UPDATE notificaciones
   SET estado = 'frenada'
 WHERE estado = 'fallida'
   AND error LIKE 'No se envió:%';

-- Y SU CONTRAPARTE EN EL REGISTRO DE ENVÍOS. `correos_enviados.resultado`
-- ya admite 'frenado' desde la migración 282; lo que faltaba era usarlo
-- en este camino. Las filas anotadas como 'fallido' con el mismo texto
-- son las mismas de arriba, vistas desde la pantalla «Envíos a clientes».
UPDATE correos_enviados
   SET resultado = 'frenado'
 WHERE resultado = 'fallido'
   AND error LIKE 'No se envió:%';

COMMENT ON COLUMN notificaciones.estado IS
  'simulada, enviada, fallida, encolada, vencida, asistida, frenada. «frenada» = el sistema '
  'decidió no mandarla (envíos apagados, tope de frecuencia, sin consentimiento, plantilla con una '
  'variable sin resolver): no se reintenta y no hay nada que arreglar. «fallida» = se intentó y '
  'salió mal: eso sí hay que mirarlo. Mezclarlas esconde los fallos reales entre cientos de frenos, '
  'que es lo que pasaba el 16/12/2026: 294 frenos en rojo tapaban 2 fallos de verdad.';
