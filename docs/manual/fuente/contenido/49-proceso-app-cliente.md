---
id: proceso-app
titulo: La app del cliente, de los dos lados
icono: chat
resumen: Qué hace el dueño en su teléfono y qué decide la clínica.
bajada: El mismo recorrido visto desde el teléfono y desde el mostrador, con la regla que lo gobierna todo.
origen: sistema
modulo: app_cliente
---

## El recorrido

{{esquema proceso-app-cliente | De abrir las reservas a que el dueño vea el carné.}}

## Paso a paso, y dónde está cada cosa

| # | Qué se hace | Detalle |
|---|---|---|
| 1 | **Abrir las reservas** | [App del cliente](cap:app-cliente) |
| 2 | **Pedir una cita** | El dueño, desde su teléfono |
| 3 | **Guardarle la hora** | Pasa solo |
| 4 | **Confirmar** | [App del cliente](cap:app-cliente) · [Agenda](cap:agenda) |
| 5 | **Publicar lo de la visita** | [Expediente y atención](cap:expediente) |
| 6 | **Ver carné y pagos** | El dueño |

## La regla que gobierna todo el módulo

:::importante
> **El cliente solo ve lo que usted publique. Nada sale del expediente por su cuenta.**

Aparece repetida en varias pestañas del expediente, y es literal: publicar es **una acción del
equipo, visita por visita**. No hay una casilla de «compartir todo».
:::

## Las dos decisiones que toma la clínica

| Decisión | Dónde | Qué cambia |
|---|---|---|
| **Cómo se confirman las citas** | App del cliente › Reservas | «Las confirma recepción» (esperan) o «quedan agendadas solas» (entran directo) |
| **Qué se puede pedir** | App del cliente › Reservas | Tipo por tipo, y **el nombre que ve el cliente puede ser otro**: adentro «Grooming raza pequeña · 60 min», en la app «Baño y corte» |

## La hora que se guarda y se suelta

:::importante
Cuando un cliente pide una cita, **la hora le queda guardada mientras la clínica contesta**. Si
nadie contesta en el plazo, **se suelta sola y al cliente se le avisa**.

Las dos mitades importan: sin la primera, dos clientes piden la misma hora; sin la segunda, un
hueco queda bloqueado para siempre por una solicitud que nadie miró.
:::

## Cuando no sale así

| Lo que pasa | Qué hacer |
|---|---|
| «No hay nada pendiente de contestar» | Ninguna solicitud espera: no es un error |
| Un tipo de cita no tiene franjas | Ningún profesional tiene horario para ese tipo: revise el horario y los médicos |
| El cliente dice que la app le soltó la hora | Es lo previsto; conteste dentro del plazo si quiere conservarla |
| «Todavía no hay nada para publicarle» | Nadie publicó nada de ese paciente |
| El cliente quiere ver el expediente completo | No se puede, y es a propósito |
| Pide cita para otra sede | La elige al reservar; ve las franjas de esa sede |

## Relacionado

- [App del cliente](cap:app-cliente)
- [Agenda y citas](cap:agenda)
- [Expediente y atención](cap:expediente)
- [Fidelización y referidos](cap:fidelizacion)
