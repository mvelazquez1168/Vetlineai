---
id: analisis
titulo: Salud del negocio y análisis
icono: reportes
resumen: Cómo viene la clínica año a año, cuánto podría crecer y qué líneas se arrastran entre sí.
bajada: La pantalla que contesta «¿cómo está el negocio?» y la que relaciona las líneas entre sí, siempre con la muestra y la salvedad a la vista.
origen: sistema
modulo: expediente
---

## Para qué sirve

[Reportes](cap:reportes) contesta «¿cómo fue el mes?». Esta pantalla contesta dos preguntas más
grandes:

- **¿Cómo viene la clínica?** Año contra año: venta, clientes nuevos, retención, cuántas veces
  vuelve cada cliente y cuánto deja.
- **¿Qué se arrastra con qué?** Si quien se hace una cirugía después compra farmacia, si grooming
  y consulta se mueven juntas.

**Quién lo usa.** La dirección y quien administra. Está detrás de un permiso propio, y la razón
está escrita en el código del sistema: **estos números se malinterpretan fácil**.

:::importante
La advertencia que encabeza la pantalla entera, y que conviene leer antes que cualquier número:

> **Correlación no es causa.** Dos líneas pueden moverse juntas porque las dos dependen del
> volumen de visitas o de la época del año. Y **los clientes que usan una línea la eligieron: no
> son un grupo al azar**.
:::

## Antes de empezar

:::antes
- Un **año de movimiento**, por lo menos. Casi todo acá compara contra el período anterior.
- La [[línea de negocio]] asignada a los servicios y productos: es el eje de todo el capítulo.
- Los clientes **identificados en la venta**: una venta sin cliente no entra en el análisis, y la
  pantalla dice cuántas fueron.
:::

## Cómo viene la clínica

{{captura analisis-salud | **Reportes › Análisis › Salud del negocio**.}}

{{partes
1. **Cómo leer esta pantalla**: la advertencia, siempre a la vista.
2. **Recalcular ahora**, para no esperar al cálculo de la noche.
3. **Un año por fila**, con las siete columnas que describen el negocio.
4. **Los años incompletos dicen cuántos meses llevan**: «2026 · 11.2 MESES».
}}

| Columna | Qué dice |
|---|---|
| **Venta** | Lo facturado ese año |
| **Clientes** | Cuántos distintos compraron |
| **Nuevos** | Cuántos vinieron por primera vez |
| **Retención** | Qué porcentaje del año anterior volvió |
| **Visitas/cliente** | Cuántas veces vuelve cada uno |
| **Venta/cliente** | Cuánto deja cada uno al año |
| **Vino una vez** | Qué porcentaje vino y no volvió — con su lista, en **Ver los que vinieron una sola vez** |
| **Top 20 %** | Qué parte de la venta aportan los mejores clientes |

:::importante
**Un año incompleto no se compara con uno entero.** La fila dice «11.2 meses» justamente para que
nadie lea «2026 vendió menos que 2025» cuando lo que falta es diciembre. Abajo, **Últimos 12
meses** da la cifra que sí es comparable.
:::

Debajo, tres bloques más:

- **De qué vive la venta** — el reparto por línea de los últimos 12 meses, con el porcentaje sin
  línea asignada a la vista.
- **Cumplimiento preventivo** — de las [[vacuna|vacunas]] y [[desparasitación|desparasitaciones]]
  que vencieron, cuántas se aplicaron.
- **Los que entraron cada año, ¿siguen?** — de los clientes nuevos de cada año, qué porcentaje
  seguía activo después.

## Cuánto podría crecer

{{captura analisis-palancas | Las palancas de crecimiento, cada una con su supuesto.}}

Dos escenarios —**realista, 12 a 18 meses** y **maduro, 2 a 3 años**— y, debajo, **seis palancas**
con lo que cada una podría aportar: retención, recuperar perdidos, cumplimiento preventivo,
paquetes y planes, recompra, y análisis y campañas.

Lo que hace útil a este bloque es que **cada palanca muestra de dónde sale su número**:

> **Retención** — ₡2 462 846 – ₡3 694 269 (8,1 % – 12,1 %). Retención actual 70,2 %. **Cada punto
> vale 49 clientes × ₡628 277 / 100 = ₡307 856.** Supuesto: 8 a 12 — **cambiarlo**.

:::consejo
El **supuesto se puede cambiar**. Si le parece que subir ocho puntos de retención es optimista
para su clínica, póngale cuatro y el número se recalcula. Eso convierte la pantalla en una
conversación en vez de una promesa.
:::

:::importante
**Es una estimación con supuestos, no un pronóstico**, y la pantalla lo dice al pie. Cada palanca
depende de que alguien haga el trabajo que describe.

Cuando una palanca no tiene de dónde salir, lo dice en vez de poner cero y callar: «**No hay
clientes perdidos que recuperar**».
:::

## Afinidad: quién usa qué después de qué

{{captura analisis-afinidad | La matriz de afinidad: de los clientes de una línea, cuántos usaron otra.}}

Una matriz donde cada fila es «los clientes de esta línea» y cada columna «cuántos de ellos usaron
esta otra».

:::importante
**Cada celda es una dirección.** «De grooming a pet shop» no es lo mismo que «de pet shop a
grooming», y la pantalla lo advierte: la matriz no es simétrica.
:::

Cada celda trae tres cosas:

| Dato | Qué es |
|---|---|
| **El porcentaje** | Cuántos de esos clientes usaron la otra línea |
| **El *lift*** | Cuánto más —o menos— que el promedio de la clínica. **1,00 es «igual que cualquiera»** |
| **La *n*** | Sobre cuántos clientes se calculó |
| **El color** | La fuerza del arrastre |

**Tocar una celda abre la lista** de esos clientes.

:::importante
**Una celda con pocos clientes no muestra un número: muestra «datos insuficientes» y cuántos
faltan.** El mínimo viene en 30 y se cambia en las [políticas](cap:puesta-en-marcha#11-las-politicas).
Es lo que evita la conclusión sacada de tres clientes.
:::

Arriba, las tres cifras que enmarcan todo: **clientes activos**, **mínimo para mostrar** y
**ventas sin cliente**, «que no entran en el análisis».

## Gasto asociado

Contesta: **después de usar una línea, ¿gasta más en otra?** Se eligen las dos líneas y la ventana
—30, 60 o 90 días— y se pulsa **Calcular**.

:::importante
La comparación **no es contra el resto de la clínica, es contra clientes parecidos que no usaron
esa línea**. Aun así, la pantalla insiste en el límite:

> Es un **gasto asociado, no un efecto**: los clientes eligieron esa línea, no se les asignó al
> azar.
:::

## Temporal: qué se mueve junto

{{captura analisis-temporal | Las parejas de líneas, con la correlación cruda y la controlada.}}

Semana a semana, qué pares de líneas suben y bajan a la vez. Dos columnas:

| Columna | Qué es |
|---|---|
| **Sin control** | La correlación cruda |
| **Controlada** | **La que importa**: la correlación después de quitar el efecto del volumen de visitas de esa semana |

Y la etiqueta que resume cada fila: **SE SOSTIENE** o **no se sostiene**.

:::consejo
La columna cruda está **al lado a propósito**, «para que se vea la diferencia». Un par que parece
fuerte sin control y se cae al controlarlo era, casi siempre, dos líneas subiendo porque esa
semana vino más gente.
:::

**Cómo se calculó**, al pie, abre el detalle del método.

## Ingresos por línea

{{captura analisis-linea | Por qué cambió el ingreso de una línea, descompuesto en tres.}}

Se elige una línea y la pantalla descompone **por qué cambió su ingreso** contra el período
anterior, en tres factores:

| Factor | Qué cambió |
|---|---|
| **Por clientes** | Cuántos clientes distintos |
| **Por frecuencia** | Cuántas veces vino cada uno |
| **Por ticket** | Cuánto gastó por visita |
| **Interacción** | Lo que no se puede atribuir a uno solo de los tres. **No se reparte: se muestra** |

Y lo dice en una frase: «El ingreso bajó ₡5 170 000, y **lo que más lo explica es cuántas veces
vino cada cliente**: visitas por cliente 6,22 → 4,35».

Debajo, tres listas accionables de esa línea:

- **Oportunidades de penetración** — clientes de esta línea que no usan otras, con el potencial
  estimado.
- **Preventivos vencidos** — qué paciente, qué le venció y hace cuánto.
- **Controles no agendados** — «el médico los propuso y nadie agendó la cita», con el paciente, la
  fecha propuesta y el motivo.

:::consejo
«Controles no agendados» suele ser la lista más rentable de toda la pantalla: son clientes que ya
dijeron que sí.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «datos insuficientes · faltan N» | Esa celda tiene menos clientes que el mínimo | Amplíe el período, o baje el mínimo en las políticas |
| «Todavía no hay movimiento que analizar» | La clínica es nueva o el período está vacío | Amplíe el período |
| «N ventas sin cliente · ₡… que no entran en el análisis» | Se cobró sin identificar al cliente | Identifique al cliente al cobrar |
| «no se sostiene» en todas las filas | Ninguna pareja resiste el control por volumen | No es un error: es el resultado |
| «2026 · 11.2 MESES» | El año en curso no está completo | Use **Últimos 12 meses** para comparar |
| «No hay clientes perdidos que recuperar» | Esa palanca no aplica hoy | No es un error |

## Preguntas frecuentes

**¿Qué es el *lift*?**
Cuántas veces más probable es que esos clientes usen la otra línea, comparado con un cliente
cualquiera. **1,00 es igual que cualquiera**; 1,20 es un 20 % más.

**¿Puedo decir que grooming trae cirugías?**
No con esta pantalla, y lo dice ella misma. Muestra que van juntos; no que uno cause el otro.

**¿Por qué el mínimo es 30?**
Para que un número no salga de un puñado de clientes. Se cambia en las políticas.

**¿Cada cuánto se recalcula?**
Solo. **Recalcular ahora** lo fuerza si acaba de cargar algo.

**¿Puedo cambiar los supuestos de crecimiento?**
Sí, palanca por palanca, con **cambiarlo**.

**Me da una estimación muy alta.**
Bájele el supuesto. El número es tan bueno como lo que usted crea que se puede lograr.

:::sedes
Con varias sedes, el análisis se puede mirar **consolidado o por sede**, y comparar entre locales:
una sede puede vivir de la cirugía y la otra del grooming. Ver
[Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Reportes](cap:reportes)
- [Ventas y estacionalidad](cap:estacionalidad?)
- [Resultados y rentabilidad](cap:resultados?)
- [Asesor de gestión](cap:asesor?)
- [CRM](cap:crm)
- [Fidelización y referidos](cap:fidelizacion)
