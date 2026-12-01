-- ---------------------------------------------------------------------
-- 209 — LA ALERTA DE CUENTAS VIEJAS (§4 del paquete de la noche del
--       2026-11-30)
--
-- «Las cuentas abiertas por más de N días (configurable en
-- Administración › Clínica › Políticas, por defecto 3) se marcan en la
-- lista y entran al resumen de la mañana y a la bandeja del día, para
-- que no queden ventas sin cobrar.»
--
-- POR QUE 3 Y NO OTRO NUMERO: es el valor que el prompt fija. Lo que
-- importa es que sea configurable, porque una clinica con hospitalizados
-- tiene cuentas de una semana con toda razon y otra de mostrador no
-- deberia tener ninguna de ayer.
--
-- VA AL CATALOGO DE POLITICAS y no a `vta_parametros`: la pantalla de
-- Politicas ya las lista todas con su nombre, su descripcion y su
-- rango, y una columna suelta en otra tabla seria un segundo lugar donde
-- mirar.
-- ---------------------------------------------------------------------

INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo,
                       modulo, columna_anterior, orden)
SELECT 'caja.cuenta_abierta_dias',
       'Alerta de cuentas abiertas',
       'A partir de cuántos días una cuenta abierta se marca como atrasada. Aparece en la lista '
         || 'de cuentas de la caja, en el resumen de la mañana y en la bandeja del día. Una '
         || 'clínica con hospitalizados puede subirlo; una de mostrador, bajarlo a 1.',
       'dias', '3', 1, 365, 'caja', NULL, 55
 WHERE NOT EXISTS (SELECT 1 FROM politicas WHERE clave = 'caja.cuenta_abierta_dias');
