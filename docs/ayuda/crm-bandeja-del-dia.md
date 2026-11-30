# La bandeja del día: a quién llamar hoy y por qué

## Para qué sirve

Para abrir una pantalla en la mañana y saber **a quién contactar hoy**, ordenado por valor y
urgencia, sin tener que acordarse de nada.

Cuatro bloques:

1. **Oportunidades** — plata que se puede vender, detectada por el sistema: un preventivo vencido,
   un alimento que se le está acabando, un control que nadie agendó.
2. **Tareas que vencen** — pendientes que alguien escribió.
3. **Respuestas sin atender** — lo que los clientes contestaron y nadie miró.
4. **Clientes en riesgo alto** — los que dejaron de venir.

Al final del día, la bandeja muestra qué se hizo y qué quedó para mañana.

## Cuándo se usa

Todos los días, al abrir. Es la pantalla de inicio del CRM.

## Quién puede usarla

**Recepción y el administrador** (permiso `crm.ver`). El **contador no ve el CRM**, y el médico
tampoco: el CRM habla con los clientes, y eso es trabajo de recepción.

## Paso a paso

1. **CRM** › pestaña **Hoy**.
2. Las cuatro tarjetas de arriba dicen cuánto hay para hoy y cuánto ya se hizo.
3. En cada oportunidad, dos botones:
   - **Contacté** — queda registrada la fecha y aparece en la línea de tiempo del cliente.
   - **Descartar** — pide el motivo, y es obligatorio.
4. En cada tarea: **Hecha** o **Ya no aplica**, las dos con el resultado escrito.
5. En cada respuesta: **Atendida**, cuando ya se hizo lo que el cliente pedía.

### Una oportunidad por cliente, la de mayor valor

Si un cliente tiene cinco cosas pendientes, en la bandeja aparece **una sola**: la de mayor valor.
Las otras cuatro no desaparecen — están en su ficha, en espera.

Es a propósito. Un cliente que recibe cinco mensajes en una semana deja de leer el sexto, y
entonces el sistema deja de servir.

### Por qué el motivo del descarte es obligatorio

Porque una oportunidad descartada sin motivo **se vuelve a detectar el mes que viene**, y alguien la
vuelve a descartar. Con el motivo escrito —«ya lo compra afuera», «se mudó», «no contesta»— la
próxima persona sabe qué pasó.

## Un ejemplo con números

Lunes a las 8:00. La bandeja muestra:

- **12 oportunidades**, la primera de ₡85 000: el presupuesto de la profilaxis de Rocky que el
  dueño aceptó hace diez días y nadie convirtió.
- **3 tareas** que vencen hoy.
- **1 respuesta** sin atender: «sí, el jueves me queda bien».
- **4 clientes en riesgo alto**, el primero con 14 meses sin venir cuando antes venía cada 4.

A las 11:00, después de llamar: 5 contactadas, 2 tareas cerradas, la respuesta atendida y una cita
agendada. Esa cita, al día siguiente, **convierte** la oportunidad del presupuesto: el sistema la
liga a la cita y la cuenta como resuelta.

## Qué pasa después

- **«Contacté»** escribe la fecha y el evento en la línea de tiempo del cliente. No manda ningún
  mensaje: lo que hizo fue llamar.
- **Una cita o una venta dentro de los 60 días** siguientes a la detección **convierte** la
  oportunidad automáticamente y queda ligada a ese registro. Así se puede ver cuánto vendió el
  motor, con el comprobante al lado.
- Lo que se resolvió **sin que nadie contactara** cuenta como resuelto, pero **no como mérito del
  CRM**: el cliente vino por su cuenta. La pantalla de oportunidades distingue las dos cosas.
- **Nada caduca de un día para otro.** Una oportunidad vive al menos una semana desde que se
  detecta, y se vence 30 días después de su fecha límite.

## Preguntas frecuentes y errores comunes

**La bandeja está vacía y la clínica tiene 400 clientes.**
El motor detecta de noche. Si acaba de habilitarse el CRM, use **Detectar ahora** en la pestaña
Oportunidades.

**Dice «sin estimar» en el valor.**
No hay precio vigente cargado para ese producto, o es un control —cuyo precio depende del tipo de
consulta—. Se deja vacío antes que inventar un monto: una lista ordenada por valores inventados
está mal ordenada.

**Un cliente aparece en riesgo alto y vino la semana pasada.**
Mire las visitas: con menos de tres no se calcula riesgo, dice «sin historial suficiente». Si tiene
tres o más, el cálculo compara con **su propio** intervalo habitual, no con un promedio general.

**Llamé y no contesta. ¿Descarto?**
Mejor cree una tarea para volver a llamar en unos días. Descartar cierra la oportunidad; la tarea la
mantiene viva con responsable y fecha.

**No veo el CRM en el menú.**
O la clínica no tiene el módulo habilitado, o su rol no tiene `crm.ver`. Lo segundo lo arregla el
administrador en *Administración › Roles y permisos*.

---

## Dónde está el CRM

**Menú lateral › Comercial › CRM.** Antes estaba en *Administración*; se movió porque el CRM no se
configura, se **trabaja**: a quién llamar hoy, qué oportunidad cerrar, qué campaña mandar. Va junto
a Caja e Inventario, que es lo que abre la misma persona.

Los enlaces viejos (`/admin/crm`) siguen funcionando: redirigen y conservan la pestaña.

## El nombre del cliente abre su ficha

En la bandeja del día, en los clientes en riesgo, en las oportunidades y en las filas de un
segmento, **el nombre del cliente abre su ficha en la pestaña «Visión 360 (CRM)»** — la que reúne
sus indicadores, sus oportunidades y sus tareas.

Se abre como una ventana sobre la lista, no como otra página: quien está recorriendo la bandeja abre
un cliente, lo mira, lo cierra y sigue con el siguiente sin perder el lugar.

---

## Trabajar una oportunidad

**Dónde:** CRM › **Oportunidades**. Cada fila tiene cuatro acciones, sin salir de la lista.

### Contactar

Muestra **el correo tal como lo va a recibir el cliente** —con el nombre y el logo de su clínica— y
recién entonces lo manda. Antes de salir se comprueban dos cosas, y si alguna falla se lo dice en vez
de fallar en silencio:

- que el cliente haya **consentido** recibir promociones;
- que la clínica tenga **encendido** ese tipo de aviso (Administración › Notificaciones).

Algunos tipos de oportunidad **no tienen correo automático** —el presupuesto sin convertir, el
producto por vencer, el hueco en la agenda—. Esos se trabajan llamando, y la pantalla lo dice.

### Llamar y registrar el resultado

Cinco resultados, y cada uno deja la oportunidad en un lugar distinto:

| Resultado | Qué pasa con la oportunidad |
|---|---|
| **Contestó** | Queda contactada y **sigue abierta**: hablar no es cerrar. |
| **Contestó y agendó** | Queda contactada. La conversión se marca sola **cuando la cita exista** — así «el CRM vendió esto» se puede comprobar contra una cita de verdad. |
| **No le interesa** | Se **descarta** con ese motivo. Un no del cliente se respeta. |
| **Número equivocado** | **Sigue abierta.** El dato malo es el teléfono: corríjalo en la ficha del cliente y vuelva a llamar. |
| **No contesta** | **Sigue abierta** y queda el intento. La próxima persona va a ver que ya se llamó dos veces. |

Los intentos se acumulan y se muestran al abrir la ventana: «ya se intentó 3 veces» es lo que evita
la cuarta llamada.

### Agendar

Abre la agenda con **el cliente y la mascota cargados**. La oportunidad **no** se marca como
convertida al agendar: la marca la cita cuando exista. Es a propósito — si la marcara el clic, «el
CRM vendió esto» no se podría comprobar contra nada.

### Descartar

Pide el motivo. No es trámite: es lo que le dice a la próxima persona por qué esa oportunidad ya no
está en la lista.

## Trabajar varias a la vez

Las casillas de la izquierda permiten elegir varias filas. Arriba aparece una barra con tres
acciones en bloque:

- **Asignar a…** una persona. Las oportunidades ya cerradas **no** se reasignan, y la pantalla dice
  cuántas se saltearon.
- **Guardar como segmento.** Los clientes de las oportunidades elegidas quedan como un segmento del
  CRM, listo para armarle una campaña. **Es una foto, no una regla:** a diferencia de los demás
  segmentos no se recalcula, y por eso el nombre lleva la fecha.
- **Descartar** todas con el mismo motivo. Si los motivos son distintos, conviene de a una.

## El valor de una oportunidad, y «sin estimar»

El valor sale del **precio vigente** del ítem: el producto de la vacuna o de la recompra, el total
del presupuesto, o el precio de la consulta cuando es un control.

Cuál es «la consulta de control» no hay que configurarlo: el sistema usa el servicio de la línea
*consulta* que su clínica **más cobró en el último año**. Si tiene dos consultas parecidas y quiere
elegir, marque una con *es consulta de control* en el catálogo de servicios.

Cuando el precio **no está cargado**, la oportunidad queda **«sin estimar»** — no en ₡0. El total de
arriba suma solo lo que sabe y dice cuántas no pudo valorar. Todas ellas se listan, agrupadas por
tipo y con lo que falta, en **Administración › Calidad de datos › Oportunidades sin precio**.

---

## «Se mandó» y «se va a mandar» no son lo mismo

La clínica tiene una **franja horaria** para escribirle a un cliente —de fábrica, de 08:00 a 20:00—.
No se le escribe a nadie a las once de la noche.

Cuando un aviso se dispara fuera de esa franja, **no se pierde**: queda en espera y sale solo a la
primera hora de la franja siguiente. En el historial aparece como **«encolado»**, con la hora a la
que se va a intentar.

A esa hora el sistema **vuelve a preguntar si todavía tiene sentido**, y si no, no lo manda:

| Si entre medio… | El aviso queda |
|---|---|
| la cita se canceló o quedó como no presentada | **vencido**, con ese motivo |
| la cita ya pasó | **vencido**: un recordatorio que llega después no es un recordatorio |
| la vacuna o la desparasitación **ya se aplicó** | **vencido**: recordarla le diría al cliente que la clínica no sabe lo que hizo |
| el cliente ya pagó el saldo | **vencido** |
| nada de eso | **se manda** |

**«Vencido» no es «falló».** Falló es «se intentó y no se pudo»; vencido es «se dejó de intentar a
propósito», y el motivo queda escrito al lado.

Si la franja sigue cerrada dos veces seguidas, el aviso se abandona y lo dice: conviene revisar la
franja en **Administración › Políticas**.
