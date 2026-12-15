---
id: migracion
titulo: Migración, importación y calidad de datos
icono: importar
resumen: Traer los datos del sistema anterior, importar las ventas del día mientras la caja sigue afuera, y limpiar lo que llegó repetido.
bajada: Qué se importó y cuándo, por qué los avisos arrancan apagados, cómo entran las ventas del día y dónde se arregla lo repetido o incompleto.
origen: sistema
modulo: expediente
---

## Para qué sirve

Casi ninguna clínica empieza de cero: viene de otro sistema, de una hoja de cálculo o de un
cuaderno. Tres pantallas acompañan ese traslado:

| Pantalla | Cuándo se usa |
|---|---|
| **Migración y envíos** | Una vez, al traer los datos |
| **[[Importar]] ventas** | Todos los días, **mientras la caja siga en el sistema anterior** |
| **[[Calidad de datos]]** | Después de migrar, y de ahí en adelante |

**Quién lo usa.** Quien administra la clínica, con ayuda de soporte en la migración.

## Antes de empezar

:::antes
- Los **archivos exportados** del sistema anterior.
- Tiempo para **revisar**: una migración no termina cuando los datos entran, termina cuando
  alguien los miró.
- Saber que los **avisos a clientes arrancan apagados**, y por qué.
:::

## Migración y envíos

{{captura migracion-estado | **Administración › Migración y envíos**.}}

{{partes
1. **El interruptor de los envíos**, con su estado actual.
2. **Lo que se importó**: clientes, pacientes y servicios.
3. **Lo que queda por revisar**, con el enlace a Calidad de datos.
4. **Las corridas**: cada vez que se corrió, con qué archivos y en qué modo.
}}

La pantalla contesta dos preguntas: **de dónde vinieron los datos de esta clínica** y **si ya se
le puede escribir a sus clientes**.

### Por qué los envíos arrancan apagados

:::importante
Durante la migración, **la clínica no le escribe a nadie**. Es la protección más importante del
proceso: una base recién importada tiene vacunas vencidas hace años, fechas mal leídas y pacientes
que ya no viven. Con los avisos encendidos, el primer día saldrían cientos de correos a dueños que
no esperaban nada.

Cuando los datos están revisados, se encienden —y la pantalla lo confirma: «**Los envíos están
encendidos.** La clínica le escribe a sus clientes con normalidad»— con **Volver a apagarlos** al
lado, por si hace falta frenar.
:::

:::consejo
Aunque estén encendidos, la [política](cap:configuracion#politicas) de **cuántos dueños reciben
recordatorios por día** sigue regulando la salida, justamente «para que el primer día después de
una migración no salgan cientos de correos de golpe».
:::

### Las corridas

Cada vez que se corrió el guion de migración: **con qué archivos y en qué modo**.

:::importante
**Un «ensayo» calcula todo y no escribe nada.** Es la forma de ver cuántos clientes y cuántos
pacientes van a entrar, y qué se va a quedar afuera, **antes** de tocar la base.
:::

## Importar las ventas del día

{{captura migracion-ventas | **Importar ventas de Digital Vet**.}}

{{partes
1. **Subir el archivo del día.**
2. **Cómo se saca el archivo**, paso a paso, y la advertencia del orden.
3. **Lo que se importó antes.**
}}

Hay un período en que la clínica ya usa Vetline Clinic para el expediente pero **sigue cobrando en
el sistema anterior**. Esta pantalla cierra ese hueco: «Mientras la caja siga en el otro sistema,
**las ventas del día entran acá**».

:::pasos
1. En el sistema anterior, genere el **reporte de ventas detallado con precio de costo**, por día
   o por rango.
2. Apriete **Generar** y después **exportar**.
3. Suba el archivo acá.
:::

:::importante
La advertencia es específica y vale la pena leerla dos veces:

> «**El orden importa**: Digital Vet exporta **lo último que generó**, no lo que está en
> pantalla.»

Si usted mira un día en pantalla pero el último reporte que generó fue otro, el archivo que baja
es el otro. Genere y exporte seguido.
:::

**Lo que se importó antes** lleva la cuenta de qué días ya entraron, para no duplicarlos ni
saltearse uno.

## Calidad de datos

{{captura migracion-calidad | **Calidad de datos**: lo repetido y lo incompleto, en un solo lugar.}}

{{partes
1. **Las pestañas**: duplicados, productos sin clasificar, fichas por completar, oportunidades sin
   precio, tarifas y precios, y lo que vino **de la migración**.
2. **De la migración**, lo que llegó sin revisar.
3. **Ya unificadas**, para ver lo que se resolvió.
}}

«Lo que está repetido o incompleto, en un solo lugar.»

### Posibles duplicados

Pares de fichas que podrían ser la misma persona, **con el motivo de la sospecha y un puntaje**:

> «Ana María Rodríguez Jiménez · Ana Maria Rodriguez — **Coincide por teléfono, nombre.** 2 y 0
> mascotas. **70**»

| Dato | Para qué sirve |
|---|---|
| **Por qué coincide** | Teléfono, nombre, identificación |
| **El puntaje** | Cuánta confianza hay. Una coincidencia por teléfono pesa más que una por nombre |
| **Cuántas mascotas** tiene cada una | Es lo que suele decidir cuál es la buena |

**Revisar** abre la comparación y permite **unificar**.

Lo mismo pasa con los productos: si dos personas cargaron el mismo frasco con nombres distintos,
en la base hay **dos [[ítem en la base|ítems]]** y las existencias quedan partidas en dos.

:::importante
**El sistema propone; unificar lo decide una persona.** Dos clientes pueden llamarse igual y ser
dos: unificar por nombre sin mirar es como se pierde el historial de alguien. Por eso los pares
por nombre tienen puntaje más bajo que los que coinciden por teléfono.
:::

### Los pacientes que quedaron sin dueño

El reporte de pacientes del sistema anterior **no trae el id del cliente, solo su nombre**. Los
que no se pudieron unir con certeza —porque el nombre coincide con más de un cliente, o con
ninguno— quedan en **De la migración › Pacientes por asignar dueño**.

:::importante
«**Nada se descartó al importar.** Lo que el guion no pudo resolver con certeza se cargó igual y
quedó acá: **descartar en silencio es perder al cliente**.»
:::

La cola **se busca y se filtra** —por nombre de la mascota, por dueño o por su id del sistema
anterior—, que es lo que permite trabajarla de a tandas en vez de recorrerla entera.

:::consejo
Un paciente también puede quedar sin dueño **a propósito**: en su ficha, **Dejar sin dueño** lo
devuelve a esta cola. Sirve cuando se descubre que estaba colgado del cliente equivocado.
:::

### Las otras pestañas

| Pestaña | Qué junta |
|---|---|
| **Productos sin clasificar** | Los que no tienen familia ni categoría |
| **Fichas por completar** | Pacientes a los que les falta algo —especie, raza, fecha de nacimiento— |
| **Oportunidades sin precio** | Lo que el [CRM](cap:crm) quiere ofrecer y no tiene precio cargado |
| **Tarifas y precios** | Lo que falta para [facturar](cap:facturacion) bien |
| **De la migración** | Lo que entró y nadie revisó todavía |

:::consejo
Es la pantalla que conviene dejar en cero **antes de encender los envíos**: cada ficha incompleta
es un correo que sale con un dato equivocado.
:::

## Qué pasa en otras pantallas

| Lo que hace acá | Lo que pasa en otro lado |
|---|---|
| Enciende los envíos | La clínica empieza a mandar [recordatorios](cap:envios) |
| Unifica dos clientes | Las mascotas, las visitas y el [[saldo]] quedan en una sola ficha |
| Importa un día de ventas | Entra en los [reportes](cap:reportes) y en la [estacionalidad](cap:estacionalidad) |
| Completa una ficha | Deja de aparecer en la lista y el paciente entra en los avisos |

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Los envíos están apagados» | La migración todavía no se dio por buena | Revise la calidad de datos y enciéndalos |
| «Quedan N cosas por revisar» | Hay fichas incompletas o duplicados | **Ir a Calidad de datos** |
| «Todavía no se corrió ninguna» | Nadie corrió el guion de migración | No es un error en una clínica que empieza de cero |
| «Todavía no se importó ningún día» | Nadie subió un archivo de ventas | Suba el del día |
| Un día de ventas aparece dos veces | Se subió el mismo archivo dos veces | Revise **Lo que se importó antes** antes de subir |
| El archivo exportado no es del día que miraba | Digital Vet exporta lo último que generó | Genere y exporte seguido |
| Dos clientes parecidos que **no** son el mismo | El puntaje es una sospecha, no una certeza | No los unifique |

## Preguntas frecuentes

**¿Puedo probar la migración sin que escriba nada?**
Sí: un **ensayo** calcula todo y no escribe.

**¿Por qué no me llegan recordatorios después de migrar?**
Porque los envíos arrancan apagados a propósito. Se encienden acá.

**Unifiqué dos clientes por error.**
Unificar junta las dos historias en una. Si se equivocó, hable con soporte antes de seguir
trabajando sobre esa ficha.

**¿Hasta cuándo tengo que importar ventas a mano?**
Hasta que la caja pase a Vetline Clinic. Desde ese día las ventas ya están adentro.

**¿La importación pisa lo que ya estaba?**
Lleva la cuenta de los días importados; por eso conviene mirar **Lo que se importó antes**.

**¿Qué hago con «productos sin clasificar»?**
Asígneles familia: sin eso, no entran bien en los reportes por [[línea de negocio]].

:::sedes
La migración es **de la clínica**. Si los datos vienen de dos sistemas distintos —uno por local—,
cada corrida se hace por separado y lo importado se asigna a su sede. Ver
[Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Puesta en marcha](cap:puesta-en-marcha)
- [Clientes y pacientes](cap:pacientes)
- [Recordatorios y envíos](cap:envios)
- [Configuración de la clínica](cap:configuracion)
- [Inventario](cap:inventario)
- [Reportes](cap:reportes)
