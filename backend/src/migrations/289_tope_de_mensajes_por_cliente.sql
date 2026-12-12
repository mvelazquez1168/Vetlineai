-- ---------------------------------------------------------------------
-- UN MENSAJE POR CLIENTE POR SEMANA — pedido para el lunes 14
-- ---------------------------------------------------------------------
--
-- EL DEFECTO QUE CIERRA. Hasta hoy el unico corte de frecuencia vivia
-- en `fidelizacion/motor.ts` y miraba las campanas del CRM **solo
-- cuando la finalidad era `promociones`**. La bienvenida y la
-- recuperacion estan marcadas `salud`, asi que pasaban por encima: un
-- cliente podia recibir el recordatorio de la vacuna y la recuperacion
-- el mismo dia.
--
-- Ahora el tope es uno solo, cuenta TODOS los envios automaticos
-- —recordatorios, fidelizacion, campanas y WhatsApp asistido— y es
-- configurable por clinica.
--
-- POR QUE SIETE: es lo que pidio Miguel y es lo que la clinica
-- entiende. «Uno por semana» se explica en una frase; «uno cada cinco
-- dias» obliga a hacer cuentas.
--
-- CERO LO APAGA, y eso tiene que poder decirse: una clinica que manda
-- tres mensajes por mes no necesita el freno, y obligarla a tenerlo la
-- dejaria sin avisar.
-- ---------------------------------------------------------------------

INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES (
  'envios.dias_entre_mensajes_por_cliente',
  'Cuántos días tienen que pasar entre dos mensajes al mismo cliente',
  'Se aplica a TODOS los envíos automáticos: recordatorios de vacunas y desparasitaciones, programas de fidelización, campañas y WhatsApp asistido. Los recordatorios de salud tienen prioridad y agrupan todas las dosis del cliente en un solo mensaje; lo de fidelización se pospone para la semana siguiente y se ve indicado en la vista previa del envío. No cuenta lo frenado ni lo simulado: si el correo no salió, el cliente no recibió nada. Cero apaga el tope.',
  'numero',
  '7',
  '0',
  '90',
  'recordatorios',
  42
)
ON CONFLICT (clave) DO NOTHING;
