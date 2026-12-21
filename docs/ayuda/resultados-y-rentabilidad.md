# Cuánto gana la clínica, y con qué

## Para qué sirve

Para contestar dos preguntas que el estado de cuentas del banco no contesta: **cuánto ganó la
clínica este mes** y **cuál de sus líneas de negocio le deja plata**.

La clínica puede facturar más que nunca y ganar menos: basta con que lo que creció sea lo que deja
poco margen. Esta pantalla separa las dos cosas.

Dos palabras, y son las que hay que entender:

- **Costo directo** es lo que le costó a la clínica eso que vendió: el producto que salió del
  inventario, los insumos que consumió el servicio y la comisión del médico. Nada más.
- **Margen de contribución** es el ingreso menos ese costo directo. Es lo que queda para pagar el
  alquiler, la luz, los salarios y, al final, para ganar.

El **resultado operativo** es el margen menos los gastos. Es lo último de la tabla.

## Cuándo se usa

Una vez al mes, cuando se cierra el mes. Y antes de tomar una decisión de precio, de compra o de
contratación.

## Quién puede usarla

| Qué | Permiso | Quién lo tiene por omisión |
|---|---|---|
| Ver el estado de resultados y el IVA | `finanzas.resultados.ver` | Dirección y el contador |
| Ver rentabilidad y márgenes | `finanzas.rentabilidad.ver` **y** «ver costos» | Dirección |
| Cargar el presupuesto | `finanzas.presupuesto.editar` | Dirección |
| Usar el simulador | `finanzas.simulador.usar` | Dirección |

**La rentabilidad pide dos permisos a la vez**, y es a propósito: un margen es un costo mirado
desde otro ángulo, así que quien no puede ver costos tampoco los ve por acá.

## Paso a paso · el estado de resultados

1. **Finanzas › Resultados y rentabilidad**, pestaña **Resultados**.
2. Arriba, el período. Por omisión, el mes en curso.
3. La tabla tiene una fila por línea de negocio y estas columnas:
   - **Ingresos** — clic en el número y se abre la lista de cargos que lo componen, con su cliente
     y su comprobante.
   - **Costo directo.**
   - **Margen de contribución**, en monto y en porcentaje. Si la línea tiene ítems sin costo
     cargado, aparece la etiqueta **«N sin costo»**: ese margen está más alto de lo que es.
   - **Gastos directos** — los gastos que alguien asignó a esa línea en *Finanzas › Gastos*.
   - **Generales repartidos** y **Resultado operativo**, que solo aparecen con el reparto encendido.
4. El interruptor **«Sin repartir / Repartiendo gastos generales»** cambia las dos últimas columnas
   y **no cambia ningún margen**.
5. **Exportar** baja la tabla a Excel o PDF, con las salvedades impresas adentro del archivo.

### El reparto de gastos generales, explicado una vez

El alquiler no es de ninguna línea. Se puede repartir entre todas, y hay tres formas:

| Criterio | Cómo reparte |
|---|---|
| **Por ingresos** | La línea que más factura carga con más. No necesita que nadie cargue nada. |
| **Por horas de agenda** | La línea que más ocupa la agenda carga con más. |
| **Por metros cuadrados** | La línea que ocupa más local carga con más. Hay que cargar los metros. |

**Las tres son defendibles y ninguna es la verdad.** Cambiar el criterio cambia cuál línea *parece*
rentable. Por eso la pantalla muestra con cuál está calculando y, al lado de cada reparto, el
**peso** con que le tocó.

Lo que **no** cambia nunca con el criterio es el margen de contribución. Esa es la cifra con la que
se toman decisiones.

## Paso a paso · la rentabilidad

1. Pestaña **Rentabilidad**. Cinco secciones:
2. **Resumen** — margen por línea, por especialidad y **por médico**, con su participación en el
   margen total y cómo cambió contra el período anterior. Debajo, «por qué cambió el margen»: si
   fue por volumen, por margen unitario o por haber vendido otra mezcla de cosas.
3. **Productos y servicios** — el Pareto (qué pocos ítems explican el 80 % del margen), la matriz
   de cuadrantes y la tabla completa con precio, costo y margen unitario.
4. **Erosión y descuentos** — las alertas y lo que costaron los descuentos.
5. **Clientes y equilibrio** — el punto de equilibrio y el margen por cliente.
6. **Sin costo** — la lista de lo que hay que completar.

### La matriz de volumen y margen

Cuatro cajones, y cada uno pide algo distinto. Los nombres son los de la **ingeniería de menú**, la
técnica con la que un restaurante decide qué hacer con cada plato cruzando cuánto se vende con
cuánto deja. Acá la idea es la misma:

| Cuadrante | Qué es | Acción sugerida |
|---|---|---|
| **Estrella** | Se vende mucho y deja buen margen. | **Cuidar**: que no falte, que no baje de calidad y que no se le toque el precio sin pensar. |
| **Caballo de batalla** | Se vende mucho, deja poco. | **Revisar precio o costo**: es lo que sostiene el día, así que un punto de margen acá vale más que en cualquier otro cuadrante. |
| **Enigma** | Deja buen margen, se vende poco. | **Promover**: si se vendiera más, sería una estrella. Averiguar por qué no se vende. |
| **Perro** | Se vende poco y deja poco. | **Evaluar si se mantiene**: a veces hay que tenerlo igual —un medicamento que salva una vida al año— y entonces la decisión es tenerlo a sabiendas. |

Los nombres, la explicación y la acción salen del backend y son los mismos en la pantalla y en las
respuestas del asesor: no hay dos listas que puedan separarse.

Los cortes son **las medianas del catálogo**, no promedios: un solo producto de volumen enorme
correría el promedio y mandaría a todo el catálogo al cuadrante de «poco volumen».

**Un ítem sin costo cargado no entra en ningún cuadrante.** Se cuenta aparte, porque llamar
«estrella» a algo cuyo costo nadie cargó es el error que esta pantalla existe para no cometer.

### Las dos alertas de erosión

- **«El costo subió»** — la última compra de ese producto salió más cara que la anterior y el
  precio de venta no se movió desde entonces. El margen se comió la diferencia y nadie lo decidió.
- **«Bajo el mínimo»** — un servicio quedó debajo del margen mínimo que la clínica fijó en
  *Administración › Políticas* (20 % por omisión), contando insumos y tiempo.

Lo que alguien marca como revisado no vuelve a avisar **hasta que el costo cambie otra vez**: la
decisión fue sobre el costo que se vio, no sobre el nuevo.

## Un ejemplo con números

En junio, la clínica de doña Marcela:

| Línea | Ingresos | Costo directo | Margen |
|---|---|---|---|
| Cirugía | ₡120 000 | ₡8 000 | ₡112 000 (93 %) |
| Pet shop | ₡17 400 | ₡12 000 | ₡5 400 (31 %) |
| Consulta | ₡100 000 | sin costo | — |

Los ₡8 000 de la cirugía **son sus insumos**: la receta de la castración lleva dos frascos que
cuestan ₡2 000 cada uno, dos castraciones son ₡8 000. Antes de esta pantalla ese costo existía en el
inventario y no llegaba al margen, así que la cirugía aparecía con el **100 % de margen**, que es
imposible.

La consulta dice «sin costo» porque **nadie le cargó la receta de insumos**. No dice 100 %: dice que
falta el dato, con el botón para completarlo.

Los gastos del mes fueron ₡100 000 de alquiler (general) y ₡20 000 de esterilización de instrumental
(directo de cirugía). Sin repartir, el resultado operativo de la clínica es:

₡117 400 de margen − ₡20 000 − ₡100 000 = **−₡2 600**. La clínica perdió ₡2 600 en junio, aunque la
cirugía dejara el 93 %.

Y con el reparto encendido **por ingresos**, al pet shop le toca el 7 % del alquiler (₡7 300) y a la
cirugía el 50 % (₡50 400). Con el criterio **por metros**, donde la cirugía ocupa el quirófano
entero, a la cirugía le toca el 36 % y al pet shop el 18 %. **El margen de las dos líneas es
exactamente el mismo en los dos casos.**

## Qué pasa después

- **Nada de lo que se ve acá se escribe.** Finanzas consolida, no recaptura: cada cifra sale de los
  cargos, los movimientos de inventario, los gastos y los comprobantes que ya existen. Cambiar un
  número de acá es imposible; se cambia su origen.
- **Es un estado de resultados de gestión**, no un estado financiero: no lleva depreciación ni
  provisiones, y no reemplaza al del contador.
- Las exportaciones llevan las salvedades **impresas adentro**: un Excel que se manda por correo
  pierde la pantalla que lo explicaba.

## Preguntas frecuentes y errores comunes

**El margen de la cirugía cambió desde el mes pasado y no cambiamos nada.**
Si antes mostraba un margen más alto, lo que cambió es que ahora el costo de los insumos del
servicio y la comisión del médico **sí** se cuentan. El número de antes estaba de más.

**¿Por qué hay ítems «sin costo» si yo cargué el precio?**
El precio es lo que cobra; el costo es lo que le cuesta. Un producto necesita su costo de compra
—entra con la compra— y un servicio necesita su **receta de insumos**. La lista de «Sin costo» dice
cuál de las dos cosas falta en cada caso.

**Actualicé la lista de costos y los márgenes de meses pasados no cambiaron. ¿Está bien?**
Sí, y es a propósito. **El costo de cada línea se guarda el día de la venta** y no se vuelve a
calcular: lo que costó en octubre es lo que costó en octubre. Si el costo de un producto cambia
hoy, eso se ve en las ventas de hoy en adelante. Antes del 20 de diciembre de 2026 no era así —el
reporte usaba el costo del catálogo en ese momento— y un cambio de lista reescribía la historia.

**Las ventas anteriores al 20 de diciembre de 2026 aparecen «sin costo».**
También es a propósito: no se les cargó un costo hacia atrás, porque sería escribir un número que
nadie midió ese día. Quedan en la lista de «Sin costo», que es lo que son.

**Cambié el criterio de reparto y una línea pasó de ganar a perder. ¿Cuál es la verdad?**
Las dos, y por eso la cifra para decidir es el margen de contribución, que no se mueve. El
resultado después del reparto sirve para otra conversación: cuánto del local justifica cada línea.

**El resultado operativo de una línea dice «— antes del reparto».**
Es con el reparto apagado. Sin decidir qué parte del alquiler le toca, una línea **no tiene**
resultado operativo, y poner el margen en su lugar sería decir que el alquiler no existe.

**Un médico aparece con «Sin médico registrado».**
Son cargos donde nadie quedó como quien los realizó. Se arregla al cobrar, eligiendo el médico en
el cargo.

**La suma de los márgenes no cuadra con el dashboard.**
Tiene que cuadrar: el dashboard y esta pantalla usan **la misma función**. Si no cuadra, es un
defecto y hay que reportarlo.

## Glosario

- **Costo directo** — Lo que costó lo que se vendió: producto del inventario, insumos del servicio y
  comisión aprobada. No incluye alquiler, luz ni salarios.
- **Margen de contribución** — Ingresos menos costo directo. La medida principal de todo este
  módulo.
- **Gasto directo de una línea** — Un gasto que alguien asignó a esa línea al registrarlo.
- **Gasto general** — Un gasto que no es de ninguna línea: alquiler, luz, contabilidad.
- **Resultado operativo** — Margen menos gastos. Con el reparto, por línea; sin él, solo de toda la
  clínica.
- **Erosión de margen** — Que el margen baje sin que nadie lo haya decidido, porque subió un costo
  y el precio quedó igual.
- **Punto de equilibrio** — Cuánto hay que facturar en el mes para que el resultado sea cero.
- **Sin costo** — Un ítem que se vendió y cuyo costo no está cargado. Su margen es desconocido, no
  del 100 %.
