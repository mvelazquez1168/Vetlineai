# Envíos a clientes: qué se le mandó, y por cuánto tiempo se guarda

## Para qué sirve

Contestar, en un solo lugar, **qué se le mandó a un cliente**: el recordatorio de la cita, el aviso
de la vacuna, la campaña del mes, la encuesta, el comprobante electrónico, el código para entrar a
la app. Sin importar qué lo originó ni por qué canal salió.

Antes esa respuesta estaba repartida: **Agenda › Notificaciones** muestra los avisos automáticos
—nueve tipos de los cuarenta y tres que existen—, y el resto no se veía en ninguna pantalla.

## Cuándo se usa

- Cuando un cliente dice *«a mí nadie me avisó»*.
- Antes de llamar a alguien, para no repetir lo que ya se le escribió.
- Para revisar si los correos están llegando: los **rebotados** son direcciones que ya no existen.
- Una vez al año, para decidir cuánto tiempo se guarda el contenido de los mensajes.

## Quién puede usarla

Todo el personal que puede ver clientes. **Cambiar el plazo de retención o purgar** es de un
administrador.

## Paso a paso

### Ver lo que se le mandó a alguien

1. **Administración** › **Envíos a clientes**.
2. Por omisión se ve **el último mes**. Cambie las fechas si busca algo más viejo.
3. Escriba en **Cliente, mascota, correo o asunto** —«Marta», «Nube»— o use los filtros:
   - **Grupo**: *servicio* (lo que la clínica le debe al paciente), *comercial* (lo que le ofrece),
     *transaccional* (comprobantes, accesos, la cuenta de la clínica) e *interno*.
   - **Origen**: aviso automático, campaña del CRM, encuesta, documento, facturación…
   - **Tipo**, **canal** y **estado**.
4. Un clic en la fecha **abre el envío**: quién lo recibió, qué decía y, si falló, por qué.

También se llega desde la ficha del cliente y desde la del paciente, en su línea de tiempo.

### Bajarlo a Excel

**Exportar a Excel** baja **lo que está en pantalla**, con el filtro puesto. Si el filtro tiene más
de 500 envíos, la planilla trae los 500 más recientes y lo dice en su encabezado.

### Cambiar cuánto tiempo se guarda

1. **Administración** › **Clínica** › **Políticas**.
2. *«Cuánto se guarda el contenido de los mensajes»*: 24 meses por omisión, **mínimo 12**.
3. *«Borrar por completo los registros muy viejos»*: apagado por omisión. Encendido, borra la fila
   entera pasados los años que indique la política de al lado.

### Ver qué se borraría, y borrarlo

1. En **Envíos a clientes**, botón **Retención y purga**.
2. El panel dice **cuántas filas** se borrarían hoy y de qué tablas.
3. **Purgar ahora** y confirmar. Un trabajo diario hace lo mismo solo, a las 03:10.

## Un ejemplo con números

Marta llama en marzo: dice que nunca le avisaron de la vacuna de Nube. Se busca «Nube» y aparecen
**seis envíos** del último año: tres recordatorios de preventivos, una confirmación de cita, la
encuesta de satisfacción y un comprobante.

El recordatorio de la vacuna figura **rebotado**: el correo de Marta cambió de proveedor y la
dirección vieja ya no existe. Se corrige el correo en su ficha y se le avisa por teléfono. El
registro explicó en diez segundos algo que, sin él, habría terminado en «el sistema no avisa».

Con la retención en 24 meses, ese mismo registro dentro de tres años seguirá diciendo *«el 12 de
marzo se le mandó un recordatorio de vacunación por correo y rebotó»*, pero ya **sin el texto del
mensaje**.

## Qué pasa después

- Pasado el plazo, un trabajo diario **borra el asunto y el cuerpo** de los mensajes viejos y
  **conserva** la fecha, el tipo, el origen, el canal, el estado y de quién era.
- Eso mantiene funcionando tres cosas que no tienen nada de personal: los **topes de frecuencia**
  del CRM, la **medición de campañas** y el **historial de recordatorios** que evita escribirle dos
  veces lo mismo al mismo dueño.
- **Nunca se borra** la evidencia de un consentimiento, de una baja de avisos ni de una aceptación
  de términos: es el respaldo legal de la clínica.
- Cada corrida de la purga **queda registrada**, incluidas las simulaciones.

## Preguntas frecuentes y errores comunes

**Un envío dice «simulado». ¿Salió o no salió?**
No salió. El mensaje se armó bien y el ambiente frenó el envío —es lo que pasa antes de encender
los envíos de la clínica—. «Enviado» es lo que de verdad salió del servidor.

**¿Qué es «rebotado»?**
El servidor de correo del cliente lo devolvió: la dirección no existe, está llena o rechaza el
correo. Conviene corregir la dirección en la ficha.

**Hay envíos sin cliente.**
Son correos cuyo remitente no guardó de quién eran y cuya dirección no coincide con ninguna ficha
—por ejemplo, un código de acceso a una dirección que después se cambió—. Cuando el cliente se
pudo deducir por la dirección, la fila lo dice: *«por el correo»*.

**Abro un comprobante y no muestra el texto.**
De los comprobantes, los certificados y los códigos de acceso se guarda el **asunto**, no el
cuerpo: se arman en el momento del envío. El PDF del comprobante está en Facturación.

**¿Por qué no puedo bajar la retención a tres meses?**
Porque el CRM cuenta cuántos mensajes se le mandaron a cada cliente **en el último año** para no
pasarse del tope, y la medición de campañas compara contra el mismo período. Con tres meses de
historia esas dos cosas empiezan a dar números falsos sin avisar.

**¿La purga borra los avisos de la campanita del personal?**
Les borra el texto pasado el plazo, igual que a los demás. La campanita muestra los recientes.

**Falta el WhatsApp y las notificaciones de la app.**
El **WhatsApp asistido** ya aparece. Las notificaciones de la app del cliente entrarán cuando esa
parte se publique: hoy no existen en el sistema en producción.
