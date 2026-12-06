-- =====================================================================
-- DOS CLIENTES NO PUEDEN RETENER LA MISMA HORA
--
-- La reserva desde la app comprobaba que la hora siguiera libre y
-- después insertaba. Entre las dos cosas no había **nada**: ni candado
-- ni índice único. Dos pedidos simultáneos pasaban los dos la
-- comprobación y se escribían los dos, y la clínica se encontraba con
-- dos clientes citados a la misma hora con el mismo médico.
--
-- La prueba de concurrencia de `app-cliente-fase3` existía y estaba en
-- verde. Pasaba **por coincidencia de tiempos**: los dos pedidos salían
-- del mismo `Promise.all`, pero el primero alcanzaba a confirmar antes
-- de que el segundo comprobara. Se vio en rojo al agregar una consulta
-- más al inicio de cada transacción (la zona horaria de la clínica,
-- V-011): un viaje más a la base corrió los tiempos lo suficiente como
-- para que los dos comprobaran antes de que ninguno escribiera.
--
--     [FALLO] de dos pedidos simultáneos por la misma hora, gana
--             EXACTAMENTE uno                              200 / 200
--     [FALLO] y en la base queda UNA sola retención              2
--
-- O sea: el defecto estaba desde el primer día y la prueba lo tapaba.
-- Una exclusión que depende de quién llegue primero no es una
-- exclusión.
--
-- ---------------------------------------------------------------------
-- QUIÉN ARBITRA
-- ---------------------------------------------------------------------
--
-- La base. Un índice único parcial sobre las retenciones vivas: con él,
-- de dos pedidos simultáneos uno escribe y el otro recibe 23505, pase
-- lo que pase con los tiempos. No hace falta un candado ni serializar
-- la transacción.
--
-- El índice NO puede filtrar por `retener_hasta > now()`: un índice
-- parcial necesita una condición inmutable. Entonces la condición es
-- solo `estado = 'retenida'`, y la caducidad se resuelve **al escribir**
-- —`reservas.ts` marca vencidas las que pasaron antes de comprobar—, en
-- vez de esperar al trabajo diario. Eso además es lo que la pantalla ya
-- promete: una hora cuya retención venció vuelve a ofrecerse en el acto.
-- =====================================================================

-- Antes del índice hay que dejar una sola retención viva por hora: si
-- la base ya trae un par duplicado —el de la prueba, o uno real—, el
-- CREATE UNIQUE INDEX falla. Gana la más vieja, que es la que de verdad
-- llegó primero; la otra queda vencida.
UPDATE app_cli_solicitudes_cita s
   SET estado = 'vencida'
 WHERE s.estado = 'retenida'
   AND EXISTS (
     SELECT 1 FROM app_cli_solicitudes_cita otra
      WHERE otra.estado = 'retenida'
        AND otra.tenant_id = s.tenant_id
        AND otra.medico_id = s.medico_id
        AND otra.fecha = s.fecha
        AND otra.hora_inicio = s.hora_inicio
        AND (otra.creado_en, otra.id) < (s.creado_en, s.id)
   );

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_cli_una_retencion_por_hora
  ON app_cli_solicitudes_cita (tenant_id, medico_id, fecha, hora_inicio)
  WHERE estado = 'retenida';

COMMENT ON INDEX idx_app_cli_una_retencion_por_hora IS
  'Una sola retención viva por médico, día y hora. Es el árbitro de los pedidos simultáneos: sin él la exclusión dependía de quién llegara primero. La caducidad se resuelve al escribir (ver reservas.ts), no en el índice: un índice parcial no puede mirar now().';
