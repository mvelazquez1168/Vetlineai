# Comprobante recibido digitado a mano — relevamiento previo

**Fecha:** 16 de diciembre de 2026, 23:35 (hora de Costa Rica del 15/12)
**Pedido:** Miguel, 15/12 a las 21:53 · punto 7 de la cola
**Estado:** relevamiento, sin construir. Miguel pidió explícitamente relevar antes «para no crear un
tercer camino que haga lo mismo».

---

## Los caminos que ya existen, y qué modelo usa cada uno

| Camino | Dónde | Qué escribe | ¿Pide XML? |
|---|---|---|---|
| **Comprobante recibido** | `facturacion/recibidos.ts` (`recibirComprobante`, `:101`) | `fact_comprobantes_recibidos` | **Sí, obligatorio** |
| **Compra desde el XML del proveedor** | `facturacion/compraDesdeXml.ts` (`registrarCompraDesdeXml`, `:272`) | `inv_ordenes_compra` + `inv_orden_compra_lineas` (migración 095) y el movimiento de inventario | **Sí** |
| **Gasto** | `finanzas/gastos.ts` (`registrarGasto`, `:98`) | `fin_gastos` | **No** |
| **Gasto desde un comprobante** | `finanzas/gastos.ts` (`gastoDesdeComprobante`, `:190`) | `fin_gastos`, ligado al comprobante recibido | — |

**No hay módulo `backend/src/compras/`:** las compras viven partidas entre `facturacion/
compraDesdeXml.ts` (el ingreso desde el XML) y las tablas `inv_*` del inventario.

---

## La respuesta a la pregunta de Miguel: sí comparten modelo, y el camino está casi armado

**`gastoDesdeComprobante` ya existe**, o sea que el puente «comprobante recibido → gasto» está
hecho; y `registrarCompraDesdeXml` ya hace «comprobante → orden de compra → inventario». Lo único
que falta en los dos casos es **de dónde salen las líneas cuando no hay XML**.

Entonces el comprobante digitado **no es un tercer camino**: es el mismo, con otra fuente de datos.
Lo que hay que construir es:

1. `recibirComprobante` deja de exigir XML y acepta un comprobante **digitado**: mismo registro en
   `fact_comprobantes_recibidos`, con `clave` en NULL y marcado como digitado.
2. Las líneas digitadas entran por la misma estructura que hoy produce `lineasDelXml` (`:42`): si se
   respeta ese tipo (`LineaDelXml`), **`registrarCompraDesdeXml` sirve igual** y no hay que
   duplicar ni el ingreso al inventario ni el vínculo con la orden de compra.
3. `gastoDesdeComprobante` funciona sin tocarlo.
4. La conciliación —cuando después llega el XML de esa misma factura— es un `UPDATE` sobre la fila
   digitada: le pone la clave y marca que ya no es digitada, en vez de crear una segunda.

**Mi recomendación, en una línea:** no hay que crear nada nuevo; hay que **sacarle el XML
obligatorio a `recibirComprobante`** y hacer que las líneas digitadas hablen el mismo tipo que
`lineasDelXml`. Es el cambio más chico y el que no deja dos verdades sobre la misma factura.

---

## Lo que la tabla pide cambiar — ya lo verifiqué contra la migración 091

```sql
clave        VARCHAR(50) NOT NULL CHECK (clave ~ '^[a-zA-Z0-9]{50}$'),
xml_recibido BYTEA       NOT NULL,
```

**Las dos son `NOT NULL`, y un comprobante digitado no tiene ninguna de las dos.** Hace falta una
migración que:

1. deje `clave` **nullable** y vuelva el CHECK condicional (`clave IS NULL OR clave ~ …`). **No se
   inventa una clave interna:** una clave de 50 caracteres inventada se parece demasiado a una real
   y el día menos pensado alguien la manda a Hacienda o la usa para conciliar;
2. deje `xml_recibido` **nullable**;
3. agregue `digitado BOOLEAN NOT NULL DEFAULT false` — y que el nombre diga lo que es, porque es lo
   que la pantalla muestra y lo que decide si se puede emitir el mensaje receptor;
4. **si hay un UNIQUE sobre `clave`, lo vuelva parcial** (`WHERE clave IS NOT NULL`): con varios
   digitados, todos con clave nula, un UNIQUE normal dejaría entrar solo al primero.

**La conciliación tiene sus tres datos en la tabla**: `emisor_identificacion` (proveedor),
`consecutivo` (número) y `total_comprobante` (monto). No hace falta agregar ninguna columna para la
terna que definió Miguel.

Y el comportamiento de las líneas que pidió —la última arriba, el cursor en Cantidad, el total
visible— **ya está implementado en «Registrar una compra»**: se reusa ese componente, no se escribe
otro.

---

## Por qué no lo construí esta noche

El entorno local está caído (ver la bitácora) y esto toca cuentas por pagar, gastos e inventario a
la vez. Escribirlo sin poder correr un verificador sería la quinta cosa sin probar de la noche
encima de tres que ya tocan la caja. El relevamiento deja decidido el **cómo**, que es lo que Miguel
pidió primero, y la construcción arranca con el entorno de vuelta.
