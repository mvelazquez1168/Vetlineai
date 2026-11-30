# El simulador: ¿qué pasaría si…?

## Para qué sirve

Para probar una decisión **antes** de tomarla, con los números de la propia clínica:

- ¿qué pasa si sube un 8 % el costo del alimento?
- ¿y si subo un 5 % el precio de las vacunas?
- ¿cuántas consultas más necesito para pagar un médico nuevo?
- ¿me alcanza la agenda para ese volumen?

El simulador **no adivina el futuro**. Toma lo que pasó en un período, aplica los cambios que usted
le pide y muestra la cuenta. Todo lo que supone, lo dice.

## Cuándo se usa

Antes de mover un precio, antes de contratar, antes de aceptar un aumento de un proveedor y cuando
hay que elegir entre dos caminos.

## Quién puede usarlo

| Qué | Permiso | Quién lo tiene por omisión |
|---|---|---|
| Correr escenarios | `finanzas.simulador.usar` | Dirección |

No cambia ningún dato de la clínica, pero muestra costos y márgenes, y por eso lleva permiso.

## Paso a paso

1. **Finanzas › Resultados y rentabilidad**, pestaña **Simulador**.
2. Arriba, **la base**: lo que pasó en el período elegido. Ingresos, costos fijos, cuántos ítems y
   cuántos minutos de agenda hay.
3. **Agregue palancas.** Cada una dice sobre qué actúa: toda la clínica, una línea o un ítem.

| Palanca | Qué cambia | Ejemplo |
|---|---|---|
| **Volumen** | Cuántas unidades se venden. | «castraciones −10 %» |
| **Precio** | El precio de venta. | «vacunas +5 %» |
| **Costo de un insumo** | El costo variable unitario. | «alimento +8 %» |
| **Costo fijo** | Un gasto fijo nuevo, o uno que se elimina (en negativo). | «médico nuevo: ₡1 000 000» |
| **Capacidad** | Minutos de agenda disponibles. | «una sala más: +2 400 minutos» |
| **Mezcla** | Mueve volumen de un ítem a otro. | «el 20 % de las consultas pasa a castración» |

4. **Correr el escenario.** Abajo aparecen: antes y después, la cascada del resultado, el tornado de
   sensibilidad, el punto de equilibrio y el aviso de capacidad.
5. **Guárdelo con un nombre** para poder compararlo con otro más tarde, y para volver a cargar sus
   palancas.

### Sin palancas, la base

Un escenario sin palancas devuelve **exactamente** la base. Es la forma de comprobar que el
simulador no está inventando nada: si los dos números no coinciden, hay un defecto.

### El orden importa, y está fijado

Las palancas se aplican siempre en este orden: **mezcla, volumen, precio, costo variable, costos
fijos y arrastre**. «+10 % de volumen» y «mover el 20 % de A a B» no dan lo mismo en un orden que en
el otro, y sin un orden escrito dos personas con las mismas palancas llegarían a dos números.

### Lo que el simulador NO hace

- **No modela la reacción del cliente.** Subir el precio un 20 % no baja el volumen por sí solo: la
  elasticidad de esta clínica no está medida, y suponerla sería inventar el número más importante
  del escenario. Si usted cree que va a vender menos, **póngalo con la palanca de volumen**: así el
  supuesto es suyo y queda escrito en el escenario.
- **No modela la competencia, el clima ni la economía.**
- **El arrastre entre líneas solo se aplica si está medido.** Si el análisis del 13 midió que los
  clientes que usan una línea gastan más en otra, aparece un interruptor para aplicarlo, con su
  valor y su evidencia. Está apagado por omisión y se puede apagar siempre: es un supuesto.

### El tornado de sensibilidad

Mueve **una** palanca a la vez, un ±10 %, y ordena las barras por cuánto mueven el resultado.
Contesta «¿a qué le tengo que prestar atención?». La barra más larga es la respuesta.

### La capacidad

Si el volumen del escenario no entra en la agenda del período, el aviso dice **cuántas horas-sala
faltan** — no dice «no se puede». El número sirve para dimensionar: dos horas-sala se resuelven con
un turno; doscientas, no.

La capacidad disponible es el horario de la clínica multiplicado por sus salas activas. Es un techo
generoso: ninguna clínica llena todas sus salas todas las horas.

## Un ejemplo con números

Doña Marcela quiere contratar un médico que le cuesta **₡1 000 000 por mes**.

Pregunta inversa: elige **Consulta general** y escribe ₡1 000 000. La respuesta:

> 50 unidades más de «Consulta general». Cada una deja ₡20 000 de margen, así que 50 × ₡20 000 cubre
> el costo nuevo. Hoy se hacen 5.
>
> Ocupan 1 500 minutos de agenda y hay 12 030 libres en un período como éste.

Cincuenta consultas más por mes, cuando hoy hace cinco. El número sirve igual: dice que la decisión
no se paga con un poquito más de consultas.

Y el escenario del aumento del proveedor: **alimento +8 %** y **vacunas +5 %** de precio.

| | Base | Escenario |
|---|---|---|
| Ingresos | ₡246 400 | ₡247 400 |
| Costo variable | ₡20 000 | ₡20 960 |
| Margen | ₡226 400 | ₡226 440 |
| Resultado operativo | ₡106 400 | ₡106 440 |

El aumento del alimento se come ₡960 y el precio de las vacunas recupera ₡1 000. Queda casi igual, y
eso **es** la respuesta: el aumento del proveedor no se arregla con las vacunas.

## Qué pasa después

- **Nada se modifica en la clínica.** Un escenario es una pregunta, no una orden.
- **Lo que se guarda es la pregunta**, no la respuesta: la base y las palancas. Al abrir un
  escenario guardado se recalcula con los datos de hoy, así que un escenario de marzo no muestra
  para siempre números de marzo sin decir con qué se hicieron.
- Al pie de cada corrida están **los supuestos y las advertencias** de ese escenario.

## Preguntas frecuentes y errores comunes

**Le subí el costo a un producto y no cambió nada.**
Ese producto no tiene costo cargado: su costo es cero y un porcentaje de cero es cero. El escenario
lo advierte. Cárguele el costo primero.

**El resultado sube cuando subo el precio. ¿Tan fácil es?**
No: el simulador está suponiendo que vende lo mismo. Agregue una palanca de volumen con la caída
que espera y vuelva a correrlo. El número que importa es el de los dos cambios juntos.

**¿Por qué el punto de equilibrio del escenario es distinto del de la pestaña de rentabilidad?**
Porque el margen porcentual cambió con las palancas. El de rentabilidad es el de hoy; el del
escenario, el del escenario.

**Guardé dos escenarios y quiero verlos lado a lado.**
Cargue las palancas de uno, córralo y anote el resultado; después cargue el otro. La lista de
escenarios guardados queda abajo con la fecha de cada uno.

**La base dice que no hay ventas.**
El período elegido no tiene cargos. Cambie las fechas de arriba.

## Glosario

- **Base** — Lo que pasó en el período elegido: volúmenes, precios, costos variables y costos fijos.
- **Palanca** — Un cambio que se le pide al escenario. Se combinan.
- **Costo variable unitario** — Lo que cuesta cada unidad vendida.
- **Cascada** — El camino del resultado de la base al del escenario, paso por paso.
- **Tornado** — El gráfico que ordena las palancas por cuánto mueven el resultado.
- **Arrastre** — Que usar una línea haga gastar más en otra. Solo se aplica si el análisis del 13 lo
  midió, y es un supuesto.
- **Hora-sala** — Una hora de una sala. La unidad en que se mide la capacidad que falta.
- **Pregunta inversa** — Al revés que un escenario: en vez de «¿qué pasa si…?», «¿cuánto necesito
  para…?».
