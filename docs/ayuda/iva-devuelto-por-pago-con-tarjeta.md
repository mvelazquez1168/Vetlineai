# El IVA que no se le cobra al cliente cuando paga con tarjeta

## Para qué sirve

Cumplir con la **Ley 9635, artículo 11** y el **artículo 39 del Reglamento del IVA**: cuando un
servicio de salud —la tarifa del **4 %** del catálogo de Hacienda dice «servicios de salud o
veterinarios»— se paga con **tarjeta de crédito o débito**, ese IVA **se documenta pero no se le
cobra al cliente**. El total a pagar baja en ese monto, y la clínica lo recupera después ante
Hacienda.

**No es un descuento.** La línea conserva su precio y su IVA; lo que baja es el total. Por eso
aparece en su propia línea y no mezclado con los descuentos.

## Cuándo aplica

| | |
|---|---|
| Líneas con tarifa **4 %** | **Sí** |
| Productos al 13 % | **No**, aunque vayan en la misma cuenta |
| Otras tarifas (exento, 1 %, 2 %) | **No** |
| Pago con **tarjeta** | **Sí** |
| Pago en **efectivo** | **No** |
| **SINPE Móvil** | **No** por omisión — se puede cambiar, ver abajo |
| Pago **mixto** | La parte proporcional a lo que puso la tarjeta |

## Quién puede usarla

Nadie tiene que hacer nada: se aplica solo al cobrar. Las tres decisiones de borde las configura el
**administrador de la clínica** en *Administración → Políticas → Caja*.

## Paso a paso

### Cobrar

1. **Caja → Cobro**, con la cuenta armada.
2. **Cobrar**, y elija el medio de pago.
3. Al elegir **Tarjeta**, el panel muestra:
   - **IVA devuelto por pago con tarjeta: −₡2 000**
   - **Total a cobrar: ₡50 000**

   El título del panel y el monto del botón ya son el total reducido: **es lo que hay que pasar por
   el datáfono.**
4. Confirme el cobro. La cuenta queda **saldada**: lo cobrado más el IVA devuelto dan el total.

### Si se paga en efectivo

No se devuelve nada y el total es el de siempre. El panel lo dice igual, para que quien cobra lo
sepa antes de que el cliente decida:

> Esta cuenta tiene ₡2 000 de IVA al 4 % que se devolvería si se pagara con tarjeta.

### Si el pago es mixto

Escriba cuánto va con tarjeta y cuánto con el otro medio. El panel **recalcula en vivo**: la
devolución es la parte del IVA que corresponde a lo que puso la tarjeta, y el total a cobrar baja
en ese monto. Lo que se resta es **el cobro con tarjeta**, nunca el efectivo.

### Las tres decisiones de la clínica

*Administración → Políticas → Caja*:

| Política | Por omisión | Qué cambia |
|---|---|---|
| **Devolver el IVA de salud pagado con tarjeta** | Sí | Apagarla desactiva el régimen entero |
| **Devolución cuando el pago es mixto** | Proporcional | Completa (todo el IVA) o Ninguna |
| **SINPE Móvil también devuelve** | No | Si un pago por SINPE cuenta como medio electrónico |

Las dos últimas están así **a la espera de que lo confirme el contador**: la ley nombra la «tarjeta
de crédito o débito», y Hacienda lista SINPE como un medio distinto del 02. Decir que sí sería
interpretar; decir que no es quedarse con el texto.

## Un ejemplo con números

Consulta de **₡50 000** con tarifa 4 %:

| | |
|---|---|
| Subtotal | ₡50 000 |
| IVA 4 % | ₡2 000 |
| **IVA devuelto por pago con tarjeta** | **−₡2 000** |
| **TOTAL COBRADO** | **₡50 000** |

Si la misma cuenta lleva además un alimento de ₡10 000 al 13 %, el IVA de la cuenta son ₡3 300
(₡2 000 del 4 % más ₡1 300 del alimento) y **solo se devuelven los ₡2 000**: el alimento no entra.

Y si de los ₡52 000 el cliente pone **₡26 000 con tarjeta** y ₡26 000 en efectivo, se devuelven
**₡1 000** —la mitad— y el total a cobrar queda en ₡51 000: ₡25 000 por el datáfono y ₡26 000 en
efectivo.

## Qué pasa después

- **El tiquete y el documento interno** imprimen la línea «IVA devuelto por pago con tarjeta» entre
  el IVA y el total, y el total dice **TOTAL COBRADO**.
- **La factura electrónica** lo declara en el campo `TotalIVADevuelto` del resumen, con el medio de
  pago tarjeta, y el total del comprobante ya viene con la devolución restada. **El IVA declarado
  no baja**: la clínica lo declara entero, que es lo que después le permite recuperarlo.
- **El cierre de caja** lo muestra aparte, en la tarjeta de cobros. **No entra en el esperado del
  arqueo**: el datáfono cobró el monto reducido, así que la plata que hay en la caja es la que
  dicen los medios.
- **El reporte de IVA** (*Finanzas → Gestión*) lo muestra en su propia tarjeta, «IVA devuelto por
  tarjeta», sin restarlo del IVA de ventas.
- **La exportación contable** lleva una columna «IVA devuelto (tarjeta)» en los cuadernos de ventas
  y de cobros, también sin restarla del IVA.

## Preguntas frecuentes y errores comunes

**El cliente pagó con tarjeta y no se devolvió nada.**
Revise la **tarifa de las líneas**. Solo el 4 % devuelve. Un servicio cargado con la tarifa general
(13 %) no entra, y eso se corrige en el catálogo del servicio, no en la caja.

**Reimprimí un tiquete viejo y muestra un número distinto al que cambiamos en Políticas.**
Es a propósito: el tiquete reimprime **lo que se cobró ese día**, no lo que se cobraría hoy. Si
recalculara con las políticas de ahora, el papel del cliente y el del sistema dirían cosas
distintas.

**La venta se rechaza diciendo que faltan ₡2 000.**
Ya no debería pasar: la caja cuenta el IVA devuelto como parte de lo que salda la cuenta. Si lo ve,
es un defecto y hay que reportarlo con el número de la cuenta.

**¿Y si Hacienda rechaza el comprobante?**
La suma de los medios de pago tiene que dar exactamente el total del comprobante, y el sistema
resta la devolución del cobro con tarjeta justamente para eso. El comprobante se valida contra el
esquema oficial v4.4 antes de firmarse.
