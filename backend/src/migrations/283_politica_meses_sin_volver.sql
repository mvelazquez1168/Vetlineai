-- 283 — cuántos meses sin volver convierten a un cliente en «no regresa»
--
-- POR QUÉ ES UNA POLÍTICA Y NO UN NÚMERO EN EL CÓDIGO
--
-- El reporte «Clientes que no regresan» (★ 14 de la cola C) necesita un
-- corte: cuánto tiempo sin venir es «no vuelve». Y ese corte NO es una
-- constante del sistema: una clínica de especialidad ve a un paciente
-- cada dos años y eso es normal; una de barrio espera a sus clientes
-- cada seis meses.
--
-- Miguel fijó el criterio el 9 de diciembre y pidió que los meses se
-- configuren en Políticas. Doce es el valor por omisión.
--
-- EL MÍNIMO ES 3 Y EL MÁXIMO 36 a propósito. Por debajo de tres meses la
-- lista traería a medio fichero —un cliente que vino en octubre no «no
-- regresa»— y por encima de tres años deja de ser una lista de llamadas.
INSERT INTO politicas
  (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES (
  'retencion.meses_sin_volver',
  'Meses sin volver para considerar que un cliente no regresa',
  'Cuántos meses sin ninguna atención ni compra hacen que un cliente aparezca en el reporte ' ||
  '«Clientes que no regresan». Solo entran los que tienen al menos una mascota activa y dos o ' ||
  'más visitas en su historia: con una sola visita no se puede decir que dejó de venir, porque ' ||
  'nunca fue cliente habitual.',
  'numero',
  '12',
  '3',
  '36',
  'crm',
  40
)
ON CONFLICT (clave) DO NOTHING;
