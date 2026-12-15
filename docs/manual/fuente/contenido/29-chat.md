---
id: chat
titulo: Chat del equipo
icono: chat
resumen: Coordinarse adentro del sistema, con el paciente o la atención adjuntos al mensaje.
bajada: Lo que hoy se grita de un lado a otro del pasillo, escrito, con el enlace a lo que se está hablando y sin salir de la pantalla donde está trabajando.
origen: sistema
modulo: expediente
---

## Para qué sirve

En una clínica, recepción, caja y los médicos se coordinan todo el día: «el paciente llegó», «pase
a consulta», «la dueña de Toby está en caja, ¿cierra la atención?». Eso se hace a gritos, por el
WhatsApp personal de cada quien o caminando hasta el consultorio.

El **chat del equipo** lo trae adentro del sistema y le agrega lo que a un WhatsApp le falta: **el
enlace a lo que se está hablando**. El mensaje no dice «la perrita golden»; dice «Toby · Golden
Retriever · N.º 2» y se abre con un clic.

:::importante
**Lo que se coordina acá no entra al [[expediente]].** La pantalla lo dice arriba de todo: «si
algo tiene que quedar registrado, cópielo a la atención». Un hallazgo clínico escrito solo en el
chat no está en la historia de la mascota, no sale en el informe y no lo ve el médico que atienda
la próxima vez.
:::

**Quién lo usa.** Todo el personal. **No tiene permiso propio**, a propósito: coordinarse es de
todos. Lo que sí tiene permiso es cargar cosas en la atención de otro, que es plata.

## Antes de empezar

:::antes
- Nada que configurar. El chat está disponible desde el primer día.
- Las **personas del equipo** cargadas en [Administración › Personas](cap:puesta-en-marcha#3-el-personal-y-sus-roles):
  con quién hablar sale de ahí.
- Una persona **desactivada** deja de recibir y de enviar, pero **sus mensajes se conservan con su
  nombre**.
:::

## La pantalla

{{captura chat-pantalla | **Chat del equipo** a pantalla completa, con una conversación directa abierta.}}

{{partes
1. **Buscar**: filtra las conversaciones y, además, **encuentra personas** con las que todavía no
   habló.
2. **Nuevo grupo**.
3. **La lista de conversaciones**, con las no leídas primero y la última frase que se dijo debajo
   del nombre.
4. **La cabecera** del hilo: con quién está hablando, y **Silenciar**.
5. **Los mensajes rápidos** de la clínica: se mandan con un clic.
6. **El cuadro de escribir**. {{tecla Enter}} envía; {{tecla Mayús+Enter}} hace párrafo.
7. **Adjuntar**: una imagen o un PDF.
}}

### Los dos lugares donde vive

{{captura chat-panel | El mismo chat, como **panel lateral** sobre la agenda.}}

Es **la misma bandeja** en dos sitios:

| Dónde | Cómo se abre | Para qué |
|---|---|---|
| **Panel lateral** | El ícono de chat en la barra de arriba, al lado de la campana | Contestar sin salir de la atención, la agenda o la caja |
| **Pantalla completa** (`/chat`) | **Chat del equipo**, en el menú | Para quien lo usa todo el día, y para el teléfono |

El ícono de la barra lleva **el contador de lo que no leyó**. En rojo, mensajes; en ámbar, cuando
lo que espera es una **mención**.

## Las tres clases de conversación

| Clase | Quiénes | Ejemplo |
|---|---|---|
| **Directa** | Dos personas | Recepción con la Dra. Ramírez |
| **Grupo** | Las que elija quien lo crea | «Cirugía del jueves» |
| **General** | **Todo el personal activo**, sin que nadie lo arme | Avisos para toda la clínica |

El canal **General** se mantiene solo: una persona nueva en la clínica aparece ahí la primera vez
que abre el chat.

:::importante
**Una conversación es de quienes están en ella.** Nadie más la lee, y **la administración tampoco
por ser la administración**: a quien no participa, el sistema le contesta «No se encontró la
conversación». Si algún día hace falta abrirla para una auditoría formal, eso es otro trámite y
no se hace desde esta pantalla.
:::

## Cómo se hace cada cosa

### Escribirle a alguien por primera vez

:::pasos
1. Abra el chat.
2. Escriba el nombre en **Buscar**.
   > Debajo de las conversaciones aparece **«Escribirle a …»**, con sus roles al lado.
3. Haga clic.
   > Se abre la conversación, vacía: «Todavía no hay mensajes. Escriba el primero».
4. Escriba y pulse {{tecla Enter}}.
:::

No hay dos conversaciones con la misma persona: el sistema siempre abre la que ya existe.

### Mandar un mensaje rápido

Debajo del hilo están los cinco de la clínica: **El paciente llegó** · **Pase a consulta** ·
**Cierre la atención, el cliente está en caja** · **Necesito ayuda en consulta** · **El resultado
de laboratorio llegó**. Un clic los manda tal cual.

### Hablar de un paciente, una cita o una atención

Esto es lo que distingue al chat del equipo de cualquier otro mensajero.

{{captura chat-contexto | **Avisar al equipo**, desde la ficha de Toby: el panel se abre sabiendo de qué se habla y sugiriendo a quién mandarlo.}}

:::pasos
1. En la ficha del paciente, pulse **Avisar al equipo**.
   > El panel se abre con la ficha arriba —«**SOBRE** Toby · Golden Retriever · N.º 2»— y el
   > cuadro ya escrito con «Sobre Toby: ».
2. Elija a quién: **¿A quién se lo manda?** sugiere a dos o tres **con el motivo a la vista** —«es
   quien la atendió», «está en recepción»—. O búsquelo en la lista de abajo.
3. Termine el mensaje y envíe.
:::

El enlace viaja con el mensaje y **se abre con un clic** del otro lado.

:::importante
**El enlace respeta los permisos de quien lo recibe.** Si esa persona no puede ver el expediente,
le llega el texto y, en lugar del enlace, «**Un registro de la clínica · sin acceso**». El
mensaje no se filtra; el expediente, tampoco.
:::

El mismo botón está en la ficha del cliente, y en **En la clínica ahora** —el bloque de Inicio y
de la caja— cada paciente adentro tiene **Avisarle al médico**, que abre el chat con el médico de
esa atención y el mensaje ya escrito: «Cierre la atención de Toby, el cliente está en caja».

### Armar un grupo

:::pasos
1. **Nuevo grupo**.
2. Póngale nombre —con dos letras alcanza— y **elija a las personas** tocando sus nombres.
3. **Crear**.
:::

El grupo queda con esa gente.

{{captura chat-grupo | Un grupo abierto: aparece la fila de **Mencionar**, que en una conversación directa no existe.}}

### Cambiar quién está en un grupo

Desde la conversación se puede **agregar** gente, **sacar** a alguien y **salir del grupo** uno
mismo —las dos últimas se llaman distinto a propósito, porque son dos cosas distintas—.

:::importante
«**Entrar y salir queda escrito en el hilo, con quién lo hizo.** Quien entra ve los mensajes
anteriores: **el grupo no tiene historia privada por persona**.»

Es la contrapartida de poder agregar a alguien a mitad de una conversación: lo que se dijo antes
también lo va a leer.
:::

### Nombrar a alguien en un grupo

En un grupo y en **General** aparece la fila **Mencionar:** con las personas de la conversación.
Al tocar una, se agrega `@` y su nombre al mensaje y el sistema avisa: «**le va a llegar aunque
tenga silenciada la conversación**».

:::consejo
El botón muestra solo **la primera palabra** del nombre, así que dos personas pueden verse igual
—«Dra.» y «Dra.»—. La fila va en **orden alfabético por nombre completo**: fíjese en el orden
antes de pulsar. La mención llega a quien eligió, aunque el botón diga poco.
:::

### Adjuntar una foto o un PDF

**Adjuntar**, y el archivo se va con el mensaje. Se aceptan **imágenes (PNG, JPG, WebP) y PDF**,
hasta **25 MB**. Puede mandar la foto **sin escribir nada**: el mensaje toma el nombre del
archivo.

### Corregir o borrar lo que escribió

Debajo de cada mensaje propio hay **Corregir** y **Eliminar**.

- **Corregir** funciona dentro de los **primeros cinco minutos**. Después, el sistema contesta:
  «Solo se puede corregir un mensaje propio, y dentro de los primeros 5 minutos». El mensaje
  corregido queda marcado **editado**.
- **Eliminar** no borra la burbuja: deja «**Mensaje eliminado**». Lo que se dijo se sabe que
  existió.

### Silenciar

**Silenciar**, en la cabecera. El sistema confirma: «Silenciada. **Las menciones le siguen
llegando**». Para volver atrás, **Dejar de silenciar**.

### Elegir cuándo suena

En el bloque de su sesión, abajo a la izquierda, **Avisarme con un sonido**:

| Opción | Cuándo suena |
|---|---|
| **Solo cuando me nombran** | Es lo que viene puesto |
| **En cada mensaje nuevo** | |
| **Nunca** | |

Debajo, la regla que evita el ruido inútil: «**No suena la conversación que tenga abierta, ni una
que haya silenciado**».

## Qué pasa en otras pantallas

| Lo que hace acá | Lo que pasa en otro lado |
|---|---|
| Manda un mensaje | El contador del ícono de la otra persona sube, y le suena según su preferencia |
| **Abre** una conversación | Eso **es** leerla: su contador baja a cero, sin botón de por medio |
| Nombra a alguien | Le llega aunque la tenga silenciada, y su contador se pone ámbar |
| Manda un mensaje sobre un paciente | Quien lo recibe abre el expediente desde el mensaje, si tiene permiso |

El mensaje nuevo **aparece solo**, sin recargar: el chat pregunta cada pocos segundos y deja de
preguntar cuando la pestaña está escondida, para no gastar.

## Cuando el médico pide «cárgale esto»

El médico escribe desde el consultorio: «consulta, vacuna y amoxicilina por siete días». Las dos
primeras cosas y la tercera **no son lo mismo**, y el sistema las trata distinto.

| Lo que pidió | Quién puede hacerlo | Qué queda |
|---|---|---|
| **Lo que se cobra** — servicios y productos | Quien tenga el permiso **Cargar servicios y productos en una atención abierta**, que **viene apagado** y se enciende por rol | Cada línea con **quién la cargó** |
| **La [[receta]]** — es contenido clínico | Otra persona la **transcribe como borrador**; **la firma es del médico** | Cada línea marcada «transcrita por [nombre], pendiente de confirmación del médico» |

:::importante
**La atención no cierra con líneas de receta sin confirmar.** Es la única regla que **bloquea** el
cierre —lo demás que falta avisa y deja seguir—, y el mensaje lo dice con nombre y apellido:

> «La receta tiene 1 línea(s) transcrita(s) que usted todavía no confirmó: Amoxicilina 250 mg
> (transcrita por Karla Jiménez Alfaro). Revíselas y confírmelas antes de cerrar la atención.»

Las revisa y las confirma **el médico de esa atención**, nadie más: «la receta la confirma el
médico de la atención: es su firma la que va en el documento». Las validaciones de dosis por peso
y de alergias se aplican igual, y el médico las ve al confirmar.
:::

## Cada campo

| Campo | Qué es | Obligatorio |
|---|---|---|
| **Buscar** | Filtra conversaciones y encuentra personas | No |
| **Nombre del grupo** | Mínimo dos letras | Sí, en un grupo |
| **Personas del grupo** | Al menos una además de usted | Sí, en un grupo |
| **Mensaje** | Hasta **4 000 caracteres**, con saltos de línea | Sí, salvo que adjunte un archivo |
| **Adjunto** | Imagen o PDF, hasta 25 MB | No |
| **Mencionar** | A quién nombra. Solo en grupos y en General | No |

## Estados

**De una conversación**, para cada persona por separado:

| Estado | Cómo se ve |
|---|---|
| **Con mensajes sin leer** | El nombre en **negrita** y un círculo con la cantidad |
| **Leída** | Sin círculo. Se vuelve leída **al abrirla** |
| **Silenciada** | Dice «silenciada» en la lista. No suena, salvo que lo nombren |

**De un mensaje:**

| Estado | Cómo se ve |
|---|---|
| **Enviado** | La burbuja, con la hora |
| **Editado** | «editado» al lado de la hora. Solo dentro de los primeros cinco minutos |
| **Eliminado** | «Mensaje eliminado», en itálica |

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «No se pudieron cargar los mensajes.» con **Reintentar** | Falló la carga del hilo | Pulse **Reintentar**. Es distinto de «Todavía no hay mensajes»: ahí sí la conversación está vacía |
| «Todavía no hay mensajes. Escriba el primero.» | La conversación es nueva | No es un error |
| «No se encontró la conversación.» | No participa en ella | Es la privacidad del chat: no se abre desde afuera |
| «Solo se puede corregir un mensaje propio, y dentro de los primeros 5 minutos.» | Pasó la ventana | Escriba otro mensaje aclarando |
| «Todavía no hay otras personas en la clínica para agregar.» | Quiere armar un grupo y es la única persona cargada | Invite a alguien desde **Administración › Personas** |
| «Elija al menos una persona.» / «Póngale un nombre al grupo: con dos letras alcanza.» | Falta uno de los dos datos | Son los dos requisitos del grupo |
| «Un registro de la clínica · sin acceso» | Le llegó un enlace a algo que no puede ver | No es un error: el mensaje llegó, el registro no le corresponde |
| «La receta tiene N línea(s) transcrita(s) que usted todavía no confirmó…» | Alguien transcribió la receta y el médico no la confirmó | El médico de la atención las revisa y confirma |

## Preguntas frecuentes

**¿Lo que escribo en el chat queda en el expediente?**
No, y es a propósito. Si tiene que quedar registrado, cópielo a la atención.

**¿La administración lee mis conversaciones?**
No. Una conversación es de quienes están en ella.

**¿Cómo sé que el otro lo leyó?**
Por su contador: al abrir la conversación se le pone en cero. El chat **no muestra un «visto»** en
la burbuja.

**Me equivoqué de conversación.**
**Eliminar** deja «Mensaje eliminado» a la vista. No hay forma de que nadie se entere.

**Tengo un grupo armado y me falta alguien.**
Hoy el grupo queda con las personas que tenía al crearse. Arme otro con quien corresponda.

**¿Puedo cambiar los cinco mensajes rápidos?**
Son los mismos para todas las clínicas.

**Se me llenó de avisos.**
**Silencie** lo que no necesita seguir al minuto, y ponga **Avisarme con un sonido** en «Solo
cuando me nombran». Las menciones le van a llegar igual.

**¿Funciona en el teléfono?**
Sí: en el teléfono el chat ocupa la pantalla completa.

:::sedes
Las conversaciones son **de la clínica, no de la sede**: el canal **General** llega a todo el
personal activo, y una directa funciona igual entre dos locales.

Lo que sí es de una sede es **lo que se habla**: el enlace a un paciente o a una atención lleva al
registro de la sede donde pasó.
:::

## Relacionado

- [Inicio, menú y buscador](cap:inicio)
- [Expediente y atención](cap:expediente)
- [Receta](cap:receta)
- [Caja](cap:caja)
- [Personas y roles](cap:personal?)
