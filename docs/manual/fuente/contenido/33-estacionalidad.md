---
id: estacionalidad
titulo: Ventas y estacionalidad
icono: reportes
resumen: Cuánto se vende, cuándo, qué crece de verdad y cuánto se espera vender.
bajada: La pantalla que separa «vendí más» de «era diciembre», dice a qué hora se llena la clínica y proyecta los próximos doce meses con su rango.
origen: sistema
modulo: expediente
---

## Para qué sirve

«Vendimos más que el mes pasado» casi nunca es una conclusión: puede ser que haya sido un mes
mejor, o puede ser que diciembre siempre venda más. Esta pantalla separa las dos cosas.

Seis preguntas, una por pestaña:

| Pestaña | La pregunta |
|---|---|
| **Resumen** | ¿Cuánto se vendió, y por qué cambió? |
| **Estacionalidad** | ¿Qué meses, quincenas y días son fuertes? |
| **Día y hora** | ¿A qué hora se llena y a qué hora sobra sala? |
| **Tendencia** | ¿Crece de verdad, o solo tuvo un buen diciembre? |
| **Proyección** | ¿Cuánto se espera vender los próximos doce meses? |
| **Calendario de picos** | ¿Qué conviene hacer, y cuándo? |

**Quién lo usa.** La dirección y la contabilidad. Tiene su propio permiso.

## Antes de empezar

:::antes
- **Dos años de movimiento como mínimo**, y mejor tres: un índice calculado sobre dos diciembres
  es una coincidencia, no una temporada.
- El [horario de atención](cap:puesta-en-marcha#4-el-horario-de-atencion) cargado: la pestaña de
  día y hora compara la demanda **contra la capacidad**.
- La [[línea de negocio]] asignada, para mirar cada una por separado.
:::

:::importante
**Esta serie no es la misma que los «Ingresos» del tablero**, y la pantalla lo explica al pie:

> Esta serie cuenta **los cargos por el día en que se hicieron**; los «Ingresos» del tablero
> cuentan **los comprobantes por su fecha de emisión**. Un cargo de fin de mes facturado al mes
> siguiente cae en meses distintos, y un cobro de contado sin comprobante electrónico está acá y
> no allá.

Las dos coinciden dentro del 1 %. No es un error: cuentan cosas distintas a propósito.
:::

## Resumen

{{captura ventas-resumen | **Reportes › Ventas y estacionalidad**, pestaña **Resumen**.}}

{{partes
1. **Las seis pestañas**.
2. **Recalcular ahora**, para no esperar al cálculo de la noche.
3. **Contra el año anterior**, el porcentaje que importa.
4. **¿Por qué cambió la venta?**: la descomposición.
}}

Arriba, cuatro cifras: venta del período, transacciones, ticket promedio y la variación contra el
año anterior.

Y después lo que convierte esa variación en algo accionable: **¿por qué cambió?**

> «Se vendió menos sobre todo porque **hubo menos transacciones**: 1 462 → 1 109. El ticket pasó
> de ₡20 395 a ₡20 376.»

| Factor | Qué aportó |
|---|---|
| **Por más o menos transacciones** | Cuánta plata explica el cambio de volumen |
| **Por el ticket** | Cuánta explica el cambio de precio promedio |
| **Residuo** | Lo que la aritmética no atribuye a ninguno de los dos |

:::importante
**El residuo se muestra en vez de repartirlo.** Es la diferencia entre un número que cuadra porque
alguien lo forzó y uno que dice honestamente hasta dónde llega la explicación.
:::

Debajo, la tabla por **línea de negocio, categoría, producto, servicio o médico**, con venta,
unidades, transacciones, [[margen]], el año anterior y la variación; más **lo que más creció** y **lo
que más cayó**.

## Estacionalidad

{{captura ventas-estacionalidad | Los índices por mes, con su dispersión y su confianza.}}

:::consejo
**Cómo se lee un índice**, en las palabras de la pantalla: «Es un **multiplicador sobre un mes
normal**: 1,28 quiere decir que ese mes suele vender un 28 % más. Los doce índices promedian 1,
así que **aplicarlos no cambia el total del año: lo reparten**».
:::

Cuatro tablas, y todas traen las mismas cuatro columnas: **índice**, **observaciones**,
**dispersión** y **confianza**.

| Tabla | Qué mide | Lo que cuida |
|---|---|---|
| **Por mes del año** | Cada mes contra un mes promedio | Descuenta el crecimiento de la clínica |
| **Por quincena** | El efecto del pago de salarios | Compara el **promedio por día**, no el total: «febrero tiene 13 días en la segunda y diciembre 16» |
| **Por día de la semana** | Qué días son fuertes | **Los feriados en que la clínica cierra quedan afuera**: si no, un lunes feriado diría que «los lunes son flojos» |
| **Efecto de los eventos** | Aguinaldo, Semana Santa, vacaciones | Compara contra **los mismos días de las cuatro semanas anteriores y posteriores**, no contra el promedio del año, «eso mezclaría el evento con el mes» |

:::importante
**La confianza no es decoración.** Un índice con confianza **BAJA** salió de dos o tres
observaciones con mucha dispersión: diciembre con «±35 % · BAJA» no sostiene una decisión de
compra.
:::

## Día y hora

{{captura ventas-dia-hora | El mapa de calor por día y hora, con el borde que marca saturación y ociosidad.}}

Un mapa de la semana, hora por hora. La **intensidad** es cuánto se vendió en esa franja; el
**borde** compara la demanda contra la capacidad:

| Borde | Qué significa |
|---|---|
| **Rojo** | Franja **saturada** |
| **Ámbar** | Capacidad **ociosa** |
| **Gris** | La clínica está **cerrada** |

Debajo, las dos listas que se usan de verdad: **franjas que se saturan** y **franjas con capacidad
ociosa**, cada una con sus cargos por día.

:::consejo
Es la pantalla para decidir un horario, no para mirar. Si los miércoles a las 10 se saturan y los
lunes de 12 a 16 están en cero, el cambio no es contratar: es mover.
:::

## Tendencia

{{captura ventas-tendencia | Qué crece y qué cae, medido sobre la serie desestacionalizada.}}

Dos líneas en el gráfico: **lo observado** y **lo desestacionalizado**.

> La línea desestacionalizada es la venta de cada mes **dividida por su índice**: cuánto se habría
> vendido si hubiera sido un mes promedio. Es la que contesta «**¿crece de verdad o solo tuvo un
> buen diciembre?**».

Debajo, línea por línea, la pendiente medida sobre esa serie. Y acá está lo mejor de la pantalla:

:::importante
**Lo que no se distingue del ruido se dice así**, en vez de presentarse como crecimiento:

> «**Cirugía — oscila.** No muestra una tendencia que se distinga del ruido: la variación mes a
> mes (₡342 705) es mayor que el movimiento de un año (₡52 283). **No crece ni cae: oscila.**»

Un sistema que pusiera «+3 %» ahí estaría inventando una tendencia.
:::

### Cambios de comportamiento y meses atípicos

- **Cambio de patrón**: cuando el último año ya no se parece a los anteriores, lo avisa con cuánto
  se parecen y qué conviene revisar.
- **Meses atípicos**: los propone con su motivo —«vendió mucho más de lo que explican la tendencia
  y la época: 3,7 desvíos por encima»— y **Excluir del cálculo** para sacarlos.

:::importante
**El sistema los propone; excluirlos es una decisión suya.** Mientras estén sin excluir, **cuentan
como cualquier otro mes**, y la tabla lo dice en cada fila: «PROPUESTO, TODAVÍA CUENTA».
:::

## Proyección

{{captura ventas-proyeccion | La proyección, con su rango, su método elegido y su error de validación.}}

:::importante
**Por qué no es un número exacto**, tal como lo explica la pantalla:

> Una proyección es **un rango de escenarios**: la línea de trazos es lo más probable y la franja
> es dónde cae la venta en **8 de cada 10 escenarios**. El rango sale de **los errores que este
> método cometió proyectando el pasado de esta clínica**, no de una fórmula.
:::

Arriba: **lo más probable**, el **rango del 80 %**, el **método elegido** y el **error en
validación**. El gráfico muestra lo real y lo proyectado con las dos franjas, 80 % y 95 %.

### Por qué se eligió ese método

El sistema probó **cuatro métodos candidatos contra el pasado de esta clínica**, moviendo el punto
de corte, y **gana el de menor error**. La tabla los muestra a todos con su error y su cobertura:

> «Se guardan todos, no solo el ganador: **si no, la elección no tendría auditoría**.»

### Cuánto le ha acertado

El sistema compara sus proyecciones pasadas contra lo que terminó pasando. Mientras no haya meses
proyectados que ya hayan pasado, lo dice: «todavía no se puede decir cuánto acertó. **El primer
número de estos va a aparecer el mes que viene**».

### Supuestos manuales

Se puede ajustar la proyección —«desde este mes, por este factor»— y **el motivo es obligatorio**:

> «Un ajuste sin motivo **no se puede revisar seis meses después**.»

## Calendario de picos

{{captura ventas-picos | Los próximos doce meses, línea por línea, con qué conviene hacer.}}

Los próximos doce meses: qué línea tiene **PICO** o **VALLE**, de cuánto, y **qué conviene
hacer**, escrito en una frase:

> **Marzo 2027 · Grooming · PICO +43 %.** «En marzo esta línea suele vender un 43 % más que un mes
> normal. Conviene **pedir el inventario con un mes de anticipación** y reforzar la agenda; una
> campaña sale mejor **lanzada antes del pico que durante**.»

> **Febrero 2027 · Vacunación · VALLE −54 %.** «Es el mes para una promoción o para llamar a los
> clientes que no vinieron: **no conviene cargar inventario**.»

:::importante
**Solo aparece lo que tiene confianza media o alta**, y la pantalla dice por qué: «Un pico de
confianza baja es **una coincidencia de dos años**, y comprar por eso es el daño que este módulo
evita».
:::

:::importante
Arriba aparece **«N fecha(s) por confirmar»**: Semana Santa se mueve y las vacaciones escolares
las fija el Ministerio cada año. Las fechas que trae el sistema son un punto de partida y se
confirman en **Administración › Calendario de eventos**.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| Confianza **BAJA** en un índice | Pocas observaciones o mucha dispersión | No decida compras con ese índice |
| «oscila» en vez de un porcentaje | El movimiento no se distingue del ruido | No es un error: es el resultado honesto |
| «PROPUESTO, TODAVÍA CUENTA» | Un mes atípico sigue pesando en el cálculo | **Excluir del cálculo**, si está de acuerdo |
| «N fecha(s) por confirmar» | Semana Santa y las vacaciones se mueven | Confírmelas en el calendario de eventos |
| Meses proyectados en ₡0 | No hay historia suficiente de ese mes | Mejora con el tiempo |
| «todavía no se puede decir cuánto acertó» | Ninguna proyección venció todavía | Espere al mes que viene |
| El total no coincide con el tablero | Cuentan cargos y comprobantes | Está explicado al pie de la pantalla |

## Preguntas frecuentes

**¿Qué es un índice de 1,25?**
Que ese mes suele vender un 25 % más que un mes normal.

**¿Aplicar los índices sube mi venta proyectada?**
No. Los doce promedian 1: **reparten el año, no lo cambian**.

**¿Por qué la proyección es un rango?**
Porque un número exacto sería mentira. El rango sale de los errores que el método cometió con el
pasado de esta clínica.

**¿Puedo forzar la proyección?**
Sí, con un **supuesto manual**, y tiene que escribir el motivo.

**Un mes se me fue de escala por un caso raro.**
Fíjese si el sistema lo propuso como **mes atípico** y, si está de acuerdo, **exclúyalo**.

**¿Para qué me sirve «día y hora»?**
Para mover horario y personal a donde está la demanda, en vez de contratar.

:::sedes
Con varias sedes, la serie y la proyección se pueden mirar **por sede**: el pico de grooming de un
local no tiene por qué ser el del otro, y comprar por el consolidado deja a una sede corta. Ver
[Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Reportes](cap:reportes)
- [Salud del negocio y análisis](cap:analisis)
- [Resultados y rentabilidad](cap:resultados?)
- [Inventario](cap:inventario)
- [Compras y proveedores](cap:compras)
- [CRM](cap:crm)
