-- ---------------------------------------------------------------------
-- 207 — EL ₡0 QUE NO ERA UN PRECIO (§3 del paquete de la noche del
--       2026-11-30)
--
-- Miguel reporto que, despues del cambio del precio vigente, las
-- oportunidades de control sin agendar SIGUEN mostrando ₡0.
--
-- La causa, verificada contra la base de demostracion: 19 oportunidades
-- de `control_no_agendado` abiertas, con `valor_estimado = 0.00` y
-- `valor_origen = NULL`. Son filas detectadas ANTES de la migracion 202
-- —la que agrego `valor_origen` y volvio `valor_estimado` anulable—,
-- cuando cada detector resolvia el precio por su cuenta y «no se» se
-- escribia como cero. La deteccion no las toca porque el
-- `ON CONFLICT ... DO NOTHING` protege a las abiertas.
--
-- UN CERO ES UNA AFIRMACION: dice «esto vale cero colones». Lo que
-- corresponde para un valor que nunca se calculo es NULL, que la
-- pantalla muestra como «sin estimar» y el resumen cuenta aparte.
--
-- SOLO LAS ABIERTAS Y SOLO LAS QUE NO TIENEN PROCEDENCIA. Una fila con
-- `valor_origen` escrito paso por `valorOportunidad.ts`: si ahi dio
-- cero, el cero es un resultado y no un hueco. Y las cerradas no se
-- tocan: su valor es historia.
-- ---------------------------------------------------------------------

UPDATE crm_oportunidades
   SET valor_estimado = NULL
 WHERE valor_origen IS NULL
   AND valor_estimado = 0
   AND estado IN ('detectada', 'contactada');
