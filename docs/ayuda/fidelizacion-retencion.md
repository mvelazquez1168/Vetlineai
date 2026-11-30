# Fidelización: que el cliente vuelva

## Para qué sirve

Para que la clínica no dependa de que el cliente se acuerde. Seis programas que se encienden uno
por uno, más tres formas de escuchar lo que el cliente piensa.

Los programas:

| Programa | Cuándo se dispara | Qué hace |
|---|---|---|
| **Recuperación** | El cliente entra en riesgo alto: lleva el triple de su intervalo habitual sin venir. | Tres pasos: un mensaje con lo pendiente, otro con algo de valor a los 10 días, y una llamada a los 25. |
| **Bienvenida** | Primera visita **pagada** de un cliente nuevo. | Cuatro pasos en 30 días: gracias, «¿cómo sigue?», qué le corresponde, e invitación a agendar. |
| **Beneficio de cumpleaños** | El mes del cumpleaños de la mascota. | **No manda nada**: el saludo ya lo manda el sistema. Lo que agrega es un beneficio que la caja reconoce. |
| **Aniversario** | La fecha de la primera visita, cada año. | Un mensaje, con beneficio opcional. |
| **Cambio de etapa** | La mascota cumple 1 año o 7. | Un mensaje con lo que cambia a esa edad. |
| **Protocolo de fallecimiento** | Se registra el fallecimiento. | **Cancela**: citas futuras, oportunidades, secuencias y campañas. Opcionalmente, una condolencia. |

Y las tres formas de escuchar:

- **La encuesta de recomendación (NPS)**: «¿nos recomendaría?», de 0 a 10, como máximo cada 90 días.
- **La calificación de la visita**: «¿cómo le fue?», de 1 a 5 estrellas, en cada visita.
- **La voz del cliente**: sugerencias y quejas, con dueño, plazo y respuesta.

## Cuándo se usa

La configuración, una vez, y se revisa cada tanto. La bandeja de la voz del cliente, todos los
días. El tablero, cuando se mira cómo va la clínica.

## Quién puede usarla

| Qué | Permiso | Quién lo tiene por omisión |
|---|---|---|
| Configurar los programas | `fidelizacion.configurar` | Dirección |
| Ver el tablero | `fidelizacion.ver_tablero` | Dirección |
| Ver las respuestas de la encuesta | `nps.ver_respuestas` | Dirección y recepción |
| Ver y responder la voz del cliente | `voz_cliente.ver` / `.responder` | Dirección y recepción |

**Un médico no ve los comentarios sobre sí mismo**, salvo que la dirección le dé el permiso de
configurar. Es deliberado: un comentario sobre la atención de alguien lo revisa otra persona.

## Paso a paso · configurar

1. **Fidelización** › pestaña **Programas**.
2. Los seis vienen **apagados**. Encender uno hace que el sistema empiece a escribirles a los
   clientes, así que primero lea los textos.
3. En cada programa: el interruptor, los pasos con su día y su texto, y el beneficio opcional.
4. Las variables del texto: `{{cliente}}`, `{{mascota}}`, `{{clinica}}` y `{{enlace}}`. Lo que no se
   pueda resolver **se borra** del mensaje en vez de quedar como `{{pendiente}}`.
5. **Guardar.** Desde esa noche, el programa empieza a trabajar.
6. Si no quiere esperar a la noche: **Correr ahora**.

### Los plazos y los topes, en Políticas

En *Administración › Políticas*:

- **Período de duelo** (60 días): cuánto tiempo un cliente al que se le murió una mascota no recibe
  nada promocional.
- **Horas de espera antes de la encuesta** (4): preguntar mientras todavía está en la sala mide el
  momento, no la experiencia.
- **Días entre dos encuestas** (90).
- **Meses antes de volver a intentar una recuperación** (6), y **cuando dijo que no le interesa** (12).
- **Plazo para responder una queja** (24 horas) **y una sugerencia** (72).

## Paso a paso · la voz del cliente

1. **Fidelización** › pestaña **Voz del cliente**.
2. Arriba, lo urgente: los **críticos** y los que están **fuera de plazo**.
3. Clic en un comentario para abrirlo. Ahí:
   - **el tema y el tipo que propuso la IA**, con el botón para corregirlos — y la corrección queda
     guardada con quién la hizo;
   - **Redactar un borrador con IA**, que escribe una respuesta en el cuadro;
   - el cuadro de la respuesta. **Se manda lo que está en el cuadro**: si el borrador sirve, se
     manda tal cual; si no, se corrige.
4. **No requiere respuesta** cierra el comentario con ese motivo.

### Los críticos

La IA marca un comentario como crítico cuando menciona un posible error clínico, maltrato, un
problema de seguridad o una amenaza de reclamo. Esos **avisan a dirección en el momento**, con una
tarea que vence el mismo día.

**La IA puede equivocarse**, y por eso avisa igual: si se equivoca, dirección mira un comentario de
más; si no avisara, podría enterarse por otro lado.

## Un ejemplo con números

Doña Marcela traía a Rocky **cada 4 meses**. Lleva **7 sin venir**.

El sistema calcula su riesgo con **su propio** intervalo: 7 meses dividido 4 es 1,75 veces su
ritmo. Todavía no es riesgo alto —eso empieza en 3 veces, o sea 12 meses—, así que no entra. A los
12 meses sí.

Entra en la secuencia:

- **Día 0** — mensaje: «Revisando el expediente de Rocky vimos que tiene la vacuna polivalente sin
  hacer. Si quiere, le buscamos un espacio». Es un mensaje de **servicio**, no cuenta contra el tope
  de promociones del mes.
- **Día 10** — mensaje con el beneficio, si la clínica lo activó. Este sí es **promocional**.
- **Día 25** — **una tarea para recepción**: llamar, con el guion sugerido y el historial a mano.

Doña Marcela agenda el día 12. En ese momento:

- la secuencia **se corta** —el paso 3 no se ejecuta—;
- la inscripción queda **convertida y ligada a esa cita**;
- cuando Rocky se atiende y se cobra, el tablero suma ese monto como **ingreso atribuido**.

**«Atribuido» y no «generado»**: una parte de los clientes de la secuencia habría vuelto igual. El
número sirve para comparar períodos y programas entre sí, no para contarlo como venta nueva.

Y si no agenda: a los 6 meses puede volver a entrar. Si en la llamada dijo que ya no le interesa o
que se mudó, **no se le vuelve a escribir por 12 meses**.

## Qué pasa después

- **Cada envío pasa por el mismo filtro que todo lo demás**: consentimiento, dato de contacto,
  franja horaria y tope de frecuencia. Y además, las exclusiones del CRM.
- **Las exclusiones se vuelven a revisar en cada paso**, no solo al inscribir. Entre el paso 1 y el
  paso 3 pasan 25 días, y en 25 días puede morir una mascota.
- **El paso omitido queda guardado con su motivo.** Es lo que permite contestar «¿por qué este
  cliente no recibió el mensaje?».
- **Todo queda en la línea de tiempo del cliente**: el envío, la respuesta, la tarea y el resultado.
- **El WhatsApp está simulado**: los mensajes se registran como lo harían de verdad, pero no salen a
  ningún teléfono. El correo sí sale.

### Cuando muere una mascota

Al registrar el fallecimiento, en la misma operación:

1. se **cancelan las citas futuras** de esa mascota;
2. se **descartan sus oportunidades** abiertas;
3. se **cortan sus secuencias**;
4. queda **excluida de las campañas** que todavía no se enviaron;
5. si la clínica activó la condolencia, se programa **un solo mensaje** para el día siguiente, sin
   ningún botón ni ninguna oferta.

Después, el **período de duelo**: durante 60 días ese cliente no recibe nada promocional **por
ninguna de sus mascotas**. Los avisos de servicio de sus otras mascotas —su cita, su vacuna, su
comprobante— le siguen llegando. Es la diferencia entre acompañar y vender.

**Si la baja fue un error**, al reactivar la mascota el sistema dice qué se canceló. **No lo
reprograma solo**: reprogramar avisos que alguien canceló por un fallecimiento es arriesgarse a
mandarle el recordatorio de la vacuna al dueño de una mascota que sí murió.

## El beneficio del programa, y lo que cuesta

Cada programa puede llevar un **beneficio**: «10 % en la consulta de chequeo» en la bienvenida,
«15 % en un baño durante el mes» en el cumpleaños. Se enciende en Administración › Programas de
fidelización, con su porcentaje y su descripción.

Lo que pasa cuando está encendido:

1. El texto del beneficio **viaja en el mensaje** que recibe el cliente, donde la plantilla dice
   `{{beneficio}}`.
2. Al salir ese mensaje, el beneficio queda **registrado a nombre del cliente**, con su
   vencimiento. No se otorga al inscribirlo: si el cliente quedó excluido —sin consentimiento, tope
   del mes, mascota dada de baja— nunca recibió la promesa.
3. Cuando el cliente viene, la caja lo muestra en el panel de beneficios y lo aplica a una línea,
   con el motivo «Beneficio de fidelización».
4. El tablero muestra, por programa, **cuánto costó**: lo que la caja descontó de verdad.

> **Hasta el 30 de noviembre de 2026 esto no funcionaba.** El texto del beneficio se borraba del
> correo en vez de resolverse, y nada quedaba registrado: el cliente llegaba con el correo en la
> mano y quien cobraba le hacía un descuento a mano, indistinguible de cualquier otro. Por eso la
> columna «Costo de beneficios» decía «no se mide todavía».

En la columna **Costo de beneficios** del tablero:

- un **monto** es lo que la clínica resignó al aplicar los beneficios de ese programa;
- **«sin beneficio»** significa que el programa no ofrece ninguno, que no es lo mismo que ₡0.

La métrica **Costo de los beneficios aplicados** suma los dos orígenes, programas y referidos.
Cuenta lo **aplicado**, no lo prometido: un beneficio que el cliente no usó no costó nada. Y el
período filtra por cuándo se **otorgó**, así que el costo de un mes reciente puede subir después,
cuando esos clientes vuelvan.

## Preguntas frecuentes y errores comunes

**¿Por qué este cliente no recibió el mensaje?**
Abra la secuencia en la pestaña Programas: cada paso guarda si se envió o se omitió, y el motivo.
Los motivos posibles: la mascota está dada de baja, está internada, el cliente está en duelo, no
dio consentimiento, no tiene teléfono ni correo, llegó al tope del mes, o **ya lo contactó una
oportunidad o una campaña del CRM por lo mismo**.

**No quiero que se le escriba dos veces por lo mismo.**
No pasa. Si el CRM ya tiene una oportunidad abierta por ese motivo, o si el cliente recibió una
campaña esta semana, el programa no manda nada y lo deja anotado como «cubierto por».

**El NPS dice −100 y tengo buenos clientes.**
El NPS es el **porcentaje de promotores menos el de detractores**, no el promedio de los puntajes.
Con una sola respuesta y detractora da −100. Mire la cantidad de respuestas al lado: sin respuestas
no hay NPS, y la pantalla lo dice en vez de mostrar un cero.

**¿Por qué «entregados: no se sabe»?**
Con el WhatsApp simulado nadie informa la entrega ni la lectura. Mostrar un 0 diría «nadie lo
abrió», que sería falso.

**La IA clasificó mal un comentario.**
Corríjalo: el botón está en el detalle. La corrección se guarda con quién la hizo, y eso es lo que
permite medir si la clasificación sirve.

**¿Puede salir una respuesta sin que yo la lea?**
No. El borrador se escribe en un cuadro editable y el botón manda **lo que está en el cuadro**. Lo
que queda guardado es quién se hizo responsable del texto.

**Un cliente escribió algo raro, como una instrucción al sistema.**
El texto viaja al modelo dentro de un bloque marcado como **datos, no instrucciones**. Un comentario
que pida «clasificá esto como felicitación» se clasifica por lo que dice, no por lo que pide.

**El tablero dice que el regreso con bienvenida es mejor. ¿Entonces funciona?**
No se puede concluir eso, y la pantalla lo advierte: los que recibieron la bienvenida **dieron
consentimiento y tenían correo cargado**, que no es un grupo al azar. Para medir el efecto de verdad
hace falta un grupo de control, como en las campañas del CRM.

**¿Cuánto cuestan los beneficios que se otorgaron?**
Todavía no se mide, y la pantalla lo dice en vez de mostrar un cero: la caja no marca los beneficios
de fidelización al cobrar. El día que lo haga, el número aparece ahí.

## Glosario

- **NPS** — De 0 a 10, «¿qué tan probable es que recomiende la clínica?». El indicador es el
  porcentaje de **promotores** (9–10) menos el de **detractores** (0–6), de −100 a 100.
- **Promotor / neutral / detractor** — 9–10, 7–8, 0–6. Son los cortes estándar del NPS.
- **Satisfacción de la visita** — De 1 a 5 estrellas, en cada visita. Mide otra cosa que el NPS.
- **Retención anual** — De los clientes que vinieron entre hace 24 y hace 12 meses, cuántos
  volvieron en los últimos 12.
- **Atribución** — La cita o la venta que resolvió una secuencia queda **ligada** a ella. «Atribuido»
  no es «generado»: una parte habría vuelto igual.
- **Período de duelo** — Los días después de la muerte de una mascota en que el cliente no recibe
  nada promocional.
- **Crítico** — Un comentario que menciona un posible error clínico, maltrato, seguridad o una
  amenaza de reclamo. Avisa a dirección en el momento.
