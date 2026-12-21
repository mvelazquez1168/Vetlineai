# La toma inicial del inventario y su planilla

## Para qué sirve

Fijar **la existencia de partida** de una bodega: cuánto hay de cada producto el día en que la
clínica empieza a llevar el inventario en el sistema.

Y hacerlo como se hace de verdad: con una **planilla impresa** en la mano, recorriendo los
estantes, y transcribiendo una sola vez al final.

## Cuándo se usa

**Una vez por bodega**, al arrancar. De ahí en adelante se cuenta con las tomas periódicas
(«Conteo total» o «Contar un grupo»), que son otra cosa: miden si lo que dice el sistema sigue
siendo cierto.

La planilla, en cambio, sirve en **cualquier** conteo: inicial o periódico.

## Quién puede usarla

**Abrir la toma y contar**: quien tenga el permiso «Contar en una toma física» —recepción,
farmacia, caja, asistente y el administrador—.

**Cerrarla y aprobar su ajuste**: solo el administrador de la clínica, y **no uno que haya
contado**. Vea
[Contar el inventario: buscar, filtrar y contar por partes](inventario-toma-fisica.md).

## Paso a paso

### Abrir la toma inicial

1. **Inventario** › **Toma física**.
2. Elija la **bodega**.
3. En **Toma inicial de la bodega**, escriba **por qué se hace**. Es obligatorio y queda en el
   historial: «Arranque del inventario en el sistema, enero 2027».
4. **Abrir la toma inicial**.

Al abrirla, la existencia **queda congelada** lote por lote: lo que se venda mientras se cuenta no
va a aparecer como diferencia.

### Contar con la planilla

1. En la tarjeta del conteo abierto, **Descargar la planilla**. Baja un Excel con una fila por
   producto y lote, con lo que dice el sistema y una columna **CONTADO** vacía.
2. Imprímala o llénela en la computadora. **Solo la columna CONTADO.**
3. **No borre ni cambie la columna «ID de la línea»**: es la que dice a qué lote corresponde cada
   fila. Un producto con tres lotes son tres filas distintas, y el código del producto no las
   distingue.
4. **Cargar la planilla llena** y elija el archivo.

El sistema dice cuántas líneas anotó, cuántas quedaron en blanco y **cuáles no pudo leer, con el
número de fila y el motivo**. Nada se adivina: una fila con «como cuatro» en CONTADO se rechaza, no
se convierte en un 4.

> Las líneas que quedan **en blanco no son cero**: quedan sin contar, y el cierre no las toca.

### Cerrar

**Cerrar y pedir el ajuste**, igual que en cualquier conteo: lo hace el administrador, y no quien
contó. Las diferencias de la toma inicial se ajustan con el motivo **«Toma inicial de
inventario»**.

## Un ejemplo con números

La bodega principal tiene 180 líneas entre productos y lotes. Se abre la toma inicial con el motivo
«Arranque del inventario, enero 2027», se baja la planilla y se cuenta en dos tardes.

Al cargarla: **174 anotadas**, **4 en blanco** (cajas que no se encontraron y se van a contar
mañana) y **2 rechazadas** — la fila 38 porque alguien escribió «falta revisar» en CONTADO, y la
fila 91 porque se borró el ID al copiar y pegar. Las dos se corrigen en la planilla y se vuelve a
cargar: solo esas dos filas entran.

Al cerrar, 97 líneas tienen diferencia contra lo que el sistema creía —era de esperar: **arrancaba
de cero o de negativo**, porque las ventas importadas de Digital Vet vinieron sin su inventario—. El
ajuste sale con motivo «Toma inicial de inventario».

## Qué pasa después

- La existencia queda **como se contó**, lote por lote.
- Las diferencias de la toma inicial **no son mermas**: van con su propio motivo y los reportes de
  merma no las cuentan. Es lo que evita que la primera toma aparezca como «la peor merma del año».
- El motivo que se escribió **queda en el historial** del conteo, visible en la lista.
- El ajuste pasa por el **mismo umbral de aprobación** que cualquier otro: si el valor supera el
  umbral de la clínica, espera a un administrador.

## Preguntas frecuentes y errores comunes

**Cargué la planilla y ahora no me deja cerrar el conteo.**
Subir la planilla llena es contar: las líneas quedan con su nombre. Y quien contó no cierra. Que la
cierre otra persona con el permiso.

**No me deja abrir otra toma inicial.**
Porque la existencia de partida **se fija una vez** por bodega. Si la anterior quedó abierta por
error, ciérrela o cancélela; si ya está cerrada, lo que corresponde es un conteo total, no otra
inicial.

**¿Puedo contar en cajas en vez de unidades?**
En la pantalla sí: la columna **Se contó en** deja elegir la presentación y el sistema convierte.
En la planilla **no**: se cuenta en la unidad base, que es la que imprime.

**Cargué la planilla dos veces.**
No pasa nada: cada línea se anota con el último valor que se cargó. Hasta que el conteo se cierre,
lo anotado se puede corregir.

**El archivo no se puede leer.**
Tiene que ser el **.xlsx que bajó esta pantalla**. Si lo abrió y lo guardó como otro formato —.csv,
.xls— el sistema no lo acepta, y lo dice en vez de leer mal.

**La planilla no trae un producto que sé que está en la bodega.**
La planilla trae las líneas del conteo, y el conteo congeló lo que el sistema conocía al abrirlo. Un
producto que el sistema no tenía no está: cárguelo en el catálogo y hágalo entrar con un movimiento
de inventario.
