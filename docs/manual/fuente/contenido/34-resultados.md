---
id: resultados
titulo: Resultados y rentabilidad
icono: finanzas
resumen: Cuánto gana la clínica, qué le deja margen, cuánta plata va a tener y cuánto IVA del período.
bajada: El estado de resultados de gestión, la rentabilidad por línea y por médico, el flujo de caja proyectado, el presupuesto y el resumen de IVA.
origen: sistema
modulo: finanzas
---

## Para qué sirve

[Reportes](cap:reportes) dice cuánto se vendió. Esta pantalla dice **cuánto quedó**.

Cinco preguntas:

| Pestaña | La pregunta |
|---|---|
| **[[Resultados]]** | ¿Cuánto ganó la clínica en el período? |
| **Rentabilidad** | ¿Qué deja margen y qué no? |
| **[[Flujo de caja]]** | ¿Cuánta plata voy a tener las próximas semanas? |
| **Presupuesto** | ¿Voy según lo planeado? |
| **[[IVA]] del período** | ¿Cuánto IVA se juntó? |

La sexta, el [simulador](cap:simulador), contesta «¿qué pasaría si…?» y tiene capítulo propio.

**Quién lo usa.** La dirección y la contabilidad. Tiene su propio permiso, y dos pestañas piden
además el suyo.

:::importante
El aviso que la pantalla repite arriba, en todas las pestañas:

> **Las cifras son de gestión: no reemplazan los estados financieros del contador.**

Sirven para decidir —qué línea empujar, cuándo comprar, qué precio tocar—, no para presentar.
:::

## Antes de empezar

:::antes
- Los **costos** de productos y servicios cargados. Sin costo no hay [[margen]], y el sistema **lo
  dice** en vez de poner 100 %.
- Los [[gasto|gastos]] asentados en [Finanzas](cap:finanzas).
- La [[línea de negocio]] en todo: es como se reparte casi todo acá.
:::

## Resultados

{{captura gestion-resultados | **Finanzas › Resultados y rentabilidad**, pestaña **Resultados**.}}

{{partes
1. **El aviso**: son cifras de gestión, no el estado financiero.
2. **Las seis pestañas.**
3. **Margen de contribución**, la medida principal.
4. **Repartiendo gastos generales** / **Sin repartir**: el interruptor que más cambia lo que
   parece rentable.
}}

Cuatro cifras arriba: **ingresos**, **costo directo**, **[[margen de contribución]]** y
**resultado operativo** —con los gastos que se le restaron a la vista—.

Debajo, la tabla por [[línea de negocio]]: ingresos, costo directo, margen de contribución,
gastos directos, generales repartidos y resultado operativo.

### El reparto de los gastos generales

:::importante
Se puede ver **sin repartir** o **repartiendo** los gastos generales, y hay que entender la
diferencia:

> «Los gastos generales se reparten por ingresos de cada línea. **Cambiar el criterio cambia qué
> línea PARECE rentable y no cambia ningún margen de contribución.**»

Por eso **el margen de contribución es la medida principal**: es la única que no depende de una
decisión arbitraria sobre cómo repartir el alquiler.
:::

El sistema también dice lo que **no** incluye: «no incluye depreciación, provisiones ni cargas
patronales que no estén asentadas como gasto».

Y avisa de lo que falta: «**3 cargo(s) del período no tienen costo cargado: su margen está
sobrevaluado.** No se cuentan como 100 % de margen, pero el costo que falta tampoco se puede
inventar».

Al pie, dos comparaciones: **contra el período anterior** y **contra el mismo período del año
anterior**.

## Rentabilidad

{{captura gestion-rentabilidad | Por qué cambió el margen, descompuesto en volumen, margen unitario y mezcla.}}

Cinco vistas —**Resumen**, **Productos y servicios**, **Erosión y descuentos**, **Clientes y
equilibrio**, **Sin costo**— y, dentro del resumen, el corte **por línea**, **por especialidad** o
**por médico**.

La tabla trae ingresos, costo directo, margen, margen %, **participación en el margen** y la
variación contra el período anterior.

### El Pareto: qué parte del catálogo hace el margen

{{captura gestion-pareto | **Rentabilidad › Productos y servicios**: el Pareto, como tabla.}}

La vista **Productos y servicios** ordena el catálogo por lo que aporta y dice la frase que
contesta la pregunta: «**5 de 11 ítems —el 45,5 % del catálogo— generan el 80 % del margen**».

Cada fila trae su **clase** —A, B o C, según cuánto aporta— y su **cuadrante** —estrella, caballo
de batalla, enigma o perro—, y la tabla se puede ordenar **por margen** o **por ingresos**.

:::importante
**Es una tabla, no un gráfico.** El gráfico mostraba quince ítems de cuatrocientos doce: lo que
queda afuera de un Pareto es exactamente lo que alguien quiere revisar. Ahora están todos, y el
gráfico queda como complemento.
:::

:::importante
Las filas marcadas **INCOMPLETO** son las que **no tienen costo cargado**: su margen «aparece más
alto de lo que es». La pantalla lo dice arriba con el número exacto, y esas filas se quedan **sin
clasificar** en vez de caer en un cuadrante equivocado.
:::

**Clientes y equilibrio** hace lo mismo con los clientes: quiénes hacen el grueso de la venta.

### Por qué cambió el margen

Tres factores, y la pantalla explica en qué orden se calculan:

| Factor | Qué cambió |
|---|---|
| **Por volumen** | Se vendió más o menos, al margen unitario viejo |
| **Por margen unitario** | Cada unidad deja más o menos, al volumen nuevo |
| **Por mezcla** | Cambió qué se vendió, no cuánto |

Y cada fila termina en una **lectura en palabras**: «El margen bajó ₡216 768. **Lo que más pesó
fue el volumen.**»

:::importante
> «La descomposición está ordenada… **Otro orden da otros tres números que suman lo mismo.**»

Es una advertencia honesta: la descomposición depende del orden en que se aplican los factores, y
el sistema dice cuál usó en vez de presentar sus tres cifras como si fueran la única respuesta
posible.
:::

## Flujo de caja

{{captura gestion-flujo | El flujo proyectado, con todo lo que hay que saber antes de creerle.}}

Proyecta el [[saldo]] semana a semana —4, 6, 8, 10 o 13 semanas— y avisa si cae por debajo del mínimo:
«En las próximas 8 semanas el saldo proyectado **no baja del mínimo de ₡500 000**».

Cada semana trae **saldo inicial**, **entradas comprometidas**, **entradas estimadas**, **salidas
comprometidas**, **salidas estimadas**, **saldo final** y un **Ver qué la compone**.

:::importante
**Comprometido y estimado van en columnas distintas, a propósito.** Lo comprometido es una factura
que existe; lo estimado es un promedio. Mezclarlos daría un número más lindo y menos útil.
:::

### Lo que hay que saber de esta proyección

La pantalla lo lista, y conviene leerlo entero antes de confiar en la cifra:

| Salvedad | Qué significa |
|---|---|
| **El saldo inicial es derivado** | El sistema **no guarda el saldo del banco**: lo calculó sumando cobros y restando pagos. Arranca en cero el día que la clínica empezó a usar el sistema. **Escriba el saldo real** para que la semana de la alerta sea la de verdad |
| **La venta proyectada es un promedio** | De las últimas 8 semanas cobradas, ajustado por el índice estacional del mes |
| **La planilla entra como gasto recurrente** | El sistema **no tiene módulo de planilla** |
| **Las comisiones se proyectan una sola vez** | En la primera semana, «porque el sistema no registra cuándo se pagan» |
| **Las facturas vencidas caen en la primera semana** | «**Que venzan no quiere decir que se cobren**: mire la cobranza antes de confiar en esa entrada» |

:::consejo
**Escriba el saldo de caja y bancos de hoy** en el campo de arriba. Es un minuto y convierte una
curva correcta en una fecha correcta.
:::

## Presupuesto

{{captura gestion-presupuesto | El avance contra el presupuesto, mes a mes, con su semáforo.}}

Se **carga un presupuesto** por año, con metas de ingreso y de gasto por mes y por línea, y la
pantalla muestra el avance.

El semáforo, explicado en la propia pantalla:

| Dónde | Verde | Ámbar | Rojo |
|---|---|---|---|
| **Ingresos** | desde el 95 % de la meta | | debajo del 85 % |
| **Gastos** | | desde el 105 % | desde el 115 % |

**El color de un mes es el peor de los dos.**

:::importante
**Un mes sin meta cargada aparece como «SIN META CARGADA», no como meta cumplida.** Es la
diferencia entre un tablero que informa y uno que felicita por no haber planeado nada.
:::

:::consejo
El real de los ingresos sale de **los cargos del período** —la misma definición que usa el
margen—, no de los comprobantes: es lo comparable con una meta por línea de negocio.
:::

## IVA del período

{{captura gestion-iva | El resumen de IVA, con la advertencia que lo enmarca.}}

:::importante
**Este resumen no es la declaración**, y es lo primero que dice la pantalla:

> La declaración la presenta **el contador** en el sistema de Hacienda, y **es él quien decide qué
> es acreditable**.
:::

Cuatro cifras: **IVA de ventas**, **notas de crédito** restadas, **IVA acreditable de compras**
—con cuántos comprobantes recibidos— y la **diferencia estimada**. Debajo, el desglose por tarifa
con su base imponible, y **Exportar**.

### Cuando el IVA da cero

Si en el período hay ventas cobradas y **ninguna factura electrónica emitida**, el resumen da cero
y **la pantalla lo dice arriba, no entre las salvedades**:

> «**El IVA da cero porque no hay comprobantes, no porque no haya ventas.** En el período hay N
> venta(s) cobrada(s) por ₡X, y ninguna factura electrónica emitida… Este resumen vuelve a tener
> sentido cuando la facturación electrónica esté encendida.»

:::importante
**El impuesto no se reconstruye desde la venta.** Si los renglones cobrados no traen
[[tarifa de IVA]], calcularlo obligaría a **suponer una tarifa que nadie declaró**, y el aviso lo
dice con el número exacto: cuántos renglones traen tarifa y cuántos no.

Un ₡0 sin explicación se lee como «no se vendió nada», que es otra cosa.
:::

### Lo que este resumen no hace

| Límite | Por qué importa |
|---|---|
| **No aplica proporcionalidad** | Si la clínica tiene ventas exentas, el IVA acreditable puede ser menor. «El factor de proporcionalidad es un cálculo anual con reglas propias» |
| **Imputa a la fecha de emisión** | No a la del cobro |
| **No usa números de casilla** | Usa los nombres de lo que suma; **el traslado al formulario lo hace el contador** |

:::consejo
El sistema deja escrito con qué se declara hoy: **el formulario 150 (IVA01), mensual, en
TRIBU-CR**, que reemplazó al D-104 de ATV el 6 de octubre de 2025.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «N ítem(s) vendidos no tienen costo cargado» | Falta el costo | **Ver cuáles son** lo lista. Cárguelo en el producto o en la receta del servicio |
| «— (reparto apagado)» en gastos generales | Está mirando sin repartir | Es correcto: cambie a **Repartiendo** si quiere el otro criterio |
| «No hay ningún presupuesto vigente para este año» | Nadie cargó metas | **Cargar un presupuesto** |
| «SIN META CARGADA» | Ese mes no tiene meta | No es un error: el semáforo no puede decir nada |
| «EL SALDO INICIAL ES DERIVADO» | El sistema no conoce su saldo bancario | Escriba el saldo real de hoy |
| «286 factura(s) ya vencidas se proyectaron en la primera semana» | Están vencidas, no cobradas | Revise la [cobranza](cap:finanzas) antes de contar con esa plata |
| «Este resumen NO es la declaración» | Es el marco del IVA | No es un error |

## Preguntas frecuentes

**¿Puedo darle esto al contador?**
Como insumo, sí. Como estado financiero, no: la pantalla lo aclara arriba.

**¿Cuál es el número que importa?**
El **margen de contribución**: es el único que no depende de cómo se repartan los gastos
generales.

**Una línea me da 100 % de margen.**
Entonces no tiene costo cargado. El sistema lo avisa y no cuenta ese 100 %.

**¿Por qué mi flujo arranca en un saldo raro?**
Porque está derivado de los movimientos registrados. Escriba el saldo real de hoy.

**Cargué el presupuesto a mitad de año.**
Los meses anteriores quedan «sin meta». No se inventan hacia atrás.

**¿El IVA de acá es lo que tengo que pagar?**
No necesariamente: falta la proporcionalidad y la decisión del contador sobre lo acreditable.

:::sedes
Con varias sedes, los resultados y la rentabilidad se miran **consolidados o por sede**, y un
gasto puede llevar su **centro de costo** por sede. El flujo de caja es de la clínica: la plata es
una sola. Ver [Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Simulador](cap:simulador?)
- [Finanzas](cap:finanzas)
- [Reportes](cap:reportes)
- [Salud del negocio y análisis](cap:analisis)
- [Ventas y estacionalidad](cap:estacionalidad)
- [Facturación electrónica](cap:facturacion)
