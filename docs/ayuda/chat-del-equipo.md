# El chat del equipo

## Para qué sirve

Para lo que hoy se hace a gritos, por WhatsApp personal o caminando hasta el consultorio: «el
paciente llegó», «pase a consulta», «la dueña de Toby está en caja, ¿cierra la atención?»,
«cárgale una consulta y una vacuna».

La diferencia con WhatsApp es el **contexto**: un mensaje del chat puede llevar el enlace al
paciente, a la atención, a la cita o a la cuenta de la que se está hablando. El que lo recibe no
tiene que preguntar «¿de cuál Toby?».

> **El chat no es el expediente.** Lo que se dice acá no queda en el expediente clínico. Si un
> mensaje tiene información que debe quedar registrada —un hallazgo, una indicación—, el médico la
> copia a la atención. La pantalla lo recuerda cuando el mensaje está ligado a una atención.

## Cuándo se usa

Todo el día, y sobre todo en los tres momentos en que hoy se pierde tiempo:

- **la llegada del paciente** (recepción → médico);
- **el cierre de la atención** cuando el cliente ya está en caja (caja → médico);
- **el pedido del médico a la recepción** («cárgale esto»), que tiene su propio flujo más abajo.

## Quién puede usarlo

Todo el personal de la clínica. **El chat no tiene permiso propio**: coordinarse es parte del
trabajo de cualquiera.

| Qué | Permiso | Quién lo tiene por omisión |
|---|---|---|
| Chatear, crear grupos, adjuntar | (ninguno) | Todo el personal |
| Editar los mensajes rápidos de la clínica | `chat.rapidos_editar` | Dirección |
| Cargar servicios y productos en una atención abierta | `atencion.cargar_items` | **Nadie: viene apagado** |
| Transcribir una receta como borrador | `atencion.cargar_items` | **Nadie: viene apagado** |
| Confirmar una receta transcrita | `receta.emitir` | Los médicos |

**La privacidad es la regla más importante del chat, y conviene leerla completa:**

> La conversación es de quienes están en ella. **Un administrador no lee las conversaciones de sus
> compañeros por ser administrador.** No hay un botón, una pantalla ni un permiso que lo permita.
> Leer el hilo de otro no es supervisión: es abrir el correo ajeno.

Si alguna vez hiciera falta por una auditoría formal, tendría que construirse como un camino
aparte y registrado. Hoy no existe.

## Paso a paso · abrir el chat y escribir

1. El **ícono de chat** en la barra de arriba, al lado de la campana. El número rojo son los
   mensajes sin leer; si es **ámbar**, alguien lo **mencionó**.
2. Se abre un **panel al costado**: no lo saca de la pantalla en la que estaba. Puede seguir en la
   atención o en la caja mientras contesta.
3. En la lista están sus conversaciones, **las no leídas primero**.
4. Para escribirle a alguien que todavía no está en la lista, escriba su nombre en **Buscar**:
   aparece «Escribirle a …».
5. **Enter** envía. **Mayús+Enter** hace un párrafo.

Para usarlo mucho rato —o en el teléfono— está **Chat del equipo** en el menú, que es la misma
bandeja a pantalla completa.

## Paso a paso · grupos y el canal de la clínica

- **General** es el canal de la clínica: están todos los que trabajan ahí, y entra solo quien se da
  de alta. No se agrega ni se quita gente a mano.
- Un **grupo** lo crea cualquiera: **Nuevo grupo**, un nombre («Cirugía del jueves») y las personas.
  Después se puede sumar o sacar gente.
- Si alguien **deja de trabajar** en la clínica, sale de las conversaciones y **sus mensajes
  quedan**, con su nombre. El historial no se reescribe.

## Paso a paso · hablar de un paciente, una atención o una cuenta

1. En la **ficha del paciente**, el botón **Enviar mensaje sobre esto**.
2. En **Inicio › En la clínica ahora**, el botón **Avisarle al médico** de cada paciente que está
   adentro: el mensaje sale con el enlace a la atención y el texto ya escrito.
3. El panel se abre **arriba de la pantalla en la que estaba**, con un fondo que la deja ver. Se
   cierra con la **X**, con **Escape** o tocando el fondo. En un teléfono ocupa toda la pantalla.
4. Arriba del panel está la **ficha de lo que se está hablando**: *«Sobre: Cleo · Golden
   Retriever · N.º 47»*, con enlace a la ficha. Es lo que evita mandar el mensaje correcto a la
   conversación equivocada.
5. Debajo, **¿a quién se lo manda?**, con los destinatarios más probables y el motivo de cada uno:
   *«Dra. Rojas · es quien la atendió»*, *«Juanita · está en recepción»*. Un clic abre esa
   conversación. Si quiere otra persona o un grupo, búsquelo en la lista.
6. Escriba y envíe. La ficha del contexto queda **dentro del mensaje**, así que quien lo recibe
   sabe de qué paciente se trata y puede abrir su ficha desde ahí.

**El enlace respeta los permisos de quien lo recibe.** Si esa persona no puede ver el expediente,
lee el mensaje y en lugar del enlace ve «un registro de la clínica · sin acceso». El nombre del
paciente tampoco se filtra: por eso el mensaje guarda la referencia y no una copia del texto.

## Lo que está sin leer, a la vista

- En la lista de conversaciones, la que tiene mensajes sin leer va con el **nombre en negrita** y un
  **círculo con la cantidad**: rojo para los mensajes comunes, **ámbar** cuando lo que espera es una
  **mención** o un **«Avisar al médico»** —los dos que atraviesan el silencio—.
- El **ícono del chat** de la barra superior y la opción **Chat del equipo** del menú muestran el
  **total**. Es el mismo número en los dos lugares: sale de una sola consulta, así que no pueden
  decir cosas distintas.
- **Abrir una conversación es leerla.** No hay botón de «marcar leído»: el contador baja solo, y la
  barra y el menú se actualizan con el mismo sondeo del chat, sin recargar la página.
- La **campana** muestra las menciones y los avisos del equipo —no los mensajes comunes, que ya
  tienen su contador—. Un clic abre el chat.
- Si pasan **15 minutos** con un «Avisar al médico» sin leer, el sistema **vuelve a avisar** con un
  mensaje en pantalla. La cuenta la lleva el servidor, así que recargar la página no la reinicia.

## El aviso sonoro

Un contador que sube no sirve si nadie está mirando la pantalla, y en una clínica nadie la está
mirando: el médico está con el paciente y quien atiende el mostrador está con un cliente.

**Dónde se configura.** En la barra lateral, abajo, en su bloque de sesión —el mismo lugar donde
elige a dónde ir al entrar—, está **«Avisarme con un sonido»** con tres opciones:

| Opción | Qué suena |
|---|---|
| **Solo cuando me nombran** | Una mención con «@» o un «Avisar al médico». Es la opción de arranque. |
| **En cada mensaje nuevo** | Cualquier mensaje sin leer. |
| **Nunca** | Nada, ni las menciones. |

Viene en **«solo cuando me nombran»** a propósito: un bip por cada mensaje se vuelve ruido en una
clínica con el chat activo, y entonces la persona lo apaga todo —y ahí deja de llegar lo urgente—.

**La elección es suya, no de la computadora.** Queda guardada con su usuario, así que vale igual
desde el mostrador, desde la sala y desde el teléfono.

**Se oyen distinto.** Un mensaje común es un bip corto; una mención o un «Avisar al médico» son dos
notas que suben. Se distinguen sin mirar la pantalla, que es el único punto de tener dos.

**Lo que nunca suena:**

- la conversación que tiene **abierta** en ese momento: la está leyendo;
- una conversación que **silenció** —salvo que lo nombren o lo llamen, que atraviesan el silencio
  igual que en el contador—;
- lo que ya estaba sin leer **cuando entró**: al abrir el sistema hay mensajes de ayer, y sonar ahí
  sería avisar de algo que no acaba de pasar.

**El primer sonido llega después del primer clic.** Los navegadores no dejan que una página suene
antes de que alguien la toque; como entrar al sistema es escribir usuario y contraseña, en la
práctica ya está habilitado cuando llega el primer mensaje. Si abre el sistema y lo deja quieto sin
tocar nada, el primer aviso puede no sonar.

## Los adjuntos: verlos sin salir del chat

| Qué mandó | Qué se ve en el mensaje | Qué pasa al tocarlo |
|---|---|---|
| **Una foto** (jpg, png, gif, webp) | La **miniatura**, dentro del mensaje | Se abre **en grande**, con zoom (− / +) y botón de descargar |
| **Un PDF** | Ícono con el **nombre y el tamaño** | Se abre una **vista previa dentro del sistema**, con descarga |
| **Cualquier otro archivo** | Nombre, tamaño y **botón de descargar** | Se descarga |

El tamaño aparece en los adjuntos subidos desde el 30 de noviembre de 2026 en adelante; los
anteriores muestran solo el nombre.

**Los adjuntos no son enlaces públicos.** Cada uno se pide al sistema con la sesión de quien mira,
y solo lo abren **los participantes de esa conversación**. Alguien de la clínica que no está en el
hilo recibe un «no encontrado», y sin sesión no se abre nada: no hay una dirección que se pueda
copiar y mandar por WhatsApp.

## Paso a paso · mensajes rápidos, menciones y silenciar

- **Mensajes rápidos**: los botones arriba del cuadro de texto. Vienen cinco («El paciente llegó»,
  «Pase a consulta», «Cierre la atención, el cliente está en caja», «Necesito ayuda en consulta»,
  «El resultado de laboratorio llegó») y la dirección puede agregar los de la clínica. Se envían
  con un clic, con el contexto adjunto si lo hay.
- **Mencionar**: en un grupo o en el canal, los botones con el nombre de cada persona. Lo que
  escriba queda con «@Nombre» y a esa persona **le llega aunque tenga la conversación silenciada**.
- **Silenciar**: el botón arriba del hilo. La conversación deja de pedir atención, los mensajes
  siguen contándose y **las menciones siguen llegando**. Es la única cosa que atraviesa el silencio.
- **Corregir**: dentro de los **primeros cinco minutos**, y el mensaje queda marcado «editado».
- **Eliminar**: el suyo, cuando quiera. Queda «Mensaje eliminado» en lugar del texto, para no
  dejar un hueco en una conversación que la otra persona ya leyó.
- **Adjuntar**: imágenes y PDF. Un adjunto del chat **lo ven solo los participantes de esa
  conversación**, igual que el mensaje.

## Paso a paso · «cárgale esto»: el pedido del médico a la recepción

El médico está en consulta con el animal en la mesa y escribe: «consulta, vacuna y amoxicilina por
7 días». Lo que pasa después:

1. **Lo que se cobra** —la consulta y la vacuna— lo carga la recepción en la atención abierta, si
   tiene el permiso `atencion.cargar_items`. **Cada ítem queda con quién lo cargó.**
2. **La receta no se puede cargar por otra persona**: es un acto médico. Lo que sí se puede es
   **transcribirla**: la recepción escribe la línea tal como el médico se la dictó y queda marcada
   **«transcrita por [nombre], pendiente de confirmación del médico»**.
3. El médico la revisa y **confirma con un clic**, o la corrige. Las validaciones de dosis por peso
   y de alergias se aplican igual: la transcripción no es una puerta de atrás, es la misma puerta
   con una marca.
4. **La atención no se puede cerrar con líneas de receta sin confirmar.** El sistema no lo deja y
   dice cuáles faltan, con el nombre de quien las escribió.

Es la única cosa que **bloquea** el cierre de una atención. Lo demás que falta —un control sin
agendar, un cargo sin cobrar— avisa y deja seguir, porque es trabajo pendiente de otra persona.
Esto no: es la firma de quien receta.

## Qué pasa después

- Los mensajes nuevos **aparecen solos**, sin recargar la pantalla (se revisa cada cinco segundos,
  y no se revisa cuando la pestaña está en segundo plano).
- Al **abrir una conversación** se marca como leída: no hay botón de «marcar leído».
- En una conversación de dos personas se puede ver si la otra ya **leyó**.
- Los mensajes **se conservan** mientras la clínica exista, salvo que la dirección configure un
  tiempo de retención en las políticas.
- Las acciones administrativas —crear o borrar un grupo, cambiar quién está— quedan en la
  auditoría. **El contenido de los mensajes no se copia a la auditoría.**

## Cambiar quiénes están en un grupo

En un grupo, la cabecera tiene el botón **Miembros**. Ahí están los tres cambios posibles:

1. **Agregar a alguien.** Se elige del personal activo y se aprieta **Agregar**. Quien entra ve los
   mensajes anteriores: el grupo no guarda una historia distinta por persona.
2. **Sacar a alguien.** El botón **Sacar** de su fila.
3. **Salirse uno mismo.** En su propia fila el botón dice **Salir del grupo**, porque es otra
   decisión. Al salir, el grupo desaparece de su bandeja.

**Los cambios quedan escritos en el hilo**, en el lugar donde pasaron: «Carla agregó a Dra. Salas»,
«Carla sacó a Beto», «Dra. Salas salió del grupo». Se ven como una línea gris en el medio de la
conversación y no como un mensaje de alguien. No suman mensajes sin leer y no suenan: que alguien
entre a un grupo no es algo que haya que atender ahora mismo.

Ese aviso **no se puede editar ni borrar**. Es el registro de quién cambió el grupo, y sirve
justamente para que, tres semanas después, quien lea el hilo entienda por qué de un punto en
adelante hay alguien más leyendo.

## Cómo se escribe una mención

Debajo del cuadro de texto está la fila **Mencionar:**, con el nombre de cada persona del grupo. Al
apretarlo, el nombre se escribe en el mensaje **y la persona queda mencionada**: le llega el aviso
aunque tenga la conversación silenciada. También hay un botón **Mencionar** en cada fila del panel
de miembros.

El nombre que se escribe es **como se la llama**: «@Dra. Salas», no el nombre completo. Si alguien
prefiere que lo llamen de otra forma, se cambia en su ficha de **Administración › Personas**, y el
chat lo respeta.

## Preguntas frecuentes

**«No puedo sacar a la última persona del grupo.»**
A propósito. Un grupo sin nadie adentro queda con sus mensajes y **nadie** puede volver a abrirlo,
ni quien lo armó: el sistema solo muestra las conversaciones de las que uno es parte. Si el grupo ya
no sirve, déjelo con una persona y no lo use más.

**«Agregué a alguien dos veces y el hilo solo lo dice una.»**
Porque la segunda no cambió nada: ya estaba. El aviso sale cuando alguien entra de verdad.

**«El botón Miembros no aparece.»**
Es solo para los grupos. El canal de la clínica lo arma el sistema con todo el personal activo, y
una conversación directa es entre dos personas: en ninguno de los dos hay nada que administrar.

**¿Me va a avisar al teléfono?**
Todavía no. El aviso en el teléfono necesita una pieza que el sistema no tiene aún y queda para la
app del cliente. Hoy el aviso es el número en el ícono del chat, el de la opción del menú y la
campana —y, si un «Avisar al médico» lleva 15 minutos sin leerse, un recordatorio en pantalla—.

**Mandé una foto y el compañero dice que no la ve.**
Si está en la conversación, tiene que verla: la miniatura aparece dentro del mensaje. Si no está en
la conversación, no la va a ver nunca —los adjuntos son de los participantes—: súmelo al grupo o
mándesela en su conversación.

**Silencié el canal y no quiero perderme lo urgente.**
Pídale a quien escribe que lo **mencione**. Una mención atraviesa el silencio.

**Escribí algo con un error y pasaron diez minutos.**
Ya no se puede corregir: elimine el mensaje y escriba el correcto. La ventana de cinco minutos
existe para que lo que la otra persona ya leyó no cambie debajo.

**¿Se puede hablar con un cliente por acá?**
No. Este chat es del equipo. El mensaje al cliente sale por el CRM, con su consentimiento y su
canal, o por WhatsApp asistido cuando esté.

**Abrí una conversación y el hilo salió vacío, aunque la lista mostraba el último mensaje.**
Eso era un defecto y está corregido (30 de noviembre de 2026). Si vuelve a pasar, la pantalla ahora
lo dice: **«No se pudieron cargar los mensajes»**, con el motivo y un botón **Reintentar**. Antes
decía «Todavía no hay mensajes», que es una afirmación distinta —y falsa— sobre la conversación.

**El panel del chat queda tapado por la cabecera del paciente.**
También corregido el 30 de noviembre de 2026, y con él los otros cuatro paneles laterales del
sistema: la ayuda, el asesor, la receta y el detalle de la cita. Los cinco van ahora en su propia
capa, con fondo y cierre con Escape.

**Mandé una foto y un compañero dice que no la ve.**
Los adjuntos del chat los ven **solo los participantes de esa conversación**. Si hace falta que lo
vea alguien más, súmelo al grupo o mándele el archivo en su conversación.

**No me suena nada.**
Mire tres cosas, en este orden: que **«Avisarme con un sonido»** no esté en *Nunca*; que la
conversación no esté **silenciada** (si lo está, pida que lo mencionen); y que haya **tocado la
página** al menos una vez desde que la abrió —el navegador no deja sonar antes—. Si con eso sigue
sin sonar, revise el volumen del equipo: el sistema no puede saber si el parlante está apagado.

**Me suena por mensajes que no me importan.**
Cambie a **«solo cuando me nombran»**. Lo urgente le va a llegar igual: una mención y un «Avisar al
médico» suenan en las dos opciones.

**Suena aunque tengo el chat abierto.**
De la conversación que está leyendo no suena. Sí suena una **otra** conversación: el panel está
abierto, pero ese mensaje no lo está viendo.

## Glosario

- **Canal de la clínica** — la conversación «General», con todo el personal activo. La arma el
  sistema.
- **Grupo** — una conversación con nombre y participantes elegidos.
- **Contexto ligado** — el enlace al paciente, la atención, la cita o la cuenta que acompaña a un
  mensaje. Respeta los permisos de quien lo recibe.
- **Mención** — nombrar a alguien con «@». Le llega aunque tenga la conversación silenciada, y
  **suena distinto** que un mensaje común.
- **Transcribir una receta** — escribirla alguien que no es médico, para que el médico la confirme.
  Hasta que no la confirme, la atención no cierra.
