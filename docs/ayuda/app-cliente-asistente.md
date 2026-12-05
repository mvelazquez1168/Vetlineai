# El asistente de la app

## Para qué sirve

Para que un cliente preocupado a las nueve de la noche tenga a quién preguntarle, y para que esa
pregunta llegue a la clínica en vez de perderse en un WhatsApp que nadie leyó.

El asistente **orienta**: dice qué señales vigilar, cuándo conviene traer a la mascota y qué no
hacer mientras tanto. No diagnostica, no receta y no cambia una dosis. Cuando la consulta necesita
a la doctora, lo dice en la primera frase y ofrece las horas libres ahí mismo.

## Cuándo se usa

Cuando la clínica quiere dar una respuesta fuera de hora sin comprometer a nadie a estar
disponible. Si prefiere que no haya ninguna respuesta automática, déjelo apagado: la app funciona
igual, y la entrada ni siquiera aparece.

## Quién puede usarla

- **Encenderlo y poner los límites**: quien pueda configurar la clínica.
- **Leer las conversaciones y marcarlas revisadas**: quien pueda ver el expediente. Las
  conversaciones son parte de la ficha del paciente, no de una bandeja aparte.

## Dónde está

- La clínica: **CRM › App del cliente › El asistente**.
- El cliente: dentro de la ficha de cada mascota, «Consultar al asistente».

## Qué ve el asistente

**Exactamente lo que el cliente ya puede ver en la app, y nada más.** No es una lista que alguien
mantiene: el asistente arma su contexto llamando a las mismas funciones que dibujan las pantallas
del cliente. Los datos de la mascota, sus vacunas y desparasitaciones con el mismo cálculo de la
ficha, su tratamiento en curso y lo que la clínica le publicó.

Lo que está en borrador, retenido o en una nota interna **no llega al modelo**, porque tampoco
llega a la pantalla del cliente. Si mañana una pantalla deja de mostrar algo, el asistente deja de
verlo el mismo día.

## Las urgencias

Hay una lista corta de señales que no admiten espera: convulsiones, dificultad para respirar,
sangrado, intoxicación, no responde, un golpe fuerte, no puede orinar, un parto complicado, el
abdomen hinchado.

Cuando el cliente escribe algo así:

1. el asistente **corta la orientación** —no consulta al modelo, ni siquiera empieza—;
2. muestra el teléfono de la clínica en un botón de llamar;
3. deja una **tarea para recepción**, con lo que el cliente describió.

Esto pasa **a cualquier hora**, aunque el asistente esté fuera de su franja. La tarea se crea
aunque el cliente después no llame: el valor de la tarea es que alguien de la clínica sepa que un
dueño escribió asustado.

> Para que el botón de llamar aparezca, la clínica tiene que tener su **teléfono cargado** en la
> configuración. Sin teléfono el aviso dice «llame a la clínica» y no hay número que tocar.

## Las fotos

Hasta tres por mensaje. Quedan en los **documentos de la mascota**, marcadas como traídas por el
cliente, que es donde la doctora las va a buscar. En la conversación se indica cuántas hay; no se
repiten dentro del modal, para que el expediente siga siendo el único lugar donde están.

## Los límites

- **Interruptor por clínica.** Apagado, la entrada no aparece en la app.
- **Tope diario por cliente**, de 1 a 50 consultas. Se cuenta por mensajes del cliente, no por
  conversaciones: diez conversaciones de un mensaje cuestan lo mismo que una de diez.
- **Franja horaria.** Fuera de ella el asistente no orienta, pero **el mensaje del cliente queda
  guardado** y aparece en la bandeja de sin revisar. Las urgencias contestan igual.
- **Crédito de IA.** Cada conversación consume crédito de la clínica. Sin crédito el asistente
  desaparece de la app; todo lo demás sigue funcionando.

## La bandeja de sin revisar

Lista lo que **todavía nadie miró**, con las urgencias arriba. No es un archivo de todo lo que los
clientes preguntaron: las conversaciones de una mascota se leen en su ficha. Marcar como revisada
guarda quién y cuándo.

## El aviso de la primera vez

Antes del primer mensaje, el cliente acepta un aviso propio: «es una inteligencia artificial:
orienta, pero no reemplaza a la veterinaria». Se acepta una sola vez por cliente, y queda
registrado.

## Qué NO hace

- No diagnostica ni nombra enfermedades.
- No receta, ni medicamentos de humanos ni los de otra mascota.
- No cambia una dosis ni dice que se suspenda un tratamiento.
- No inventa: si no está en lo que el cliente ya puede ver, dice que no lo sabe.
- No agenda por su cuenta. Ofrece las horas que la clínica abrió para reservas en línea, y la cita
  la crea el cliente tocando una, por el mismo camino de la pantalla de reservas.
