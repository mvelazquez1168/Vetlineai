---
id: proceso-cirugia
titulo: Una cirugía con presupuesto y consentimiento
icono: estancia
resumen: El caso donde el papel importa tanto como el bisturí.
bajada: Del presupuesto aceptado al alta, con el consentimiento firmado, los insumos descontados y el cobro final.
origen: sistema
modulo: expediente
---

## El recorrido

{{esquema proceso-cirugia | Una cirugía, del presupuesto al alta.}}

## Paso a paso, y dónde está cada cosa

| # | Qué se hace | Detalle |
|---|---|---|
| 1 | **Armar el presupuesto** | [Presupuestos](cap:presupuestos) |
| 2 | **Entregarlo** | [Presupuestos](cap:presupuestos) |
| 3 | **Aceptar** | Se convierte en [cuenta](cap:caja) |
| 4 | **Firmar el consentimiento** | [Consentimientos](cap:consentimientos) |
| 5 | **Operar** | [Estancia y cirugía](cap:estancia) |
| 6 | **Llevar la estancia** | [Estancia y cirugía](cap:estancia) |
| 7 | **Dar el alta** | [Estancia y cirugía](cap:estancia) |
| 8 | **Cobrar el total** | [Caja](cap:caja) |

## Lo que no se puede saltear

:::importante
**El consentimiento se firma antes, no después.** Queda en el [[expediente]] con **quién firmó,
quién fue testigo y cuándo**. Es el documento que contesta la pregunta que aparece seis meses
después, cuando ya nadie se acuerda de la conversación.
:::

:::importante
**El presupuesto tiene vigencia.** Pasada, convertirlo **pregunta con qué precio cobrar**: el del
presupuesto o el de hoy. El plazo es una [política de la clínica](cap:configuracion#politicas).
:::

## Lo que se va cargando sin que nadie sume

| Mientras pasa esto… | …la cuenta recibe |
|---|---|
| Se usa un insumo del quirófano | Su [[cargo]], y la [[bodega]] lo descuenta |
| El paciente pasa la noche | El día de [[estancia]] |
| Se le aplica un medicamento | La dosis, y si es [[medicamento controlado]], su asiento en el libro |
| Se pide un estudio | El cargo del estudio |

Al cobrar, **todo eso ya está en la cuenta**: no hay que reconstruir la cirugía de memoria.

## Cuando no sale así

| Lo que pasa | Qué hacer |
|---|---|
| El cliente pide pagar en partes | Cobre un [anticipo](cap:caja); el [[saldo]] queda en su cuenta |
| La cirugía se complica y sube el costo | Avísele antes: un presupuesto superado sin aviso es un reclamo seguro |
| El dueño no puede venir a firmar | El consentimiento tiene una [página pública de un solo uso](cap:consentimientos) |
| Hay que internarlo más días | La estancia sigue cargando; el alta la da el médico |
| Se usó más anestésico del previsto | La [merma se registra con testigo](cap:controlados) |

## Relacionado

- [Presupuestos](cap:presupuestos)
- [Consentimientos](cap:consentimientos)
- [Estancia y cirugía](cap:estancia)
- [Medicamentos controlados](cap:controlados)
- [Una consulta completa](cap:proceso-consulta)
