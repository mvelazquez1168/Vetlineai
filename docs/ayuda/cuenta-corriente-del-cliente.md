<!-- ayuda preguntas="cómo le doy crédito a un cliente|cómo registro un abono|cómo recibo un anticipo|dónde veo cuánto me debe un cliente|cómo le cobro a crédito" -->
# La cuenta corriente del cliente

## Para qué sirve

Venderle a quien no paga en el momento —un criadero, un albergue, una empresa— con un **límite y
un plazo** puestos por la clínica, y después registrar lo que va pagando.

Cuatro cosas en una pantalla: **cuánto le presta la clínica**, **qué adelantó**, **qué abonó** y
**qué facturas le faltan**.

## Cuándo se usa

Al abrirle crédito a un cliente, cada vez que adelanta plata, y cada vez que paga una factura
emitida antes.

## Quién puede usarla

Caja y administración.

## Paso a paso

**Para llegar:** **Caja** › **Cuentas de clientes**, o {{Ctrl+K}} y escribir «cuenta corriente».

**Habilitarle crédito**

1. Busque al cliente por nombre, identificación o teléfono.
2. En **Crédito**, escriba el **Límite** y el **Plazo (días)**.
3. Guarde. Desde ese momento la caja puede cobrarle **a crédito**.

**Recibir un anticipo**

1. En **Saldo a favor**, escriba el **Motivo del anticipo** y el **Monto**.
2. **Registrar anticipo**.

**Registrar un abono**

1. En **Facturas a crédito pendientes**, escriba **cuánto se abona a cada una**.
2. **Registrar el abono**. Sale el **Recibo Electrónico de Pago**, con su consecutivo y su estado.

## Un ejemplo con números

```
Crédito                          Saldo a favor
Estado      SIN CRÉDITO          ₡0,00
Límite      ₡0,00                Sin anticipos.
Usado       ₡1 087 723,00
Disponible  -₡1 087 723,00
Plazo       30 días
```

Un cliente al que se le siguió cobrando a crédito sin límite puesto: **el disponible queda
negativo**, que es exactamente lo que hay que ver antes de venderle otra vez.

## Qué pasa después

- **El crédito habilitado** hace que la caja ofrezca **a crédito** como medio de pago para ese
  cliente.
- **Un anticipo** aparece después en el cobro como **contra anticipo**.
- **Un abono** emite el Recibo Electrónico de Pago y baja la deuda.
- Todo eso mueve **Finanzas › Cuentas por cobrar** y la
  [cobranza](finanzas-cobranza-y-cierre.md).

## Preguntas frecuentes y errores comunes

**¿Por qué el anticipo no emite factura?**
Porque todavía no hay nada vendido: hay plata guardada a nombre del cliente. El comprobante sale
cuando esa plata se aplica a lo que se le cobre.

**El cliente paga una parte de tres facturas.**
Se puede: escriba cuánto va a cada una. El recibo sale con **una referencia por factura**, así
cada una queda saldada contra el pago que le tocó.

**Se pasó del límite y necesito cobrarle igual.**
El sistema lo **advierte**, no lo bloquea. Con el paciente en la mesa a veces hay que vender
igual; lo que garantiza es que nadie lo haga sin enterarse.

**El recibo salió con un estado que no es «aceptado».**
Es lo mismo que con cualquier [comprobante electrónico](comprobantes-electronicos.md): Hacienda
todavía no contestó, o lo rechazó.

**¿Dónde veo todo lo que me deben, de todos los clientes?**
En [Finanzas › Cuentas por cobrar](finanzas-cobranza-y-cierre.md), que es la misma deuda sumada.
