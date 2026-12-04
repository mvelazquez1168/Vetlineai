# Mi calendario (Google Calendar)

## Para qué sirve

Que **sus citas de Vetline aparezcan en su calendario personal**, y que lo que usted mueva o
cancele ahí se aplique en Vetline. Sirve para no tener que mirar dos agendas.

Es **opcional**, es **de cada persona** y se puede **cortar en cualquier momento**.

## Cuándo se usa

Una vez, al conectar. Después no hay nada que hacer: las citas van apareciendo solas.

## Quién puede usarla

Cualquiera del equipo, **sobre su propia cuenta**. Nadie —ni el administrador de la clínica—
puede conectar ni desconectar el calendario de otra persona. Lo único que el administrador ve es
el **estado**: quién está conectado y si la sincronización está al día.

## Paso a paso

1. En el menú, abajo, **Mi calendario**.
2. **Conectar**. Se abre la pantalla de Google, que pide permiso para ver y editar los eventos del
   calendario que usted elija.
3. Al volver, elija en **Dónde aparecen las citas** el calendario que quiere usar. Si no elige, se
   usa el principal de la cuenta.
4. Si quiere que el **nombre del cliente** aparezca en el evento, márquelo. Viene apagado.

### Qué se ve en su calendario y qué no

| Sí aparece | No aparece nunca |
|---|---|
| El tipo de cita y la mascota: «Consulta — Toby (Golden)» | El motivo de consulta |
| La sala, si la cita tiene una | El diagnóstico, las notas, los estudios |
| Un enlace para abrir la cita en Vetline | Cualquier dato clínico |
| El nombre del cliente **solo si usted lo marcó** | — |

El motivo es simple: un calendario personal puede estar compartido con la familia o con un
asistente, y la historia clínica de un paciente no es un dato suyo.

### Qué pasa si mueve una cita en su calendario

El cambio **entra a Vetline** y pasa por las mismas reglas que si lo hiciera en la agenda:

- si la hora nueva está libre, la cita se mueve **y se le avisa al cliente**;
- si no está libre —la sala ocupada, otra cita encima—, **no se aplica**: el evento vuelve a su
  lugar en el calendario y usted recibe el motivo.

La agenda de Vetline es la que manda. Tiene que ser así: una cita lleva un paciente, dispara los
avisos al dueño y abre la atención.

### Sus eventos que no son citas

Un turno con el dentista, una reunión: **no se convierten en citas**. Lo único que Vetline toma de
ellos es **la hora**, para no agendarle una consulta encima. No se guarda el título ni la
descripción.

Si marca un evento como «disponible» en su calendario, no ocupa su agenda.

## Qué pasa después

- Lo que se agenda, mueve o cancela en Vetline sale a su calendario en segundos.
- Lo que usted cambia en el calendario entra **en segundos**: Google le avisa a Vetline en cuanto
  algo cambia. Por si ese aviso se pierde, además se revisa **cada dos minutos**.
- Si quiere comprobarlo, **Administración › Agenda › Estado de los calendarios** dice, por persona,
  si el canal de avisos está abierto y cuándo entró el último. Es una línea distinta de «última
  sincronización» a propósito: esa se refresca igual con la revisión de cada dos minutos, así que
  verla fresca no significa que los avisos funcionen.
- Una vez al día se revisan los dos lados completos y se corrige cualquier diferencia, **siempre a
  favor de Vetline**.

**Desconectar** borra los permisos guardados y corta la sincronización. Los eventos que ya están en
su calendario quedan ahí: son suyos.

## Preguntas frecuentes

**Dice «Este sistema está usando el calendario simulado».**
Es el modo de desarrollo y de las pruebas: todo el flujo funciona, pero nada llega a Google. En la
clínica de verdad ese aviso no aparece.

**Dice que falta configurar algo en el servidor.**
Faltan las credenciales del proyecto de Google. Es trabajo de quien administra el servidor, no
suyo; mientras tanto, el resto del sistema funciona igual.

**Conecté y no aparece ninguna cita.**
Las citas que salen son **las suyas** —las que tiene como médico tratante— de los próximos tres
meses. Si no tiene citas asignadas, el calendario queda vacío con razón. El botón **Sincronizar
ahora** fuerza una revisión.

**Moví un evento y la cita no se movió.**
Busque el aviso con el motivo. Lo más común es que la hora nueva estuviera ocupada: entonces el
evento vuelve a su hora original a propósito, para que no le queden dos horas distintas para la
misma cita.

**Borré el evento en mi calendario sin querer.**
La revisión diaria lo vuelve a crear, porque la cita sigue existiendo en Vetline. Si quiere
cancelar la cita, cancélela en la agenda: ahí es donde se le avisa al cliente.

**Revoqué el permiso desde mi cuenta de Google.**
Vetline se da cuenta en la siguiente sincronización, deja la conexión en **con errores** y le pide
reconectar. No se pierde ninguna cita: lo que se corta es la copia al calendario.

**¿El cliente recibe invitaciones de Google?**
No. No se invita a nadie al evento. Los avisos al cliente los manda Vetline, con la marca de la
clínica y respetando su consentimiento; dos sistemas avisando lo mismo serían dos correos
distintos para el mismo cliente.
