# Devoluciones, anulaciones y notas de crédito desde la caja — relevamiento

**Fecha:** 16 de diciembre de 2026, 05:10
**Pedido:** Miguel, 15/12 a las 22:06 · punto 6 de la tanda de la noche
**Estado:** **relevamiento, sin construir.** El entorno local está caído (ver la bitácora de la
noche) y no se puede verificar nada contra la base; construir esto a ciegas sería apilar otra cosa
sin probar sobre una caja que ya tiene cuatro commits sin correr.

---

## El diagnóstico de Miguel es exacto, y lo confirmé leyendo

`backend/src/ventas/aprobaciones.ts` tiene todo el motor:

| Qué | Dónde |
|---|---|
| `solicitarAprobacion` | `aprobaciones.ts:51` |
| `resolverAprobacion`, con su rama por tipo | `aprobaciones.ts:82` (casos en `:135`, `:137`, `:142`) |
| `devolverCargo` | `aprobaciones.ts:222` |
| `aprobacionesPendientes` | `aprobaciones.ts:278` |
| Los seis tipos | `anular_cobro`, `anular_comprobante`, `devolucion`, `exceso_credito`, `descuento`, `diferencia_arqueo` (`:24`) |
| La ruta HTTP | `POST /ventas/aprobaciones` y `POST /ventas/aprobaciones/:id/resolver` |
| La función del navegador | `ventasApi.solicitarAprobacion` (`frontend/src/lib/ventasApi.ts:671`) |

**Y ninguna pantalla la llama.** Busqué `solicitarAprobacion` en todo `frontend/src/pages` y
`frontend/src/components`: **cero resultados**. `AprobacionesVentas.tsx` solo *resuelve* las que ya
existen, y no hay forma de que exista ninguna.

O sea: el cajero no puede pedir una devolución ni una anulación, el administrador tiene una pantalla
para aprobar una lista que siempre está vacía, y `devolverCargo` —que mueve inventario y plata— no
tiene ningún camino que lo invoque. **Está construido el motor y falta el arranque.**

---

## Lo que hay que construir, en orden de dependencia

1. **Los tres botones en la caja**, sobre un cobro o una cuenta cobrada: «Devolver productos»
   (líneas y cantidades, con parcial), «Anular la venta» y «Corregir el monto». Cada uno pide motivo
   y llama a `solicitarAprobacion` con su `tipo` y `referenciaId`.
2. **Autoaprobación del administrador**: si quien pide tiene el permiso de aprobar, se resuelve en
   el mismo paso. **Ojo con el control que ya existe**: `resolverAprobacion` rechaza que la misma
   persona apruebe lo que pidió (y el comentario del código cuenta que el agujero existió). Para que
   el administrador pueda hacerlo en un paso hay que decidirlo explícitamente ahí, dejando
   registrado que la aprobó él mismo — no saltándose el control.
3. **El dinero de vuelta en la sesión de caja**, por el medio que corresponda, o como saldo a favor.
4. **El cierre de caja con las devoluciones del día aparte**, restando de lo cobrado.
5. **La nota de crédito**: `/comprobantes/:id/nota-credito` ya existe. Con el envío a Hacienda
   apagado queda **pendiente de emitir**, que es justo lo que el interruptor de esta misma noche
   (migración 310) hace posible decir sin mentir.
6. **Devolución sobre una factura de Digital Vet**: solo preparado y anotado, como pidió Miguel. La
   nota de crédito referencia la clave de esa factura; el XSD lo admite por
   `InformacionReferencia`, y el motor ya la escribe (`xml.ts`, el bloque de referencias).

---

## Dos cosas que conviene mirar antes de construir

1. **El control de «quien cobra no aprueba lo suyo» está escrito con el campo
   `solicitadaPor` obligatorio**, y el comentario del código explica que cuando era opcional el
   cajero podía aprobarse su propia anulación apretando dos botones. Cualquier atajo para la
   autoaprobación del administrador tiene que pasar por ahí, no por los costados.
2. **La devolución mueve inventario.** El relevamiento de la marcha blanca ya midió que el cargo de
   un producto descarga el lote en el momento, incluso si el cobro no se completa. Una devolución
   que no vuelva al **mismo lote** deja el inventario cuadrado en total y descuadrado por lote, que
   es peor que descuadrado a secas porque no se ve.
