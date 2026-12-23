# Devolución del IVA en servicios de salud pagados con tarjeta — 23 de diciembre de 2026

Ley 9635, artículo 11, y Reglamento del IVA, artículo 39. Pedido de Miguel.

## Lo que había

`facturacion/calculo.ts` dejaba `TotalIVADevuelto` en **cero a propósito**, con esta nota:

> «el régimen de devolución del IVA aplica a servicios de salud HUMANA, y los CABYS de medicina
> veterinaria no están en ese supuesto. Si algún día una clínica factura un servicio que sí
> califique, esto hay que implementarlo con la fórmula del Anexo.»

La decisión cambió: la **tarifa 04** del catálogo de Hacienda dice, textualmente, «servicios de
salud **o veterinarios**», y Medicavet los cobra con tarjeta todos los días.

## La regla, en un solo lugar

`devolucionDeIva()` en `facturacion/calculo.ts` —al lado de donde estaba el cero— y la usan **los
dos** caminos: el comprobante electrónico y la caja (`ventas/devolucionIva.ts`). Si fueran dos
funciones, el tiquete y la factura podrían decir números distintos de la misma venta.

- Solo **tarifa 04**. El 13 % no entra aunque vaya en la misma cuenta. El código 06 también vale
  4 % pero es `soloEnNotas`: no se emite en una venta.
- **No es un descuento**: la línea conserva su base y su impuesto, y el impuesto declarado no baja.
  Lo que baja es el total a pagar.

### La parte circular, y cómo se resolvió

En un pago mixto la devolución es proporcional a lo pagado con tarjeta, pero lo pagado con tarjeta
depende del total, y el total depende de la devolución. Se corta tomando la fracción **del reparto
tal como lo declara quien cobra**, y la pantalla recalcula en vivo para que el total se vea antes de
confirmar. La alternativa era despejar una ecuación de segundo grado: da un número ligeramente
distinto y no hay forma de explicárselo a nadie.

### Tres decisiones que son del contador, no del código

Políticas de la clínica (*Administración → Políticas → Caja*), migración 332:

| Clave | Por omisión |
|---|---|
| `iva.devolucion_tarjeta` | `true` |
| `iva.devolucion_en_pago_mixto` | `proporcional` (o `completa`, o `ninguna`) |
| `iva.devolucion_sinpe` | `false` |

SINPE **no** devuelve por omisión: la ley nombra la «tarjeta de crédito o débito» y Hacienda lo
lista como medio aparte. Decir que sí sería interpretar.

## Dónde se ve

- **Pantalla de cobro**: al elegir tarjeta, «IVA devuelto por pago con tarjeta −₡2 000 · total a
  cobrar ₡50 000», con el título y el botón ya en el total reducido. Lo calcula el servidor
  (`POST /ventas/cuentas/:id/cobrar/vista-previa`, la misma función que después cobra).
- **Tiquete y documento interno**: la línea entre el IVA y el total, y el total pasa a decir
  **TOTAL COBRADO**.
- **Factura electrónica v4.4**: `TotalIVADevuelto` en el resumen, y el cobro con tarjeta reducido en
  ese monto para que los medios sumen `TotalComprobante`.
- **Cierre de caja**: aparte, en la tarjeta de cobros. **No entra en el esperado del arqueo**,
  porque el datáfono cobró el monto reducido.
- **Reporte de IVA** y **exportación contable** (cuadernos de ventas y de cobros): columna propia,
  **sin restarla del IVA** — la clínica lo declara entero y lo recupera después.

## Cuatro defectos reales encontrados construyéndolo

1. **El tiquete nunca cargó el desglose de IVA por tarifa.** Se agregó el 20/12 con
   `c.rows[0].cuenta_id ? await desgloseDeIva(...) : []`, y `cuenta_id` **no viajaba en el SELECT**.
   `undefined` es falso, así que el desglose salía vacío **siempre** y el tiquete caía a la línea
   única «Impuesto» de antes. Se veía bien —el total seguía correcto—, solo que sin lo único que se
   había pedido. Lo encontró este verificador.
2. **Un solo medio de pago no lleva monto.** Hacienda solo exige `TotalMedioPago` desde el segundo,
   así que el monto llegaba en `undefined` y sumaba 0: una consulta entera pagada con tarjeta
   calculaba «no se pagó con tarjeta» y no devolvía nada. Con un solo medio la fracción es todo o
   nada.
3. **La caja rechazaba la venta.** `cobrar()` exige que los medios cubran el total facturado —«una
   venta facturada no queda a medio cobrar»—, y con la devolución los medios suman menos **a
   propósito**. Toda venta de un servicio al 4 % pagada con tarjeta se rechazaba pidiendo «₡2 000
   que faltan».
4. **El subtotal del cuaderno de ventas de la exportación contable** salía de
   `total_comprobante − total_impuesto`, que daba lo mismo mientras el IVA devuelto fue siempre
   cero. Con una devolución daba «neto menos lo devuelto»: un subtotal que no es el de ninguna
   línea. Ahora sale de `total_venta_neta`.

## Verificación

`verificar_iva_devuelto.ts` — **30/30**, sin `--transpile-only`. Lo que exige:

- ₡50 000 al 4 % con tarjeta → se devuelven ₡2 000 y se cobran ₡50 000;
- en efectivo, nada; SINPE, nada por omisión y sí con la política encendida;
- mixto 50/50 → ₡1 000, y `ninguna` → cero;
- el alimento al 13 % en la misma cuenta **no** entra;
- **la cuenta queda saldada**: cobrado + devuelto = total, saldo cero;
- el tiquete lo trae, y **reimprimirlo después de cambiar la política da el mismo número**;
- el XML lleva `TotalIVADevuelto` y **valida contra el XSD oficial v4.4** —el de un solo medio y el
  del pago mixto—;
- en mixto, los medios suman **exactamente** `TotalComprobante`, y la resta sale de la tarjeta y no
  del efectivo (es lo que haría rechazar el comprobante);
- un REP no declara IVA devuelto;
- el esperado del arqueo son ₡50 000, no ₡52 000.

También: `verificar_lineas_en_caja` 25/25, `verificar_cobrado_neto` 24/24,
`verificar_caja_sin_facturacion` 16/16, `verificar_clave_y_calculo` OK, `verificar_xml_y_firma` OK,
`verificar_factura_contra_digitalvet` 62/62, `verificar_rutas_unicas` OK, `npm run build` limpio y
`tsc --noEmit` del backend limpio.

## Manual

`docs/ayuda/iva-devuelto-por-pago-con-tarjeta.md`, en el capítulo de **Caja** —no en facturación:
se aplica al cobrar, y Medicavet la usa con el envío a Hacienda apagado.

## La prueba contra producción, en Medicavet Pruebas

Con un usuario **desechable** creado por el camino de invitación del propio sistema, en la clínica
de pruebas. No se tocó ninguna credencial existente ni ningún dato de Medicavet.

Servicio real del catálogo: **2 TOMAS RX INVET**, ₡35 000 con IVA (neto ₡33 653,85 + ₡1 346,15 al
4 %).

| Caso | IVA devuelto | A cobrar | Motivo |
|---|---|---|---|
| Pagado con **tarjeta** | ₡1 346,15 | **₡33 653,85** | `completa` |
| El mismo, en **efectivo** | ₡0 | ₡35 000 | `sin_medio_electronico` |
| **Mixto**, mitad y mitad | ₡673,08 | ₡34 326,92 | `proporcional` |

Y el cobro de verdad del primero: `total 33 653,85 · ivaDevuelto 1 346,15 · documento interno #5`;
el tiquete trae `iva_devuelto 1346.15` y el desglose `[{04, 4 %, base 33 653,85, impuesto
1 346,15}]`; y la cuenta queda **cobrado ₡33 653,85 · IVA devuelto ₡1 346,15 · saldo ₡0**.

Al terminar se anularon las ocho cuentas de prueba que quedaron sin cobrar y se desactivó el
usuario desechable. La cuenta cobrada se dejó como evidencia.

### Lo que NO se hizo

**La pasada visual.** El Chrome de Miguel tenía abierta una sesión de **Medicavet** —datos reales—
y entrar como otro usuario habría cerrado la suya. Lo verificado es la API de producción, no la
pantalla: la línea «IVA devuelto por pago con tarjeta» en el panel de cobro y en el tiquete está
construida y compila, pero nadie la vio dibujada.
