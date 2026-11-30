# Análisis: qué se vende junto con qué

## Para qué sirve

Para contestar preguntas del tipo **«¿de los clientes que bañan a su perro, cuántos le compran el
alimento acá?»** y, cuando el número es bajo, **saber a quiénes llamar**.

La pantalla tiene cuatro pestañas, y las cuatro contestan algo distinto:

| Pestaña | La pregunta que contesta |
|---|---|
| **Afinidad** | De los clientes que usan la línea A, qué proporción usa también la línea B. |
| **Gasto asociado** | Cuánto más gasta un cliente después de usar una línea, comparado con un cliente parecido que no la usó. |
| **Temporal** | Qué líneas suben y bajan juntas a lo largo del año, y cuáles solo lo parecían. |
| **Ingresos por línea** | Si el ingreso de una línea cambió, si fue por más clientes, por más visitas de los mismos, o por un ticket más alto. |

## Lo primero, antes de los números

**Que dos cosas se muevan juntas no quiere decir que una cause la otra.** Es el aviso que está
arriba de la pantalla, siempre, y no está por formalismo:

- Dos líneas pueden subir las mismas semanas porque **las dos dependen de que venga más gente**, no
  porque una empuje a la otra. La pestaña *Temporal* está construida justo para separar esos dos
  casos.
- Los clientes que usan una línea **la eligieron**. No son un grupo al azar. Si el que compra
  alimento premium gasta más, puede ser por el alimento o puede ser porque ya era un cliente que
  gasta más. La pestaña *Gasto asociado* compara contra clientes parecidos para acercarse, y aun así
  **no demuestra** la causa.

Por eso ninguna cifra de esta pantalla dice «esto produce aquello». Dicen «esto aparece junto con
aquello», que es otra cosa y sirve igual: **sirve para llamar, no para concluir.**

## Cuándo se usa

Una vez al mes o al trimestre, cuando se decide qué empujar: qué recordarle a quién, qué poner en la
próxima campaña, qué línea revisar porque bajó.

No es una pantalla del día a día. Los números se recalculan con todo el historial y no cambian de la
mañana a la tarde.

## Quién puede usarla

**Solo quien tenga el permiso `analisis.ver`**, que por omisión es el **administrador de la
clínica**. Está aparte del permiso de reportes a propósito: son números que se malinterpretan fácil,
y una conclusión equivocada acá se convierte en una campaña equivocada.

## Paso a paso

1. **Reportes** › **Análisis**.
2. Elija el **período** (desde / hasta). Por omisión, los últimos doce meses.
3. Si es la primera vez, o si pasó tiempo desde el último cálculo, **Recalcular ahora**. Abajo de la
   matriz se muestra **cuándo se calculó** y con cuántos clientes y cuántos cargos.
4. Elija la pestaña.

### Afinidad

La matriz se lee **por fila**: la fila es la línea que el cliente **ya usa**, la columna es la línea
que **además** usa.

- El número de cada celda es la proporción de los clientes de la fila que también usan la columna.
- Debajo va el **«lift»**: cuántas veces más probable es que usen la columna, comparado con el
  cliente promedio de la clínica. Un lift de **1** quiere decir «igual que cualquiera»; de **2,3**,
  «más del doble».
- Una celda **gris que dice «datos insuficientes»** no tiene número porque la muestra es muy chica.
  Dice **cuántos clientes faltan**. No es un error: es la pantalla negándose a mostrarle un
  porcentaje calculado sobre cuatro personas.
- **Clic en una celda** y abajo aparece la lista de clientes, con dos opciones: los que **nunca**
  usaron la línea destino (la lista para llamar) o los que **sí** la usaron.
- La lista se exporta a Excel o PDF. **El PDF lleva impreso el aviso de arriba**, para que no se
  reparta una lista sin su advertencia.

### Gasto asociado

1. Elija la línea de **origen**, la de **destino** y la **ventana** (30, 60, 90 o 180 días).
2. **Calcular**.

Lo que hace: toma a los clientes que usaron la línea de origen y, por cada uno, busca **un cliente
parecido** —misma mezcla de especies, gasto y frecuencia parecidos— que **no** la usó. Luego compara
cuánto gastó cada grupo en la línea destino durante la ventana.

El resultado viene con un **intervalo**: «entre ₡4.000 y ₡19.000 más». Si el intervalo **cruza el
cero**, la diferencia no se sostiene y así lo dice. El método está escrito en la pantalla, porque es
lo que hay que poder discutir.

### Temporal

Dos columnas por cada par de líneas:

- **Cruda**: cómo se mueven juntas las dos líneas, semana a semana.
- **Controlada**: lo mismo, pero **descontando el total de visitas de esa semana**.

Cuando la cruda es alta y la controlada se derrumba, **las dos líneas solo seguían al volumen de la
clínica**. Esos pares **no se destacan**, y la lectura lo dice con palabras: *«al controlar las
visitas de la semana, la relación no se sostiene»*.

Las que se destacan pasaron además una corrección por mirar muchos pares a la vez: si uno compara
veinte pares, alguno va a parecer relacionado por pura casualidad.

### Ingresos por línea

Elija una línea y la pantalla parte el cambio de ingreso contra el mismo período del año anterior en
tres pedazos: **clientes**, **visitas por cliente** y **gasto por visita**. Los tres más el residuo
suman exactamente el cambio; el residuo **se muestra**, no se reparte entre los otros.

Abajo, tres listas de trabajo concreto: **oportunidades** (clientes que usan otras líneas y no esta),
**preventivos vencidos** con su monto estimado, y **controles que se propusieron y no se agendaron**.

## Un ejemplo con números

La clínica tiene **180 clientes activos** en el último año.

- **42** usaron grooming. De esos, **9** compran alimento acá → **21 %**.
- De los 180, **22** compran alimento → base de **12 %**.
- **Lift = 21 / 12 = 1,75.** El cliente de grooming tiene 1,75 veces más probabilidad de comprar
  alimento que cualquiera.
- Intervalo: **de 11 % a 36 %**. Con 42 clientes el número es inestable, y el intervalo lo dice.

Clic en esa celda → **33 clientes de grooming que nunca compraron alimento**. Esa es la lista para
llamar.

En *Gasto asociado*, grooming → pet shop a 60 días: los expuestos gastaron **₡11.500** en promedio;
sus comparables, **₡3.200**. Diferencia **₡8.300**, intervalo **₡1.900 a ₡15.100**. No cruza el cero,
así que la diferencia se sostiene — **pero sigue siendo gasto asociado, no el efecto del baño**.

En *Temporal*, cirugía e hospitalización dan cruda **0,91** y controlada **0,12**: subían juntas
porque en las semanas llenas viene más gente. Ese par **no se destaca**.

## Qué pasa después

**Nada se cobra, nada se descuenta, nadie recibe un aviso.** Esta pantalla solo lee. No manda
correos, no crea citas y el cliente no ve nada de acá.

Dos cosas sí quedan guardadas:

- El **cálculo base** (quién es cliente de qué, con los duplicados ya unificados), que se vuelve a
  armar cada vez que presiona *Recalcular ahora*.
- El **«arrastre»** de una línea sobre otra, **solo cuando la evidencia es suficiente**. Es lo que el
  simulador de escenarios y el asesor de gestión usan después como supuesto. Con evidencia débil
  **no se guarda**, justamente para que el simulador no tome por cierto un número flojo.

**Las ventas sin cliente quedan afuera** de todo esto —la venta de mostrador a alguien que no se
registró— y la pantalla dice **cuántas** y por **cuánto monto**. Un total que ignora el mostrador sin
avisarlo sería un total falso.

## Preguntas frecuentes y errores comunes

**Casi toda la matriz dice «datos insuficientes».**
Es lo esperado en una clínica con poco historial cargado, o con un período corto. Amplíe el período.
El mínimo de clientes por celda es una **política de la clínica** (*Administración › Políticas*): se
puede bajar, con la advertencia de que un porcentaje sobre ocho clientes no sirve para decidir.

**El número cambió desde la semana pasada y no vendí nada nuevo.**
Mire la fecha del cálculo abajo de la matriz. Si recalculó, entraron las ventas nuevas **y** las
unificaciones de clientes duplicados que se hicieron en el medio: dos fichas que eran dos clientes
ahora son uno, y eso mueve todos los porcentajes.

**¿El lift de 2 significa que el grooming duplica las ventas de alimento?**
No. Significa que **los clientes que usan grooming** compran alimento el doble de seguido que el
promedio. Puede ser que el baño los acerque al mostrador, y puede ser que quien baña a su perro ya
era el cliente más involucrado. La pantalla no distingue entre esas dos cosas, y nadie puede
distinguirlas solo con estos datos.

**La pestaña Temporal no destaca nada.**
Pasa seguido, y es un resultado, no una falla: quiere decir que **lo que se movía junto era el
volumen de la clínica**, no una relación entre líneas.

**Quiero el intervalo de una celda y no aparece.**
El intervalo solo viaja cuando hay muestra suficiente. Si la celda está en gris, el backend
directamente no manda el número — no es que la pantalla lo esconda.

**Exporté la lista y la voy a repartir al equipo.**
El PDF lleva el aviso de «correlación no es causa» impreso en la primera página, y la cantidad de
clientes sobre la que está calculado. Si va a repartir el Excel, reparta también esa frase.

**¿Esto cuenta las líneas de negocio o las categorías de producto?**
Las **líneas de negocio** (consulta, cirugía, grooming, pet shop, hotel, laboratorio…), que son las
que llevan cada ingreso y cada salida de la clínica. Las ventas sin línea aparecen como *Sin línea*.
