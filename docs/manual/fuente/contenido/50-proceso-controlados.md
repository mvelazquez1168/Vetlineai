---
id: proceso-controlados
titulo: Medicamentos controlados, del alta al arqueo
icono: controlados
resumen: El circuito donde cada mililitro tiene que estar contado.
bajada: De declarar la sustancia al libro firmado, con la merma que se registra con testigo y el arqueo que no se puede maquillar.
origen: sistema
modulo: inventario
---

## El recorrido

{{esquema proceso-controlados | De declarar la sustancia al cierre firmado del libro.}}

## Paso a paso, y dónde está cada cosa

| # | Qué se hace | Detalle |
|---|---|---|
| 1 | **Declarar la sustancia** | [Medicamentos controlados](cap:controlados) |
| 2 | **Recibir la compra** | [Compras](cap:compras) · entra al libro |
| 3 | **Prescribir** | [Receta](cap:receta) |
| 4 | **Administrar** | [Expediente y atención](cap:expediente) |
| 5 | **Registrar la merma** | [Medicamentos controlados](cap:controlados) |
| 6 | **Arquear** | [Medicamentos controlados](cap:controlados) |
| 7 | **Firmar el cierre** | [Medicamentos controlados](cap:controlados) |

## Por qué el libro no se puede inventar

:::importante
> «El libro **se arma con los movimientos de inventario**: no hay un segundo registro que pueda
> no coincidir.»

No es un cuaderno aparte que alguien llena al final del mes copiando del sistema. Es **la misma
información**, mirada desde el otro lado. Por eso no puede diferir: no hay dos lugares donde
pueda diferir.
:::

## La merma, que es lo que nadie espera

Un frasco de 10 mL del que se usan 1,44: **sobran 8,56 que no se pueden guardar**. Eso se
desecha, y el desecho **se registra con testigo**.

:::importante
Sin la merma, el libro no cuadra nunca: el [[saldo]] diría que quedan ocho mililitros que ya no
existen. Por eso **la atención no cierra con un controlado sin dosis, [[lote]] o frasco**: es una de
las dos únicas reglas que bloquean el cierre.
:::

## El arqueo

Contar lo que hay **contra el saldo del libro**. Si no coincide, la diferencia queda con su
motivo y con quién contó.

:::importante
**Un libro cerrado y firmado ya no se toca.** Es lo que lo vuelve un documento y no una planilla:
si se pudiera corregir hacia atrás, no probaría nada.
:::

## Cuando no sale así

| Lo que pasa | Qué hacer |
|---|---|
| El frasco se cayó y se rompió | Es una merma, con su motivo y su testigo |
| Falta producto y nadie sabe por qué | El [[arqueo]] lo registra igual: esconderlo es lo grave |
| Se recibió sin lote | No se puede: el lote es obligatorio en un controlado |
| Hay que corregir un asiento viejo | Se hace un **ajuste**, que deja los dos movimientos a la vista |
| El responsable del resguardo cambió | Se actualiza en [Cumplimiento](cap:cumplimiento) |
| La clínica tiene dos locales | **Cada sede tiene su propio libro y su propio responsable** |

## Relacionado

- [Medicamentos controlados](cap:controlados)
- [Catálogos, cumplimiento y auditoría](cap:cumplimiento)
- [Inventario](cap:inventario)
- [Receta](cap:receta)
- [Una cirugía](cap:proceso-cirugia)
