---
id: proceso-cierre
titulo: Cerrar la caja del día y el mes
icono: caja
resumen: El arqueo de cada tarde y lo que se hace una vez al mes.
bajada: Por qué se cuenta el efectivo sin ver el esperado, qué pasa con una diferencia y qué hay que revisar antes de cerrar el mes.
origen: sistema
modulo: ventas
---

## El recorrido

{{esquema proceso-cierre-de-caja | Del fondo inicial al cierre del mes.}}

## Paso a paso, y dónde está cada cosa

| # | Qué se hace | Detalle |
|---|---|---|
| 1 | **Abrir la caja** | [Caja](cap:caja) |
| 2 | **Cobrar todo el día** | [Caja](cap:caja) |
| 3 | **Contar el efectivo** | [Caja](cap:caja) |
| 4 | **Ver la diferencia** | [Caja](cap:caja) |
| 5 | **Aprobar si se pasa** | El umbral es una [política](cap:configuracion#politicas) |
| 6 | **Depositar y conciliar** | [Finanzas](cap:finanzas) |
| 7 | **[[Cierre del mes\|Cerrar el mes]]** | [Finanzas](cap:finanzas) |

## Por qué se cuenta a ciegas

:::importante
La [política](cap:configuracion#politicas) **Contar la caja sin ver el esperado** lo explica mejor
que cualquier manual:

> «Al cerrar la sesión, quien cuenta **no ve cuánto debería haber** hasta que confirma su conteo.
> Después el sistema muestra el esperado, la diferencia y pide el motivo. **Es el control que
> convierte el [[arqueo]] en una medición y no en una copia.**»
:::

## Qué pasa con una diferencia

| Si la diferencia… | …entonces |
|---|---|
| Es cero | La sesión cierra sin más |
| Está dentro del umbral | Se pide **el motivo** y cierra |
| Pasa el umbral | **La tiene que aprobar un administrador** |

**La diferencia nunca se borra.** Queda con su motivo, con quién contó y con quién aprobó.

## Antes de cerrar el mes

| Qué revisar | Dónde |
|---|---|
| Que no queden **atenciones sin cerrar** | [Bandeja del día](cap:reportes#la-bandeja-del-dia) |
| Que no queden **cuentas abiertas viejas** | [Caja](cap:caja) |
| Que los **gastos** estén asentados | [Finanzas](cap:finanzas) |
| Que las **cuentas por pagar** estén al día | [Finanzas](cap:finanzas) |
| Que la **cobranza** esté trabajada | [Finanzas](cap:finanzas) |
| El **resumen de [[IVA]]** | [Resultados y rentabilidad](cap:resultados#iva-del-periodo) |

:::consejo
El resumen de IVA **no es la declaración**: la presenta el contador, y es él quien decide qué es
acreditable.
:::

## Cuando no sale así

| Lo que pasa | Qué hacer |
|---|---|
| Falta plata y nadie sabe por qué | Cierre con el motivo que corresponda: esconderla es peor |
| Sobra plata | También es una diferencia, y también lleva motivo |
| Alguien se fue sin cerrar su caja | Un administrador puede cerrarla; queda registrado quién |
| Hay que cobrar con la caja cerrada | Abra una sesión nueva |
| El depósito no coincide con lo cobrado | Concilie en finanzas: ahí se ve qué falta |

## Relacionado

- [Caja](cap:caja)
- [Finanzas](cap:finanzas)
- [Resultados y rentabilidad](cap:resultados)
- [Configuración de la clínica](cap:configuracion)
