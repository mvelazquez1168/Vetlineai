# El historial que vino del sistema anterior

## Para qué sirve

Que la clínica no empiece de cero. Las consultas, las ventas, las vacunas, los estudios y los
tratamientos de los años anteriores quedan dentro de Vetline, en el mismo lugar donde están los
nuevos.

## Cuándo se usa

No se «usa»: ya está ahí. Esta página explica **qué se puede confiar y qué hay que revisar**.

## Quién puede usarla

Todo el equipo ve el historial como cualquier otro dato. Las colas de revisión las trabaja quien
administra la clínica.

## Paso a paso

### Reconocer lo importado

En la ficha del cliente y en la del paciente hay una línea discreta: **«Importado de Digital Vet»**
con la fecha. Si una mascota tenía otro número de expediente, la ficha muestra **Antes N.º …**.

### Las consultas de antes

Están en la línea de tiempo del expediente, con su fecha real. Son de **solo lectura**: se pueden
leer, no editar. Traen el motivo, el detalle, el diagnóstico, el plan de tratamiento y las
recomendaciones **tal como los escribió el médico**, sin interpretar.

Cuando el médico de esa consulta ya no tiene usuario en Vetline, su nombre aparece igual.

### Las vacunas y las desparasitaciones

Digital Vet no las guardaba como tales. Se reconstruyeron cruzando dos cosas: **la venta** —que
dice qué producto y qué día— y **el texto de la consulta** —que dice a cuál mascota—. Cada una
queda con su nivel de confianza:

| Cómo quedó | Qué significa | Qué hacer |
|---|---|---|
| **Confirmada** | La venta y la consulta coinciden, o el cliente tiene una sola mascota | Nada |
| **Probable** | Solo lo menciona la consulta, sin venta detrás | Confirmarlo en la próxima visita |
| **Por asignar** | Hay venta, pero el cliente tiene varias mascotas | Elegir la mascota en Calidad de datos |

**Solo importa la última de cada tipo por mascota**: es la que fija el próximo vencimiento. Lo
anterior ya está superado y no hace falta revisarlo.

### Los estudios de laboratorio

Aparecen en la pestaña de laboratorio con la marca **«Importado de Digital Vet, sin valores»**.

Eso no es una falla de la importación: Digital Vet guardaba **qué** estudio se hizo y qué concluyó
el médico, no los números. Las gráficas de evolución de cada analito **empiezan con los estudios
nuevos**. Si la clínica conserva los PDF de laboratorio, se pueden subir después y Vetline extrae
los valores con su fecha original.

### Los tratamientos

El plan de tratamiento completo está dentro de cada consulta, tal cual. Además, cuando la consulta
traía todo —medicamento, dosis, frecuencia y duración en la misma línea— se armó una **receta
histórica**. Esas recetas **nunca están activas**: no generan recordatorios de dosis ni aparecen
como tratamiento en curso.

### Las condiciones crónicas

Las patologías permanentes pasaron a la lista de problemas del paciente, marcadas **«por
confirmar»**. Conviene revisarlas en la próxima visita: una condición registrada hace años puede
haberse resuelto.

## Qué NO hace

- **Las ventas importadas no movieron inventario, no pasaron por caja y no emitieron
  comprobantes.** Están para que el CRM, los reportes y la estacionalidad tengan con qué trabajar.
  No aparecen en el arqueo de ningún día.
- **Los vencimientos ya pasados no generan avisos.** Solo los que vencen después de la importación,
  y únicamente cuando la clínica encienda ese correo.
- **El libro de medicamentos controlados no se alimenta de la importación.** Lo histórico es un
  antecedente clínico; el registro legal empieza con lo que se registre en Vetline.

## Lo que conviene saber

**Lo que la importación no entendió no se inventó.** Una frase como «pendiente: vacuna de rabia»
**no** se cargó como aplicada: cargarla dejaría a una mascota sin proteger con el sistema diciendo
que está al día. Ante la duda, falta el dato y alguien lo agrega; nunca al revés.

**La clasificación de los productos la decide la clínica.** Qué ítem de venta es una vacuna, cuál
un desparasitante y cuál un estudio se propuso con reglas y se puede corregir. Una corrección no se
deshace si la importación se vuelve a correr.

## Si algo sale mal

**Una mascota tiene una vacuna que no le aplicaron.**
Se borra desde su expediente. Pasa cuando el cliente tiene varias mascotas y la importación eligió
mal; si eso se repite, avise para revisar el cruce.

**Falta una vacuna que sí se aplicó.**
Se agrega desde la atención, como cualquier otra. Lo más probable es que la consulta de ese día no
la mencionara y la venta no existiera —una cortesía, o un producto que trajo el cliente—.

**Un estudio aparece sin resultados.**
Es lo esperado: ver arriba. La conclusión del médico, si la escribió, está en la observación.

**Una consulta antigua no se puede editar.**
Es a propósito: lo importado es de solo lectura. Lo que haya que corregir se escribe en la atención
de hoy, que es donde queda con fecha y con firma.
