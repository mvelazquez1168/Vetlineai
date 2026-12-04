# Vetline Clinic — App del cliente (PWA) · Fase 3: citas y cuenta

> **Regla de alcance.** Haz solo la fase 3 y detente al terminar. Va **después de la fase 2**, en el
> mismo worktree (rama `app-cliente/fase-1` o una `app-cliente/fase-3` creada desde ella). **No
> despliegues.**
>
> Antes de construir: relee `docs/diseno/app-cliente/recorrido.html` (pantallas **12, 13 y 14**) y los
> informes de las fases 1 y 2. Releva y reutiliza la agenda existente (una sola agenda: la de Vetline
> Ai extendida por el 05), sus servicios, duraciones, médicos, salas y horarios, la sincronización con
> Google Calendar, las notificaciones y los consentimientos del CRM. **No crees una agenda paralela.**

## 1. Mis citas (pantalla 12)

- **Próximas:** fecha, servicio, mascota, profesional y estado (pendiente de confirmar, confirmada).
  Botones **Cambiar hora** y **Cómo llegar** (abre el mapa con la dirección de la clínica).
- **Sugeridas por la clínica:** las citas que la clínica propone sin hora (por ejemplo, la vacuna que
  vence, un control indicado en la atención, los recordatorios de preventivos), con **Elegir hora**.
- **Anteriores:** con enlace al informe de la visita cuando está publicado (fase 2).
- **Cancelar**, dentro de la ventana que la clínica permita, con motivo opcional.

## 2. Pedir una cita (pantalla 13)

- **¿Para quién?** (sus mascotas activas) · **¿Qué necesita?** (consulta, vacuna, control, grooming,
  cirugía, especialidad; la lista sale de los servicios que la clínica marcó como reservables en
  línea) · **especialidad** con su profesional, duración e indicaciones (por ejemplo,
  «Gastroenterología y endoscopia · 60 min · traiga exámenes previos») · **día** · **horas libres** de
  quien atiende · **Confirmar**.
- Solo se muestran las horas que la clínica **abrió para reservas en línea**, sin cruzarse con citas,
  bloqueos ni eventos del Google Calendar del profesional.
- **Dos modos por clínica**: confirmación automática, o «solicitud» que recepción confirma. En modo
  solicitud, la hora queda **retenida** hasta que recepción responda o hasta un vencimiento
  configurable.
- La cita entra a la **misma agenda** de la clínica, se sincroniza con Google Calendar como cualquier
  otra y genera los avisos de cita que ya existen.
- Protección contra abuso: como máximo N citas pendientes por cliente y la regla de antelación mínima.

## 3. Mi cuenta (pantalla 14)

- Nombre, correo y teléfono. **Actualizar mis datos:** teléfono y dirección se cambian directo con
  registro en la línea de tiempo; **el correo** exige confirmar el nuevo con un código (es el que da
  acceso a la app).
- **Mis mascotas** (activas y, aparte, fallecidas o inactivas).
- **Recordatorios**: interruptores para dosis de medicamentos, vacunas y desparasitación, citas y
  promociones. Cada interruptor es **el consentimiento del CRM** de ese tipo de aviso, no una copia:
  lo que el cliente apaga aquí la clínica lo ve apagado y `puedeEnviar()` lo respeta.
- **Términos y privacidad** (la versión aceptada y la vigente) y **Cerrar sesión** (y cerrar sesión en
  todos los dispositivos).
- «Paquetes y pagos» e «Invite a un amigo» **no van en esta fase** (fase 4): no muestres la entrada.

## 4. Del lado de la clínica

- Configuración de **reservas en línea** dentro del módulo `app_cliente`: qué servicios se reservan,
  con qué profesionales, en qué franjas, modo (automática o solicitud), antelación mínima, ventana de
  cancelación y cambio, y vencimiento de la retención.
- Las citas pedidas desde la app se distinguen en la agenda («desde la app») y las solicitudes
  aparecen en la bandeja de recepción con **Confirmar**, **Proponer otra hora** y **Rechazar** (con
  aviso al cliente en cada caso).

## 5. Pruebas

Verificador `verificar_app_cliente_fase3.ts` en `antes-del-despliegue`: no se puede reservar una hora
no abierta, ocupada o bloqueada por Google Calendar; dos clientes no pueden tomar la misma hora (prueba
de concurrencia); la retención vence; cancelar fuera de ventana se rechaza; un cliente no ve ni cambia
citas de otro; los interruptores cambian el consentimiento real del CRM; cambiar el correo exige el
código. Cadena completa y `npm run build`.

## 6. Para que Miguel la pruebe

En la Clinica Demo Vetline: reservas en línea configuradas para consulta, vacuna, grooming y una
especialidad, en modo solicitud, y para el cliente de prueba una cita próxima, una sugerida sin hora y
una anterior con informe. En el informe, qué mirar.

**Al terminar, detente.**
