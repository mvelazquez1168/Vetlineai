---
id: proceso-compra
titulo: Comprar mercadería y pagarle al proveedor
icono: compras
resumen: De la orden a la factura pagada, con la existencia y el costo al día.
bajada: El circuito que cruza inventario y finanzas, y los tres momentos donde se suele perder la plata.
origen: sistema
modulo: inventario
---

## El recorrido

{{esquema proceso-compra | De la orden de compra al pago del proveedor.}}

## Paso a paso, y dónde está cada cosa

| # | Qué se hace | Detalle |
|---|---|---|
| 1 | **Ver qué falta** | [Inventario](cap:inventario) · [Reportes](cap:reportes#inventario-critico) |
| 2 | **Hacer la orden** | [Compras y proveedores](cap:compras) |
| 3 | **El proveedor envía** | Con su factura electrónica |
| 4 | **Recibir** | [Compras y proveedores](cap:compras) |
| 5 | **Costo y [[existencia]]** | [Inventario](cap:inventario) |
| 6 | **Cuenta por pagar** | [Finanzas](cap:finanzas) |
| 7 | **Pagar** | [Finanzas](cap:finanzas) |

## Los tres momentos donde se pierde plata

:::importante
**1. Pedir lo que ya viene en camino.** El tablero lo avisa: «1 de los que están bajo el mínimo
**ya tienen una orden en camino**: esos no hay que volver a pedirlos».

**2. Recibir sin [[lote]] ni vencimiento.** Sin eso no hay forma de saber qué vence ni de
rastrear un lote si el proveedor lo retira.

**3. Recibir sin conciliar contra la factura.** Si lo recibido y lo facturado no se comparan, las
diferencias de precio se descubren meses después, dentro del margen.
:::

## Lo que cambia el costo

:::importante
**El [[costo promedio]] se actualiza al recibir, no al vender.** Por eso una compra mal recibida
—cantidad equivocada, precio equivocado— ensucia el [[margen]] de todo lo que se venda después,
hasta que alguien lo corrija.
:::

## Cuando no sale así

| Lo que pasa | Qué hacer |
|---|---|
| Llega menos de lo pedido | **Recepción parcial**: la orden queda abierta por el resto |
| Llega algo que no se pidió | No lo reciba contra esa orden; hable con el proveedor |
| Es una compra de urgencia, con tiquete de papel | **[Compra directa](cap:compras)**: entra al inventario en un solo paso, sin orden |
| La factura llega después de la mercadería | Reciba primero; registre la cuenta por pagar cuando llegue |
| El precio facturado no es el de la orden | La diferencia se ve al conciliar: ahí se reclama |
| Hay que repartir una compra entre dos locales | **Compra consolidada**: una orden, y el reparto al recibir |

## Relacionado

- [Compras y proveedores](cap:compras)
- [Inventario](cap:inventario)
- [Finanzas](cap:finanzas)
- [Medicamentos controlados](cap:controlados)
- [Cerrar la caja del día y el mes](cap:proceso-cierre)
