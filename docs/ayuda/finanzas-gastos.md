# Los gastos de la clínica

## Para qué sirve

Saber en qué se gastó el mes: el alquiler, la luz, la planilla, el laboratorio externo. Y que el
contador pueda distinguir lo que tiene factura de lo que no.

## Cuándo se usa

Cuando llega un recibo que **no es inventario**, y una vez al mes para los gastos fijos.

## Quién puede usarla

Ver, el administrador y el contador. Registrar, quien tenga el permiso *Registrar gastos y pagos a
proveedores*.

## Las dos maneras de registrar un gasto

| Caso | Camino | Qué hay que escribir |
|---|---|---|
| **Tiene comprobante electrónico** (luz, internet, mantenimiento, publicidad) | *Facturación › Recibidos* › **Registrar como gasto** | Solo la **categoría** |
| **No tiene comprobante** (planilla, pago a una persona física) | *Finanzas › Gastos* › **Registrar un gasto** | Fecha, categoría, descripción y monto |

En el primer caso **no se retipea nada**: el monto, la fecha, el emisor y el número salen del
comprobante que ya está en la bandeja. Y la **categoría se sugiere** con la del último gasto de ese
proveedor: el segundo recibo de la luz ya viene clasificado.

El segundo caso queda marcado **sin comprobante**, que es el dato que el contador necesita: eso no
se puede deducir.

## Los gastos fijos: el alquiler, la planilla, la póliza

Un **gasto recurrente** no es un gasto: es la instrucción de que cada vez que toque aparezca
uno. El alquiler todos los meses, el mantenimiento del equipo cada tres, la póliza una vez al
año.

### Anotar uno, desde el gasto que se está registrando

Lo más corto: al **registrar un gasto**, marque **«Repetir: este gasto vuelve todos los meses»** y
elija cada cuánto (todos los meses, cada tres, una vez al año). Con eso queda anotado, sin tener
que escribirlo de nuevo en otra parte:

- se repite **el día de la fecha del gasto**, con ese mismo monto como estimado;
- el gasto que acaba de registrar **ya cuenta como el de su mes**, así que «Generar los
  recurrentes del mes» no lo duplica;
- una póliza anual pagada en marzo queda anclada **en marzo**, no en enero;
- después se edita, se pausa o se borra en **Gastos recurrentes**, como cualquier otro.

### Anotar uno aparte

1. *Finanzas › Gastos* › **Gastos recurrentes**.
2. **+ Nuevo recurrente**.
3. Categoría, descripción y **monto estimado** —lo que se espera pagar, no hace falta que sea
   exacto—.
4. **Repetir**: todos los meses, cada tres meses o una vez al año.
5. Si no es mensual, **en qué mes**. En «cada tres meses» ese mes arranca el ciclo: febrero
   significa febrero, mayo, agosto y noviembre.
6. **Qué día del mes**.
7. Antes de guardar, la pantalla dice en palabras lo que va a quedar: *«una vez al año, el 10
   de marzo»*. Si eso no es lo que quería, cámbielo ahí mismo.

La lista muestra, para cada uno, cuándo le toca **la próxima vez**.

### Generar los del mes

1. *Finanzas › Gastos* › **Generar los recurrentes del mes**.
2. Genera los que **tocan en este mes**: el mensual siempre, el trimestral y el anual solo
   cuando les toca. Cada uno nace como gasto **estimado** con el monto esperado.
3. Cuando llega el comprobante real, en ese gasto: **Conciliar**, y se ajusta el monto.

**No nace un segundo gasto.** Es el punto: sin esa conciliación el alquiler aparecería dos veces
todos los meses y el total del mes mentiría. Y apretar el botón dos veces en el mismo mes no
duplica nada: la segunda vez contesta que ya estaban generados.

### Pausar, editar y borrar

- **Editar** cambia el monto, el día o cada cuánto. No toca los gastos que ya nacieron.
- **Pausar** deja de generarlo desde el mes que viene, sin borrar nada. Es lo que se usa cuando
  se cambia de local o se cancela un servicio.
- **Borrar** solo se ofrece mientras **nunca generó ningún gasto**. Si ya generó, el botón no
  está: borrarlo dejaría a esos gastos sin saber de dónde salieron. Para eso está pausar.

## Un ejemplo con números

El alquiler se define como recurrente por **₡400 000**, el día 1.

El 1.° de diciembre se generan los recurrentes: aparece un gasto **estimado** de ₡400 000. El total
del mes ya lo incluye, que es lo que se quiere —el alquiler se va a pagar igual—.

El 5 llega la factura de la inmobiliaria por **₡420 000** porque subió. Se concilia: el mismo gasto
pasa a **real** por ₡420 000. Sigue habiendo **un** gasto de alquiler en diciembre.

El recibo de la luz de ₡85 000 entra desde la bandeja, con **Electricidad** sugerida, y genera su
cuenta por pagar porque todavía no está pagado. El mes cierra con ₡505 000 de gastos, de los cuales
₡0 sin soporte fiscal… hasta que se registra la planilla, y ahí el indicador *Sin soporte fiscal*
muestra ese monto.

## Qué pasa después

- Si el gasto **no vino pagado**, genera su **cuenta por pagar** y aparece en *Cuentas por pagar* con
  su vencimiento.
- Cada gasto puede asignarse a una **línea de negocio** cuando es directo (el champú de grooming va a
  grooming) o quedar como **general**. El estado de resultados por línea usa esa asignación.
- El resumen del mes se compara contra el mes anterior y se agrupa por categoría.

## Preguntas frecuentes y errores comunes

**«Ese comprobante ya entró al inventario como compra. Una compra no es un gasto».**
Lo que entró al inventario es un **activo**: se convierte en costo cuando se vende. Contarlo también
como gasto duplicaría la salida de plata.

**«Ese comprobante ya estaba registrado como gasto».**
Un comprobante genera un solo gasto. Si la categoría quedó mal, edite el gasto en vez de volver a
clasificarlo.

**«El gasto necesita una descripción».**
Porque «otros ₡80 000» no se puede auditar tres meses después.

**No encuentro la categoría que usa mi clínica.**
Vienen trece y se pueden agregar las propias. Un gasto que cae siempre en «Otros» es un gasto que no
se puede analizar.

**Puse un recurrente el día 31 y no lo deja.**
El día va de 1 a 28, para que exista en febrero. Un recurrente el 31 se saltearía un mes al año.

**Aprieto «Generar los recurrentes del mes» y no genera nada.**
Dos razones posibles. Si dice *«ya estaban generados»*, es que este mes ya se generaron: no
duplica. Si el número del botón es **(0)**, es que no hay ningún recurrente anotado todavía, o
están todos pausados —el botón genera de la lista de **Gastos recurrentes**, así que primero hay
que anotar ahí el alquiler, la planilla y lo demás—.

**Anoté la póliza anual y no aparece este mes.**
Es lo correcto: un gasto anual aparece **una sola vez al año**, en su mes. La lista dice cuándo
le toca la próxima. Si apareciera todos los meses, el estado de resultados estaría cobrando doce
pólizas al año.

**No me deja borrar el alquiler.**
Porque ya generó gastos y borrarlo los dejaría sin origen: la conciliación del mes no sabría con
qué comparar. **Pausalo**: deja de generarse y el historial queda entero.
