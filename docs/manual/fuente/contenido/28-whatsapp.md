---
id: whatsapp
titulo: WhatsApp asistido
icono: chat
resumen: El sistema arma el mensaje y recepción lo manda con un clic, desde el WhatsApp de la clínica.
bajada: El canal donde están los clientes, sin integración: el sistema escribe, una persona revisa y envía, y el resultado vuelve al sistema.
origen: sistema
modulo: crm
---

## Para qué sirve

Los clientes viven en WhatsApp y abren poco el correo. **WhatsApp asistido** usa ese canal sin
necesidad de integrarse con Meta: **el sistema arma cada mensaje y una persona lo envía con un
clic**, desde el WhatsApp Business de la clínica.

El botón abre WhatsApp con **el chat del cliente y el texto ya escrito**; recepción revisa y pulsa
enviar allá.

**Quién lo usa.** Recepción despacha la bandeja. La administración enciende el canal y elige qué
avisos van por ahí.

:::consejo
Mantener a una persona en el circuito no es una limitación disfrazada: evita el mensaje
automático inoportuno, no cuesta nada por mensaje, y **se mide igual que un envío automático**.
:::

## Antes de empezar

:::antes
- El módulo **crm** habilitado.
- El **WhatsApp Business de la clínica vinculado** en la computadora desde la que se despacha
  —WhatsApp de escritorio o WhatsApp Web—. Desde el celular abre la aplicación directamente.
- Los **teléfonos de los clientes** cargados y válidos.
- El canal **encendido** en **Administración › Notificaciones › WhatsApp asistido**.
:::

## La bandeja

{{captura whatsapp-bandeja | **CRM › WhatsApp**: los mensajes del día, por urgencia.}}

{{partes
1. **Cuántos hay hoy**, y de qué tipo: «1 seguimiento posterior a la consulta · 2 confirmación de
   cita · 2 vacunación próxima…».
2. **Ver también los despachados de hoy**, para revisar lo que ya salió.
3. **Enviar por WhatsApp**.
4. **Editar el texto**.
5. **No enviar**, con su motivo.
}}

Arriba, la frase que resume el módulo: «**El sistema arma los mensajes; usted los envía.** Cada
botón abre WhatsApp con el chat del cliente y el texto ya escrito — solo hay que revisar y pulsar
enviar allá».

Cada mensaje trae **el cliente y su mascota**, el tipo de aviso, el teléfono, **el texto completo
sin recortar** y su urgencia: **URGENTE**, **DEL DÍA** o **PUEDE ESPERAR**.

:::importante
**Con el canal apagado la bandeja está vacía**, y la pantalla lo explica en vez de parecer rota:
«Los avisos de la clínica están saliendo por correo. Mientras el canal esté apagado esta bandeja
no recibe mensajes. **Lo enciende la administración en Administración › Notificaciones ›
WhatsApp asistido**».
:::

### Cómo se trabaja

La lista trae los envíos del día **ordenados por prioridad** y después por hora, agrupados por
tipo con su contador: «hoy: 8 recordatorios, 3 confirmaciones, 2 encuestas».

El orden de prioridad por omisión:

1. Seguimiento urgente después de la visita
2. Confirmación de la cita de mañana
3. Recordatorio de [[vacuna]] o [[desparasitación]]
4. Control recomendado
5. Recompra
6. Recuperación de clientes
7. Encuesta
8. Mensaje promocional

:::pasos
1. Entre a **CRM › WhatsApp**.
2. Revise la **vista previa** del texto, que se ve entero y sin recortar. Si hace falta,
   **Editar el texto**: queda registrado el final, y el envío se marca «texto editado».
3. Presione **Enviar por WhatsApp**.
   > **La primera vez en esa computadora** el sistema pregunta **dónde abrirlo**. Se pregunta una
   > sola vez y después se puede cambiar.
   > WhatsApp se abre **directo en el chat del cliente, con el texto puesto**. Revise y envíe
   > **allá**.
4. Vuelva y pulse **Ya lo envié**.
5. Marque el **resultado** de la conversación.
:::

:::importante
**«Enviar por WhatsApp» abre WhatsApp y nada más.** Hasta el 14 de diciembre pasaba por la página
«Continuar al chat» de WhatsApp y después por el aviso del navegador: **dos clics de más por cada
mensaje**, y recepción despacha decenas por mañana.

Ahora va derecho, y **siempre a la misma pestaña**: treinta mensajes no dejan treinta pestañas de
WhatsApp Web abiertas.
:::

:::consejo
**La elección es de esa computadora, no de la clínica ni de la persona.** La misma recepcionista
usa el mostrador —donde tiene WhatsApp Web en una pestaña— y a veces su teléfono —donde tiene la
aplicación—. Por eso se pregunta por dispositivo, y se puede cambiar desde el enlace que queda
abajo de la lista.

Si eligió **aplicación** y no la tiene instalada, al pulsar no pasa nada visible: cambie la
opción.
:::

{{captura whatsapp-donde-abrir | La pregunta de la primera vez: la aplicación o WhatsApp Web.}}

| Dónde | Cuándo conviene |
|---|---|
| **La aplicación de WhatsApp** | «Abre WhatsApp directo. Es lo normal en un teléfono o con WhatsApp de escritorio instalado» |
| **WhatsApp Web** | «Abre web.whatsapp.com, **siempre en la misma pestaña**. Es lo normal en la computadora del mostrador» |

### «Ya lo envié»

{{captura whatsapp-ya-lo-envie | Un envío **en curso**, con quién lo está despachando y el botón de confirmar.}}

Es el segundo botón, y aparece **solo cuando el envío ya está en curso**: primero se abre
WhatsApp, después se confirma.

:::importante
**Abrir no es enviar.** Entre las dos cosas está WhatsApp, que no le cuenta nada al sistema. Por
eso el envío queda **en curso** —con quién lo tomó, para que nadie lo mande dos veces— y es la
persona la que dice que salió.
:::

:::importante
**Antes de abrir WhatsApp, el sistema vuelve a comprobar si se puede enviar.** Si desde que se
creó el envío el cliente retiró el [[consentimiento]], la mascota falleció o el cliente ya
agendó, el envío pasa a **omitido con su motivo y no se abre**.

**Eso incluye la franja horaria de la clínica.** Si pulsa fuera de ella, el envío **no se abre y
queda omitido**: «Bloqueado al abrir: Fuera de la franja 08:00–20:00. Se manda a las 08:00». No
es un error: es la misma regla que evita que un recordatorio salga a las dos de la mañana.
:::

## El resultado de la conversación

La respuesta del cliente llega a WhatsApp, no al sistema. Para que el circuito se cierre igual,
cada envío marcado tiene botones de resultado:

| Resultado | Qué dispara |
|---|---|
| **Respondió** | Queda en la línea de tiempo del cliente |
| **Agendó** | Abre la [[agenda]] con el cliente y la mascota cargados |
| **No le interesa** | Cierra la oportunidad y corta la secuencia de recuperación |
| **Número equivocado** | Marca el teléfono como inválido y lo manda a **Calidad de datos** |
| **Sin respuesta** | Queda registrado para no insistir enseguida |

## Estados de un envío

| Estado | Qué significa |
|---|---|
| **Pendiente** | Listo en la bandeja |
| **En curso** | Alguien pulsó **Enviar por WhatsApp**. La lista dice **quién lo está despachando** y bloquea el envío para que no salga dos veces. Si esa persona no lo confirma, se suelta solo a los pocos minutos |
| **Enviado** | Se confirmó con **Ya lo envié** |
| **Omitido** | Recepción decidió no mandarlo, con su motivo: número equivocado, el cliente ya agendó, otro |
| **Vencido** | Pasó su ventana de utilidad sin enviarse — la confirmación de una cita cuya hora ya pasó. Cada tipo define su vencimiento |

## Elegir qué va por WhatsApp

En **Administración › Clínica › Notificaciones**, cada tipo de aviso elige su canal: **correo**,
**WhatsApp asistido** o **ambos**.

Por omisión, los avisos de servicio —recordatorios de vacuna, desparasitación, cita y
seguimiento— van por **WhatsApp asistido con respaldo por correo** cuando el cliente no tiene
teléfono válido.

:::importante
**Se respeta el canal preferido del cliente.** Si prefiere correo, va por correo, aunque el tipo
de aviso esté configurado para WhatsApp.
:::

Hay además un **tope diario configurable por tipo**, para no saturar ni a recepción ni al cliente.
Lo que excede queda para el día siguiente, si su ventana lo permite.

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «El canal de WhatsApp está apagado» | No se encendió todavía | **Administración › Notificaciones › WhatsApp asistido** |
| «El WhatsApp está simulado… no salen a ningún teléfono.» | El ambiente no tiene proveedor real | Es correcto fuera de producción: los mensajes se registran y cambian de estado igual |
| El envío pasa a **omitido** solo, antes de abrir | La comprobación previa falló: consentimiento retirado, paciente fallecido o cliente ya agendado | No hay nada que hacer: el motivo queda anotado |
| El envío está **abierto** y no lo abrió usted | Otra persona lo está despachando | Es el bloqueo para que no salga dos veces |
| No se abre WhatsApp al pulsar el botón | El WhatsApp Business de la clínica no está vinculado en esa computadora | Vincúlelo, o despache desde el celular |

## Preguntas frecuentes

**¿El mensaje sale solo?**
No. El sistema lo arma; una persona lo revisa y lo envía desde WhatsApp.

**¿Puedo cambiar el texto antes de mandarlo?**
Sí, envío por envío. Queda registrado el texto final.

**¿Y cuando el cliente responde?**
Responde en WhatsApp. Marque el **resultado** en la bandeja para que el sistema lo sepa.

**Mandé uno por error.**
Durante el resto del día, **No se envió** lo devuelve a pendiente.

**¿Esto va a seguir siendo manual?**
El envío asistido y el envío automático son **el mismo registro con distinto proveedor**: cuando
la clínica conecte el proveedor real, los mismos mensajes salen solos, sin rehacer nada ni cambiar
la forma de trabajar.

:::sedes
Los mensajes salen del **WhatsApp de la sede** que despacha, y la bandeja se filtra por sede: cada
local despacha lo suyo.
:::

## Relacionado

- [CRM](cap:crm)
- [Recordatorios y envíos](cap:envios)
- [Clientes y pacientes](cap:pacientes)
- [Fidelización y referidos](cap:fidelizacion)
