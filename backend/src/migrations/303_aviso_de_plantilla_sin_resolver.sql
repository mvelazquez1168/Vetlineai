-- ---------------------------------------------------------------------
-- EL AVISO DE «UNA PLANTILLA NO ESTÁ SALIENDO» — punto 20, 15/12/2026
-- ---------------------------------------------------------------------
--
-- «Si el mismo tipo de aviso falla dos veces seguidas por la misma
-- variable, que aparezca un aviso al administrador en la campana.»
--
-- La migración 299 hizo la mitad: agregó `frenada` a
-- `notificaciones.estado` y la columna `plantilla_variable_faltante`. La
-- 302 hizo la otra punta, en `crm_mensajes`. Falta el tipo del aviso
-- interno que suena en la campana, `plantilla_sin_resolver`, que hoy
-- rebota contra `notificaciones_tipo_check`.
--
-- LO ENCONTRÓ EL VERIFICADOR, no el navegador y no yo leyendo: la
-- sección 16 de `verificar_whatsapp_asistido.ts` emite dos avisos con una
-- plantilla rota y espera el campanazo. Es la tercera vez que un CHECK de
-- `tipo` se queda corto después de agregar un aviso —ya pasó con
-- `correos_enviados.tipo` (migración 050) y con `crm_mensajes.estado`
-- (migración 302)—, y por eso acá se usa el molde de la 295: **se agrega
-- al conjunto, nunca se reescribe la lista**.
-- ---------------------------------------------------------------------

ALTER TABLE notificaciones DROP CONSTRAINT IF EXISTS notificaciones_tipo_check;

DO $$
DECLARE
  tipos text[];
BEGIN
  SELECT array_agg(DISTINCT t) INTO tipos
    FROM (
      SELECT unnest(ARRAY['plantilla_sin_resolver']) AS t
      UNION
      -- LO QUE YA ESTABA ADMITIDO, por las dos fuentes de la 295: los
      -- tipos que de verdad hay en la tabla, y la lista de los que la
      -- aplicación emite y todavía no tienen ninguna fila.
      SELECT DISTINCT tipo FROM notificaciones
      UNION
      SELECT unnest(ARRAY[
        'agenda_dia_siguiente','aniversario_cliente','arqueo_con_diferencia',
        'bienvenida_cliente','cambio_etapa_vida','certificado_vacunas',
        'cita_cancelada_o_reprogramada','cita_confirmada_app','cita_otra_hora',
        'cita_rechazada_app','cita_solicitada','comprobante_electronico',
        'condolencia','confirmacion_cita','cumpleanos','desparasitacion_proxima',
        'encuesta_visita','estudio_listo','informe_listo','invitacion_app',
        'medicacion_proxima','nota_de_credito','oportunidad_asignada',
        'pago_recibido','preventivo_por_vencer','preventivo_vencido',
        'recompra','recordatorio_cita','recordatorio_control','reseteo_contrasena',
        'resultado_laboratorio','resumen_preventivos','seguimiento_faltante',
        'seguimiento_posterior_consulta','control_no_agendado',
        'vacuna_proxima','vacunacion_proxima'
      ])
    ) x;
  EXECUTE format(
    'ALTER TABLE notificaciones ADD CONSTRAINT notificaciones_tipo_check CHECK (tipo = ANY (%L))',
    tipos
  );
END $$;

COMMENT ON CONSTRAINT notificaciones_tipo_check ON notificaciones IS
  'Los tipos admitidos. Se amplía agregando al conjunto, nunca reescribiendo la lista: '
  'con cuarenta tipos, reescribirla es la forma de perder uno. '
  'plantilla_sin_resolver = aviso interno al administrador cuando una plantilla de mensajes '
  'frena dos envíos seguidos por la misma variable (punto 20, 15/12/2026).';
