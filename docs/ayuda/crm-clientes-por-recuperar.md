# Clientes por recuperar

## Para qué sirve

Trabajar por teléfono la lista de clientes **a los que el sistema ya no les escribe**: todo lo que
deben sus mascotas venció hace más del tope que configuró la clínica y no vienen desde entonces.

Un correo que diga «su perro debe la rabia» dos años después molesta y no trae a nadie. Lo que
funciona es una llamada — y esta pantalla es para repartirlas, hacerlas y anotar en qué quedaron.

## Cuándo se usa

Cuando hay un rato para llamar. No es una tarea del día: es una campaña de recuperación que se hace
de a tandas.

## Quién puede usarla

Ver la lista: cualquiera con acceso al CRM. **Anotar una llamada** pide el permiso de *contactar
clientes* —recepción y administración lo tienen—, porque anotar es escribir en la historia del
cliente, no mirarla.

## Paso a paso

1. **CRM** › pestaña **Por recuperar**.
2. Arriba dice **cuántos son**. La lista viene **de 25 en 25**, ordenada por el preventivo más
   reciente que deben: arriba los que se fueron hace menos, que son los más fáciles de traer.
3. **Buscar** por nombre o teléfono, para encontrar a alguien sin pasar páginas.
4. **Descargar Excel** baja la lista **completa** —no las 25 de la página— para repartir las
   llamadas entre varias personas.
5. Después de llamar, **Llamado…** en la fila de ese cliente:
   - **Agendó una cita** — cierra el pendiente.
   - **No contesta** — queda abierto, para volver a llamar.
   - **Ya no tiene la mascota** · **Se cambió de clínica** — después de guardar, la pantalla
     **ofrece dar de baja la mascota**, con sus nombres a la vista para que elija cuál.
   - **No quiere avisos** — la pantalla lleva a su ficha para quitarle el consentimiento.
   - Y una **nota** opcional con lo que dijo.
6. La columna **Seguimiento** muestra en qué quedó la última llamada, cuándo y **quién llamó**.

## Qué NO hace

- **No llama ni manda mensajes.** Es una lista de teléfonos y un lugar donde anotar.
- **No da de baja la mascota sola**, ni corta los avisos solo. Las dos cosas las confirma una
  persona: una llamada de treinta segundos no puede dar de baja al paciente equivocado de un cliente
  que tiene cuatro.
- **No saca al cliente de la lista por haberlo llamado.** Sale cuando vuelve, cuando la mascota se
  da de baja, o cuando la clínica cambia el tope de antigüedad.

## Qué pasa después

- La llamada queda **en la línea de tiempo del cliente**, con su nombre y la fecha. Si llama tres
  veces, quedan los tres intentos: la lista muestra en qué quedó, la historia muestra todo.
- El pendiente queda como **tarea del equipo**, así que aparece donde se mide el avance del trabajo.
- Si el cliente vuelve —una consulta, una compra, una cita— **deja de aparecer acá solo**, y vuelve a
  recibir sus recordatorios por correo como cualquier otro.

## Acotar la lista y trabajarla en bloque

Con doscientos clientes en la lista, llamarlos en orden no es un plan. Los cinco campos de arriba
de la tabla sirven para quedarse con los que valen la pena hoy:

| Campo | Para qué |
|---|---|
| **Especie** | La campaña de vacunación felina no le habla a los perros. Las opciones son las especies que de verdad hay en su base. |
| **Sin venir desde / hasta** | El que se fue hace cuatro meses y el que se fue hace cuatro años no son el mismo problema. |
| **Gastó al menos** | Lo que dejó en toda su historia. Recuperar a un cliente de dos millones no cuesta lo mismo que a uno de doce mil. |
| **Debe al menos** | Tres vacunas atrasadas es otra conversación que una. |

Con la lista acotada, la casilla de cada fila elige a ese cliente, y la del encabezado elige **los de
esa página**. El contador de arriba dice cuántos hay elegidos en total: la selección sobrevive a
cambiar de página, así que se pueden juntar treinta repartidos en dos.

Con alguien elegido aparecen tres botones:

- **Guardar como segmento.** Pide un nombre y pregunta qué guarda:
  - **estos clientes y no otros** (fijo), que queda congelado hoy y sirve para una campaña puntual;
  - **el filtro** (dinámico), que se vuelve a calcular cada vez que se usa, así que puede traer
    clientes que hoy no están y dejar afuera a los que vuelvan.
- **Guardar y crear campaña.** Lo mismo, pero sigue derecho al editor de campaña con ese segmento
  ya elegido. Es el camino normal: el segmento no se guarda para mirarlo.
- **Asignar llamadas.** Reparte las llamadas: elige quién llama y, si quiere, una nota para esa
  persona. Queda una tarea abierta por cliente, y la columna **Seguimiento** pasa a decir «La tiene
  Ana · sin llamar todavía». A quien ya tenía una llamada abierta **no se le pisa**, y el aviso dice
  cuántos quedaron afuera por eso.

## Preguntas frecuentes y errores comunes

**«Guardé un segmento dinámico y el aviso dijo que NO incluye el gasto mínimo.»** Es correcto y hay
que leerlo. Un segmento guarda reglas, y las reglas que el sistema sabe evaluar no incluyen «gastó
al menos» sobre el total (sabe filtrar gasto por línea de negocio, que es otra cosa). En vez de
guardar algo que diría representar su filtro y representaría otro, se lo dice. Si el gasto mínimo es
importante para esa campaña, elija los clientes a mano y guárdelos como segmento **fijo**.

**«Asigné cuatro llamadas y el aviso dice que tres.»** Alguien ya tenía una llamada abierta con ese
cliente. No se le pisó a propósito: que dos personas llamen al mismo número es justo lo que esta
lista vino a evitar. En la fila se ve quién la tiene.

**«Repartí las llamadas y las filas siguen diciendo “sin llamar”.»** Dicen «La tiene *quien sea* ·
sin llamar todavía», que es otra cosa: la llamada tiene dueño y no se hizo. Cuando esa persona anote
el resultado con «Llamado…», la columna pasa a mostrarlo.



**«¿Por qué este cliente no está en la lista si debe una vacuna de 2024?»** Porque vino hace poco:
compró algo o tuvo una consulta dentro del tope. Ese cliente **sí recibe el recordatorio por
correo** — está activo, con una vacuna atrasada, que es otra cosa que un cliente perdido.

**«Llamé a diez y la lista sigue mostrando los mismos.»** La llamada no saca a nadie de la lista: la
lista es «quiénes deben y no vienen». Lo que cambia es la columna **Seguimiento**, que ahora dice en
qué quedó cada uno — y eso es lo que evita que otra persona vuelva a llamarlos.

**«Marqué “ya no tiene la mascota” y el cliente sigue apareciendo.»** Porque la baja de la mascota
es el paso siguiente, y hay que confirmarlo. Si cerró la ventana antes, se puede dar de baja desde
la ficha del paciente.

**«Descargué el Excel y tiene más filas que la pantalla.»** Está bien: la pantalla muestra 25 por
página y el archivo trae todas. Es para repartir.

**«¿El tope de antigüedad dónde se cambia?»** En **Administración › Políticas**. Subirlo saca
clientes de esta lista y los devuelve a los recordatorios por correo; bajarlo hace lo contrario.
