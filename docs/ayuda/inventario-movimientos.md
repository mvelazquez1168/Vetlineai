# Registrar un movimiento de inventario

## Para qué sirve

Registrar lo que mueve existencias **sin ser una venta ni una compra**. Son siete:

| Movimiento | Cuándo |
|---|---|
| **Ajuste positivo** | hay más de lo que dice el sistema |
| **Ajuste negativo** | hay menos de lo que dice el sistema |
| **Merma** | rotura, derrame o pérdida |
| **Consumo interno** | lo que usa la clínica y no se vende |
| **Traslado entre bodegas** | sale de una bodega y entra a otra |
| **Baja por vencimiento** | se venció y no se puede usar |
| **Devolución a proveedor** | vuelve al proveedor |

Las ventas, las compras y lo que se usa en una atención **no** se registran acá: salen solos del
cobro, de la recepción de la orden y del cierre de la consulta.

## Cuándo se usa

En el momento en que pasa. Un frasco que se rompe y se registra tres días después deja tres días de
existencias equivocadas, y el pedido al proveedor se calcula con ellas.

## Quién puede usarla

El personal con acceso al inventario. **Aprobar o rechazar un ajuste** por encima del umbral de la
clínica es solo de la administración.

## Paso a paso

1. **¿Qué necesita registrar?** Elija uno de los siete. En la computadora están los siete a la
   vista; en el teléfono es un desplegable.
2. **Complete los datos** de ese movimiento: producto, bodega y cantidad en unidad base; el traslado
   pide además la bodega destino, y los demás un motivo del catálogo (si el motivo es «Otro», hay
   que indicar cuál).
3. **Mire el panel «Qué va a pasar»**, al lado. Antes de registrar nada dice:
   - la existencia de esa bodega **antes y después** (en el traslado, las dos bodegas);
   - **de qué lote va a salir**, y de cuáles se reparte si no alcanza uno: primero el que vence
     antes;
   - **cuánto vale** el movimiento, al costo del lote;
   - si el ajuste **va a quedar esperando aprobación** por pasar el umbral de la clínica;
   - si la cantidad deja la existencia **en negativo**.
4. **El botón dice lo que hace**: «Registrar merma», «Trasladar», «Pedir ajuste».

Si cambia de movimiento a mitad de camino —«esto no es una merma, es un ajuste»—, el producto, la
bodega y la cantidad **se conservan**.

## Qué NO hace

- **No se elige el lote a mano.** Lo elige el sistema por vencimiento: primero el que vence antes
  (FEFO), y reparte si uno no alcanza. El panel muestra cuál, antes de registrar.
- **Un ajuste sobre el umbral no mueve stock** hasta que un administrador lo apruebe. Mientras
  espera, la existencia sigue siendo la de antes — a propósito: mover y revertir dejaría el kardex
  con dos movimientos por cada ajuste rechazado.
- **Un movimiento no se borra ni se edita.** Un error se corrige con el movimiento inverso, y las
  dos filas quedan en el kardex. Es lo que permite explicar una diferencia seis meses después.
- **No deja la existencia en negativo** salvo que el producto esté configurado para permitirlo.

## Qué pasa después

- La existencia cambia en el acto (salvo el ajuste que espera aprobación).
- El movimiento queda en el **kardex** con quién lo hizo, el lote, el motivo y la hora.
- En **Recientes**, abajo de la pantalla, se ven los últimos movimientos de cualquier tipo
  —incluidos los de ventas y compras—.
- Los ajustes que esperan están en **Pendientes de aprobación**, con quién los pidió. La
  administración aprueba o rechaza ahí mismo.

## Preguntas frecuentes y errores comunes

**«¿Merma o ajuste negativo?»** Merma cuando sabe qué pasó —se rompió, se derramó, se perdió—.
Ajuste negativo cuando **no** sabe: el conteo dio menos y no hay explicación. La diferencia importa
porque «¿cuánto perdemos por rotura?» es una pregunta que se responde agrupando por motivo.

**«Dice que va a quedar esperando aprobación.»** El ajuste vale más que el umbral de la clínica.
Puede enviarlo igual —queda pedido y un administrador lo resuelve— o revisar la cantidad.

**«El panel dice que sale del lote que vence en enero y yo quería el otro.»** El sistema saca
primero el que vence antes, y es lo correcto: lo que queda al final es lo que dura más. Si de verdad
hay que sacar de otro lote, eso se hace desde el kardex del producto.

**«Avisa que queda en negativo.»** La cantidad es mayor que la existencia de esa bodega. Revise la
bodega —puede que el producto esté en otra— o haga primero el ajuste positivo si de verdad hay más
de lo que el sistema dice.

**«Registré una merma de más.»** No se borra: registre el **ajuste positivo** por la diferencia, con
motivo «Error de registro». Las dos filas quedan en el kardex, que es lo que hace que la existencia
se pueda explicar.

**«Hice un traslado y el kardex muestra dos movimientos.»** Son los dos lados del mismo traslado, y
quedan ligados entre sí: una salida de la bodega origen y una entrada a la destino. No es una merma
seguida de una aparición.
