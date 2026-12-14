# Tres respuestas: encuestas, vista previa de fidelización, y el control que evita repetir el envío

14 de diciembre de 2026. **Solo respuestas: no se construyó nada.** Medido contra el código y contra
producción en solo lectura.

---

# 1. Cómo funcionan las encuestas

## Qué la dispara

Una **atención cerrada y cobrada**. Las tres condiciones se exigen juntas
(`jobs/fidelizacion.job.ts:349-370`):

| Condición | Detalle |
|---|---|
| La atención está **cerrada** | `estado = 'cerrada'` |
| La atención está **cobrada** | existe un cargo suyo en una cuenta `cobrada` |
| El paciente **tiene dueño** | `propietario_id IS NOT NULL` |

No la dispara una cita, ni una venta de mostrador, ni una atención cerrada sin cobrar.

## Cuándo, y a qué hora sale

- **Cuándo**: entre **4 horas y 3 días** después de cerrarse la atención. Las 4 horas son la política
  `fidelizacion.nps_horas_espera` (valor por omisión 4); los 3 días son el tope duro de la consulta,
  para que el job no desentierre visitas viejas al encenderse.
- **A qué hora**: el job corre a las **04:30 de Costa Rica**, y acá está **D-027**, que sigue
  abierto: **la franja de mensajes de la clínica es de 08:00 a 20:00**, así que a las 04:30 ningún
  mensaje puede salir. Lo que ocurre es que la notificación queda **encolada** y el reintento la
  manda a las 08:00 —esa parte se corrigió—, pero el job sigue corriendo a una hora en la que nada
  sale directo.
- **Una sola vez por visita**: no se vuelve a preguntar si ya existe una fila en
  `visita_calificaciones` para esa atención. Y el NPS no se repite **antes de 90 días** al mismo
  cliente, aunque vuelva a venir.

## Por qué canal

El del cliente, resuelto por `puedeEnviar()`: correo o WhatsApp asistido, empezando por el
preferido y cayendo al siguiente **consentido** si el preferido no lo está. Hoy en Medicavet el
canal de WhatsApp está **apagado**, así que en la práctica sería correo.

## Si respeta el tope semanal

**Sí.** La encuesta sale por `emitirNotificacion` con `automatico: true`, y ese camino pasa por el
tope de frecuencia por cliente (`recordatorios/topeDeFrecuencia.ts`, política
`envios.dias_entre_mensajes_por_cliente`, 7 días por omisión). Si al cliente se le escribió esta
semana, la encuesta **se pospone**, no se pierde.

## Qué preguntas lleva

Dos cosas en **un solo enlace y un solo token**:

1. **NPS** — «del 0 al 10, ¿qué tan probable es que nos recomiende?». Los cortes son los del NPS:
   **9-10 promotor, 7-8 neutral, 0-6 detractor**.
2. **Calificación de la visita** — estrellas de 1 a 5.

Y un **comentario** libre, opcional. Los aspectos que la clínica tiene configurados hoy son:
*Atención del médico, Tiempo de espera, Trato de recepción, Limpieza, Precio*.

El texto que sale es: «Hola {{cliente}}. Nos gustaría saber cómo le fue con {{mascota}}. Son dos
preguntas y un minuto: {{enlace}}».

**Lo que pasa con un detractor**: se le crea una tarea para **dirección** con plazo de **24 horas**
(«Llamar: calificó N de 10»), y su comentario entra a la voz del cliente. **El enlace de reseña va a
todos, sin filtrar por nota** (D-028, cerrado el 14/12: filtrar reseñas por nota es *review gating* y
Google lo prohíbe).

## Dónde se configura

**Fidelización › Programas › Satisfacción (NPS)** — ahí están los pasos, el texto, los aspectos y el
enlace de reseñas. Las dos políticas numéricas —las horas de espera y los días entre encuestas— están
en **Administración › Políticas**, con las claves `fidelizacion.nps_horas_espera` y
`fidelizacion.nps_dias_entre_encuestas`.

## Si está encendida en Medicavet, y cuántas se han enviado

Medido en producción hoy:

| | |
|---|---|
| Programa NPS | **apagado** (`activo = false`) |
| Encuestas creadas | **0** |
| Respondidas | **0** |
| Comentarios en la voz del cliente | **0** |

De los siete programas de fidelización de Medicavet, **el único encendido es «fallecimiento»**, y su
mensaje de condolencia está desactivado adentro. Los otros seis —bienvenida, aniversario, cumpleaños,
etapa de vida, NPS y recuperación— están apagados.

## Dónde se ven las respuestas

- **Fidelización › Satisfacción**: el NPS del período, con su lectura («es el porcentaje de
  promotores menos el de detractores, **no el promedio** de los puntajes») y la satisfacción de la
  visita de 1 a 5.
- **Fidelización › Voz del cliente**: los comentarios, clasificados por tema y tipo, con su
  responsable y su plazo. Los críticos avisan a dirección el mismo día.

---

# 2. La vista previa de fidelización: **tenías razón, no existe**

**No hay vista previa dentro de un programa de fidelización.** La buscaste en Bienvenida y no la
encontraste porque no está: la encontraste solo en Notificaciones **porque solo está ahí**.

Lo comprobé buscando «vista previa» en todo el frontend: no aparece ni en
`pages/fidelizacion/Fidelizacion.tsx`, ni en las pestañas de Paquetes y Referidos, ni en ningún
componente de fidelización. Tampoco hay un botón de «probar» o «enviar una prueba» en esas
pantallas.

**Lo que sí existe, y es otra cosa:**

| Qué | Dónde | Qué muestra |
|---|---|---|
| **Lo que se enviaría** | **Clientes › Lo que se enviaría** (`/admin/lo-que-se-enviaria`) | *A quién* se le va a escribir: la cola del envío de preventivos, con su canal y por qué sale o no |
| El mensaje de ejemplo | dentro de esa misma pantalla | *Qué dice* el mensaje, con las variables reemplazadas, y el envío de prueba al correo de la clínica |

Las dos salen de `recordatorios/vistaPrevia.ts` (`vistaPreviaDelEnvio` y `mensajeDeEjemplo`) y
**cubren solo los recordatorios de preventivos**, no los siete programas de fidelización.

**Y esto ya estaba reconocido en la cola**: el **punto 20** del orden nuevo es «**Vista previa de
mensajes con variables en todo el sistema**». Ese punto existe justamente porque hoy la vista previa
vive en un solo sitio. Cuando se haga, Bienvenida y los otros seis programas la van a tener.

**Corrección de lo que dije antes.** En el informe anterior puse la vista previa de fidelización como
«hecha, verificador 36/36». Eso estaba mal: lo que ese verificador cubre es la vista previa **de los
preventivos** (`verificar_tope_y_vista_previa`), no una de fidelización. En la tabla de estado debe
decir **pendiente, y es el punto 20**.

---

# 3. El control que evita repetir el envío: **causa encontrada**

## La cadena, eslabón por eslabón

1. `emitirNotificacion` inserta la fila **sin indicar `estado`** (`notificaciones.ts:389-406`).
2. La columna `notificaciones.estado` tiene **`DEFAULT 'simulada'`**. Así que **toda notificación
   nace como «simulada»**.
3. Solo pasa a **`'enviada'`** si el correo **sale de verdad** (`notificaciones.ts:614`), o a
   `'encolada'` / `'fallida'` según el bloqueo.
4. El antirrepetido filtra `estado IN ('enviada', 'asistida', 'encolada')`
   (`resumenPreventivos.ts:366`). **`'simulada'` no está en esa lista.**
5. En el entorno donde corre el arnés, `ENVIOS_REALES` está **vacío**: los correos se simulan, las
   notificaciones quedan en `'simulada'`, y **el antirrepetido no las ve**. El dueño vuelve a la cola
   al día siguiente.

## ¿Puede un cliente recibir el recordatorio dos veces?

**No por este camino.** Y la razón es la misma que explica el fallo: `'simulada'` significa
exactamente que **el correo no salió**. Si salió, el estado es `'enviada'` y el antirrepetido sí lo
filtra.

El diseño es coherente: **el control cuenta solo lo que llegó o está en camino** (`enviada`,
`asistida`, `encolada`) y no cuenta lo que no salió (`simulada`, `fallida`, `vencida`). Reintentar
algo que nunca salió no es repetir.

**La salvedad que sí existe**, y está corregida: hubo un defecto —del 27 de noviembre hasta su
arreglo— en el que el correo **salía** y el `UPDATE` a `'enviada'` fallaba por un error de tipos
(`42P08`), con lo que la transacción se iba atrás y el aviso quedaba sin registro de haberse enviado.
**Ese sí podía duplicar**, y está arreglado (los dos `::varchar` explícitos). Lo dejo dicho porque es
el único mecanismo conocido por el que esto podría pasar.

## Entonces, ¿qué son los 2 fallos del arnés?

**No son un defecto del antirrepetido: es el arnés corriendo con los correos apagados y esperando el
comportamiento de los correos encendidos.** La aserción «al día siguiente, los dos de ayer no
vuelven» es verdadera solo si el correo salió, y en el arnés no sale.

Los dos aparecieron **al corregir las otras cinco**: con la cola de 6, los 2 primeros eran otros
dueños; al aplicarse el corte y quedar la cola en 3, los 2 primeros pasaron a ser **Ana y Bruno**,
que son justo los que la aserción nombra.

## Lo que haría, y no hago sin tu visto bueno

Son dos cosas distintas y conviene no mezclarlas:

1. **El arnés**: que simule el envío real —marcar la notificación como `'enviada'`— o que la
   aserción diga «con los correos apagados la ronda no avanza, y es correcto». Esto **no cambia
   ninguna regla de producción**.
2. **La regla**: si un envío simulado debe o no consumir el turno del dueño en la ronda. Hoy no lo
   consume, y eso es defendible. **No lo toco sin que lo decidas.**

**La pregunta: ¿corrijo solo el arnés (opción 1), que no toca producción?**
