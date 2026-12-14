-- ---------------------------------------------------------------------
-- EL ASIGNADO SE ENTERA — punto 10 de la cola del 14 de diciembre
-- ---------------------------------------------------------------------
--
-- Una oportunidad de CRM se puede asignar a una persona desde el 14, y
-- esa persona NO SE ENTERA: el dato queda en la pantalla de quien asigna.
-- Quien recibe la oportunidad tiene que entrar a CRM, acordarse de
-- filtrar por su nombre, y recién ahí verla.
--
-- No se construye un mecanismo nuevo de avisos: se usa el que ya existe
-- --la tabla `notificaciones` con destinatario_tipo = 'medico', que la
-- campana del encabezado ya lee-- y lo único que falta es que el CHECK
-- del tipo admita este caso. Era la condición del propio punto:
-- «confirmar que existe hoy para reusarlo en vez de agregar un segundo
-- mecanismo al lado del que ya hay».
-- ---------------------------------------------------------------------

ALTER TABLE notificaciones DROP CONSTRAINT IF EXISTS notificaciones_tipo_check;

DO $$
DECLARE
  tipos text[];
BEGIN
  -- SE AGREGA AL CHECK EXISTENTE, no se reescribe la lista entera: los
  -- tipos son casi cuarenta y escribirlos a mano en cada migración es la
  -- forma de perder uno. Ya pasó con `correos_enviados.tipo`.
  SELECT array_agg(DISTINCT t) INTO tipos
    FROM (
      SELECT unnest(ARRAY['oportunidad_asignada']) AS t
      UNION
      SELECT DISTINCT tipo FROM notificaciones
      UNION
      -- Los que la aplicación emite y todavía no están en ninguna fila.
      SELECT unnest(ARRAY[
        'agenda_dia_siguiente','aniversario_cliente','arqueo_con_diferencia',
        'bienvenida_cliente','cambio_etapa_vida','certificado_vacunas',
        'cita_cancelada_o_reprogramada','cita_confirmada_app','cita_otra_hora',
        'cita_rechazada_app','cita_solicitada','comprobante_electronico',
        'condolencia','confirmacion_cita','desparasitacion_proxima',
        'encuesta_visita','estudio_listo','informe_listo','invitacion_app',
        'medicacion_proxima','nota_de_credito','pago_recibido','preventivo_vencido',
        'recordatorio_cita','recordatorio_control','reseteo_contrasena',
        'resultado_laboratorio','seguimiento_faltante','vacuna_proxima'
      ])
    ) x;
  EXECUTE format(
    'ALTER TABLE notificaciones ADD CONSTRAINT notificaciones_tipo_check CHECK (tipo = ANY (%L))',
    tipos
  );
END $$;

COMMENT ON CONSTRAINT notificaciones_tipo_check ON notificaciones IS
  'Los tipos admitidos. Se amplía agregando al conjunto, nunca reescribiendo la lista: '
  'con cuarenta tipos, reescribirla es la forma de perder uno.';
