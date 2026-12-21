---
id: envios
titulo: Recordatorios y envíos
icono: campana
resumen: Qué avisos salen solos, cómo se configuran y dónde se ve todo lo que se le mandó a cada cliente.
bajada: Los ocho avisos automáticos a los clientes, los dos a los médicos, y el registro único donde queda cada mensaje con su estado.
origen: sistema
---

## Para qué sirve

La clínica le escribe a sus clientes sin que nadie se acuerde: el recordatorio de la [[cita]], la
[[vacuna]] que vence, el seguimiento después de la consulta. Este capítulo cubre **qué sale
solo**, **cómo se configura** y **dónde se comprueba que llegó**.

Hay una regla que vale para todo lo que el sistema manda: **cuando no manda algo, lo dice y deja
el [[registro]] de por qué**. No desaparece en silencio.

**Quién lo usa.** La administración configura. Todo el equipo puede mirar el registro de envíos.

## Antes de empezar

:::antes
- Los **correos de los clientes** cargados en su ficha.
- Sus [[consentimiento|consentimientos de contacto]]: a quién se le puede escribir y por qué
  canal.
- Las [políticas de contacto](cap:puesta-en-marcha#11-las-politicas): la franja horaria, el tope
  de mensajes por mes, los días entre recordatorios y el tamaño de la tanda diaria.
:::

## Los avisos que salen solos

{{captura avisos-configuracion | **Administración › Clínica › Notificaciones y servicios de IA**.}}

Se encienden y se apagan uno por uno, y varios tienen su parámetro al lado.

### A los clientes

| Aviso | Cuándo sale | Qué se ajusta |
|---|---|---|
| **Recordatorio de cita** | Antes de la cita | Cuántas horas antes |
| **Confirmación de cita** | Al agendar, al instante | — |
| **Cita cancelada o reprogramada** | Apenas la clínica la mueve | — |
| **Vacunación próxima a vencer** | Antes de la fecha recomendada | Cuántos días antes |
| **Desparasitación próxima a vencer** | Antes de la fecha sugerida | Cuántos días antes |
| **Seguimiento posterior a la consulta** | Unos días después de la última actividad del caso | A partir de cuántos días sin actividad |
| **Informe clínico disponible** | Cuando el médico genera un informe | — |
| **Cumpleaños del paciente** | En la fecha de nacimiento | — |

:::consejo
Dos detalles que evitan malentendidos: el aviso de **informe clínico disponible** avisa que existe
**sin adjuntarlo** —el contenido lo entrega el médico en la visita—, y el de **cumpleaños** es un
saludo, **sin promociones ni invitación a agendar**.
:::

### A los médicos

| Aviso | Cuándo sale |
|---|---|
| **Seguimiento clínico faltante** | Un caso de severidad alta sin ninguna cita futura agendada. Se repite cada tantos días si sigue sin resolverse |
| **Agenda del día siguiente** | Un resumen de las citas de mañana. **Solo se manda si tiene alguna** |

:::importante
**Seguimiento posterior a la consulta** y **seguimiento clínico faltante** se parecen en el nombre
y no son lo mismo: el primero es de cortesía y va **al cliente**; el segundo es una alerta interna
que va **al médico**. La pantalla lo aclara al lado de cada uno.
:::

### Encender y apagar

:::pasos
1. Entre a **Administración › Clínica › Notificaciones y servicios de IA**.
2. Encienda o apague el aviso.
3. Ajuste su parámetro —horas antes, días antes, días sin actividad—.
:::

:::importante
Encender un aviso **hace que el sistema empiece a escribirles a los clientes de la clínica**.
Revise el texto antes: son editables.
:::

## Lo que se enviaría

{{captura envios-lo-que-se-enviaria | **Clientes › Lo que se enviaría**, con los avisos todavía apagados.}}

Es la pantalla que se abre **antes de encender nada**: «la lista exacta de los recordatorios de
vacunas, desparasitaciones **y limpiezas dentales** que saldrían».

{{partes
1. **Mensajes a enviar**: «uno por cliente, con todas sus dosis adentro», y cuántas dosis son en
   total.
2. **Se posponen**: «ya recibieron algo en los últimos 7 días. **Entran la semana que viene**».
3. **Clientes por día**: el tamaño de la tanda. «El resto espera su turno: la cola avanza por
   tandas».
4. **Qué está encendido**: los avisos activos, su anticipación y cada cuánto se le escribe al
   mismo cliente, con el enlace a **Notificaciones** para cambiarlo.
5. **Exportar a Excel**, para revisarla con alguien más antes de encender.
6. **El selector Hoy / Próximo envío**, arriba de todo, con el aviso de si el envío de hoy ya salió.
}}

### Hoy, o el próximo envío

{{captura envios-selector-tanda | El selector **Hoy / Próximo envío**, con el aviso de si ya salió.}}

La pantalla mostraba siempre «hoy» y **no decía si el envío de hoy ya había salido**. El 16 de
diciembre eso costó una decisión tomada sobre un dato viejo: se aprobaron 18 avisos que habían salido
cincuenta minutos antes.

| Si dice | Significa |
|---|---|
| «**Hoy todavía no salió nada.** Sale a las 10:00, de lunes a viernes» | Lo que está en la lista es lo que va a salir |
| «Hoy ya salió» | Lo de abajo es **lo que quedó pendiente, no lo que va a salir** |

**Próximo envío** muestra lo que saldría en la siguiente tanda, con su fecha. **La fecha la calcula
el servidor**, no el navegador: los días hábiles se cuentan en un solo lugar, el mismo del que sale
la hora del envío, para que la pantalla no diga un día y el correo salga otro.

:::consejo
Es la vista para revisar **antes**: abrir **Próximo envío** por la tarde deja ver lo que va a salir
mañana a las 10:00, con tiempo de corregir un teléfono o un dato.
:::

:::importante
**Un cliente recibe un mensaje, no uno por dosis.** Si tiene tres mascotas con vacunas por vencer,
sale **un correo con las tres adentro**. Por eso «mensajes a enviar» y «dosis en total» son dos
números distintos, y conviene mirar los dos.
:::

:::consejo
Es la forma de contestar «¿a cuánta gente le vamos a escribir el lunes?» **sin escribirle a
nadie**. Con la lista aprobada, se encienden los avisos en
[Notificaciones](cap:configuracion#notificaciones-y-servicios-de-ia); hasta entonces, acá se ve
lo que saldría.
:::

**Ver lo que ya se envió** lleva al registro de abajo.

## El registro de envíos

{{captura envios-registro | **Administración › Envíos a clientes**.}}

«Todo lo que se le mandó a un cliente, **sin importar qué lo originó**»: un recordatorio
automático, una [[campaña]] del CRM, un comprobante, un informe. Un solo lugar.

Arriba, cuatro números:

| Número | Qué significa |
|---|---|
| **Enviados** | Salieron |
| **Simulados** | «Se armaron bien y no salieron: **el ambiente frena el envío**» |
| **Fallidos** | No se pudieron mandar |
| **Rebotados** | «El servidor del cliente los devolvió: la dirección no existe o no acepta correo» |

{{captura envios-filtros | Los filtros del registro de envíos.}}

Se filtra por fecha, **grupo** —servicio, comercial, transaccional, interno—, **origen**, **tipo**
—con el conteo de cada uno al lado—, **canal**, **estado** y texto libre. «Por omisión se ve el
último mes. **El filtro que esté puesto es el que se exporta**.»

**Exportar a Excel** baja lo filtrado. **Retención y purga** define cuánto tiempo se guardan.

### Los estados de un envío

| Estado | Qué significa |
|---|---|
| **Encolada** | Está esperando su momento. Suele ser la franja horaria: «Fuera de la franja 08:00–20:00. Se manda a las 08:00» |
| **Enviado** | Salió |
| **Simulado** | Se armó bien y el ambiente lo frenó |
| **Fallido** | No se pudo mandar. La fila dice por qué |
| **Vencida** | Pasó su momento y ya no tiene sentido mandarlo |

:::consejo
Cada fila fallida **explica el motivo en una frase**, no con un código. En la clínica de
demostración, por ejemplo: «Clínica de demostración: ningún aviso, recordatorio ni campaña sale de
esta clínica. Sus datos son anonimizados y la clínica no existe».
:::

## Por qué un aviso no sale

Antes de mandar, el sistema comprueba cuatro cosas. Si alguna falla, **no manda y lo registra**:

1. **El [[consentimiento]]** del cliente para ese canal y esa finalidad.
2. **La franja horaria** permitida. Fuera de ella, lo encola para la primera hora.
3. **El tope de mensajes** por cliente y por mes. Desde el 14 de diciembre **alcanza también a
   los avisos de salud**, no solo a los promocionales: un cliente no recibe dos recordatorios
   dentro de la misma ventana.
4. **El estado del paciente y del cliente**: nunca a un paciente fallecido, ni a un cliente con
   una mascota hospitalizada o en tratamiento delicado.

5. **De qué clínica se trata.** Una clínica **interna o de demostración** no le escribe a nadie: ni
   un correo, ni un mensaje, ni un aviso al teléfono. Ver
   [La clínica de marcha blanca](cap:configuracion#la-clinica-de-marcha-blanca).

Además, la **tanda diaria** limita cuántos dueños reciben recordatorios por día: existe para que
el primer día después de una [[migración]] no salgan cientos de correos de golpe, que terminan en
la carpeta de no deseados.

:::consejo
**Lo que no sale, y por qué, está escrito en la misma pantalla.** Abajo de la lista, «Lo que está
pendiente y hoy no sale, y por qué» agrupa los motivos con su número. Si la lista de arriba está
vacía y ahí hay números, **hay avisos pendientes**: lo que falta es resolver esos motivos, no
esperar.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Encolado: Fuera de la franja 08:00–20:00. Se manda a las 08:00.» | Se generó de noche | Nada: sale solo a la primera hora permitida |
| **REBOTADO** | La dirección no existe o no acepta correo | Corrija el correo en la ficha del cliente |
| **SIMULADO** | El ambiente frena los envíos | Es correcto fuera de producción |
| «N sin cliente identificado: el remitente no lo guardó y la dirección no coincide con ninguna ficha.» | Envíos viejos sin cliente asociado | No se puede reconstruir hacia atrás; los nuevos sí lo guardan |

## Preguntas frecuentes

**Un cliente dice que no le llegó el recordatorio.**
Búsquelo en **Envíos a clientes** por su nombre o su correo: la fila dice si salió, si rebotó o
por qué no se mandó.

**¿Puedo mandar un recordatorio a mano?**
Sí, desde la [[cita]] o desde la ficha del cliente, con **Avisar al equipo**.

**Apagué un aviso y el cliente lo recibió igual.**
Si ya estaba encolado antes de apagarlo, sale. Lo encolado se ve en el registro.

**¿Los comprobantes también están acá?**
Sí: el registro es de **todo** lo que se le mandó al cliente, incluidos los comprobantes.

**¿Cuánto tiempo se guardan?**
Lo que defina **Retención y purga**.

:::sedes
Los avisos salen firmados con **la dirección y el teléfono de la sede** de la cita, no con los
datos generales de la clínica: el cliente tiene que saber a qué local ir.

El registro de envíos es de la clínica y se puede filtrar por sede.
:::

## Relacionado

- [CRM](cap:crm)
- [Agenda y citas](cap:agenda)
- [Vacunas y desparasitaciones](cap:preventivos)
- [Puesta en marcha: los avisos](cap:puesta-en-marcha#12-los-avisos-a-los-clientes)
