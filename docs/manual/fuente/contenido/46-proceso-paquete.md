---
id: proceso-paquete
titulo: Vender un paquete prepagado y consumirlo
icono: paquetes
resumen: El cliente paga por adelantado; la clínica le debe sesiones.
bajada: Por qué cobrar un paquete no es vender, cómo baja el saldo y qué pasa con lo que no se usa.
origen: sistema
modulo: ventas
---

## El recorrido

{{esquema proceso-paquete | De armar el paquete a consumir la última sesión.}}

## Paso a paso, y dónde está cada cosa

| # | Qué se hace | Detalle |
|---|---|---|
| 1 | **Armar el paquete** | [Paquetes prepagados](cap:paquetes) |
| 2 | **Venderlo** | [Caja](cap:caja) |
| 3 | **Anotar el [[pasivo]]** | [Finanzas](cap:finanzas) |
| 4 | **Usar una sesión** | [Paquetes prepagados](cap:paquetes) |
| 5 | **Reconocer el ingreso** | [Resultados y rentabilidad](cap:resultados) |
| 6 | **Avisar lo que vence** | [Recordatorios y envíos](cap:envios) |

## Lo que más cuesta entender, y es lo importante

:::importante
**Cobrar un paquete no es vender todavía.** La plata entró, pero la clínica **debe cinco baños**.
Hasta que no los dé, eso es un **pasivo**: algo que le debe al cliente.

Por eso el ingreso **se reconoce de a poco**, una sesión por vez. Contarlo entero el día del cobro
haría que ese mes pareciera buenísimo y los cinco siguientes, malos — y los cinco siguientes son
cuando se hace el trabajo.
:::

## Lo que el paquete arrastra

| Al vender uno | Lo que pasa |
|---|---|
| El cliente queda con **saldo de sesiones** | Se ve en su ficha y en la caja |
| La clínica queda con un **pasivo** | Aparece en [Finanzas](cap:finanzas) |
| Cada sesión consumida | Baja el saldo y convierte su parte en ingreso |
| Una sesión que **vence sin usarse** | El sistema avisa antes de que pase |

## Cuando no sale así

| Lo que pasa | Qué hacer |
|---|---|
| El cliente quiere usarlo en otra sede | Puede: el paquete es **de la clínica**, no del local |
| Se le vencieron sesiones | Es una decisión de la clínica si se extienden; queda registrado |
| Quiere que se lo devuelvan | El saldo sin usar se puede dejar como [[saldo]] a favor |
| Trajo a otra mascota | El paquete es del **cliente**: revise cómo se armó |
| Le falta una sesión y pide un sexto baño | Se cobra aparte, al precio de lista |

## Relacionado

- [Paquetes prepagados](cap:paquetes)
- [Caja](cap:caja)
- [Finanzas](cap:finanzas)
- [Fidelización y referidos](cap:fidelizacion)
