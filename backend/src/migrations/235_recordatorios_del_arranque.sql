-- =====================================================================
-- 235 — LOS RECORDATORIOS DEL ARRANQUE: UN CORREO POR DUEÑO, CON TOPE
--       DE ANTIGÜEDAD, EN TANDAS Y CON ENLACE DE BAJA
--
-- ---------------------------------------------------------------------
-- QUÉ SE MIDIÓ ANTES DE ESCRIBIR ESTO
-- ---------------------------------------------------------------------
--
-- Con la definición única de la migración 234 ya aplicada, Medicavet
-- tiene 1 634 preventivos vencidos repartidos en 504 pacientes, y el job
-- diario mandaría **1 569 correos el primer día a 429 dueños**: 3,7
-- correos por persona, porque el job manda uno por preventivo.
--
-- Esos 1 569 correos a gente que nunca recibió nada de Vetline, el
-- mismo día, son la forma más rápida de que el dominio nuevo termine en
-- la carpeta de no deseados y de que la clínica reciba 429 llamadas
-- preguntando qué es esto.
--
-- Esta migración es el modelo de las cuatro cosas que lo evitan.
--
-- ---------------------------------------------------------------------
-- 1. EL TOPE DE ANTIGÜEDAD
-- ---------------------------------------------------------------------
--
-- Un preventivo cuya fecha recomendada venció hace más de 18 meses no
-- genera recordatorio. No es una vacuna atrasada: es un cliente que se
-- fue, y escribirle «su perro debe la rabia» año y medio después no es
-- un recordatorio clínico, es una molestia.
--
-- Esos clientes no desaparecen: pasan a la lista de **clientes por
-- recuperar** del CRM, que es trabajo de teléfono y no de correo
-- automático.
--
-- ---------------------------------------------------------------------
-- 2. UN CORREO POR DUEÑO
-- ---------------------------------------------------------------------
--
-- «Toby debe la rabia y Luna la desparasitación» es un correo, no dos.
-- `notificacion_preventivos` es la que hace que eso sea posible sin
-- perder el detalle: la notificación es una y las aplicaciones que
-- entraron en ella son varias.
--
-- Sin esta tabla, el antirrepetido —«no le vuelvas a escribir por esta
-- vacuna antes de N días»— se quedaría sin saber qué se le escribió.
--
-- ---------------------------------------------------------------------
-- 3. LAS TANDAS, Y UN ERROR QUE CASI QUEDÓ ADENTRO
-- ---------------------------------------------------------------------
--
-- El envío se reparte en tandas por día. Con 429 dueños y 50 por día, la
-- primera ronda tarda nueve días.
--
-- El antirrepetido ES POR DUEÑO Y NO POR APLICACIÓN, y es la decisión
-- que evita que la ronda no termine nunca: con el antirrepetido por
-- aplicación de 7 días que el job tenía, los dueños de la tanda del día
-- 1 volvían a ser elegibles el día 8 —antes de que la cola se vaciara— y
-- además volvían a entrar ADELANTE, porque son los que menos atrasados
-- están y el orden los pone primero. La cola se habría quedado girando
-- sobre los mismos.
--
-- Y el orden: **primero la fecha más cercana a hoy**. La vacuna que
-- vence mañana no puede esperar nueve días detrás de una atrasada de
-- hace diecisiete meses.
--
-- ---------------------------------------------------------------------
-- 4. EL ENLACE DE BAJA Y EL PRIMER CONTACTO
-- ---------------------------------------------------------------------
--
-- Hasta hoy **no existía ningún enlace de baja en ningún correo del
-- sistema**. Se buscó: `crm_palabras_baja` es para cuando el cliente
-- escribe «baja» por WhatsApp, y no hay nada para el correo.
--
-- `propietarios.primer_aviso_en` es lo que distingue el primer correo de
-- los siguientes: la primera vez, el mensaje empieza presentando que la
-- clínica cambió de sistema. Después, no: nadie quiere leer la misma
-- presentación cada vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- LAS TRES POLÍTICAS, EN SU MÓDULO PROPIO
-- ---------------------------------------------------------------------
--
-- Módulo `recordatorios`, nuevo. Podrían haber ido en `crm`, pero estos
-- avisos no son del CRM: son de salud, salen encendidos y no tienen tope
-- mensual. Mezclarlos habría hecho que quien busca «cada cuánto le
-- escribimos a un cliente por su vacuna» lo busque en la pantalla de
-- marketing.
--
-- LOS TRES LLEVAN MÍNIMO Y MÁXIMO porque los tres tienen un valor que
-- rompe algo: 0 meses de tope apaga todos los recordatorios sin decirlo,
-- y 10 000 dueños por día es no tener tandas.
-- ---------------------------------------------------------------------
INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES
  (
    'recordatorios.antiguedad_maxima_meses',
    'Hasta cuándo se recuerda un preventivo atrasado',
    'Cuántos meses puede llevar vencido un preventivo y seguir generando un recordatorio automático. Más viejo que esto no genera correo: el cliente pasa a la lista de «Por recuperar» del CRM, que se trabaja por teléfono. Con 0 no saldría ningún recordatorio.',
    'numero',
    '18',
    '1',
    '120',
    'recordatorios',
    10
  ),
  (
    'recordatorios.duenos_por_dia',
    'Cuántos dueños reciben recordatorios por día',
    'El tamaño de la tanda diaria. Existe para que el primer día después de una migración no salgan cientos de correos de golpe: eso termina en la carpeta de no deseados y en llamadas a la clínica. Con 429 dueños pendientes y 50 por día, la primera ronda tarda nueve días.',
    'numero',
    '50',
    '1',
    '2000',
    'recordatorios',
    20
  ),
  (
    'recordatorios.dias_entre_resumenes',
    'Días mínimos entre dos recordatorios al mismo dueño',
    'Cuánto espera el sistema antes de volver a escribirle a un dueño por sus preventivos pendientes. Es POR DUEÑO y no por vacuna: así un dueño con cuatro mascotas recibe un correo cada tanto y no cuatro, y la primera ronda de una migración puede terminar antes de empezar la segunda.',
    'numero',
    '30',
    '7',
    '365',
    'recordatorios',
    30
  )
ON CONFLICT (clave) DO NOTHING;

-- ---------------------------------------------------------------------
-- CUÁNDO FUE LA PRIMERA VEZ QUE LE ESCRIBIMOS
-- ---------------------------------------------------------------------
--
-- NULL = nunca. Lo escribe el punto único de envío cuando un correo al
-- dueño SALE DE VERDAD (no cuando se registra la notificación): un
-- correo que falló no gastó el primer contacto.
--
-- Se podría haber derivado de `correos_enviados`, y se descartó: esa
-- tabla guarda la dirección de correo, no el id del dueño, así que dos
-- fichas con el mismo correo —que existen, el 21b las trajo— darían
-- respuestas cruzadas.
-- ---------------------------------------------------------------------
ALTER TABLE propietarios
  ADD COLUMN IF NOT EXISTS primer_aviso_en TIMESTAMPTZ;

COMMENT ON COLUMN propietarios.primer_aviso_en IS
  'Cuándo salió el primer correo automático a este cliente. NULL = nunca se le escribió, y entonces el recordatorio empieza presentando el sistema nuevo. Lo escribe enviarNotificacionPorCorreo al confirmar el envío.';

-- ---------------------------------------------------------------------
-- QUÉ ENTRÓ EN CADA RESUMEN
-- ---------------------------------------------------------------------
--
-- Una notificación, varias aplicaciones. `cuidado_preventivo_id` apunta
-- a `cuidados_preventivos` y no a la vista: la vista es una definición,
-- no una tabla con claves.
--
-- UNIQUE sobre el par: si el job corriera dos veces el mismo día, el
-- `ON CONFLICT DO NOTHING` del insert evita duplicar el detalle.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notificacion_preventivos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  notificacion_id UUID NOT NULL REFERENCES notificaciones(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  cuidado_preventivo_id UUID NOT NULL REFERENCES cuidados_preventivos(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (notificacion_id, cuidado_preventivo_id)
);

-- El índice que usa el antirrepetido: «¿se le escribió por esta
-- aplicación en los últimos N días?».
CREATE INDEX IF NOT EXISTS idx_notif_preventivos_cuidado
  ON notificacion_preventivos (cuidado_preventivo_id, creado_en DESC);

ALTER TABLE notificacion_preventivos ENABLE ROW LEVEL SECURITY;
ALTER TABLE notificacion_preventivos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS notificacion_preventivos_tenant ON notificacion_preventivos;
CREATE POLICY notificacion_preventivos_tenant ON notificacion_preventivos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE notificacion_preventivos IS
  'Qué aplicaciones de cuidados_preventivos entraron en cada resumen enviado a un dueño. Existe porque el resumen es UN correo con VARIAS mascotas: sin esta tabla no se sabría por qué preventivo ya se le escribió.';

-- ---------------------------------------------------------------------
-- EL TIPO NUEVO, EN LOS TRES LUGARES QUE LO VALIDAN
-- ---------------------------------------------------------------------
--
-- Tres CHECK distintos para lo mismo, y ya pasó dos veces que uno se
-- quedara atrás (la migración 050 con los tres tipos nuevos, la 153 con
-- el canal). Se extienden los tres acá, juntos.
--
-- LOS DOS TIPOS VIEJOS NO SE BORRAN. `desparasitacion_proxima` y
-- `vacunacion_proxima` dejan de emitirse —el resumen los reemplaza—,
-- pero hay filas históricas que los referencian y borrarlos del CHECK
-- dejaría la tabla en un estado que su propia restricción rechaza.
-- ---------------------------------------------------------------------
ALTER TABLE notificaciones DROP CONSTRAINT IF EXISTS notificaciones_tipo_check;
ALTER TABLE notificaciones ADD CONSTRAINT notificaciones_tipo_check CHECK (
  tipo IN (
    'oportunidad_contacto', 'agenda_dia_siguiente', 'aniversario_cliente',
    'bienvenida_cliente', 'cambio_etapa_vida', 'certificado_vacunas',
    'cita_cancelada_o_reprogramada', 'comprobante_electronico', 'condolencia',
    'confirmacion_cita', 'consentimiento_a_firmar', 'consentimiento_firmado',
    'control_no_agendado', 'cumpleanos', 'desparasitacion_proxima',
    'encuesta_satisfaccion', 'informe_disponible', 'paquete_agotado',
    'paquete_por_vencer', 'paquete_saldo_bajo', 'paquete_sesion_programada',
    'preventivo_por_vencer', 'receta_emitida', 'recompra_sugerida',
    'recordatorio_cita', 'recordatorio_saldo', 'recuperacion_cliente',
    'referido_premiado', 'resultado_laboratorio', 'seguimiento_faltante',
    'seguimiento_posterior_consulta', 'vacunacion_proxima',
    'resumen_preventivos'
  )
);

ALTER TABLE correos_enviados DROP CONSTRAINT IF EXISTS correos_enviados_tipo_check;
ALTER TABLE correos_enviados ADD CONSTRAINT correos_enviados_tipo_check CHECK (
  tipo IN (
    'enviado', 'fallido', 'oportunidad_contacto', 'agenda_dia_siguiente',
    'aniversario_cliente', 'autorecarga', 'autorecarga_fallida', 'bienvenida',
    'bienvenida_cliente', 'cambio_etapa_vida', 'cambio_plan', 'certificado_vacunas',
    'cita_cancelada_o_reprogramada', 'cobro_fallido', 'comprobante_electronico',
    'condolencia', 'confirmacion_cita', 'consentimiento_a_firmar',
    'consentimiento_firmado', 'contrasena_cambiada', 'control_no_agendado',
    'cuenta_bloqueada', 'cuenta_no_operativa', 'cuenta_suspendida',
    'cuenta_suspendida_manual', 'cumpleanos', 'desparasitacion_proxima',
    'encuesta_satisfaccion', 'entrada_ventana_cierre', 'exportacion_lista',
    'informe_disponible', 'invitacion_medico', 'pago_recibido', 'paquete_agotado',
    'paquete_por_vencer', 'paquete_saldo_bajo', 'paquete_sesion_programada',
    'preventivo_por_vencer', 'prueba_por_terminar', 'prueba_terminada',
    'purga_aviso', 'purga_recordatorio', 'recarga_credito', 'receta_emitida',
    'recompra_sugerida', 'recordatorio_cita', 'recordatorio_eliminacion',
    'recordatorio_saldo', 'recuperacion_cliente', 'referido_premiado',
    'restablecer_contrasena', 'restablecimiento_contrasena', 'resultado_laboratorio',
    'saldo_proveedor_bajo', 'seguimiento_faltante', 'seguimiento_posterior_consulta',
    'suspension', 'tarjeta_por_vencer', 'vacunacion_proxima', 'verificacion_correo',
    'resumen_preventivos'
  )
);

-- ---------------------------------------------------------------------
-- EL TOKEN DE LA PÁGINA DE BAJA
-- ---------------------------------------------------------------------
--
-- Usa la infraestructura de páginas públicas que ya existe
-- (`publico/tokens.ts`), con tres diferencias declaradas en ese archivo:
-- vive mucho más (un correo se lee meses después), no es de un solo uso
-- (la baja se puede deshacer desde la misma página) y admite más
-- aperturas.
-- ---------------------------------------------------------------------
ALTER TABLE pub_tokens DROP CONSTRAINT IF EXISTS pub_tokens_tipo_check;
ALTER TABLE pub_tokens ADD CONSTRAINT pub_tokens_tipo_check CHECK (
  tipo IN ('nps', 'seguimiento_dia3', 'calificacion', 'voz', 'baja_avisos')
);
