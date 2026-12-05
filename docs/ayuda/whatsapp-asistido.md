# WhatsApp asistido: despachar los mensajes del día

## Para qué sirve

Mandarle a los clientes los avisos de la clínica **por WhatsApp**, que es donde los leen. El sistema
arma cada mensaje con los datos de la mascota; usted lo revisa y lo envía con un clic.

No es una integración automática: el mensaje sale **del WhatsApp Business de la clínica**, como si lo
escribiera una persona — porque lo manda una persona. Eso tiene tres ventajas: no cuesta nada por
mensaje, el cliente contesta a un número que conoce, y siempre hay alguien que revisa antes de
mandar.

## Hoy el canal está apagado

**Al unirlo al sistema, el canal queda apagado en todas las clínicas**, y mientras lo esté:

- los avisos salen **por correo**, como hasta hoy;
- la bandeja de **CRM › WhatsApp** no recibe mensajes, y lo dice en pantalla;
- la configuración por tipo de aviso se puede dejar lista: se guarda y empieza a valer cuando se
  encienda.

**Cómo encenderlo** (lo hace la administración, una vez): **Administración › Notificaciones ›
WhatsApp asistido**, escribir el **número de WhatsApp de la clínica** y marcar **«Despachar avisos
por WhatsApp»**. Sin número no se puede encender: recepción tiene que saber desde qué cuenta está
escribiendo. Desde el día siguiente —o desde el próximo aviso que se genere— la bandeja empieza a
llenarse. Para apagarlo, se desmarca: lo que ya está en la bandeja se puede seguir despachando y
los avisos nuevos vuelven al correo.

## Cuándo se usa

**Una vez al día, de corrido.** Abra la bandeja a primera hora y despache lo que hay: toma unos
minutos y es el trabajo que hace que la gente vuelva.

## Quién puede usarla

**Recepción** y la administración. Configurar los canales, las plantillas y las prioridades es de la
administración.

## Cómo preparar la computadora de recepción

Una vez, y queda:

1. En la computadora, abrir **WhatsApp Business de escritorio** (o `web.whatsapp.com`) e iniciar
   sesión con el número de la clínica, escaneando el código con el teléfono.
2. Dejar esa sesión abierta. Mientras lo esté, cada clic de la bandeja abre el chat del cliente
   directo.
3. Si trabaja desde el **celular de la clínica**, no hay nada que preparar: el clic abre la
   aplicación de WhatsApp.

Si nadie inició sesión, el clic abre WhatsApp Web pidiendo el código: escanéelo y siga.

## Paso a paso

En **CRM › WhatsApp**:

1. Arriba dice cuánto hay y de qué: «Hoy: 12 mensajes por despachar · 5 vacunación próxima · 3
   confirmación de cita…».
2. La lista viene **ordenada por urgencia**: primero lo que sale de una visita (un seguimiento),
   después lo que tiene hora (una cita de mañana), después lo preventivo, y al final lo comercial.
3. En cada fila están el cliente, la mascota, el teléfono y **el texto completo** del mensaje.
4. **Enviar por WhatsApp** abre una pestaña con el chat del cliente y el texto ya escrito. Revise y
   pulse enviar **en WhatsApp**.
5. Vuelva a Vetline y pulse **Ya lo envié**. Ahí aparecen los botones de lo que contestó el cliente:
   **Respondió**, **Agendó**, **No le interesa**, **Número equivocado**, **Sin respuesta**.
6. **Agendó** lo lleva a la agenda con el cliente y la mascota ya cargados.

### Un ejemplo: una mañana con 12 mensajes

- Los **tres primeros** son seguimientos de las consultas de ayer: uno contesta «mejor, gracias»
  (Respondió), otro pide cita (Agendó, y queda agendada ahí mismo), el tercero no contesta (Sin
  respuesta, y se verá mañana).
- Los **cinco de vacunación** se despachan seguidos: abrir, enviar, «Ya lo envié», siguiente.
- Uno dice que el número no es de esa persona: **No enviar › El número está equivocado**. El cliente
  aparece en **Administración › Calidad de datos** para que alguien corrija el teléfono.
- Uno es la confirmación de una cita que **ya pasó**: no aparece, porque venció.

En total, unos **diez minutos**.

## Qué NO hace

- **No manda nada solo.** Cada mensaje lo envía una persona. Si nadie abre la bandeja, no sale nada.
- **No lee las respuestas.** El cliente contesta en WhatsApp, y eso no entra a Vetline: por eso hay
  que marcar qué contestó.
- **No le escribe a quien dijo que no.** Antes de abrir WhatsApp el sistema vuelve a revisar el
  consentimiento, la mascota y la frecuencia. Si algo cambió, el mensaje no se abre y queda anotado.
- **No deja que dos personas manden el mismo mensaje.** El primero que lo abre lo toma; al otro le
  dice quién lo está despachando.
- **No guarda el mensaje para siempre.** Cada tipo tiene su vencimiento: la confirmación de una cita
  de hoy no sirve mañana, y vence.

## Qué pasa después

- El aviso queda **enviado** en el historial de notificaciones, con su canal.
- Queda en la **línea de tiempo del cliente**, y lo que contestó también.
- En **Administración › Notificaciones** se configura, por tipo de aviso: por dónde sale (correo,
  WhatsApp o los dos), la prioridad, el tope diario, el vencimiento y la plantilla del mensaje.
- Si el cliente **no tiene teléfono** que sirva para WhatsApp, su aviso sale **por correo**: nadie se
  queda sin avisar.

## Preguntas frecuentes y errores comunes

**«La bandeja está vacía y no dice nada raro.»** Si arriba aparece **«El canal de WhatsApp está
apagado»**, es eso: los avisos están saliendo por correo. Lo enciende la administración en
Administración › Notificaciones.

**«¿Por qué no aparece un cliente?»** Cuatro motivos posibles (con el canal encendido): no tiene teléfono válido (su aviso
fue por correo), no dio consentimiento para WhatsApp, prefiere el correo, o el tipo de aviso está
configurado solo para correo.

**«Cerré la pestaña sin enviar.»** Vuelva a pulsar **Enviar por WhatsApp**: el envío sigue siendo
suyo. Y si pasaron más de diez minutos sin despacharlo, se suelta para que lo tome otra persona.

**«Marqué "Ya lo envié" y no lo había mandado.»** **No se envió** lo devuelve a pendientes, el mismo
día.

**«El texto no me gusta para este cliente.»** **Editar el texto** cambia **solo ese mensaje**. Para
cambiarlo siempre, la plantilla está en Administración › Notificaciones.

**«Aparece {{servicio}} en el mensaje.»** Es una variable que no se pudo completar porque falta el
dato. Edite el texto antes de enviarlo y avise para que se corrija el dato.

**«¿Qué cambia cuando llegue la integración automática?»** Que estos mismos mensajes van a salir
solos, sin que nadie los despache. La configuración, las plantillas, los topes y las métricas son
las mismas: lo único que cambia es quién pulsa enviar.

## Glosario

- **Envío asistido** — un mensaje armado por el sistema que una persona despacha con un clic.
- **Pendiente / abierto / enviado / omitido / vencido** — los cinco estados de un envío: esperando,
  tomado por alguien, mandado, descartado con motivo, y pasado de su ventana útil.
- **Vencimiento** — las horas que un mensaje sigue sirviendo. Se configura por tipo de aviso.
- **Tope diario** — cuántos mensajes de un tipo se crean por día, para no saturar a recepción ni al
  cliente.
- **Categoría (servicio o promocional)** — los de servicio son los de salud de la mascota; los
  promocionales cuentan distinto para la frecuencia con que se le escribe a un cliente.
