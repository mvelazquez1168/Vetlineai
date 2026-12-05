# Vetline Clinic — Registro único de envíos a clientes y su purga

> **Regla de alcance.** Haz solo esto y detente al terminar.

## El problema

Agenda › Notificaciones (`/agenda/notificaciones`) muestra los avisos de `notificaciones` y filtra solo
por algunos tipos (recordatorio de cita, desparasitación, seguimiento…). **No están** la bienvenida, los
momentos que importan, las campañas del CRM, los recordatorios del arranque, las encuestas, los avisos
de paquetes y referidos, los de la app del cliente y otros que salen por `correos_enviados` u otras
tablas. La clínica no tiene **un solo lugar** donde ver todo lo que se le mandó a sus clientes. Y la
lista crece sin límite.

## 0. Relevamiento

Releva **todos** los caminos por los que sale un mensaje a un cliente (correo hoy; push y WhatsApp
asistido cuando existan): qué tablas los registran (`notificaciones`, `correos_enviados`, campañas,
recordatorios, encuestas, etc.), qué tipos existen y qué datos guarda cada uno. Que el informe tenga la
lista completa de tipos y de dónde sale cada uno.

## 1. Un registro único de envíos

- Una sola pantalla, **«Envíos a clientes»** (en Administración o en CRM, donde el relevamiento muestre
  más natural; Agenda › Notificaciones redirige ahí o queda como vista filtrada), que muestre **todos**
  los envíos, sin importar qué los originó.
- Por cada envío: fecha y hora, cliente (con enlace a su ficha), mascota si aplica, **tipo**, **origen**
  (recordatorio automático, campaña «X», bienvenida, encuesta, app del cliente, etc.), canal, asunto,
  estado (enviada, simulada, fallida con su motivo, rebotada, abierta y clic si Resend lo informa) y la
  posibilidad de ver el contenido enviado.
- **Filtros**: rango de fechas, tipo (la lista completa, agrupada: servicio, comercial, transaccional),
  origen o campaña, canal, estado y cliente o mascota. **Paginación** y exportar a Excel.
- Números arriba: enviados, fallidos y rebotados en el período.
- Lo mismo aparece en la **línea de tiempo** del cliente y del paciente, como hoy.

## 2. Purga con política de retención

- Una **política de retención configurable por clínica** (por ejemplo, 24 meses por defecto, con un
  mínimo que no se pueda bajar), en Administración.
- Un **trabajo periódico** que, pasado ese plazo, **borra el contenido** de los mensajes viejos (cuerpo,
  asunto con datos personales) y conserva un registro mínimo: fecha, tipo, origen, canal, estado y a qué
  cliente. Así la tabla deja de crecer en peso y siguen funcionando las métricas, los topes de frecuencia
  y el historial de campañas.
- **No se purgan nunca** los registros que prueban un consentimiento, una baja de avisos o una
  aceptación de términos: son la evidencia legal de la clínica.
- Opción de **borrar por completo** los registros mínimos más allá de un segundo plazo (por ejemplo,
  5 años), apagada por defecto.
- La purga deja constancia de qué borró y cuándo, y se puede simular («qué se borraría») antes de
  activarla.
- Respeta la purga de clínica existente y las claves foráneas diferidas (punto 17).

## Pruebas y entrega

Verificador en `antes-del-despliegue`: cada tipo de envío relevado aparece en el registro único; los
filtros y la paginación funcionan; la purga borra el contenido pasado el plazo y conserva el registro
mínimo; nunca toca consentimientos, bajas ni aceptaciones; la simulación no borra nada. Manual, commit,
despliegue e informe. **Detente.**
