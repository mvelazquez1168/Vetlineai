<!-- ayuda ruta=/reportes permisos=reportes.ver preguntas="por qué las cuentas por cobrar no cambian cuando cambio el período|por qué un reporte no responde al filtro de fechas|qué período toma cada reporte" -->
# Los reportes: cómo va la clínica

## Para qué sirve

Saber en un minuto cómo va la clínica, y poder preguntarle a cualquier número de dónde salió.

Cada tarjeta y cada barra se puede abrir: se ve **la lista de los registros que la componen**, y esa
lista suma exactamente el número de la tarjeta. Si los ingresos dicen ₡1 250 000, la lista de
comprobantes suma ₡1 250 000.

## Cuándo se usa

- Cada mañana, para ver el día y la semana.
- A fin de mes, para comparar con el mes anterior.
- Cuando un número no cuadra con lo que esperabas: se abre y se ve qué lo compone.

## Quién puede usarla

- **El dashboard de la clínica y la comparativa entre médicos:** quien tenga el permiso **Ver
  reportes** (el administrador, y quien él decida).
- **El dashboard del médico:** cada médico ve **el suyo** sin necesidad de ningún permiso. Para ver
  el de otro médico hace falta **Ver reportes**.
- **Los márgenes y los costos** aparecen solo con el permiso **Ver costos**. Sin él, los ingresos se
  ven y el margen no: no es que se oculte el bloque por prolijidad, es que el dato no sale del
  servidor.

## Paso a paso

1. **Reportes** en el menú de Administración.
2. Pestaña **Clínica** o **Médicos**.
3. Elija el período arriba: hoy, 7 días, mes, trimestre, año o personalizado. Al lado está la
   comparación contra el período anterior, que es de dónde sale el «+12 %» de cada tarjeta.
4. **Toque cualquier tarjeta o cualquier barra** para ver la lista que la compone.
5. En la lista, el botón **Ver →** de cada fila lleva al registro: el comprobante, la atención, la
   cita o el cliente.
6. **Descargar Excel** o **Descargar PDF**, arriba a la derecha, exporta lo que está viendo con el
   mismo período y los mismos filtros.

## Un ejemplo

Es el 1.º de diciembre. Entra a Reportes con el período en **Mes** y ves:

- **Ingresos: ₡4 120 000**, con **+18 % vs. período anterior**;
- **Cargos fugados: ₡310 000**, con «19 cargos sin cobrar».

Toca *Cargos fugados* y aparece la lista de los 19: cada uno con su cuenta, su cliente, su paciente
y su monto. Suman ₡310 000. Son consultas que se cerraron y nunca se cobraron, así que las abre una
por una y las cobra. Esa plata ya estaba hecha.

## Qué pasa después

- **Nada se modifica.** Los reportes son de solo lectura.
- **Cada exportación queda registrada** en la auditoría: quién la bajó, cuándo, de qué período y en
  qué formato.
- El PDF sale con el logo y el color de la clínica, el período, los filtros, la fecha y el nombre de
  quien lo generó.

## Preguntas frecuentes y errores comunes

**¿Dónde veo cómo viene el mes?**
Acá: **Reportes › Clínica**, con el período en **Mes**. Es el tablero de indicadores de la clínica
—ingresos, atenciones, ocupación, deuda— con la comparación contra el mes anterior.

**El total de la tarjeta no es igual a la suma de la lista.**
No debería pasar nunca: las dos salen del mismo cálculo y hay una verificación automática que lo
comprueba. Si lo ves, es un defecto y conviene reportarlo con el período exacto.

**«Cuentas por cobrar» no cambia cuando cambio el período.**
Es correcto y la tarjeta lo dice: **es el saldo de hoy**. Lo que se debe, se debe hoy; no tiene
sentido preguntar «cuánto me debían en marzo».

**La ocupación dice «falta configurar el horario de la clínica».**
La ocupación es *minutos citados ÷ minutos que la clínica abre*. Sin horario configurado no hay
divisor, y mostrar 0 % diría «la agenda está vacía» cuando lo que pasa es que falta el horario. Se
configura en **Administración › Clínica › Agenda**.

**Un producto aparece con «sin costo» en lugar de un margen.**
Es a propósito. Si el producto no tiene costo cargado, su margen no se puede calcular; mostrarlo
como 100 % de margen sería inventar que no costó nada. El aviso de arriba del bloque dice cuántos
ítems están así, y se arregla cargando el costo en el inventario.

**No me aparece el bloque de campañas.**
Aparece cuando haya campañas con datos. Un bloque que dice «0» ocupa el lugar de algo que informa.

**¿Cómo veo de dónde sale el número de ingresos?**
Toque la tarjeta. Se abre la lista de los comprobantes que lo componen, y la lista suma
exactamente el número de la tarjeta. La definición —qué cuenta, qué deja afuera y a qué fecha se
imputa— está en el diccionario de métricas, al que se llega desde la misma pantalla.

**¿Qué quiere decir exactamente cada número?**
Toque el **ⓘ** de la tarjeta: muestra la definición en lenguaje simple, la fórmula, lo que **no**
cuenta y a qué fecha se imputa. Están todas juntas en `docs/metricas/diccionario.md`.

---

## El tablero de la clínica, bloque por bloque

**Dónde:** menú lateral › **Reportes**, pestaña **Clínica**. Arriba se elige el período y se exporta
a Excel o PDF con el logo de la clínica; todo lo de abajo responde a ese período.

### Ingresos por línea de negocio

Barras horizontales con **el color fijo de cada línea** —el mismo que esa línea tiene en cualquier
otro gráfico del sistema—. **Clic en una barra** abre el *diagnóstico de esa línea*: cuánto vendió,
quién la usa y qué cambió. No es una lista de cargos: es la pantalla de análisis de la línea, que ya
existía y había que buscar en un selector.

### Atenciones por día

El último mes, un día por barra, **con hoy en azul oscuro**. Va al lado de la tendencia de ingresos
a propósito: un día con muchas atenciones y pocos ingresos dice algo que ninguno de los dos números
dice solo.

El «hoy» lo decide el servidor con la **zona horaria de la clínica**, no el reloj de la computadora:
si alguien abre el tablero desde otro país, el día resaltado sigue siendo el de la clínica.

### Afinidad entre líneas

El hallazgo más fuerte del análisis: por ejemplo, *«38 % de los clientes de grooming también usó
farmacia · lift 1,4»*. Tres cosas acompañan siempre al número:

- **el lift**, que es lo que importa. Si el 38 % de *todos* los clientes compra en farmacia,
  grooming no arrastra nada: el lift sería 1. Un lift de 1,4 dice que los de grooming compran un
  40 % más que el resto;
- **la muestra** (cuántos clientes), porque un porcentaje sobre 7 clientes no es un dato;
- **la salvedad**: correlación no implica causa. Puede ser el mismo tipo de cliente y no el efecto
  de una línea sobre la otra.

**Si no hay muestra suficiente, el bloque no aparece.** Es a propósito: un hallazgo con n = 7 es
ruido con forma de conclusión.

### Inventario crítico

Tres números —bajo el mínimo, por vencer en **60 días**, vencidos con existencia— y debajo **los tres
más urgentes con nombre**: «Carprofeno 75 mg · quedan 8 · mínimo 20 · **OC en camino (150)**».

La etiqueta *OC en camino* es la que evita volver a pedir lo mismo: un producto bajo el mínimo que ya
tiene una orden **aprobada, enviada o recibida a medias** está resuelto y solo hay que esperar. El que
dice *sin pedir* es el que hay que pedir hoy.

### Bandeja del día

Lo que está **abierto en la clínica**, no lo que le toca a una persona —eso es la bandeja del CRM—.
Cinco cosas, y cada una con su botón para ir a resolverla:

| Pendiente | De dónde sale |
|---|---|
| Clientes a contactar | Oportunidades abiertas del CRM. |
| Atenciones sin cerrar | Del expediente, **solo las de días anteriores**: una atención abierta hoy es una consulta en curso, no un pendiente. |
| Presupuestos por vencer | Lo convertible que se cae en los próximos días. |
| Órdenes de compra en camino | Lo pedido que todavía no llegó. |
| Campañas por aprobar | Las que están en borrador. |

**Si no hay nada pendiente, lo dice.** Una bandeja vacía es una buena noticia, no una pantalla rota.

El ítem de clientes a contactar trae además **«Preguntarle al asesor»**, que abre el asesor con la
pregunta ya escrita. No hay que redactarla.
