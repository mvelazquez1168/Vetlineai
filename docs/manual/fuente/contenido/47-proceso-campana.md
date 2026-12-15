---
id: proceso-campana
titulo: Una campaña a clientes, de punta a punta
icono: crm
resumen: De la lista al resultado medido, pasando por el consentimiento y el tope diario.
bajada: Quiénes entran, quién aprueba el texto, por qué sale en tandas y cómo se sabe después si sirvió.
origen: sistema
modulo: crm
---

## El recorrido

{{esquema proceso-campana | De armar el segmento a medir la iniciativa.}}

## Paso a paso, y dónde está cada cosa

| # | Qué se hace | Detalle |
|---|---|---|
| 1 | **Armar el segmento** | [CRM](cap:crm) |
| 2 | **Escribir el mensaje** | [CRM](cap:crm) |
| 3 | **Aprobar** | [CRM](cap:crm) |
| 4 | **Enviar por tandas** | [Recordatorios y envíos](cap:envios) |
| 5 | **Despachar el WhatsApp** | [WhatsApp asistido](cap:whatsapp) |
| 6 | **Marcar el resultado** | [WhatsApp asistido](cap:whatsapp) |
| 7 | **Medir la iniciativa** | [Asesor de gestión](cap:asesor#de-la-respuesta-a-la-accion-las-iniciativas) |

## Las tres puertas que atraviesa un mensaje

:::importante
Antes de que un mensaje salga, el sistema comprueba tres cosas, en este orden:

1. **¿El cliente dio [[consentimiento]]?** Sin eso no sale, y no hay forma de forzarlo.
2. **¿Cuál es su canal preferido?** Si prefiere correo, va por correo aunque la campaña sea de
   WhatsApp.
3. **¿Queda cupo en la tanda de hoy?** Hay un tope diario; lo que excede espera al día siguiente.
:::

## Por qué se aprueba el texto

:::importante
«Una campaña **aprobada ya no se edita**: la aprobación es donde alguien se hace responsable del
texto que sale.»

Es la diferencia entre un mensaje que salió con un error de precio y un mensaje que alguien leyó
antes de que llegara a cuatrocientos clientes.
:::

## Cómo se sabe si sirvió

La campaña puede quedar anotada como **iniciativa**: el sistema **guarda el valor de la métrica al
empezar** y lo vuelve a medir al llegar su horizonte, con la misma función.

:::importante
Y dice lo que no puede decir: «Que la métrica haya mejorado **no prueba que la acción la movió**:
en el mismo período pasaron otras cosas».
:::

## Cuando no sale así

| Lo que pasa | Qué hacer |
|---|---|
| El segmento trae menos gente de la esperada | Mírelo: suele ser el consentimiento o un dato faltante |
| Hay clientes sin precio para lo que se les ofrece | [Calidad de datos](cap:migracion) lo lista aparte |
| Hace falta corregir el texto después de aprobar | Se cancela y se arma otra; la cancelación pide motivo |
| El canal de WhatsApp está apagado | Todo sale por correo, y la bandeja queda vacía |
| Un cliente pide que no le escriban más | Se retira el consentimiento: corta todo, sin excepción |
| La campaña se duplicó por un doble clic | Se cancela la segunda **con su motivo escrito** |

## Relacionado

- [CRM](cap:crm)
- [Recordatorios y envíos](cap:envios)
- [WhatsApp asistido](cap:whatsapp)
- [Fidelización y referidos](cap:fidelizacion)
- [Asesor de gestión](cap:asesor)
