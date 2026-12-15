---
id: reportes
titulo: Reportes
icono: reportes
resumen: Cómo va la clínica, y de cada número a la lista de nombres que lo explica.
bajada: El tablero del día a día: ingresos, atenciones, ocupación de la agenda y lo que está pendiente, con un clic de cada cifra a las filas que la componen.
origen: sistema
modulo: expediente
---

## Para qué sirve

Es la pantalla donde se contesta «¿cómo vamos?». No es un informe que alguien arma a fin de mes:
está al día y, sobre todo, **cada número se puede abrir**.

La bajada de la pantalla lo resume: «Cómo va la clínica, **y de cada número a la lista que lo
explica**». Un tablero que solo muestra cifras obliga a creerle; este deja comprobar.

**Quién lo usa.** La administración y la dirección. Un médico ve la pestaña **Médicos** con lo
suyo.

## Antes de empezar

:::antes
- Que haya movimiento cargado: [atenciones](cap:expediente), [cobros](cap:caja) y
  [citas](cap:agenda). Los números salen de ahí.
- Los **costos** de los productos, si quiere ver [[margen]]. Sin costo, el sistema **lo dice** en
  vez de inventarlo.
- La [[línea de negocio]] asignada a los servicios y productos: es como se reparte casi todo.
:::

## La pantalla

{{captura reportes-encabezado | **Reportes**: el período, la comparación y las ocho cifras de cabecera.}}

{{partes
1. **Clínica** y **Médicos**: la misma pantalla mirada de dos maneras.
2. **El período**: Hoy · 7 días · Mes · Trimestre · Año · Personalizado.
3. **Comparar con el período anterior**, que es de dónde salen los porcentajes verdes y rojos.
4. **Exportar**.
5. **Las ocho cifras**. Cada una se puede abrir.
6. **Reporte de atenciones**, el PDF del período.
}}

### Las ocho cifras

| Cifra | Qué cuenta |
|---|---|
| **Ingresos** | Lo cobrado en el período |
| **Ticket promedio** | Ingresos entre cuentas cobradas. Debajo dice cuántas fueron |
| **Atenciones** | Las del período |
| **Clientes nuevos** | Los que vinieron por primera vez |
| **Ocupación de la agenda** | Minutos ocupados sobre minutos disponibles, con las dos cifras a la vista |
| **Inasistencias** | Qué porcentaje de las citas no llegó, y cuántas de cuántas |
| **Cuentas por cobrar** | **[[Saldo]] de hoy**, no del período |
| **[[cargo fugado\|Cargos fugados]]** | Lo que se hizo y no se cobró |

:::importante
**«Cuentas por cobrar» y «cargos fugados» no se mueven con el período.** Son el saldo de hoy: lo
que la clínica tiene por cobrar ahora. Cambiar el filtro a «Trimestre» no los cambia, y la propia
tarjeta lo dice.
:::

### De un número a la lista que lo explica

{{captura reportes-lista | La lista detrás de **Cuentas por cobrar**: quién debe, cuánto y desde cuándo.}}

Al hacer clic en una tarjeta, el sistema abre **la lista de filas que la componen**: nombres,
montos y un **Ver →** que lleva a cada uno.

:::pasos
1. Haga clic en la cifra que quiera entender.
2. Arriba aparece el **total de la lista** y cuántas filas son.
3. **Ver →** lleva al registro: el cliente, la cuenta, la cita.
4. **Exportar** baja esa lista tal como se ve.
5. **Volver** regresa al tablero **con el período que tenía puesto**.
:::

:::consejo
La dirección de esa lista lleva el período adentro, así que **se puede mandar por correo o por el
[chat del equipo](cap:chat)**: quien la abra ve exactamente lo mismo.
:::

## Los gráficos

{{captura reportes-graficos | Ingresos por [[línea de negocio]] y tendencia de ingresos.}}

| Gráfico | Qué muestra |
|---|---|
| **Ingresos por línea de negocio** | Cuánto aportó cada línea. **Clic en una barra** abre el detalle de esa línea |
| **Tendencia de ingresos** | Cómo vino la venta a lo largo del período |
| **Atenciones por día** | El último mes, con hoy en el color de la clínica |
| **Margen por línea de negocio** | Lo mismo, pero por lo que deja |
| **Top 10** | Los diez que más ingreso —o más margen— dejaron. Se ordena por una cosa o la otra |
| **Agenda: ocupación por médico** | Citas y no presentadas, médico por médico |
| **Inasistencias por motivo** | Por qué no vinieron |
| **Cobros por [[medio de pago]]** | Efectivo, tarjeta, SINPE, crédito, [[anticipo]] |
| **Clientes** | Nuevos, los que volvieron, y la retención del período |

:::importante
**Un ítem sin costo cargado no cuenta como 100 % de margen.** El gráfico de margen lo avisa con el
número exacto —«41 ítem(s) vendidos sin costo cargado: su margen no se puede calcular»— en vez de
inflar el resultado. Es la diferencia entre un tablero que ayuda y uno que miente para verse
prolijo.
:::

## El catálogo de reportes

{{captura reportes-catalogo | **Reportes › Catálogo**: todos los reportes, agrupados y buscables.}}

La pestaña **Catálogo** es la lista de todos los reportes de la clínica, agrupados en **Ventas**,
**Clínica** y **Clientes**. Cada uno dice **qué contesta**, no solo cómo se llama.

:::consejo
El buscador de arriba «busca también por **lo que el reporte contesta**, no solo por su nombre».
Escriba «a quién hay que llamar» y aparece **Preventivos vencidos y por vencer**.

La **estrella** de cada reporte lo deja a mano.
:::

### El reporte de Grooming

{{captura reporte-grooming | **Reporte de grooming**: los servicios de estética del período, con su cobro.}}

Los servicios de estética y aseo del período, **con su monto y su cobro**: cuántos fueron, el
subtotal sin [[IVA]], el promedio por servicio y cuánto está cobrado y cuánto pendiente. Se filtra por
fechas y por **quién lo hizo**, y se descarga en PDF.

Tres cosas que este reporte hace y conviene conocer:

| Qué | Por qué está |
|---|---|
| **El corte de uñas va aparte** | Está incluido arriba, pero se muestra separado «para poder leer cada uno por su lado» |
| **Los días del período sin ventas registradas** | «Pueden ser días cerrados o días que todavía no se importaron», y dice cuál fue el último día registrado |
| **Las líneas reconocidas por el nombre** | Avisa cuántas entraron por su nombre porque **su línea de negocio no está marcada como grooming** en el catálogo, y dónde marcarla |

:::importante
Ese último aviso es el que evita la pregunta de todos los meses: **por qué el reporte de grooming
y el reporte por línea de negocio no dan lo mismo**. Marcando la línea en el catálogo, coinciden.
:::

## La bandeja del día

{{captura reportes-bandeja | **Bandeja del día**: lo que está abierto, con dónde resolverlo.}}

Debajo de los gráficos, lo que **está abierto ahora** y se puede cerrar hoy. Cada línea trae **el
dato concreto, por qué importa y un «Ir →»**:

> «10 atención(es) sin cerrar — la más vieja del 2026-11-26. **Mientras no se cierran, su cuenta no
> entra a caja y el inventario no se descarga.** Ir →»

Lo que aparece ahí: clientes por contactar, atenciones sin cerrar, presupuestos por vencer,
órdenes de compra en camino y campañas por aprobar.

:::consejo
Es la diferencia entre un tablero y una lista de tareas. Los números de arriba dicen cómo fue el
mes; **la bandeja dice qué hacer esta tarde**.
:::

## Inventario crítico

El último bloque repite **los mismos números del módulo de [Inventario](cap:inventario)**: bajo el
mínimo, por vencer en 60 días y vencidos con [[existencia]].

Y agrega el dato que evita la compra repetida: «**1 de los que están bajo el mínimo YA tienen una
orden en camino**: esos no hay que volver a pedirlos». Cada producto muestra **SIN PEDIR** o la
orden que lo cubre.

## La pestaña Médicos

La misma información mirada por profesional: cuántas atenciones hizo cada uno, cuánto ingreso
generó y cómo le fue con la agenda.

## Exportar

**Exportar**, arriba, baja el tablero del período. Cada lista tiene además **su propio Exportar**,
que saca exactamente las filas que está viendo.

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «N ítem(s) vendidos sin costo cargado: su margen no se puede calcular» | Falta el costo en el catálogo | Cárguelo en el producto. El sistema no lo inventa |
| «sin costo» en el Top 10 | Lo mismo, línea por línea | Es honesto: no es margen de 100 % |
| Un porcentaje enorme («+559.2 %») | El período anterior tenía muy poco movimiento | Mire el número absoluto, no el porcentaje |
| «Saldo de hoy» en una tarjeta | Esa cifra no depende del período | No es un error |
| La lista de una cifra sale vacía | No hay filas en ese período | Amplíe el período |

## Preguntas frecuentes

**¿Los números se actualizan solos?**
Sí. Son los mismos datos de caja, agenda e inventario.

**¿Por qué «ingresos» no coincide con lo que veo en ventas?**
Porque cuentan cosas distintas: acá se cuentan los **comprobantes por su fecha de emisión**, y en
[Ventas y estacionalidad](cap:estacionalidad?) los **cargos por el día en que se hicieron**. Esa
pantalla lo explica al pie.

**¿Puedo ver solo mi trabajo?**
Sí: la pestaña **Médicos**.

**¿Puedo mandarle a alguien un número?**
Mándele el enlace de la lista: lleva el período adentro.

**Veo un margen de 100 % en un servicio.**
Lo más probable es que no tenga costo cargado. El sistema lo avisa arriba del gráfico.

:::sedes
Con varias sedes, el tablero tiene su propio selector «**Todas las sedes**» o una sola, y **la
suma de las sedes es igual al consolidado**. Quien no tiene el permiso de cadena ve solo las sedes
que tiene asignadas. Ver [Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Salud del negocio y análisis](cap:analisis?)
- [Ventas y estacionalidad](cap:estacionalidad?)
- [Resultados y rentabilidad](cap:resultados?)
- [Caja](cap:caja)
- [Finanzas](cap:finanzas)
- [Inventario](cap:inventario)
