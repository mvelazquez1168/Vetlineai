---
id: finanzas
titulo: Finanzas
icono: finanzas
resumen: Lo que la clínica debe, lo que gasta, lo que le deben y si el día cuadra.
bajada: Cuentas por pagar, gastos, cobranza, el cierre del día contra el banco y lo que se le entrega al contador.
origen: sistema
modulo: finanzas
---

## Para qué sirve

Finanzas es la otra cara de la caja. La caja mira **el día**; finanzas mira **lo que queda
abierto**: a quién se le debe, cuánto se gastó, quién debe y si lo que entró a la caja llegó de
verdad al banco.

**Quién lo usa.** La administración registra; el contador consulta y exporta.

| Rol | Qué puede hacer |
|---|---|
| Administración | Todo: registrar pagos, gastos, conciliar y cerrar |
| Contador | **Solo lectura**, y exportar |
| El resto | No lo ven en el menú |

:::consejo
Quien entra sin el permiso de registrar ve el aviso arriba de la pantalla: «Está viendo finanzas
en modo lectura. Registrar pagos y gastos lo hace quien tenga el permiso **Registrar gastos y
pagos a proveedores**». No es un error ni una pantalla rota.
:::

## Antes de empezar

:::antes
- El módulo **finanzas** habilitado.
- Las [compras recibidas y las facturas de proveedores](cap:compras#la-cuenta-por-pagar-sola): de
  ahí nacen las cuentas por pagar.
- Las **cuentas bancarias** de la clínica, para conciliar.
- Las **categorías de gasto** que la clínica use.
:::

## Cuentas por pagar

{{captura finanzas-por-pagar | **Finanzas › Cuentas por pagar**.}}

Lo que la clínica le debe a sus proveedores. La pantalla dice de dónde sale cada fila: **«Nacen al
aceptar un comprobante de proveedor o al recibir una compra»** — no se cargan a mano.

Arriba, cuatro números: **total por pagar**, **vencido**, **vence en 7 días** y **vence en 30
días**. Debajo, la **antigüedad** —al día, 1 a 30, 31 a 60, más de 60— y el **calendario de
pagos**.

:::pasos
1. Entre a **Comercial › Finanzas › Cuentas por pagar**.
2. Filtre por **Estado**: pendientes, parciales, vencidas o pagadas.
3. Abra la cuenta y registre el **pago**: el medio —transferencia, efectivo de la caja abierta,
   tarjeta de la clínica— y el monto.
   > Un pago parcial deja la cuenta en **parcial**, con su [[saldo]].
:::

## Gastos

{{captura finanzas-gastos | **Finanzas › Gastos**.}}

Lo que sale y no es compra de mercadería: el alquiler, el agua, la luz, el internet, los
salarios.

Arriba, tres números: **gastos del mes** con su variación, **mes anterior** para comparar, y —el
que importa— **sin soporte fiscal**, con su explicación: **«lo que el contador no puede deducir»**.

:::pasos
1. En **Finanzas › Gastos**, registre el gasto.
2. Elija la **categoría**, la fecha, el proveedor si lo hay, y el monto.
3. Adjunte el comprobante.
   > Sin comprobante, el gasto queda marcado **SIN COMPROBANTE** y suma al total que el contador
   > no va a poder deducir.
:::

:::consejo
El gráfico **por categoría** sirve para la conversación anual con el contador: muestra en qué se
va la plata que no es mercadería.
:::

**Los gastos de todos los meses no se cargan uno por uno.** El alquiler, el internet y el agua se
dejan configurados como recurrentes y, una vez al mes, **Generar los recurrentes del mes** los crea
de una vez. El botón trae la cuenta entre paréntesis —«Generar los recurrentes del mes (0)»—, así
que se ve antes de tocarlo si queda alguno por generar.

## Cuentas por cobrar

Una **[[cuenta por cobrar]]** es plata que a la clínica le deben y todavía no entró. Acá están todas, con
quién debe, cuánto y desde cuándo.


{{captura finanzas-por-cobrar | **Finanzas › Cuentas por cobrar**.}}

Lo que los clientes deben. Tres números arriba: **total por cobrar**, **vencido** y **clientes con
saldo**; debajo, la antigüedad por tramos.

:::importante
La lista es **por deudor, que es el [[receptor]] de la factura y puede no ser el dueño del
paciente**: la empresa que paga por el perro de su empleado, el albergue que trae veinte gatos.
Por eso un nombre de esta lista puede no coincidir con el del expediente.
:::

Cada fila trae cuántas facturas, el [[saldo]], cuánto está vencido, **la más antigua** con sus
días de vencida, y **cuándo fue el último aviso** — que es lo que evita llamar dos veces al mismo
cliente en la misma semana.

### La cobranza

Desde la fila, **Recordar el saldo** le manda un recordatorio de pago al deudor. El sistema
comprueba antes si se le puede escribir —sus [[consentimiento|consentimientos]] y la franja
horaria— y deja registro de lo que mandó, que es lo que después se lee en la columna
**Último aviso**.

## El cierre del día

{{captura finanzas-cierre-dia | **Finanzas › Cierre del día**.}}

Es donde se comprueba que **lo que entró a la caja llegó al banco**. No es el
[[arqueo]] —ese cuenta la plata del cajón—: esto [[conciliar|concilia]] contra la cuenta
bancaria.

Se elige el **Día** arriba —se puede cerrar un día anterior— y la pantalla muestra **ventas del
día**, **efectivo**, **depositado** y **falta conciliar**, con el veredicto en una línea: «el día
cuadra».

Debajo, cuatro bloques:

| Bloque | Qué muestra o qué se marca |
|---|---|
| **Por medio de pago** | Cómo se repartió lo cobrado ese día por [[medio de pago]]: efectivo, tarjeta, SINPE, crédito |
| **SINPE Móvil, uno por uno** | Cada cobro, contra lo que de verdad llegó a la cuenta |
| **Datáfono** | Los cobros con tarjeta, contra el [[lote]] del datáfono |
| **Depósitos de efectivo** | Lo que se llevó al banco, con **Registrar un depósito** |

Cuando todo está marcado, **Cerrar el día** deja el día conciliado.

:::importante
El SINPE se marca **cobro por cobro y no por el total**, y la pantalla explica por qué: «Un cobro
que el cliente dijo que hizo y no hizo **cuadra con la caja y no con el banco**». Conciliar el
total escondería justo ese caso.
:::

## Para el contador

{{captura finanzas-para-el-contador | **Finanzas › Para el contador**.}}

Cinco exportaciones, cada una en **Excel** y en **PDF**, por el rango de fechas que se elija:

- Ventas (comprobantes emitidos)
- Compras y gastos
- Pagos a proveedores
- Cobros
- Movimientos de inventario valorizados

:::consejo
**«Las columnas de cada archivo son fijas y están documentadas, para que el contador no tenga que
armar su plantilla de nuevo cada mes.»** Conviene decírselo al contador la primera vez: puede
automatizar su parte.
:::

## Estados de una cuenta por pagar

| Estado | Qué significa |
|---|---|
| **Pendiente** | No se pagó nada todavía |
| **Parcial** | Se pagó una parte. Queda [[saldo]] |
| **Vencida** | Pasó su fecha de vencimiento sin pagarse del todo |
| **Pagada** | Saldada |

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Está viendo finanzas en modo lectura.» | No tiene el permiso de registrar | Es lo normal para el contador. Si necesita registrar, pida el permiso |
| «No hay cuentas por pagar. Nacen al aceptar un comprobante de proveedor o al recibir una compra.» | Todavía no se recibió ninguna compra con factura | Registre la compra; la cuenta aparece sola |
| **SIN COMPROBANTE** en un gasto | Se registró sin adjuntar el soporte | Adjúntelo. Mientras tanto suma a lo que no se puede deducir |
| «el día cuadra» | Lo cobrado y lo conciliado coinciden | No es un error |
| Un deudor que no reconoce | La lista es por receptor de la factura, no por dueño del paciente | Es correcto: puede ser la empresa o el albergue que paga |

## Preguntas frecuentes

**¿Tengo que cargar las facturas de los proveedores a mano?**
No. Nacen al recibir la compra o al aceptar el comprobante.

**Pagué una factura en dos veces.**
Registre los dos pagos. La cuenta queda **parcial** hasta el último.

**¿La diferencia del arqueo aparece acá?**
No: el [[arqueo]] es de la caja. Acá se concilia contra el banco, que es otra comprobación.

**El cliente dice que pagó por SINPE y no me aparece.**
Por eso el SINPE se marca uno por uno: si no llegó a la cuenta, queda sin conciliar y la
diferencia se ve.

**¿Qué le mando al contador cada mes?**
Las cinco exportaciones de **Para el contador**, más los XML de
[comprobantes recibidos](cap:facturacion#los-comprobantes-que-llegan-de-los-proveedores).

:::sedes
Las **cuentas por pagar**, los **gastos** y la **[[cobranza]]** son de la clínica: el proveedor le
factura a la clínica, no a un local.

El **cierre del día** es **por sede**, porque cada una tiene su caja y sus depósitos. El
consolidado se mira con el permiso de ver todas las sedes, y la suma de las sedes es el total de
la clínica.

Un gasto puede llevar su **[[centro de costo]]** por sede, que es lo que después permite ver qué local
gasta más.
:::

:::consejo
Dos cosas que conviene tener claras antes de cerrar un mes:

- Cada **[[cuenta bancaria]]** de la clínica se registra acá: es lo que permite conciliar lo que
  salió de la caja contra lo que llegó al banco.
- Los resultados se miran **[[devengado|devengados]]** —el ingreso cuenta en el mes en que se
  hizo el trabajo— y el flujo de caja se mira por cuándo entra la plata. Una consulta del 30 de
  noviembre pagada el 3 de diciembre está en noviembre para el resultado y en diciembre para el
  flujo.
:::

## Relacionado

- [Caja y cobros](cap:caja)
- [Compras y proveedores](cap:compras)
- [Facturación electrónica](cap:facturacion)
- [Resultados y rentabilidad](cap:resultados?)
- [Varias sucursales](cap:sucursales)
