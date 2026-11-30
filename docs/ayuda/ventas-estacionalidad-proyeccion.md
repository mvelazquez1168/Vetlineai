# Ventas, estacionalidad y proyección

## Para qué sirve

Para saber **cuándo** se vende, no solo cuánto. Contesta cuatro preguntas que el dashboard no
contesta:

1. **¿Diciembre fue bueno o solo fue diciembre?** La caída de setiembre puede ser normal para la
   época. Esta pantalla separa las dos cosas.
2. **¿Esta línea crece de verdad?** Un buen mes no es una tendencia.
3. **¿Cuánto se va a vender en los próximos meses?** Con un rango honesto, nunca con un número solo.
4. **¿Qué viene, y qué conviene hacer antes?** Comprar antes del pico, llenar el mes flojo con una
   campaña.

Las seis pestañas:

| Pestaña | Qué contesta |
|---|---|
| **Resumen** | Cuánto se vendió, en qué, y si fue por más gente o por más gasto de cada uno. |
| **Estacionalidad** | Qué meses, quincenas y días son fuertes o flojos, y cuánto. |
| **Día y hora** | A qué horas de qué días entra la plata, contra el horario de la clínica. |
| **Tendencia** | Qué crece y qué cae descontada la época; los cambios de comportamiento. |
| **Proyección** | Cuánto se espera vender, con su rango y con el error medido. |
| **Calendario de picos** | Lo que viene en 12 meses, qué comprar y cuándo. |

## Cuándo se usa

Una vez al mes, al cerrar: para ver si el mes fue lo esperado y qué viene. Y una vez al año, al
armar el presupuesto.

No es una pantalla del día a día. Los cálculos se hacen de noche; durante el día no cambian salvo
que use **Recalcular ahora**.

## Quién puede usarla

Quien tenga el permiso **`ventas.analisis_ver`**: por omisión, la **dirección** (administrador de
la clínica) y el **contador**, que es quien arma el presupuesto del año.

Hay dos permisos más, aparte:

- **`ventas.proyeccion_ajustar`** (solo dirección): anotar un supuesto manual o excluir un mes
  atípico. Las dos cosas cambian el número con el que la clínica compra y presupuesta.
- **`calendario_eventos.editar`**: corregir las fechas del año.

## Paso a paso

1. **Reportes** › **Ventas y estacionalidad**.
2. Elija el período arriba. Afecta al Resumen, a Día y hora y a Tendencia; la Estacionalidad y la
   Proyección usan **toda** la historia, porque para eso están.
3. Si es la primera vez, o si acaba de cargar ventas viejas, **Recalcular ahora**.
4. Al pie de la pantalla, siempre: **desde cuándo hay datos y cuándo se calculó**.

### Resumen

- Las cuatro tarjetas: venta, transacciones, ticket promedio y variación contra el año anterior.
- **«¿Por qué cambió la venta?»** parte el cambio en dos: lo que explican **más o menos
  transacciones** y lo que explica el **ticket**. Es la diferencia entre «vino más gente» y «cada
  uno gastó más», que llevan a decisiones opuestas.
- El **residuo** se muestra aparte. Es lo que la aritmética no atribuye a ninguno de los dos; se
  muestra en vez de repartirlo, porque repartirlo sería inventar una atribución.
- Abajo, la tabla por línea, categoría, producto, servicio o médico, con exportación a Excel y PDF.

### Estacionalidad

Un **índice** es un multiplicador sobre un mes normal: **1,28** quiere decir «ese mes suele vender
un 28 % más». Los doce índices promedian 1, así que aplicarlos **no cambia el total del año**: lo
reparten.

Cada índice viene con tres cosas más, y las tres importan:

- **Observaciones**: cuántos diciembres entraron en el cálculo. Cuatro no es lo mismo que ocho.
- **Dispersión**: cuánto se apartan entre sí. Un diciembre que a veces es 1,6 y a veces 0,9 tiene
  un promedio inútil, y esta columna lo delata.
- **Confianza**: baja, media o alta. **Lo de confianza baja no se usa** para anticipar picos ni
  para comprar.

También hay índices **por quincena** (el efecto del pago de salarios), **por día de la semana** y
**por evento** (Semana Santa, el aguinaldo, las vacaciones escolares).

### Día y hora

El mapa de calor: la intensidad es la venta de esa franja, y el borde dice lo que la demanda
significa **contra el horario de la clínica**: rojo saturada, ámbar ociosa, gris cerrada.

Si la clínica **no tiene horario configurado**, la pantalla lo dice y no supone nada. Suponer un
horario convertiría «cerrado» en «capacidad ociosa», y eso sería recomendar abrir los domingos sin
ningún dato.

### Tendencia

- La línea **desestacionalizada** es la venta de cada mes dividida por su índice: cuánto se habría
  vendido si hubiera sido un mes promedio.
- La tabla por línea dice qué crece y qué cae **por año**. Lo que no se distingue del ruido dice
  **«oscila»** en vez de mostrar un porcentaje: una línea que sube y baja un 30 % cada mes tiene
  una pendiente distinta de cero por puro azar.
- **Cambios de comportamiento**: un *cambio de nivel* es un escalón (la venta subió y se quedó
  ahí); un *cambio de patrón* es que los meses fuertes y flojos se movieron de lugar, que es el
  caso de un producto que los clientes empezaron a comprar en otro lado.
- **Meses atípicos**: el sistema los **propone**; excluirlos es su decisión. Mientras estén sin
  excluir, cuentan como cualquier otro mes.

### Proyección

- El gráfico: línea continua lo real, línea de trazos lo proyectado, y la **franja** es el rango.
  La línea vertical marca desde dónde esto es un pronóstico.
- La tabla mes por mes trae el rango del 80 % y el del 95 %, y **lo que realmente pasó** cuando el
  mes ya ocurrió — en verde si cayó dentro del rango, en rojo si se salió.
- **«Por qué se eligió ese método»**: los cuatro candidatos se probaron contra el pasado de esta
  clínica y gana el de menor error. Se guardan todos, no solo el ganador.
- **Supuestos manuales**: «abrimos los sábados desde marzo», «subimos precios 5 % en enero». El
  motivo es obligatorio.

### Calendario de picos

Los próximos 12 meses por línea, con la acción sugerida; la **compra estacional** del próximo mes
(productos cuya demanda esperada supera el inventario más lo ya pedido); y los eventos del año, con
las fechas que hace falta confirmar.

## Un ejemplo con números

La clínica vende **₡2 millones** de grooming en un mes normal. El índice de diciembre es **1,28**.

- **Diciembre esperado: ₡2 millones × 1,28 = ₡2,56 millones.**
- El rango del 80 % que la pantalla muestra: **de ₡2,2 a ₡2,9 millones**. La proyección no es un
  número, es una franja.
- Si diciembre cierra en ₡2,3 millones, **no bajó**: cayó dentro del rango, cerca del piso.

Qué cambia eso en la práctica:

- **La compra.** El champú se usa en proporción a los baños, así que si en diciembre hay un 28 %
  más de baños, hace falta un 28 % más de champú — y la orden se pone en **noviembre**, no en
  diciembre. La pestaña *Calendario de picos* lo dice con el número de unidades.
- **La agenda.** Diciembre pide más cupos de grooming en las franjas que *Día y hora* marca como
  saturadas.
- **El presupuesto.** Una meta anual de ₡24 millones de grooming **no son ₡2 millones por mes**.
  Repartida por los índices, diciembre pide ₡2,56 millones y febrero ₡1,7. Con el reparto parejo,
  febrero «no cumple» todos los años y diciembre «cumple» todos los años, sin que nadie haya hecho
  nada distinto.

## Qué pasa después

**Nada se cobra, nada se descuenta, nadie recibe un aviso.** Esta pantalla lee y calcula. El cliente
no ve nada de acá.

Lo que sí queda guardado y lo usa el resto del sistema:

- Los **índices estacionales**, que son la única fuente para todo el sistema: el inventario los usa
  para la orden sugerida antes del pico, la agenda para avisar de semanas que se van a saturar, el
  CRM para lanzar una campaña un mes antes, y las finanzas para el flujo proyectado y el
  presupuesto estacionalizado.
- La **proyección** con su método y su error, para comparar después contra lo real.
- Los **meses excluidos** y los **supuestos manuales**, que son decisiones suyas y quedan con quién
  y cuándo.

**Excluir un mes recalcula los índices al instante**, porque si no la pantalla mostraría el mes ya
marcado y los números de antes.

## Preguntas frecuentes y errores comunes

**¿Por qué la proyección no es un número exacto?**
Porque no lo es. Nadie sabe cuánto va a vender en marzo; lo que se puede saber es entre qué dos
cifras cae en 8 de cada 10 escenarios parecidos a los que ya pasaron. Un número solo se leería como
un dato, y la clínica compraría con él.

**¿Por qué no veo índices de este producto?**
Por una de dos: la clínica tiene menos de **24 meses** de ventas cargadas, o el producto vende
menos del mínimo anual y se analiza **dentro de su categoría**. Los dos mínimos están en
*Administración › Políticas*. Un producto que se vendió seis veces en el año no tiene
estacionalidad: tiene seis ventas.

**¿Qué hago con 2020?**
La pandemia aparece como mes atípico propuesto. Si de verdad fue un período excepcional que no va a
repetirse, **excluyalo**: los índices se recalculan sin él. Si fue un mes flojo normal, déjelo — un
setiembre flojo es información, no un error de medición.

**Los totales de acá no coinciden con los «Ingresos» del dashboard.**
No tienen por qué, y al pie de la pantalla está la diferencia con su motivo. Esta pantalla cuenta
los **cargos** por el día en que se hicieron; el dashboard cuenta los **comprobantes** por su fecha
de emisión. Un cargo del 31 de enero facturado el 2 de febrero cae en meses distintos, y un cobro
de contado sin comprobante electrónico está acá y no allá.

**El índice de diciembre cambió y no vendí nada nuevo.**
Mire si excluyó algún mes, o si entraron ventas viejas. También pasa cuando se unificaron clientes
duplicados: eso no cambia los índices, pero sí los totales por cliente del resto del sistema.

**«Oscila» en vez de un porcentaje.**
Quiere decir que la variación mes a mes de esa línea es mayor que su movimiento de todo un año. No
crece ni cae: se mueve. Mostrarle un «+3 % anual» ahí sería un número cierto y una conclusión falsa.

**¿Por qué el mapa de día y hora no muestra el domingo?**
Si la clínica tiene el domingo cerrado en su horario, las franjas salen marcadas como cerradas, no
como ociosas. Si no aparece ninguna fila, es porque no hubo ventas ese día ni horario configurado.

**Agregué un supuesto y el gráfico no cambió.**
Los supuestos se aplican al calcular. Use **Recalcular ahora**, o espere al cálculo de la noche.

**No puedo editar un feriado que vino con el sistema.**
Los feriados de Costa Rica son de todas las clínicas y no se tocan desde una. Para corregir el de
su clínica, cree el evento propio de ese año con las fechas reales: el suyo reemplaza al del
sistema.

## Glosario

- **Índice estacional** — Multiplicador de un mes contra un mes promedio. 1,28 = 28 % más.
- **Desestacionalizado** — La venta del mes dividida por su índice: cuánto habría sido en un mes
  promedio. Sirve para comparar meses distintos entre sí.
- **Tendencia** — El nivel al que está la clínica, sin la época del año ni los meses raros.
- **Rango de la proyección** — Entre qué dos cifras cae la venta en 8 de cada 10 escenarios (el del
  80 %) o en 19 de cada 20 (el del 95 %).
- **WAPE** — El error de la proyección, como porcentaje de la venta total. Un 7 % quiere decir que,
  en promedio, la proyección se equivocó en ₡7 de cada ₡100.
- **Validación hacia atrás** — Probar el método proyectando el pasado, que ya se conoce, para
  medir cuánto se equivoca antes de creerle sobre el futuro.
- **Mes atípico** — Un mes que vendió mucho más o mucho menos de lo que explican la tendencia y la
  época. El sistema lo propone; excluirlo es una decisión de la dirección.
- **Quiebre de nivel** — La venta cambió de escalón y se quedó ahí. No es un mes raro.
- **Quiebre de patrón** — Los meses fuertes y flojos cambiaron de lugar.
