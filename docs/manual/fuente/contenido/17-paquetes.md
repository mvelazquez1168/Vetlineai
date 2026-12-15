---
id: paquetes
titulo: Paquetes prepagados
icono: plan
resumen: Vender un plan por adelantado y consumirlo visita a visita, sin que nadie lleve la cuenta a mano.
bajada: Un paquete es plata que entró por un servicio que todavía no se dio. El sistema lleva lo que queda, lo que vence y lo que la clínica debe.
origen: sistema
modulo: ventas
---

## Para qué sirve

Un [[paquete prepagado]] es un conjunto de servicios que el cliente paga **por adelantado** y va
consumiendo: «Plan cachorro», «Grooming 5 baños», «Healthcheck senior».

La pantalla lo explica en una frase que vale releer:

> Un paquete es un servicio que el cliente paga antes de recibir. **Mientras no lo consuma, la
> clínica se lo debe**: por eso el precio, el valor de referencia de cada sesión y el margen se
> deciden acá y no en el mostrador.

**Quién lo usa.** La administración arma el catálogo de paquetes; caja y recepción los venden; el
sistema descuenta las sesiones solo.

## Antes de empezar

:::antes
- Los [servicios del catálogo](cap:puesta-en-marcha#7-los-servicios-y-sus-precios) que el paquete
  va a incluir.
- El módulo **ventas** habilitado.
:::

## El catálogo de paquetes

{{captura paquetes-catalogo | **Fidelización › Paquetes › Catálogo**.}}

Cada paquete de la lista muestra su **categoría**, su **precio**, **qué incluye**, su **vigencia**,
cuántos se **vendieron** y su estado.

| Columna | Ejemplo |
|---|---|
| Paquete y versión | Grooming 5 baños · `GROOM5` · versión 2 |
| Categoría | Cachorro, Grooming, Senior, Otra |
| Precio | ₡40 000 |
| Incluye | 5 × Baño y corte |
| Vigencia | 180 días desde la compra · 30 días desde el primer uso |
| Estado | **A la venta** / **Sacado de venta** |

### Las versiones

Un paquete que ya se vendió **no se edita: se versiona**. Al cambiarle el precio o el contenido
nace una **versión nueva**, y la anterior queda marcada «versión anterior».

:::importante
Es lo que hace que el cliente que compró en marzo siga teniendo lo que compró, aunque la clínica
cambie el paquete en junio. **Las dos versiones conviven**: la vieja, solo para quienes ya la
tienen; la nueva, para los que compren de ahora en adelante.
:::

:::consejo
**En el catálogo se ve una sola línea por paquete**: la versión vigente. Las anteriores siguen
ahí —los clientes que las compraron las conservan— pero **se ocultan**, porque un catálogo que
mostraba todas las versiones hacía parecer que editar duplicaba el paquete.
:::

### Eliminar o desactivar un paquete

| Si el paquete… | Qué se puede hacer |
|---|---|
| **No lo compró nadie** | **Se elimina**, y se van **todas sus versiones** |
| **Ya se vendió** | **No se elimina: se desactiva**, y el sistema lo ofrece |

:::importante
**Borrar se lleva el paquete entero, con todas sus versiones.** Dejar la v1 y borrar la v2 sería
un medio borrado que nadie podría explicar después.

Y **un paquete vendido no se borra nunca**: hay clientes con sesiones a favor. Desactivarlo lo
saca del catálogo —no se vende más— y deja intacto lo de quienes ya lo tienen.
:::

### Las dos formas de contar la vigencia

| Vigencia | Cuándo empieza a correr | Para qué sirve |
|---|---|---|
| **Desde la compra** | El día que lo paga | Planes largos: cachorro, anual |
| **Desde el primer uso** | El día que usa la primera sesión | Chequeos: el cliente compra y viene cuando puede |

## Vender un paquete

:::pasos
1. En la [pantalla de cobro](cap:caja#cobrar-una-cuenta), **asocie el cliente a la cuenta**.
   > Sin cliente, el sistema avisa: «Asocie el cliente a la cuenta para ver sus paquetes y poder
   > venderle uno».
2. En **Qué se lleva**, busque el paquete por su nombre. El buscador encuentra productos,
   servicios **y paquetes**.
3. Agréguelo y cobre como cualquier otra cosa.
   > El paquete queda a nombre del cliente, con sus sesiones disponibles y su fecha de
   > vencimiento.
:::

## Consumirlo

No hay que acordarse: cuando se le cobra al cliente un servicio que su paquete cubre, **el sistema
lo descuenta solo**.

Se ve en tres lugares antes de cobrar:

- En la **[[cita]]**, al agendar: el tipo de cita dice «cubierto por paquete».
- En la **ficha del paciente**, arriba: «GROOMING 5 BAÑOS: QUEDAN 5 DE 5 · VENCE 1 JUN».
- En la **pantalla de cobro**, en el bloque **Paquetes del cliente**.

## Qué se puede hacer con un paquete vendido

| Operación | Para qué | Quién |
|---|---|---|
| **Congelar / extender** | El cliente se fue de viaje y el paquete se le vence | Con permiso |
| **Transferir** | Pasarlo a otra mascota del mismo dueño | Con permiso |
| **Ajustar** | Corregir las sesiones consumidas | Con permiso |
| **Cancelar** | Devolverlo, con o sin reembolso | Con permiso |

:::irreversible
Cancelar un paquete con reembolso mueve plata: sale de la caja y la deuda de la clínica
desaparece. No se deshace.
:::

## Lo que el paquete significa para la clínica

Las otras dos vistas de la pestaña —**Vendidos** y **[[Pasivo]] y rentabilidad**— contestan la
pregunta incómoda: **cuánto de lo cobrado todavía se debe en servicios**.

:::importante
La plata de un paquete **entró, pero no se ganó todavía**. Mientras queden sesiones sin usar, es
una deuda de la clínica con el cliente. Por eso el [[margen]] se decide al armar el paquete y no
en el mostrador: un paquete mal calculado se cobra una vez y se paga cinco.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Asocie el cliente a la cuenta para ver sus paquetes y poder venderle uno.» | La cuenta es sin cliente | Búsquelo en **Cliente de la cuenta** |
| El paquete no descuenta la sesión | El servicio cobrado no es uno de los que el paquete incluye, o el paquete venció | Revise qué incluye y su vigencia en la ficha del cliente |
| «versión anterior» al lado de un paquete | Es una versión vieja que todavía tiene clientes | No se toca: los que la compraron la conservan |

## Preguntas frecuentes

**¿Un paquete vale para todas las mascotas del cliente?**
Depende de cómo se armó. Se puede transferir entre mascotas del mismo dueño.

**Cambié el precio del paquete. ¿Les sube a los que ya lo compraron?**
No. Nace una versión nueva; los que compraron la anterior la conservan.

**Al cliente se le venció con dos sesiones sin usar.**
Se puede **extender** con el permiso correspondiente. Si no, las sesiones se pierden y eso queda
registrado.

**¿Dónde veo cuántos paquetes tiene un cliente?**
En su ficha, pestaña **Paquetes y referidos**.

:::sedes
Los paquetes son **de la clínica**: se compran en una sede y se consumen en cualquiera.

El **pasivo** que representan es uno solo, de la clínica entera, aunque el reporte se pueda mirar
por sede para ver dónde se vendieron y dónde se consumen.
:::

## Relacionado

- [Caja y cobros](cap:caja)
- [Clientes y pacientes](cap:pacientes)
- [Agenda y citas](cap:agenda)
- [Fidelización y referidos](cap:fidelizacion?)
