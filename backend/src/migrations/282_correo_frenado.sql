-- 282 — un correo frenado a propósito no es un correo fallido
--
-- QUÉ PASABA
--
-- `correos_enviados.resultado` admitía tres valores: enviado, simulado y
-- fallido. Cuando el sistema decide NO mandar un correo —porque la
-- clínica es la de demostración, o porque los avisos están apagados para
-- el arranque— lo registraba como **fallido**, con el motivo en `error`.
--
-- Y eso es una mentira con consecuencias: la pantalla de Envíos a
-- clientes cuenta los fallidos como fallas del sistema, así que la demo
-- de producción mostraba decenas de «fallidos» que nunca fallaron. Quien
-- mira ese número para saber si los correos están llegando, llega a la
-- conclusión opuesta a la verdad.
--
-- Es el mismo defecto que ya apareció tres veces: el nombre no describe
-- lo real. Un correo frenado no se reintenta, no indica un problema de
-- entrega y no es lo mismo que uno simulado —«simulado» es «se hizo todo
-- menos mandarlo»; «frenado» es «se decidió no mandarlo»—.
--
-- QUÉ QUEDA
--
-- Un cuarto valor, `frenado`. El motivo sigue en `error`, que para este
-- caso se lee como «por qué no salió».
--
-- LAS FILAS QUE YA ESTÁN: no se tocan en esta migración. Son datos de
-- producción y se corrigen con un guion aparte que los cuenta primero
-- (`npm run correos:frenados`), porque distinguir un bloqueo deliberado
-- de una falla real exige mirar el texto de `error` y eso no se hace a
-- ciegas dentro de una migración.
ALTER TABLE correos_enviados
  DROP CONSTRAINT IF EXISTS correos_enviados_resultado_check;

ALTER TABLE correos_enviados
  ADD CONSTRAINT correos_enviados_resultado_check
  CHECK (resultado IN ('enviado', 'simulado', 'fallido', 'frenado'));
