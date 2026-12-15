---
id: cuenta-corriente
titulo: La cuenta corriente del cliente
icono: caja
resumen: Habilitar crédito, recibir anticipos y registrar abonos con su recibo electrónico.
bajada: La pantalla del cliente que compra a crédito: cuánto le presta la clínica, cuánto lleva usado, qué adelantó y cómo se le aplica un pago.
origen: sistema
modulo: ventas
---

## Para qué sirve

Hay clientes que no pagan en el momento: un criadero, un albergue, una empresa. Para ellos la
clínica **abre una [[cuenta corriente]]**, con su límite y su plazo, y después les cobra contra esa
cuenta.

Esta pantalla contesta cuatro preguntas sobre un cliente:

| Bloque | La pregunta |
|---|---|
| **Crédito** | ¿Cuánto le presta la clínica y cuánto le queda disponible? |
| **[[saldo]] a favor** | ¿Adelantó plata que todavía no se aplicó? |
| **Abonos** | ¿Qué pagos hizo, y con qué recibo? |
| **Facturas a crédito pendientes** | ¿Qué le falta pagar, y desde cuándo? |

**Quién la usa.** Caja y administración.

## Antes de empezar

:::antes
- El **cliente cargado**, con su identificación: el crédito es de una persona o una empresa
  concreta.
- El **emisor de facturación** configurado, porque un abono **emite un [[comprobante electrónico]]**.
- Saber **cuánto** se le va a prestar y **a cuántos días**: son los dos datos del crédito.
:::

## Cómo se llega

| Desde | Cómo |
|---|---|
| **La caja** | **Caja › Cuentas de clientes** |
| **Cualquier pantalla** | {{tecla Ctrl+K}} y escriba «cuenta corriente» |

## La pantalla

{{captura caja-cuenta-corriente | **Caja › Cuentas de clientes**, con un cliente elegido.}}

Arriba, **el cliente**: se busca por nombre, identificación o teléfono. Debajo, los tres bloques.

## El crédito

| Dato | Qué dice |
|---|---|
| **Estado** | `SIN CRÉDITO` o habilitado |
| **Límite** | Cuánto le presta la clínica |
| **Usado** | Cuánto debe hoy |
| **Disponible** | Lo que queda. **Puede ser negativo** si se le siguió cobrando a crédito por encima del límite |
| **Plazo** | A cuántos días vence cada factura suya |

:::pasos
1. Busque al cliente.
2. En **Crédito**, escriba el **límite** y el **plazo en días**.
3. Guarde.
   > Desde ese momento, la [caja](cap:caja) puede cobrarle **a crédito**.
:::

:::importante
**Un disponible negativo no bloquea el cobro: lo advierte.** La clínica decide si le sigue
vendiendo a alguien que ya se pasó del límite —a veces hay que hacerlo, con el paciente en la
mesa—, y lo que el sistema garantiza es que **nadie lo haga sin saberlo**.
:::

## El saldo a favor: los anticipos

«Anticipos recibidos y todavía sin aplicar.»

:::pasos
1. Escriba **el motivo del anticipo** —«Anticipo de la castración de Nina»— y el **monto**.
2. **Registrar anticipo**.
:::

:::importante
**Un anticipo no emite comprobante al recibirse**, y la pantalla lo dice. Todavía no hay una venta:
hay plata guardada a nombre del cliente. El comprobante sale **cuando esa plata se aplica** a lo
que se le cobre.
:::

El saldo a favor aparece después en el [cobro](cap:caja) como un [[medio de pago]] más:
**contra [[anticipo]]**.

## Los abonos

Un abono es **un pago contra lo que el cliente debe**.

:::pasos
1. En **Facturas a crédito pendientes**, escriba **cuánto se abona a cada una**.
2. **Registrar el abono**.
   > Sale el **Recibo Electrónico de Pago**, con su consecutivo y su estado.
:::

:::importante
**Cada abono emite un Recibo Electrónico de Pago**, que es lo que Hacienda exige cuando se cobra
una factura emitida antes. No es opcional ni es un papel interno: es un comprobante electrónico,
con su [[consecutivo]].

Un abono **se puede repartir entre varias facturas**, y el recibo sale **con una referencia por
factura**: así cada una queda saldada contra el pago que le tocó.
:::

## Las facturas pendientes

La lista de lo que el cliente debe, con **cuándo se emitió cada una, cuándo vence y cuántos días
lleva vencida**. Es la misma deuda que suma en
[Finanzas › Cuentas por cobrar](cap:finanzas#cuentas-por-cobrar).

## Qué pasa en otras pantallas

| Lo que hace acá | Lo que pasa en otro lado |
|---|---|
| Habilita el crédito | La [caja](cap:caja) ofrece **cobrar a crédito** a ese cliente |
| Registra un anticipo | Aparece como **contra anticipo** al cobrarle |
| Registra un abono | Sale el **Recibo Electrónico de Pago** y baja la deuda |
| Se cobra a crédito | Sube **usado** y baja **disponible** |
| Todo lo anterior | Mueve [Finanzas › Cuentas por cobrar](cap:finanzas) y la [cobranza](cap:finanzas) |

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| `SIN CRÉDITO` | Nunca se le habilitó | Escriba el límite y el plazo |
| **Disponible** en negativo | Se le cobró a crédito por encima del límite | Súbale el límite o cóbrele |
| «Sin anticipos» / «Sin abonos» | No hay movimientos todavía | No es un error |
| Una factura con muchos días vencida | Nadie la cobró | Es la lista de la [cobranza](cap:finanzas) |
| El recibo sale con un estado que no es «aceptado» | Hacienda todavía no respondió, o lo rechazó | Es lo mismo que con cualquier [comprobante](cap:facturacion) |

## Preguntas frecuentes

**¿Por qué el anticipo no emite factura?**
Porque todavía no hay nada vendido. El comprobante sale cuando esa plata se aplica.

**El cliente paga una parte de tres facturas.**
Se puede: escriba cuánto va a cada una. El recibo lleva una referencia por factura.

**¿Le puedo cobrar a crédito a cualquiera?**
Solo a quien tenga crédito habilitado.

**Se pasó del límite.**
El sistema lo advierte y la clínica decide. Lo que no pasa es que alguien lo haga sin enterarse.

**¿Dónde veo todo lo que me deben?**
En [Finanzas › Cuentas por cobrar](cap:finanzas), que es la misma deuda sumada.

:::sedes
La cuenta corriente es **del cliente, no del local**: se le presta en una sede y se le cobra en
otra. Ver [Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Caja](cap:caja)
- [Finanzas](cap:finanzas)
- [Facturación electrónica](cap:facturacion)
- [Clientes y pacientes](cap:pacientes)
- [Presupuestos](cap:presupuestos)
