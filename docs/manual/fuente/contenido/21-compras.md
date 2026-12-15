---
id: compras
titulo: Compras y proveedores
icono: recibidos
resumen: Pedirle al proveedor, recibir la mercadería y que la deuda quede registrada sola.
bajada: La orden sugerida, la orden que arma la clínica, la compra de urgencia sin orden, la factura del proveedor y la cuenta por pagar que nace de todo eso.
origen: sistema
modulo: inventario
---

## Para qué sirve

Comprar tiene tres momentos y el sistema los separa a propósito:

1. **Se pide** — la [[orden de compra]], sugerida por el sistema o armada por la clínica.
2. **Llega** — la recepción, que sube la [[existencia]] con su [[lote]], su vencimiento y su
   costo.
3. **Se debe** — la factura del [[proveedor]], que crea la [[cuenta por pagar]] sin que nadie la
   cargue a mano.

**Quién lo usa.** Farmacia pide y recibe; la administración aprueba; finanzas paga.

## Antes de empezar

:::antes
- El módulo **inventario** habilitado.
- Los **proveedores** cargados, con su tiempo de entrega si se conoce.
- Las [bodegas](cap:puesta-en-marcha#8-los-productos-y-las-bodegas): toda compra entra a una.
- Los **mínimos y puntos de reorden** de los productos, para que la orden sugerida sirva.
:::

## La orden sugerida

{{captura compras-orden-sugerida | **Inventario › Compras**: la orden que calcula el sistema.}}

El sistema propone qué pedirle a cada proveedor. La pantalla dice con qué lo calcula:

> Calculada con **el consumo real de los últimos 90 días**, el tiempo de entrega del proveedor,
> los días de seguridad y el punto de reorden. **Cada línea dice de dónde salió su cantidad.**

:::pasos
1. Entre a **Inventario › Compras**.
2. Elija el **Proveedor** y la bodega a la que **entra**.
3. Presione **Calcular**.
   > Aparece la orden sugerida, línea por línea, con la explicación de cada cantidad.
4. Revísela y **apruébela**, o ajústela antes.
:::

:::consejo
La sugerencia es **una ayuda, no la única forma de pedir**. Se puede subir o bajar cantidades,
quitar líneas, agregar productos que el sistema no sugirió y cambiar la [[presentación]] de
compra. Cada línea editada muestra al lado **lo que sugería el sistema**, y si queda muy por
encima o muy por debajo, la orden pide un motivo.
:::

## Armar una orden a mano

:::pasos
1. En **Inventario › Compras**, cree una **orden nueva**.
2. Elija el **proveedor** y la **bodega**.
   > Al elegir proveedor se muestran **su último costo y su tiempo de entrega**, si están
   > registrados.
3. Agregue productos con el buscador, con su **presentación de compra**, la **cantidad** y el
   **costo esperado** —por omisión, el último costo de ese proveedor—.
4. Guarde la orden.
:::

**Duplicar una orden anterior** sirve para los pedidos que se repiten mes a mes.

### Cambiar de proveedor

Se puede cambiar **una línea** —pasa a la orden de otro proveedor, o crea esa orden— o **la orden
entera**, mientras no se haya enviado.

### Qué se puede editar según el estado

| Estado | Qué se puede hacer |
|---|---|
| **Sugerida** y **Aprobada** | Todo es editable |
| **Enviada** | Solo con **Modificar orden enviada**: pide motivo, guarda la versión anterior y vuelve a aprobación si el monto sube más que lo que permite la política de la clínica |
| **Recibida** | No se edita. Las diferencias se manejan en la recepción |

**Cancelar una orden** pide motivo y **no la borra**. Cada orden guarda su historial: quién la
creó, la editó, la aprobó y la envió.

## Recibir la mercadería

{{captura compras-ordenes | Las órdenes, con su estado y la factura del proveedor asociada.}}

:::pasos
1. En la lista de **Órdenes**, presione **Recibir** en la orden que llegó.
2. Por cada línea, confirme la **cantidad que llegó de verdad** —puede ser menos— y cargue el
   **lote**, el **vencimiento** y el **costo** real.
3. Confirme la recepción.
:::

**Qué pasa en el resto del sistema:** sube la [[existencia]] en la bodega de la orden, se
recalcula el [[costo promedio]] del producto, la orden pasa a **recibida** o **recibida parcial**,
y —si el producto es [[medicamento controlado]]— se escribe su asiento en el
[[libro de controlados]].

:::importante
Si recibe **menos** de lo pedido, la orden queda **RECIBIDA PARCIAL** y lo que falta sigue
esperando. No hay que cerrar la orden a la fuerza ni crear otra.
:::

Una orden recibida **sin factura** queda marcada así hasta que se le enlace el comprobante.

## La compra de urgencia, sin orden

No toda compra nace de una orden. La de urgencia —la que se hace con un tiquete de papel— se
registra **en un solo paso**: no hay que armar una orden para después recibirla.

{{captura compras-directa | **Registrar una compra ya hecha**, con el proveedor, la bodega y el documento.}}

Lo dice la propia pantalla: «Para la compra de urgencia con tiquete de papel: **sin orden previa y
sin comprobante electrónico**. Entra al inventario y queda en **Por pagar**, en un solo paso».

:::pasos
1. Entre a **Inventario › Compras › Órdenes de compra** y pulse **Registrar una compra ya hecha**.
2. Conteste **¿a quién se le compró?** y **¿a qué bodega entra?**.
3. Cargue el **número del tiquete o la factura** y la **fecha del documento**.
4. **Agregue los productos**: se buscan arriba, por nombre. Cada línea va con su cantidad, su
   costo, su **lote** y su **vencimiento**.
   > **La línea nueva aparece arriba, con el cursor adentro**, y el **total se ve mientras se
   > carga**: se puede cargar un tiquete de quince líneas sin soltar el teclado ni bajar a buscar
   > dónde quedó la última.
5. **Registrar la compra**.
:::

:::consejo
«Si no está en el catálogo, **créelo primero**.» La compra directa no inventa productos: entra
mercadería al [[catálogo]] que ya existe.
:::

:::importante
**Una compra de urgencia no se registra como un ajuste positivo.** El ajuste no deja proveedor, ni
costo, ni documento, ni [[cuenta por pagar]]: deja la existencia correcta y la contabilidad
equivocada. La compra directa hace las tres cosas.
:::

## La factura del proveedor

Es lo que convierte la mercadería recibida en una deuda registrada.

### Con comprobante electrónico

:::pasos
1. Entre a **Inventario › Facturas de proveedores** —o a
   [**Facturación electrónica › Recibidos**](cap:facturacion#los-comprobantes-que-llegan-de-los-proveedores)—.
2. **Cargue el XML** que le mandó el proveedor.
3. Si hay **órdenes abiertas o recibidas sin factura** de ese proveedor, el sistema las ofrece y
   propone enlazarla.
4. Elija la orden que corresponde, o déjela sin enlazar si la compra no tenía orden.
:::

:::irreversible
**Lo ya recibido no vuelve a entrar al inventario.** Al enlazar la factura con su orden, solo
entra **la diferencia**, si la factura trae más que lo recibido. Las diferencias de cantidad y de
costo quedan a la vista para resolverlas. Es lo que impide que la misma mercadería entre dos veces
y el inventario termine inflado.
:::

### Sin comprobante electrónico

Para el proveedor que no factura electrónicamente: **Registrar factura sin comprobante
electrónico**. Pide proveedor, número, fecha y líneas con producto, presentación, cantidad, costo,
lote y vencimiento. Entra al inventario con su costo y crea la cuenta por pagar **marcada «sin
comprobante»**.

## La cuenta por pagar, sola

**Toda factura registrada —con XML o sin él— aparece en [Finanzas › Cuentas por
pagar](cap:finanzas?) con su vencimiento, sin cargarla a mano.**

Es el punto donde compras y finanzas se encuentran: quien recibe la mercadería no tiene que
avisarle a nadie, y quien paga no tiene que transcribir facturas.

## Estados de una orden

| Estado | Qué significa |
|---|---|
| **Sugerida** | La calculó el sistema. Nadie la aprobó |
| **Aprobada** | Alguien la revisó. Todavía no salió al proveedor |
| **Enviada** | Se le pidió al proveedor |
| **Recibida parcial** | Llegó parte. Lo que falta sigue esperando |
| **Recibida** | Llegó todo |
| **Recibida sin factura** | Entró al inventario y falta enlazarle el comprobante |
| **Cancelada** | No se concretó. Queda con su motivo |

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| **RECIBIDA PARCIAL** | Llegó menos de lo pedido | No haga nada: lo que falta sigue esperando en la misma orden |
| El sistema ofrece enlazar la factura con una orden | Hay órdenes de ese proveedor sin factura | Elija la que corresponde; si la compra no tenía orden, déjela suelta |
| «Modificar orden enviada» pide un motivo | La orden ya salió al proveedor | Escriba el motivo. Si el monto sube mucho, vuelve a aprobación |
| Una cuenta por pagar marcada **sin comprobante** | La factura se cargó a mano, sin XML | Es correcto. Si después llega el XML, se enlaza |

## Preguntas frecuentes

**El proveedor mandó más de lo que pedí.**
Reciba lo que llegó. La diferencia queda a la vista al enlazar la factura.

**Compré algo de urgencia en la veterinaria de al lado.**
Use la **compra directa**, no un ajuste positivo.

**¿Puedo pedirle a dos proveedores en la misma orden?**
No: una orden es de un proveedor. Una línea se puede pasar a la orden de otro.

**¿Quién aprueba las órdenes?**
Lo define la política de la clínica. Quien arma la orden puede ser distinto de quien la aprueba.

**Recibí la mercadería y la factura llega la semana que viene.**
La orden queda **recibida sin factura**. La existencia ya subió; la deuda se registra cuando
llegue el comprobante.

:::sedes
Las órdenes de compra son **por sede**, con su propia numeración, y la mercadería entra a una
[[bodega]] de esa sede.

Se puede hacer una **compra consolidada**: una sola orden a un proveedor que se reparte entre
sedes al recibir, que es lo que conviene cuando el proveedor cobra por envío.
:::

:::consejo
La **[[Recepción (de una compra)|recepción]]** es el momento en que la mercadería entra de verdad al
inventario: hasta que alguien la recibe, lo pedido no cuenta como existencia por más que ya
esté en la bodega.
:::

## Relacionado

- [Inventario](cap:inventario)
- [Facturación electrónica](cap:facturacion)
- [Finanzas](cap:finanzas?)
- [Medicamentos controlados](cap:controlados?)
- [Varias sucursales](cap:sucursales)
