---
id: plan
titulo: Plan y suscripción
icono: plan
resumen: Qué plan tiene la clínica, qué módulos incluye, qué es el crédito de IA y cómo se consume.
bajada: Lo que la clínica le paga a Vetline: su plan, sus cupos, el crédito de inteligencia artificial del período y dónde se ve en qué se gastó.
origen: sistema
modulo: expediente
---

## Para qué sirve

Es lo único del sistema que **no trata de la clínica sino de la relación con Vetline**: qué plan
tiene contratado, cuántos agentes y médicos entran en él, cuánto crédito de IA trae y cuánto se
lleva consumido.

> «Lo que la clínica paga por Vetline, lo que lleva consumido y sus comprobantes.»

**Quién lo usa.** Solo quien administra la clínica. Nadie más lo ve en el menú.

## Antes de empezar

:::antes
- Ser **administrador** de la clínica.
- Para recargar o cambiar de plan, un **[[medio de pago]] registrado**. Sin él, los botones lo dicen
  y no dejan seguir.
- Para que el comprobante salga bien, los **datos fiscales** cargados.
:::

## La pantalla

{{captura plan-y-consumo | **Administración › Plan y suscripción**, pestaña **Plan y consumo**.}}

{{partes
1. **El plan actual**, con su precio, su vencimiento y **Cambiar plan**.
2. **Agentes** y **médicos**: cuántos usa de cuántos entran, y cuántos quedan.
3. **El crédito del período**, que se otorga solo al empezar cada mes.
4. **El [[saldo]] de IA**, con la barra que separa el crédito del plan del comprado.
5. **El consumo del período**, por tipo.
}}

## Qué incluye un plan

Tres cosas, y conviene no confundirlas:

| Qué | Qué significa |
|---|---|
| **Cupo de agentes de IA** | Cuántas especialidades puede tener habilitadas la clínica |
| **Cupo de médicos** | Cuántas personas con rol médico pueden estar activas. **Una invitación pendiente ya ocupa uno** |
| **Crédito de IA por período** | Cuánta inteligencia artificial entra en el precio del plan |

{{captura plan-cambiar | **Cambiar plan**: los cuatro planes, con sus cupos y su crédito.}}

| Plan | Al mes | Agentes | Médicos | Crédito de IA |
|---|---|---|---|---|
| **Básico** | USD 49 | 1 | 2 | USD 10 por período |
| **Pro** | USD 99 | 3 | 5 | USD 15 |
| **Max** | USD 149 | 5 | 10 | USD 25 |
| **Full** | USD 249 | Todos | 20 | USD 50 |

:::consejo
La propia pantalla dice cuál es la alternativa cuando el plan queda corto: «¿Necesita más
agentes, médicos o crédito de los que ofrece su plan actual? **Elija un plan superior arriba, o
recargue su saldo sin cambiar de plan**». Si lo que falta es crédito y no cupos, recargar sale
más barato que subir de plan.
:::

Abajo del todo está **Cancelar mi suscripción**.

## Los módulos

{{captura plan-modulos | **Estado de Vetline Clinic**: qué módulos tiene encendidos la clínica.}}

El plan define **cupos y crédito**; los **módulos** son otra cosa y se ven en
**Administración › Estado de Vetline Clinic**: expediente clínico, inventario y farmacia, ventas
y caja, facturación electrónica, CRM y fidelización, finanzas y cuentas, y app del cliente.

> «Se habilitan de a uno; los que todavía no están disponibles no muestran nada.»

:::importante
**Un módulo apagado no está escondido: no existe para esa clínica.** No aparece en el menú y nadie
entra aunque escriba la dirección. Si le falta uno, se pide: no es algo que se encienda desde
acá.
:::

## El crédito de IA

Es **plata reservada para lo que hace la inteligencia artificial**, y funciona como el saldo de un
teléfono prepago: se otorga una cantidad al empezar el período, se va gastando, y se puede
recargar.

:::importante
Hay **dos clases de crédito**, y la barra de la pantalla los separa a propósito:

| Clase | De dónde sale | Cuándo se vence |
|---|---|---|
| **Crédito del plan** | Entra con el plan, al iniciar cada período | **Expira a fin de mes**: lo que no se usó no se acumula |
| **Crédito comprado** | De una recarga | **No expira** |

Se gasta primero el del plan, que es el que se vence. El comprado queda para cuando haga falta.
:::

### Qué consume crédito

| Tipo | Qué lo gasta |
|---|---|
| **Consultas clínicas** | Los [casos con IA](cap:caso-ia), la [validación de la receta](cap:receta), la [lectura del laboratorio](cap:laboratorio), el **dictado** de la consulta y el asistente de la [app del cliente](cap:app-cliente) |
| **Operativo** | El [asesor de gestión](cap:asesor), el resumen del día, el panel **Preguntar…** y la [voz del cliente](cap:fidelizacion) |
| **Análisis rehechos a pedido** | Volver a generar una síntesis que ya estaba hecha |
| **Cortesía** | Lo que Vetline no cobra |

:::importante
**No consume crédito nada de lo que la clínica hace sin IA.** Cobrar, agendar, facturar, mover
inventario o escribir el expediente a mano no gastan un centavo de este saldo: el crédito es
únicamente para lo que le pide algo a un modelo.
:::

:::consejo
El **dictado** es el único servicio de IA que se puede apagar entero, desde
[Administración › Clínica › Notificaciones y servicios de IA](cap:configuracion#notificaciones-y-servicios-de-ia).
Ahí aparece marcado como **«consume crédito de IA»**.
:::

### Dónde se ve en qué se gastó

**Consumo de este período**, en la misma pantalla: una fila por tipo, con **cuántas veces** y
**cuánto**.

:::consejo
Mire la columna de cantidad junto a la de monto. Un consumo alto con pocas llamadas y uno bajo
con muchas se arreglan distinto: el primero es un caso largo, el segundo es un hábito.
:::

## Recargar

{{captura plan-recargar | **Recargar crédito**: los tres paquetes, con el crédito extra a la vista.}}

:::pasos
1. **Recargar crédito**, desde el bloque del saldo.
2. Elija el paquete.
3. Se cobra al medio de pago registrado y **el saldo se acredita en el momento**.
:::

| Paquete | Se paga | Se acredita |
|---|---|---|
| **Mínima** | USD 25 | USD 25 |
| **Media** *(recomendada)* | USD 50 | USD 55 — con USD 5 extra |
| **Grande** | USD 100 | USD 115 — con USD 15 extra |

Debajo queda el **historial de recargas**.

## Autorecarga

{{captura plan-autorecarga | **Configurar autorecarga**: el umbral, el paquete y el tope mensual.}}

«Recarga su saldo automáticamente cuando cae por debajo de un umbral.»

| Qué se configura | Para qué |
|---|---|
| **Umbral que la dispara** | Con cuánto saldo se recarga sola |
| **Paquete a recargar** | Cuál de los tres |
| **Tope mensual** *(opcional)* | **Es un monto, no una cantidad de recargas** |

:::importante
Dos cosas que la pantalla dice y conviene leer:

- «**Un fallo no se reintenta automáticamente** — se le avisa y usted decide.» Una tarjeta
  rechazada no se reintenta sola hasta vaciar la cuenta.
- Al llegar al tope mensual «**se detiene la recarga automática hasta el próximo período — la
  recarga manual sigue disponible**». El tope frena al piloto automático, no a usted.
:::

## Facturación de la suscripción

La segunda pestaña: el **historial de cobros** con su fecha, concepto, monto, estado y
comprobante; el **medio de pago** registrado; y los **datos fiscales** con los que se emite el
comprobante.

:::importante
**El país y el tipo de persona se fijan en el registro** y no se cambian desde acá, por el mismo
motivo que en los [datos de la clínica](cap:configuracion#datos): de ellos dependen la moneda y
el comprobante.
:::

## A quién pedirle más

| Lo que falta | Qué hacer |
|---|---|
| **Crédito de IA** | **Recargar** acá mismo, o subir de plan si va a faltar todos los meses |
| **Cupo de médicos** | Primero **desactive** a quien ya no trabaja —libera el cupo— y, si aun así falta, suba de plan |
| **Cupo de agentes** | Subir de plan |
| **Un módulo** que no está | Pedirlo a Vetline: no se enciende desde la clínica |
| **Cambiar el país o el tipo de persona** | Contactar a soporte |

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «No tiene un medio de pago registrado» | Falta la tarjeta | **Agregar**, en la pestaña de facturación |
| «Necesita agregar uno antes de recargar» | Lo mismo, al intentar recargar | Igual |
| «La autorecarga usa el medio de pago registrado» | Está intentando activarla sin tarjeta | Registre una primero |
| Un cobro en **FALLIDO** | El cobro no pasó | Revise el medio de pago; el aviso también le llega por correo |
| No quedan **cupos de médicos** | Están ocupados, **contando las invitaciones pendientes** | Cancele invitaciones que no van, desactive a quien ya no está, o suba de plan |
| «Todavía no hizo ninguna recarga» | No hay historial | No es un error |
| «El país y el tipo de persona se fijan en el registro» | Está intentando cambiarlos | Es correcto: contacte a soporte |

## Preguntas frecuentes

**¿El crédito que no uso se acumula?**
El **del plan no**: expira a fin de mes. El **comprado sí**: no vence.

**¿Qué gasta crédito?**
Solo lo que le pide algo a la inteligencia artificial. Cobrar, agendar o facturar no.

**Se me acabó el crédito a mitad de mes.**
Recargue, o suba de plan si va a pasar todos los meses. Lo que no usa IA sigue funcionando igual.

**¿Puedo apagar la IA?**
El **dictado** sí, desde servicios de IA. Los agentes se apagan quitándolos de los médicos.

**¿Por qué me aparecen menos agentes de los que pagué?**
El cupo es cuántos **puede** tener habilitados; habilitarlos es otra cosa, en **Agentes IA**.

**Cambié de plan a mitad de mes.**
El crédito del período se ajusta al plan nuevo. El comprado no se toca.

**¿Quién ve esta pantalla?**
Solo quien administra la clínica.

:::sedes
El plan, los cupos y el crédito de IA son **de la clínica entera**, no de cada sede: un médico
ocupa un cupo aunque atienda en dos locales, y el crédito se gasta desde donde se use. Ver
[Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Caso con IA](cap:caso-ia)
- [Asesor de gestión](cap:asesor)
- [Receta](cap:receta)
- [Configuración de la clínica](cap:configuracion)
- [Personal, roles, turnos y comisiones](cap:personal)
- [Qué es Vetline Clinic y cómo entrar](cap:entrar)
