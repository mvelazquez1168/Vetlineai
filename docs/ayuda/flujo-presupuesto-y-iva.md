# Cuánta plata voy a tener, cómo voy contra la meta y el IVA del mes

## Para qué sirve

Tres preguntas distintas, tres pestañas:

- **Flujo de caja** — ¿me va a alcanzar? La pregunta no es *cuánto* voy a tener: es **qué semana**
  no me alcanza. Una clínica rentable puede quedarse sin efectivo la semana que vence el proveedor
  y cae la planilla.
- **Presupuesto** — ¿cómo voy contra lo que me propuse? Con semáforo, mes por mes y línea por
  línea.
- **IVA del período** — ¿qué le mando al contador? Es un resumen informativo, **no la
  declaración**.

## Cuándo se usa

El flujo, los lunes. El presupuesto, una vez al año y después se mira cada mes. El IVA, al cerrar
el mes, antes de que el contador declare.

## Quién puede usarla

| Qué | Permiso | Quién lo tiene por omisión |
|---|---|---|
| Ver el flujo, el presupuesto y el IVA | `finanzas.resultados.ver` | Dirección y el contador |
| Cargar o editar el presupuesto | `finanzas.presupuesto.editar` | Dirección |

## Paso a paso · el flujo de caja

1. **Finanzas › Resultados y rentabilidad**, pestaña **Flujo de caja**.
2. Elija cuántas semanas proyectar: de 4 a 13. Más de trece es adivinar.
3. **Escriba el saldo que tiene hoy en caja y bancos.** Lo mira en la app del banco en diez
   segundos, y es el dato que hace que la proyección sirva.
4. La tabla trae una fila por semana con **cuatro columnas separadas**:
   - **Entradas comprometidas** — facturas a crédito que vencen esa semana. Es un hecho.
   - **Entradas estimadas** — la venta proyectada. Va *en cursiva* porque es una estimación.
   - **Salidas comprometidas** — cuentas por pagar que vencen.
   - **Salidas estimadas** — gastos recurrentes, comisiones aprobadas y el IVA del mes anterior.
5. La semana en que el saldo baja del mínimo sale **en rojo y con ⚠**, y arriba hay una frase que
   dice cuál es.
6. Clic en **«Ver qué la compone»** y se abren las filas: cada concepto con su monto y de dónde
   sale.

### Por qué hay que escribir el saldo

**El sistema no guarda el saldo de los bancos.** El cierre diario registra el efectivo, los
depósitos y las conciliaciones; ninguna tabla tiene «cuánto hay en la cuenta». Así que la pantalla
hace dos cosas:

- si usted no escribe nada, **deriva** la posición sumando los cobros y restando los pagos y los
  gastos registrados. Es correcta como *variación* y arranca en cero el día que la clínica empezó a
  usar el sistema;
- si usted escribe el saldo real, lo usa. Y en los dos casos **dice cuál de los dos usó**.

Un saldo inicial equivocado no corre la curva un poquito: **la corre entera**, y con ella la semana
de la alerta, que es lo único que esta pantalla existe para decir.

### Los límites, en Políticas

En *Administración › Políticas*:

- **Saldo mínimo de caja y bancos** (₡500 000): debajo de cuánto la clínica se considera en riesgo.
- **Semanas de proyección** (8).
- **Semanas de historia para la venta proyectada** (8): sobre cuántas semanas pasadas se promedia.

## Paso a paso · el presupuesto

1. Pestaña **Presupuesto**, y elija el año.
2. **Cargar un presupuesto** abre dos caminos:
   - **Generarlo desde el año anterior**, con un porcentaje de ajuste. Parte del real, **mes por mes
     y línea por línea**: no divide un total en doce, porque la clínica no vende lo mismo en enero
     que en diciembre.
   - **Pegarlo desde Excel.** Cuatro columnas: mes (1 a 12), línea (el código, o `general` para
     toda la clínica), tipo (`ingreso` o `gasto`) y monto. En Excel: *Guardar como CSV*, abrir el
     archivo con el bloc de notas y pegar acá. Sirven la coma y el punto y coma, y entiende
     «₡20.000» y «100.000,50».
3. **Si alguna fila tiene problemas, no se guarda nada.** La pantalla las lista con su número de
   fila y su motivo. Guardar «las que se pudieron» deja un presupuesto a medias que parece
   completo.
4. La versión que se guarda queda **vigente**. Se pueden guardar varias —«Original», «Revisado de
   julio»— y **solo una está vigente por año**: comparar el real contra un presupuesto que se bajó
   a mitad de año esconde justamente lo que había que ver.

### El semáforo

| Color | En ingresos | En gastos |
|---|---|---|
| **Verde** | 95 % de la meta o más | 105 % de la meta o menos |
| **Ámbar** | entre el 85 % y el 95 % | entre el 105 % y el 115 % |
| **Rojo** | menos del 85 % | más del 115 % |
| **Sin meta** | no hay meta cargada para ese mes y esa línea |

**El color de un mes es el peor de los dos**: un mes que vendió la meta y gastó el doble no es un
mes verde.

Un mes **sin meta** no aparece como meta cumplida. Un cero en la columna de la meta diría que la
clínica se propuso no vender nada.

## Paso a paso · el IVA

1. Pestaña **IVA del período**.
2. Cuatro tarjetas: el IVA de ventas (ya con las notas de crédito restadas), lo que restaron las
   notas, el IVA acreditable de las compras y la diferencia estimada.
3. La tabla de abajo lo abre **por tarifa**: base imponible, IVA y cuántos comprobantes.
4. **Exportar** baja el detalle comprobante por comprobante, de ventas y de compras.

**Esto no es la declaración.** La declaración la presenta el contador, hoy con el **formulario 150
(IVA01)** en TRIBU-CR —el D-104 de ATV dejó de usarse el 6 de octubre de 2025—. Esta pantalla no
usa números de casilla: usa los nombres de lo que suma, y el traslado lo hace el contador.

Y hay algo que **no** calcula: la **proporcionalidad**. Una clínica con ventas exentas no puede
acreditar el 100 % del IVA de sus compras, y ese factor es un cálculo anual con reglas propias, que
en el formulario 150 tiene su propia sección. Acá se informa el acreditable completo y se advierte.

## Un ejemplo con números

Doña Marcela tiene ₡1 000 000 en el banco el lunes 2 de junio. Proyecta cuatro semanas:

| Semana | Entra comprometido | Sale comprometido | Sale estimado | Saldo final |
|---|---|---|---|---|
| 2 al 8 | — | — | — | ₡1 000 000 |
| 9 al 15 | — | — | ₡800 000 (planilla) | **₡200 000 ⚠** |
| 16 al 22 | — | ₡300 000 (proveedor) | — | −₡100 000 |
| 23 al 29 | — | — | — | −₡100 000 |

La alerta es **la semana del 9**, no la del proveedor: la planilla cae el día 15, que en 2025 fue
domingo, así que entra en esa semana. Una semana de diferencia cambia la respuesta, y es la razón
por la que esta pantalla trabaja por semanas reales y no por «mitades de mes».

Del lado del presupuesto, en junio la meta del pet shop era ₡20 000 y vendió ₡17 400: **87 %, ámbar**.
La cirugía superó su meta: **verde**. Pero el gasto del mes fue ₡120 000 contra una meta de ₡80 000
—un 50 % arriba—, así que **junio está en rojo**.

## Qué pasa después

- **El flujo no se guarda: se recalcula.** Mostrar la proyección de la semana pasada con los datos
  de la semana pasada sería peor que no mostrar nada.
- El presupuesto **sí** se guarda, y es lo único de este módulo que la clínica escribe: todo lo
  demás se deriva de lo que ya pasó.
- El IVA no se envía a ninguna parte desde acá.

## Preguntas frecuentes y errores comunes

**El saldo inicial que me muestra no es el de mi banco.**
Es el derivado, y lo dice. Escriba el real en el campo de arriba y toque «Recalcular».

**Una factura ya vencida aparece como entrada de esta semana.**
Las vencidas se proyectan en la primera semana porque no se pueden proyectar al pasado. Que hayan
vencido no quiere decir que se cobren: mire la cobranza en *Finanzas › Cuentas por cobrar* antes de
contar con esa entrada.

**¿Dónde está la planilla?**
Entra como **gasto recurrente**: el sistema no tiene módulo de planilla. Cárguela en
*Finanzas › Gastos › Gastos fijos* con su día del mes.

**Las comisiones aparecen una sola vez.**
El sistema registra la liquidación aprobada y no registra cuándo se paga, así que se proyectan una
vez, en la primera semana. Está escrito en los supuestos de la pantalla.

**La venta proyectada me parece baja.**
Es el promedio de las últimas semanas **cobradas**, ajustado por el índice estacional del mes. Si la
clínica es nueva o estuvo cerrada, hay pocas semanas de donde promediar y la pantalla lo dice.

**El CSV no entra.**
Revise que sean cuatro columnas en ese orden y que la línea sea **el código** (`pet_shop`,
`vacunacion`) y no el nombre con mayúsculas. Para una fila de toda la clínica, escriba `general`.

**El IVA de la pantalla no coincide con lo que declaró el contador.**
Es esperable, y por eso esto es un resumen: el contador aplica proporcionalidad, decide qué compras
son acreditables y puede tener ajustes de períodos anteriores.

## Glosario

- **Comprometido** — Algo con fecha y monto ya acordados: una factura que vence, una cuenta por
  pagar.
- **Estimado** — Algo que se calcula a partir del pasado: la venta de la semana que viene.
- **Posición derivada** — El saldo que el sistema calcula sumando los cobros y restando los pagos
  registrados. Correcto como variación, incompleto como saldo.
- **Saldo mínimo** — Debajo de cuánto la clínica se considera en riesgo. Es una política.
- **IVA acreditable** — El IVA de las compras que la clínica puede restar del IVA que cobró.
  Depende de que el comprobante recibido esté **aceptado**.
- **Proporcionalidad** — La regla que limita cuánto IVA de compras puede acreditar quien tiene
  ventas exentas. No se calcula acá.
- **Formulario 150 (IVA01)** — La declaración mensual del IVA en TRIBU-CR, que reemplazó al D-104.
