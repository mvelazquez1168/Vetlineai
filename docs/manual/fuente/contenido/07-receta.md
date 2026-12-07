---
id: receta
titulo: Receta y validación con IA
icono: clinico
resumen: Recetar desde el catálogo, calcular la dosis por kilo y pedirle a la IA una segunda lectura.
bajada: La receta se arma dentro de la atención, calcula sola las dosis por kilo y se puede dar a revisar contra el expediente antes de firmarla.
origen: sistema
modulo: expediente
---

## Para qué sirve

La [[receta]] es lo que el médico indica que el paciente debe tomar. Se arma **dentro de la
[[atención]]** y se firma cuando la atención se cierra: no es un documento aparte que alguien
tenga que acordarse de emitir.

Hace tres cosas que ahorran errores:

- **Calcula la [[dosis por kilo]]** con el peso del paciente, y muestra la cuenta completa, no solo el
  resultado.
- **Decide si el medicamento sale de la clínica o no**: lo que se [[dispensar|dispensa]] genera su
  [[cargo]] y descuenta [[existencia]]; lo que no, es solo la indicación para que el cliente lo
  compre afuera.
- **Se puede dar a revisar con IA** contra el expediente del paciente, antes de firmarla.

**Quién lo usa.** Solo el médico. Es la única persona que puede emitir una receta.

## Antes de empezar

:::antes
- Una [atención abierta](cap:expediente#abrir-la-atencion). La receta vive adentro.
- Un **peso** del paciente, si va a usar dosis por kilo. El panel dice con cuál está calculando y
  de cuándo es.
- Los medicamentos en el [catálogo](cap:puesta-en-marcha#8-los-productos-y-las-bodegas), si quiere
  elegirlos de ahí en vez de escribirlos a mano.
:::

## La pantalla

{{captura receta-panel | El panel **Receta**, con {{tecla Alt+R}} desde la atención.}}

Arriba de todo, el panel dice con qué peso está calculando y de cuándo es: «Las dosis por kilo se
calculan con 32.4 kg (de la visita anterior, hace 3 días). La receta se firma al cerrar la
atención».

{{partes
1. **Revisión con IA**, con el botón **Validar con IA**. Es opcional.
2. **Del inventario** / **Texto libre**: de dónde sale el medicamento.
3. **Medicamento**: el buscador, por nombre, código, principio activo o código de barras. Desde dos
   letras. **También sirve el lector de código de barras: apunte y dispare.**
4. **Dosis**, **Unidad**, **Vía**, **Frecuencia** y **Duración**.
5. Las dos casillas: **La dosis es por kilo** y **Se dispensa en la clínica**.
6. **Agregar a la receta**, y debajo **Repetir una receta anterior**.
}}

## Cómo se hace cada cosa

### Recetar un medicamento del inventario

:::pasos
1. Con la atención abierta, presione {{tecla Alt+R}} o el botón **Receta**.
2. Deje la pestaña **Del inventario** y escriba en **Medicamento**.
   > La lista muestra las coincidencias con su [[presentación]], cuánta [[existencia]] hay y a qué
   > [[precio]]. Las que no tienen [[tipo clínico]] cargado salen marcadas **SIN CLASIFICAR**.
3. Elija el medicamento.
   > El buscador se reemplaza por el nombre elegido y un **Elegir otro** al lado.
4. Escriba la **Dosis** y elija la **Unidad**, la **Vía**, la **Frecuencia** y la **Duración**.
5. Marque **La dosis es por kilo** si corresponde.
   > El sistema multiplica por el peso y muestra la cuenta: «15 mg/kg × 32,4 kg = 486 mg».
6. Marque **Se dispensa en la clínica** si el medicamento se entrega acá.
   > Si la deja sin marcar, la línea sale con **SE COMPRA AFUERA**.
7. **Agregar a la receta**.
   > La línea aparece arriba, con la indicación ya redactada: «Amoxicilina 500 mg comprimidos: 486
   > mg, cada 12 horas, por 7 días, vía oral». **Quitar** la saca.
8. Repita para cada medicamento y presione **Listo**.
:::

{{captura receta-linea-cargada | Una línea cargada, con la cuenta de la dosis por kilo a la vista.}}

:::consejo
**Repetir una receta anterior** copia las líneas de una receta vieja del mismo paciente y
**recalcula las dosis por kilo con el peso de hoy**. Es lo que conviene usar en un tratamiento
crónico, en vez de volver a escribirlo.
:::

### Recetar algo que no está en el catálogo

Use la pestaña **Texto libre** y escriba el medicamento a mano. Sirve para lo que el cliente compra
en una farmacia humana.

:::importante
Una línea de texto libre **no descuenta inventario, no genera cargo y no se puede
[[dispensar]]**, porque el sistema no sabe qué producto es. Y, como se ve más abajo, tampoco puede
comprobar el grupo farmacológico contra las alergias del paciente.
:::

### Pedirle una segunda lectura a la IA

{{captura receta-validacion-ia | La revisión con IA sobre un paciente con la creatinina alta.}}

:::pasos
1. Con al menos una línea cargada, presione **Validar con IA**.
   > Mientras no haya ninguna línea, el botón está apagado y al pasar el cursor dice «Agregue al
   > menos una línea a la receta».
2. Espere la revisión.
   > El panel resume lo encontrado: «Se identificaron 5 observación(es): 4 crítica(s) y 1 de
   > precaución», y las agrupa en **CRÍTICO** y **PRECAUCIÓN**.
3. Lea cada observación. Cada una trae **tres cosas**: a qué línea de la receta se refiere, qué
   encontró, y **De dónde sale** — el dato exacto del expediente en que se basa.
4. **Marcar como revisada** en las que ya miró.
5. Siga editando la receta si hace falta, y vuelva a pedirla con **Revisar otra vez**.
:::

:::importante
La revisión es **opcional y advisoria**, y el panel lo dice con todas las letras: **«no aprueba, no
rechaza y no cambia nada de lo escrito»**. La receta es del médico. La IA no bloquea nada ni
modifica una dosis.
:::

:::consejo
Lo que hace útil esta revisión es el **De dónde sale**. Cuando avisa que la creatinina está alta,
muestra el laboratorio, la fecha y el valor con su rango: «Laboratorio del 2026-11-26 (química):
Creatinina: 2.9000 mg/dL [ref. 0.5000–1.5000] ← alto». No hay que creerle: se puede ir a mirar.
:::

### Cuando el sistema avisa que no pudo comprobar algo

Si el producto del catálogo **no tiene un medicamento ligado**, el panel lo dice arriba, en
amarillo, antes de que nadie pregunte:

> **El aviso por grupo farmacológico no se pudo comprobar.** Amoxicilina 500 mg comprimidos — Caja
> de 20 tabletas — sin medicamento ligado en el catálogo, el sistema no sabe a qué grupo
> pertenece. Las alergias por sustancia sí se revisaron.

Es importante entender qué significa, porque es la diferencia entre dos revisiones:

| | Qué compara | Cuándo funciona |
|---|---|---|
| **Alergia por sustancia** | El principio activo exacto contra las alergias del paciente | Siempre |
| **Alergia por grupo farmacológico** | La familia del medicamento —penicilinas, cefalosporinas— contra las alergias | Solo si el producto tiene un medicamento ligado en el catálogo |

Un paciente alérgico **a las penicilinas** al que se le receta amoxicilina solo se detecta por
grupo. Si el aviso amarillo aparece, esa comprobación **no se hizo** y hay que mirarla a mano.

:::consejo
Se arregla una sola vez y para siempre: ligue el producto a su medicamento en el
[catálogo de inventario](cap:inventario?). Los productos sin ligar se juntan en **Administración ›
Calidad de datos**.
:::

### Entregar la receta

Con la receta armada, el panel ofrece tres cosas:

- **Imprimir**: la receta en papel, para el dueño.
- **Enviar al propietario**: le llega por correo.
- **Listo**: cierra el panel. La receta queda en la atención y **se firma al cerrarla**.

## Cada campo

| Campo | Qué es | ¿Obligatorio? | Ejemplo | Si se deja vacío o se equivoca |
|---|---|---|---|---|
| Medicamento | Qué se receta | Sí | Amoxicilina 500 mg comprimidos | Sin medicamento, **Agregar a la receta** no se habilita |
| Dosis | Cuánto | Sí | 15 | Sin dosis no se puede agregar la línea |
| Unidad | mg, ml, tableta, cápsula, gota, UI, aplicación | Sí | mg | Viene en **mg** |
| Vía | Por dónde | Sí | Oral | Viene en **Oral** |
| Frecuencia | Cada cuánto. De cada 4 horas a una vez por semana, dosis única o según necesidad | Sí | Cada 12 horas | Viene en **Cada 12 horas** |
| Duración + Unidad | Por cuánto tiempo | Sí | 7 días | Viene con **7 días** |
| La dosis es por kilo | Multiplica por el peso del paciente | No | marcada | Sin marcar, la dosis es la total |
| Se dispensa en la clínica | Genera el [[cargo]] y descuenta [[existencia]] | No | marcada | Sin marcar, la línea sale **SE COMPRA AFUERA** |

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Agregue al menos una línea a la receta» (al pasar el cursor por **Validar con IA**) | La receta está vacía | Cargue una línea primero |
| «El aviso por grupo farmacológico no se pudo comprobar» | El producto no tiene medicamento ligado | Lígelo en el catálogo. Mientras tanto, revise el grupo a mano |
| «Las dosis por kilo se calculan con X kg (de la visita anterior, hace N días)» | Todavía no cargó el peso de hoy | Cargue el peso en el **Objetivo** de la atención y la cuenta se rehace |
| «Es opcional y advisoria: no aprueba, no rechaza y no cambia nada de lo escrito» | Es la aclaración fija de la revisión con IA | No es un error |

## Preguntas frecuentes

**¿La IA puede cambiar mi receta?**
No. Solo deja observaciones al lado. Lo escrito es suyo y se firma como usted lo dejó.

**¿Consume [crédito de IA](cap:plan#el-credito-de-ia)?**
Sí, como cualquier uso del agente. Por eso es opcional y se pide cuando se quiere.

**¿Puedo recetar sin peso del paciente?**
Sí, con dosis totales. Para dosis por kilo hace falta un peso; el sistema usa el último que tenga y
dice de cuándo es.

**¿Dónde quedan las recetas de un paciente?**
En la pestaña **Prescripciones** de su ficha.

**Receté algo y no apareció en la cuenta del cliente.**
Revise si la línea quedó como **SE COMPRA AFUERA**: solo lo que se [[dispensar|dispensa]] en la
clínica genera [[cargo]].

:::sedes
Lo que se [[dispensar|dispensa]] sale de una [[bodega]] **de la sede donde se está atendiendo**, y
su [[cargo]] entra en la cuenta del cliente para cobrarse en la caja de esa sede.

La receta y el [[expediente]] no cambian: son de la clínica.
:::

:::consejo
Lo que se imprime en cada línea es la **[[posología]]**: cuánto, por dónde, cada
cuánto y por cuántos días. Escrita completa, es lo que evita la llamada del lunes preguntando
«¿cada ocho o cada doce?».
:::

## Relacionado

- [Expediente y atención](cap:expediente)
- [Inventario](cap:inventario?)
- [Medicamentos controlados](cap:controlados?)
- [Clientes y pacientes](cap:pacientes)
