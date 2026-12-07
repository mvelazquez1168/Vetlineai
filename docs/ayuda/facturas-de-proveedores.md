# Las facturas de los proveedores y las compras

## Para qué sirve

Que todo lo que entra al inventario tenga su respaldo: la orden que se pidió, la factura que llegó
y la plata que se debe. Y que **nada entre dos veces**.

## Cuándo se usa

Cada vez que llega mercadería, venga como venga. Hay tres caminos y conviene saber cuál es cuál.

| Lo que pasó | Qué se usa |
|---|---|
| Se pidió, llegó, y después llega la factura | **Orden de compra** → recibirla → ligarle la factura |
| Llega la mercadería con su factura electrónica, sin pedido previo | **Facturas de proveedores** → registrar el XML |
| Se compró de urgencia con un tiquete de papel | **Registrar una compra ya hecha** |

## Quién puede usarlas

Quien entra a Inventario: el administrador de la clínica y el personal con permiso de inventario.

---

## Dónde está

**Inventario › Compras › Facturas de proveedores**, y también en el menú de **Facturación electrónica** con
el mismo nombre. Es la misma pantalla: se llega desde los dos lados porque quien compra y quien
factura no son la misma persona.

## Paso a paso

### La compra de urgencia, en un solo paso

Se acabó el suero un sábado, alguien fue a la agroveterinaria y volvió con una caja y un tiquete.

1. **Inventario › Compras › Órdenes de compra** › **Registrar una compra ya hecha**.
2. Elija el proveedor y la bodega, y escriba el **número del tiquete** y su fecha.
3. Busque cada producto —por nombre, por código del catálogo o por código de barras— y ponga
   **cantidad, costo, lote y vencimiento**. Si el tiquete no trae lote, se usa el número del
   documento para poder rastrearlo después.

> **El costo que se escribe es el de lo que se compra: la caja, no la tableta.** Si compró una caja
> de 20 tabletas en ₡6 900, escriba 6 900. El sistema reparte: cada tableta queda costando ₡345, y
> así el margen de vender por tableta sale bien. El buscador propone el último costo pagado por esa
> misma presentación, para no tener que buscarlo en una factura vieja.
4. **Registrar la compra.**

Entra al inventario con su costo y **queda en Finanzas › Por pagar**, marcada «sin comprobante».
Cuando el proveedor mande el electrónico, se concilia con esa cuenta y no se debe dos veces.

> **No se registra como un ajuste positivo.** Un ajuste dice «había más de lo que yo creía»: no
> tiene proveedor, ni costo de compra, ni cuenta por pagar. Si una compra se carga así, el kardex no
> sabe a quién se le compró, el costo promedio no se mueve y la plata que se debe no aparece.

### La factura que corresponde a una orden ya recibida

Es el caso más común y el que antes duplicaba el inventario.

1. **Inventario › Compras › Facturas de proveedores**, y abra el comprobante.
2. Elija la bodega.
3. En **«¿Corresponde a una orden de compra?»** aparecen las órdenes de ese proveedor que todavía
   no tienen factura, con cuánto se recibió de cada una. **Elija la que corresponde.**
4. Vincule cada línea del XML con su producto del catálogo.
5. **Registrar.**

Lo que ya había entrado al recibir la orden **no vuelve a entrar**. Si la factura trae más que lo
recibido, entra solo la diferencia. Y si la factura cobra un costo distinto al pedido, la diferencia
queda anotada en la orden: el sistema no decide quién tiene razón, lo muestra.

Si la mercadería **no** había entrado —la factura llegó con el camión y no hubo pedido—, deje
«No: la mercadería no había entrado» y todo entra normal.

### La orden de compra que arma la clínica

La sugerencia del sistema es una ayuda, no la única forma de pedir.

- **Editar una sugerida:** suba o baje cantidades, quite líneas, agregue productos que el sistema no
  propuso. Cada línea cambiada muestra al lado **«sugería 12»**, para que se vea qué se modificó.
- **Pasar una línea a otro proveedor:** en la línea, «Pasar a otro proveedor…». Si ese proveedor ya
  tiene una orden abierta, la línea se suma ahí; si no, se crea una.
- **Modificar una orden ya enviada:** se puede, pero **pide motivo**, queda en el historial y la
  orden **vuelve a aprobación**: quien la aprobó había aprobado otra cosa.
- **Una orden recibida no se edita.** Lo que llegó distinto de lo pedido se arregla en la recepción,
  que es donde se mira contra la mercadería.
- **Duplicar** una orden anterior, para los pedidos que se repiten.
- **Cancelar** con motivo. La orden no se borra: queda cancelada y explicada.
- **Historial:** quién la creó, la editó, la aprobó, la envió o la canceló, con la fecha y el motivo.

### Medicamentos controlados

Una compra de un producto con sustancia controlada **escribe sola su asiento de entrada** en el
libro de control, venga por donde venga: orden, factura electrónica o compra de urgencia. No hay un
paso aparte ni hay que acordarse de nada.

---

## Lo que el sistema no deja hacer, y por qué

- **Registrar dos veces el mismo tiquete del mismo proveedor.** Es el error de dedo más común
  —cargarlo, dudar, cargarlo otra vez— y sería mercadería inventada.
- **Ligarle dos facturas a una orden.** Una orden se factura una vez.
- **Cancelar una orden que ya recibió mercadería.** Esa entrada existe. Lo que sobra se devuelve al
  proveedor, que es otra cosa y queda registrada.
- **Dejar una orden sin líneas.** Si no va a pedir nada, cancélela con su motivo.

## Si algo sale mal

- **«Ese documento ya se registró de este proveedor»**: busque la compra con ese número; ya está.
- **«Esa orden ya tiene su factura»**: el comprobante que está registrando corresponde a otra orden,
  o ya se registró.
- **La factura dice una cantidad y la orden otra**: regístrela igual. La diferencia queda anotada y
  se resuelve hablando con el proveedor, no borrando la compra.
