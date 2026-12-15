---
id: simulador
titulo: Simulador
icono: finanzas
resumen: Qué pasaría si sube el precio, contrata a alguien o cambia un proveedor — y qué no es rentable hoy.
bajada: Escenarios con palancas que se combinan, la pregunta inversa («¿cuántas consultas para pagar un médico?») y los cuatro cuadrantes del catálogo.
origen: sistema
modulo: finanzas
---

## Para qué sirve

Las otras pestañas de [Resultados y rentabilidad](cap:resultados) dicen **cómo fue**. El simulador
contesta **qué pasaría si**:

- si subo un 5 % el precio de las consultas,
- si contrato a un médico que cuesta ₡900 000 al mes,
- si cambio de proveedor y el insumo me baja un 10 %,
- si abro dos horas más los sábados.

Y, en el mismo lugar, **qué no es rentable hoy**: los cuadrantes del catálogo, los ítems con
[[margen]] bajo y los que no tienen costo cargado.

**Quién lo usa.** La dirección. Tiene su propio permiso.

## Antes de empezar

:::antes
- Un **período con movimiento**: el escenario parte de lo que pasó, no de cero.
- Los **costos** cargados: sin costo no hay margen unitario, y un ítem sin costo no se clasifica.
- La política de **margen mínimo**, si quiere el diagnóstico de ítems por debajo.
:::

## Cómo se arma un escenario

{{captura simulador-palancas | **Finanzas › Resultados y rentabilidad › Simulador**: la base y las palancas.}}

Arriba, **la base**: ingresos del período, costos fijos, ítems y **minutos de agenda disponibles**
con cuántos se usaron.

:::importante
**Cómo leer un escenario**, en palabras de la pantalla:

> La base es lo que pasó en el período elegido. Las palancas se aplican **en un orden fijo**:
> mezcla, volumen, precio, costo variable, costos fijos y arrastre.
>
> **Cambiar el precio NO baja el volumen por sí solo: la elasticidad no está medida.** Si espera
> vender menos, agréguelo con la palanca de volumen y **el supuesto queda escrito**.
:::

Eso último es lo que separa a este simulador de una planilla optimista: **no finge saber cómo
reacciona el cliente a un aumento**. Si usted cree que va a vender un 8 % menos, lo pone usted, y
queda anotado que lo puso.

### Las seis palancas

| Palanca | Qué cambia |
|---|---|
| **Volumen** | Cuánto se vende |
| **Precio** | A cuánto |
| **Costo de un insumo** | Lo que cuesta comprarlo |
| **Costo fijo nuevo o eliminado** | Un sueldo, un alquiler, una máquina |
| **Capacidad (minutos de agenda)** | Cuántos minutos hay para atender |
| **Mezcla** | Mover volumen de un ítem a otro |

Cada palanca dice **sobre qué actúa**: toda la clínica, una línea o un ítem concreto, y un
porcentaje.

:::pasos
1. Elija el **período** que sirve de base.
2. **Agregue una palanca**: tipo, sobre qué y cuánto.
3. Agregue las que haga falta: **se combinan**.
4. **Correr el escenario**.
:::

:::consejo
**Sin palancas, el escenario devuelve exactamente la base.** Es una buena primera corrida: si el
resultado no coincide con lo que esperaba, el problema está en los datos y no en el escenario.
:::

## La pregunta inversa

En vez de «¿qué pasa si…?», la pregunta al revés:

> «**¿Cuántas consultas más necesito para pagar un médico nuevo?**»

Se elige el **ítem** y el **costo fijo nuevo**, y el sistema contesta. «Se resuelve con el margen
unitario del ítem, y **se redondea hacia arriba: media consulta no existe**.»

## Lo que no es rentable

{{captura simulador-cuadrantes | Los cuatro cuadrantes del catálogo, con qué hacer en cada uno.}}

Tres diagnósticos, los mismos que usa el [asesor de gestión](cap:asesor?) para contestar.

### Los cuatro cuadrantes

El catálogo repartido por **volumen** y **margen unitario**, cortado por **las medianas del
catálogo** —y la pantalla dice cuáles son—:

| Cuadrante | Qué es | Qué hacer |
|---|---|---|
| **Estrella** | Se vende mucho y deja buen margen | **Cuidar**: que no falte, que no baje de calidad y que no se le toque el precio sin pensar |
| **Caballo de batalla** | Se vende mucho, deja poco | **Revisar precio o costo**: es lo que sostiene el día, así que un punto de margen acá vale más que en cualquier otro cuadrante |
| **Enigma** | Deja buen margen, se vende poco | **Promover**: si se vendiera más, sería una estrella. Averiguar por qué no se vende |
| **Perro** | Se vende poco y deja poco | **Evaluar si se mantiene**: a veces hay que tenerlo igual —un medicamento que salva una vida al año— y entonces la decisión es **tenerlo a sabiendas** |

**Cada cuadrante tiene su color**, y el mismo color se usa en la tabla del
[Pareto](cap:resultados#el-pareto-que-parte-del-catalogo-hace-el-margen): una estrella se
reconoce igual en las dos pantallas.

Arriba del cuadro, la concentración: «**5 de 11 ítems —el 45,5 % del catálogo— explican el 80 %
del margen**».

:::importante
**Los ítems sin costo cargado no se clasifican, y la pantalla dice cuántos son.** Un producto sin
costo caería en el cuadrante equivocado y arrastraría la decisión con él.
:::

### Ítems con margen negativo o bajo el mínimo

Los que quedan debajo del **margen mínimo** de la clínica —una [política](cap:puesta-en-marcha#11-las-politicas)—.
Cuando no hay ninguno, lo dice: «Ningún ítem con costo cargado queda debajo del mínimo de 20 %».

### Ítems sin costo cargado

El tercer diagnóstico, y el que más conviene cerrar:

> «3 ítem(s) vendidos sin costo cargado, por ₡45 000 de ingreso. **Su margen aparece más alto de
> lo que es.** Un producto sin costo de compra se arregla **en el producto**; un servicio sin
> receta, **en la receta del servicio**. Mientras falte el costo, **NO se muestra 100 % de
> margen**: se muestra "sin costo".»

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Sin palancas, el escenario devuelve exactamente la base» | No agregó ninguna | Agregue una |
| «N ítem(s) no se clasificaron porque no tienen costo cargado» | Falta el costo | Cárguelo en el producto o en la receta del servicio |
| El escenario da lo mismo que la base | La palanca actúa sobre algo que no se vendió en el período | Revise el «sobre qué» |
| «media consulta no existe» | La pregunta inversa redondea hacia arriba | Es lo correcto |
| «Ningún ítem… queda debajo del mínimo» | Nada que corregir hoy | No es un error |

## Preguntas frecuentes

**Subo el precio 10 % y el escenario no baja el volumen. ¿Está mal?**
No: **la elasticidad no está medida** y el sistema no la inventa. Si espera vender menos,
agréguelo con la palanca de volumen.

**¿Puedo combinar varias palancas?**
Sí, se combinan. Se aplican en un orden fijo que la pantalla declara.

**¿El escenario se guarda?**
Se corre sobre el período elegido. Lo que queda escrito son los supuestos que usted puso.

**¿Qué es un «caballo de batalla»?**
Lo que se vende mucho y deja poco. Es donde un punto de margen vale más que en cualquier otro
lado.

**Tengo un «perro» que no quiero sacar.**
Es una conclusión válida: un medicamento que salva una vida al año se tiene **a sabiendas**. El
cuadro no decide, informa.

**¿De dónde sale el margen mínimo?**
De la política de la clínica, y la pantalla dice cuál es.

:::sedes
Con varias sedes, el escenario se corre sobre la base de **la sede elegida o del consolidado**: un
aumento de precio en un local no se simula sobre la venta de los dos. Ver
[Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Resultados y rentabilidad](cap:resultados)
- [Asesor de gestión](cap:asesor?)
- [Ventas y estacionalidad](cap:estacionalidad)
- [Inventario](cap:inventario)
- [Descuentos](cap:descuentos)
