---
id: consentimientos
titulo: Consentimientos
icono: candado
resumen: El permiso del dueño, firmado en pantalla o a distancia, guardado tal como se firmó.
bajada: Qué autorizó el dueño, con qué texto exacto y cuándo. Es la parte del expediente que protege a la clínica.
origen: sistema
modulo: expediente
---

## Para qué sirve

Un [[consentimiento]] es el permiso del dueño, por escrito y firmado, para hacerle algo a su
mascota: una anestesia, una cirugía, una hospitalización, una eutanasia.

Lo que lo hace valer no es que exista: es que **guarda el texto tal como se firmó**. El sistema lo
dice de entrada en la pantalla: «corregir la plantilla después no cambia lo que el cliente
aceptó». Si la clínica mejora el texto de su consentimiento de anestesia el año que viene, el que
firmó este cliente sigue siendo el que leyó.

**Quién lo usa.** El médico lo emite y lo hace firmar. Recepción puede mandar el enlace.

## Antes de empezar

:::antes
- Las **plantillas** de la clínica. Vienen cuatro de fábrica: anestesia, cirugía, eutanasia y
  hospitalización.
- El [paciente](cap:pacientes) con su dueño cargado: el consentimiento se completa con los datos
  de los dos.
- Para firmar en pantalla, una **tableta o un celular** donde el cliente pueda trazar la firma.
:::

## La pantalla

{{captura consentimientos-pestana | La pestaña **Consentimientos** del paciente.}}

Cada consentimiento de la lista dice **quién firmó, cuándo y con qué testigo**, y trae su **PDF**.

## Firmar un consentimiento

{{captura consentimiento-firmar | **Firmar un consentimiento**: la plantilla, el procedimiento y las dos maneras de firmar.}}

:::pasos
1. Entre a la pestaña **Consentimientos** del paciente y presione **Firmar uno**.
2. Elija la **Plantilla**: Consentimiento informado para anestesia, para cirugía, para eutanasia o
   para hospitalización.
3. Escriba el **Procedimiento**.
   > Es lo que se va a hacer, con las palabras que el dueño va a leer.
4. Elija cómo se firma:
   - **Firmar**: el cliente firma **ahí mismo**, en la pantalla del equipo.
   - **Mandarle el enlace para firmar**: se le manda un enlace y firma desde su teléfono.
5. El cliente traza su firma y confirma.
   > El consentimiento queda en el expediente, con su PDF, la fecha y el testigo.
:::

:::importante
El testigo es quien de la clínica estaba presente. Queda registrado con nombre y apellido al lado
de la firma del cliente: no es un campo decorativo.
:::

## Firmar a distancia

Sirve para el caso más común de todos: **el dueño dejó a la mascota y se fue**.

:::pasos
1. En **Firmar un consentimiento**, presione **Mandarle el enlace para firmar**.
2. El cliente recibe el enlace y abre la página desde su teléfono.
3. Lee el texto, firma con el dedo y confirma.
   > La firma entra al expediente al instante. No hace falta que vuelva ni que imprima nada.
:::

:::consejo
Es el mismo mecanismo que usa el sistema para cualquier [[firma a distancia]]. El enlace es de un
solo uso y vence: no se puede reenviar a otra persona ni firmar dos veces con él.
:::

## Cuando un consentimiento no tiene firma válida

La lista puede mostrar un consentimiento marcado **SIN FIRMA VÁLIDA**, con una explicación de por
qué. En la clínica de demostración se lee así:

> Firmado antes del 2026-11-27, cuando la pantalla enviaba una imagen de relleno de 1×1 px en lugar
> del trazo del cliente. El consentimiento quedó registrado pero **NO tiene una firma real**.
> Conviene volver a firmarlo.

:::importante
El sistema **no los esconde ni los borra**: los deja a la vista con el motivo. Un consentimiento
sin firma real sigue siendo un registro de que se pidió el permiso, pero no sirve como prueba de
que se firmó. Lo que corresponde es volver a firmarlo la próxima vez que el cliente venga.
:::

## Estados de un consentimiento

| Estado | Qué significa |
|---|---|
| **Pendiente de firma** | Se emitió y se mandó el enlace; el cliente todavía no firmó |
| **Firmado** | Tiene la firma del cliente, su fecha y su testigo |
| **Sin firma válida** | Quedó registrado pero el trazo no se guardó bien. Hay que volver a firmarlo |

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Un consentimiento firmado guarda el texto tal como se firmó: corregir la plantilla después no cambia lo que el cliente aceptó.» | Es la aclaración fija de la pantalla | No es un error |
| **SIN FIRMA VÁLIDA** | El trazo del cliente no se guardó | Vuelva a firmarlo con el cliente presente o por enlace |
| El cliente dice que el enlace no funciona | El enlace venció o ya se usó | Mándele uno nuevo desde la misma pantalla |

## Preguntas frecuentes

**¿Puedo cambiar el texto de una plantilla?**
Sí, y no afecta a los consentimientos ya firmados: cada uno guardó su propio texto.

**El cliente firmó y después se arrepintió.**
El consentimiento firmado no se borra —es un registro—. Lo que corresponde es anotar en el
expediente que retiró el permiso y no hacer el procedimiento.

**¿Sirve como prueba legal?**
Guarda el texto exacto, la firma, la fecha, la hora y el testigo. Lo que la ley pida de más
depende del país y del procedimiento; eso lo decide la clínica.

**¿El dueño recibe una copia?**
El PDF se le puede mandar desde la misma lista.

:::sedes
El consentimiento es del [[expediente]], y el expediente es de la clínica: uno firmado en una sede
vale y se lee en cualquier otra.

El **testigo** y la sede donde se firmó quedan registrados, que es lo que importa si alguien
pregunta después quién estaba.
:::

## Relacionado

- [Expediente y atención](cap:expediente)
- [Hospitalización y cirugía](cap:estancia)
- [Imágenes y documentos](cap:documentos)
- [Clientes y pacientes](cap:pacientes)
