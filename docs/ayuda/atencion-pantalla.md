# La pantalla de la atención

## Para qué sirve

Es donde se escribe la consulta. Tiene **dos columnas**: a la izquierda lo que se escribe —motivo,
Subjetivo, Objetivo, el examen por sistemas, la evaluación y el plan—, y a la derecha **lo que se
le hizo al paciente**, cuánto va y el botón de cerrar.

## Cuándo se usa

Durante la consulta, con el paciente delante.

## Quién puede usarla

La **escribe un médico**. El resto de la clínica la ve en modo lectura: es útil para saber en qué
va la consulta sin interrumpir.

## Paso a paso

1. **Pacientes** › la ficha del paciente › pestaña **Atención actual**.
2. Escriba en la columna izquierda. **No hay que guardar**: se guarda solo (vea
   [La consulta se guarda sola](atencion-autoguardado.md)).
3. Cada cosa que le hace al paciente se registra con su botón en la columna derecha: **Servicio,
   Producto, Vacuna, Desparasitación, Receta, Laboratorio, Adjuntar, Presupuesto**. Cada uno tiene
   su atajo de teclado escrito al lado (**Alt+S**, **Alt+P**…).
4. Al terminar, **Cerrar la atención (F4)**. Lo que pasa al cerrar está en
   [Cerrar la atención](atencion-cierre.md).

### Los campos de números solo aceptan números

Peso, temperatura, FC y FR aceptan **solo cifras**: si escribe «120 lpm», las letras no entran.
La unidad ya está en el nombre del campo. (La condición corporal es la excepción: ahí sí se
puede escribir «3/5». Ver abajo.)

**La coma y el punto valen igual**: «38,5» y «38.5» son lo mismo. Y si el valor queda fuera de lo
posible —una temperatura de 380, una condición corporal de 12— el campo **se marca en rojo en el
momento** y dice el rango. Ese campo no se guarda hasta corregirlo; **todo lo demás sí**.

Antes del 17 de diciembre de 2026 no era así, y costó caro: un «3/5» en Condición corporal hacía
fallar el guardado **entero**, de modo que la evaluación escrita en ese rato no llegaba al
expediente aunque se viera en la pantalla. Corregido en tres lugares: el campo avisa en el
momento, el guardado aparta solo ese campo, y el servidor dice cuál fue y por qué.

### La condición corporal: la escala la elige la clínica

El campo **muestra su escala a la derecha** —«/ 5» o «/ 9»—, así que no hay que adivinar sobre
cuánto se está midiendo.

- **Medios puntos sí**: 3, 3,5 y 4 valen. Los cuartos no: «3,7» se marca, porque la escala no
  tiene ese punto.
- **Se puede escribir «3/5»**, que es como se dicta y como se escribe a mano. Se guarda como 3.
- Si escribe **la otra escala** —un «3/9» en una clínica que mide en 5— el campo se marca y lo
  dice. **No se convierte solo**: un 3 de 5 es un animal en su peso y un 3 de 9 es un animal
  delgado; pasar uno a otro con una regla de tres sería inventar una medición que nadie hizo.

**Dónde se cambia la escala**: Administración → Clínica → Políticas → Expediente → «Escala de
condición corporal». Admite 5 o 9.

**Cambiarla no reinterpreta lo ya escrito.** Cada atención guarda con qué escala se midió, así
que un 3 de 5 de hace un mes sigue leyéndose como 3 de 5 en el expediente, en el PDF del examen y
en la ficha. En la **gráfica de evolución** se dibuja la escala con la que se mide hoy; los
puntos de la otra escala quedan fuera de esa línea en vez de mezclarse.

Hasta el 20 de diciembre de 2026 el sistema medía de 1 a 9 con enteros para todo el mundo. Las
clínicas que no cambien nada siguen en 9.

### El examen por sistemas está en todas las consultas

En la sección **Objetivo** aparece la lista de sistemas —Apariencia general, Cardiovascular,
Respiratorio…— cada uno con **No evaluado / Normal / Anormal**. Está en **toda** consulta, sea del
tipo que sea.

El tipo de consulta puede cambiar **cuáles** son los sistemas: una consulta de dermatología propone
piel y pelaje, oídos, uñas; una cirugía propone riesgo anestésico y sitio quirúrgico. Un tipo que no
tenga su propia lista usa la de la consulta general.

Todos arrancan en **No evaluado**, y eso es a propósito: decir que no se miró no es lo mismo que
decir que estaba bien. Si revisó todo y está normal, el botón **Marcar los que faltan como normal**
lo resuelve de una vez.

**Si agrega un motivo nuevo** desde «+ Agregar un motivo», el sistema le asigna una plantilla en el
acto y **se lo dice**: si no hay una con ese nombre, le pone la de consulta general y avisa
«Se le asignó la plantilla de consulta general». Ningún motivo puede quedar sin examen.

Hasta el 17 de diciembre de 2026, una consulta de un tipo sin lista propia se abría **sin examen por
sistemas**: la sección Objetivo aparecía sin la lista. Corregido, y con una restricción en la base
para que no vuelva a pasar.

### La columna derecha no se va

El panel de la derecha queda **fijo**: baje todo lo que quiera por el formulario, que el total y
el botón de cerrar siguen a la vista. Si cargó muchas cosas, **la lista se desplaza dentro del
panel** y el pie no se mueve.

Antes esa columna acompañaba el desplazamiento y se iba hacia arriba, así que al terminar de
escribir —que es justo cuando hace falta cerrar— quedaba vacía. Corregido el 28 de noviembre de
2026.

### Contexto del paciente

Debajo de lo cargado hay una tarjeta con lo que conviene tener a mano **mientras se escribe**:

- **Hay que tener cuidado**: alergias, carácter y avisos de manejo.
- **Problemas permanentes**: lo crónico que arrastra el paciente.
- **Última visita**: cuándo fue y por qué.
- **Vacunas y desparasitaciones**: lo que está pendiente o vencido.
- **Tratamientos activos**: lo que está tomando ahora.
- **Último peso**, con la variación contra la visita anterior.

**Los bloques sin datos no se muestran**, y si no hay ninguno la tarjeta no aparece. Es la misma
información de la franja de alertas de arriba: la franja se ve al entrar a la ficha, y esta tarjeta
se ve cuando ya bajó.

### En teléfono o pantalla angosta

El panel pasa **abajo**, y aparece una **barra fija al pie** con el total y **Cerrar**. Las
acciones están detrás del botón **Acciones**, que abre la misma lista con sus atajos.

## Un ejemplo

Kira entra por vómitos. El médico abre la ficha › **Atención actual**:

1. Escribe el motivo y el Subjetivo. Mientras baja al examen por sistemas, en la columna derecha
   sigue viendo **«Va en ₡0»**, el botón de cerrar y, debajo, que Kira es **alérgica a la
   penicilina** y que tiene la **triple pendiente desde hace dos meses**.
2. **Alt+P** para cargar el antiemético, **Alt+V** para poner la triple que estaba pendiente.
3. El total sube a ₡19 000 sin que tenga que subir a buscarlo.
4. **F4** cierra la atención.

## Qué pasa después

- Lo cargado pasa a la cuenta del cliente y descuenta inventario, al cerrar.
- La consulta queda firmada y entra en la línea de tiempo del paciente.

## Preguntas frecuentes y errores comunes

**El panel derecho me tapa parte de la pantalla.**
Ocupa un tercio del ancho en pantallas grandes y nada en pantallas chicas. Si su monitor es angosto,
la aplicación cambia sola al diseño de una columna con la barra al pie.

**Cargué quince cosas y no veo la primera.**
La lista se desplaza dentro del panel. El total y el botón de cerrar se quedan quietos a propósito.

**No veo la tarjeta de contexto.**
Aparece solo si hay algo que decir: un paciente sin alergias, sin problemas, sin tratamientos, sin
preventivos pendientes y sin visitas previas no tiene contexto que mostrar. En pantalla angosta no
se muestra —la ficha completa está a un toque— para no empujar la barra de cierre fuera de la
vista.

**El botón que busco no está en la columna.**
En pantalla angosta están todos detrás de **Acciones**. En pantalla grande son ocho, en dos
columnas. Si falta alguno, es porque la atención ya está cerrada o porque quien entró no es médico.

## El recuadro de predisposiciones raciales

En la pestaña **Resumen** del expediente, debajo de los datos del paciente, está
**Predisposiciones raciales**: lo que el documento clínico de Vetline Ai dice sobre la raza de ese
paciente.

- Muestra **solo las predisposiciones** de esa raza, no la introducción del documento ni los datos
  generales de la raza —el tamaño o la esperanza de vida los tiene usted en la ficha—.
- Si es largo, se muestra recortado: **Ver más** lo abre completo.
- Si la raza del paciente **no está** en el documento, lo dice y no muestra la de una raza
  parecida. Si la sección de la raza **no tiene** predisposiciones, también lo dice.
- En un paciente **mestizo o sin raza registrada** no se muestra nada: inventarle las
  predisposiciones de una raza elegida al azar sería un dato clínico falso.

Es una recomendación para orientar los chequeos preventivos, **nunca una indicación automática**.
