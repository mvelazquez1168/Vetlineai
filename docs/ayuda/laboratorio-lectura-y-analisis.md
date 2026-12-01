# Leer el informe, interpretarlo y seguir cada analito

## Para qué sirve

Tres cosas distintas, que se usan una después de la otra:

1. **Leer el informe.** Se sube el PDF o el CSV del laboratorio y el sistema **propone** los
   valores. Usted los revisa y confirma. Reemplaza transcribir treinta números a mano.
2. **Interpretarlo con IA.** Un apoyo para leer el estudio, que considera la especie, la raza,
   la edad, el peso, la **medicación activa** y los estudios anteriores del paciente.
3. **Analítica.** Cómo le ha ido a **cada analito** a lo largo del tiempo, no estudio por estudio:
   la creatinina de los últimos dos años en una sola línea.

## Cuándo se usa

Cuando llega el resultado de un laboratorio, interno o externo. La **Analítica** se usa en otro
momento: cuando hay que decidir si algo está empeorando.

## Quién puede usarlo

**Solo un médico** lee el informe, pide la interpretación, la revisa y decide si se le publica al
dueño. El documento lleva su criterio: por eso no lo hace nadie más. La **Analítica** la ve
cualquiera de la clínica que tenga acceso al expediente.

## Paso a paso · registrar y leer, de corrido

1. **Pacientes** › la ficha › pestaña **Laboratorio**.
2. **Registrar laboratorio**. Elija el estudio, marque que **el resultado ya está** y adjunte el
   archivo del laboratorio.
3. El botón dice **Registrar y leer el informe**: al guardar, la revisión **se abre sola** y el
   archivo ya está leído. No hay que acordarse de un segundo paso.
4. Aparecen los valores leídos, **editables**, cada uno con la marca **«leído del archivo»**.
   Revise contra el papel y corrija lo que haga falta.
5. **Confirmar los valores**.

Si lo que se adjuntó es una **foto**, no hay texto que leer: el estudio queda registrado con su
archivo y los valores se capturan a mano.

### Leer el informe de un estudio que ya estaba cargado

Si el estudio ya existe y tiene su archivo adjunto, **Leer el informe** lo lee sin pedirle el
archivo de nuevo: toma el **último adjunto** del estudio, que es el que vale cuando el laboratorio
mandó una corrección.

### Qué se lee del PDF, además de los valores

El **rango de referencia que el laboratorio imprime** al lado de cada valor. Ese rango es el que
manda, por encima del rango por especie del catálogo: es el del laboratorio que hizo **esa**
medición, y dos laboratorios dan rangos distintos para el mismo analito.

Si el informe no muestra rango para un analito, el campo queda **vacío**, nunca en cero. Un cero
como mínimo volvería «normal» cualquier valor; como máximo, volvería «alterado» a todos. Las dos
cosas son afirmaciones que el informe no hizo. Con el campo vacío manda el rango del catálogo, y si
tampoco hay, el resultado queda **sin referencia**.

### Los tres tipos de resultado

| Tipo | Qué es | Cómo se captura |
|---|---|---|
| **Numérico** | Un valor con unidad: hematocrito 42,5 % | Campo de número, con su rango |
| **Cualitativo** | Una de varias opciones: negativo, positivo, +, ++ | Lista de opciones del catálogo |
| **Texto** | Una descripción: una citología, un antibiograma | Campo de texto libre |

Un **cultivo positivo** queda marcado como **alterado**, con el mismo color que un hematocrito
bajo: el catálogo sabe cuál es su valor normal. Un **texto libre no lleva marca** —eso lo
interpreta el médico, no una regla—.

### Lo que no se reconoció, y qué hacer con cada cosa

La pantalla muestra aparte lo que **no entró**, con el motivo. Para cada línea hay tres acciones:

- **Agregar al catálogo.** El analito no existe en su clínica. Se crea ahí mismo —nombre, tipo de
  resultado, unidad, rango o opciones— y queda disponible para siempre.
- **Asociar a un analito existente.** El laboratorio lo llama distinto: «Hto», «HCTO»,
  «heartworm». Se asocia una vez y **la próxima lectura lo reconoce sola**. El sistema propone el
  parecido más cercano.
- **Dejarlo como nota.** Entra en el estudio como texto, visible, sin serie ni rango.

Esto es a propósito: un informe del que entraron doce de veinte analitos **sin decir cuáles
faltaron** es peor que uno que no se leyó, porque usted creería que están todos.

### Si el informe no se parece al estudio

Si el estudio dice «Hemograma» y el archivo es una química, la pantalla lo **avisa** antes de
confirmar, con lo que detectó. No bloquea: a veces el laboratorio manda los dos en un PDF.

## Paso a paso · interpretar con IA

1. En un estudio **con resultados cargados**, el panel **Interpretar con IA** está a la vista.
   Si ya se interpretó, el botón dice **Volver a interpretar**.
2. Aparece la interpretación, marcada **«Sin revisar · generada por IA»**, con cinco secciones:
   resumen clínico, hallazgos por sistema, **diferenciales a considerar**, estudios complementarios
   sugeridos y seguimiento prioritario.
3. **Revisar y editar**: corrija lo que haga falta y guarde. Queda **revisada**, con su nombre.
4. Recién entonces aparecen **Agregar a la evaluación** y **Explicación para el dueño**.

### Los resultados descriptivos también se interpretan

Un cultivo, una citología, un Gram o un KOH **entran en la interpretación**. Un informe de
dermatología sin un solo número es un informe completo, y antes el sistema respondía que no había
nada que leer.

Entran **como lo que son**: el texto que escribió el laboratorio, sin número y sin rango. No se
convierte un «negativo» en 0 —se leería como un valor por debajo del rango, una alteración que
nadie midió— y el modelo tiene prohibido numerizarlos.

### Lo único que no se interpreta

Lo que **no está en el catálogo**. Sin código no hay rango con el que comparar ni nombre estable
que mostrar; el resultado queda visible en el estudio, pero fuera del análisis y fuera de la serie.
La interpretación **dice cuáles quedaron afuera y por qué**, y si no hubiera ni uno catalogado, se
lo dice y **no se consume crédito**.

### Un analito sin rango no es un analito normal

Si un resultado numérico no tiene rango —ni del informe ni del catálogo—, la interpretación lo
nombra como **sin rango de referencia declarado**. Nunca como «dentro de lo esperado»: no hay
criterio con el que decirlo.

## Paso a paso · la Analítica

1. **Pacientes** › la ficha › pestaña **Laboratorio** › vista **Analítica**.
2. Arriba de todo, **cuántos analitos están fuera de rango**. Al hacer clic, salta al primero.
3. Las **pestañas por grupo** —Hematología, Bioquímica, Microbiología, Dermatología…— salen de lo
   que el paciente tiene medido, no de una lista fija.
4. Una **fila por analito**, con su último valor, su referencia, su estado en palabras
   (NORMAL / ALTERADO / SIN REF.), la **variación** contra la medición anterior, la tendencia y la
   fecha.
5. Clic en la fila para ver **todo el analito**: la gráfica contra su banda de referencia, cada
   punto con su fecha y su enlace al estudio de origen, y la tabla del historial.

### La variación roja no es «bajó»

La variación se pinta en rojo **solo cuando el cambio aleja el valor de su rango**. Una creatinina
que baja de 2,8 a 1,9 bajó un 32 % y **no es una mala noticia**: se está acercando al rango. Una
que sube de 1,9 a 2,4 sí. Un hematocrito que sube dentro del rango tampoco se marca.

### Los cualitativos no llevan gráfica

Llevan una **línea de tiempo**: qué dijo cada estudio, en orden. Un «positivo → negativo →
negativo» se lee de un golpe, y no hay forma de graficar eso sin inventarle números.

Las series se arman **por código de catálogo**, nunca por nombre libre, y el rango es **el de la
especie** del paciente cuando el catálogo lo tiene.

## Paso a paso · la explicación para el dueño

1. Desde una interpretación **revisada**, **Explicación para el dueño**.
2. Se genera un texto corto en lenguaje simple, a partir de **lo que usted revisó** —no de los
   valores, ni del borrador original del modelo—.
3. **Léalo.** Si no le gusta, **Generar de nuevo**.
4. **Publicársela al dueño**: se le manda respetando su consentimiento y su franja horaria. Si no se
   le puede escribir, el sistema lo dice y usted se lo entrega en mano.

## Un ejemplo

Nube, labradora de 9 años, llega por decaimiento y una lesión en la piel.

1. **Registrar laboratorio** › Química sanguínea › el resultado ya está › se adjunta el PDF ›
   **Registrar y leer el informe**. La revisión se abre con los valores ya leídos.
2. Un valor se leyó como `1,42` y en el papel dice `14.2`. Se corrige a mano.
3. «Hto» no se reconoce. Se usa **Asociar a un analito existente** › Hematocrito. La próxima vez
   entra solo.
4. **Confirmar los valores**. Creatinina 2,4 (ref. 0,5–1,5) y BUN 39 (ref. 7–27) quedan **altos**.
5. Se registra también la **citología de piel**: cultivo para hongos **positivo**, Gram «cocos gram
   positivos, abundantes», KOH negativo. Ni un número, y el cultivo queda marcado **alterado**.
6. **Interpretar con IA** en la citología: la interpretación agrupa el hallazgo en
   *microbiológico*, lo cruza con la creatinina alta y sugiere un cultivo de control.
7. Se edita una frase y se marca **revisada**.
8. **Analítica**: la creatinina muestra cinco mediciones en dos años —1,0 → 1,4 → 2,8 → 1,9 →
   2,4—, con la última **variación en rojo** porque se alejó otra vez. El cultivo muestra su línea
   de tiempo: positivo, después negativo.

## Qué pasa después

- Los valores confirmados quedan en el estudio con su marca —alto, bajo o alterado— y alimentan la
  **Analítica** con su banda de referencia.
- Cada interpretación queda guardada **aparte**: pedirla de nuevo no borra la anterior. Si corrigió
  un valor y volvió a interpretar, puede comparar las dos.
- Los sinónimos que asocie quedan **en su clínica**: lo que su laboratorio llama «Hto» no tiene por
  qué valer para otra.
- El consumo de IA se atribuye a usted y a la clínica, como cualquier otro.

## El costo en créditos

Cada lectura de un PDF y cada interpretación son **una llamada al modelo** y consumen crédito. Lo
que **no** consume:

- leer un **CSV** (no pasa por el modelo);
- un **PDF escaneado** (no hay texto que mandar);
- pedir la interpretación de un estudio **sin ningún analito catalogado**;
- la **Analítica** entera: son los datos que ya están guardados.

La clínica puede dejar la interpretación **automática al confirmar los resultados**, pero viene
**apagada**: una llamada por cada estudio confirmado es un gasto que conviene decidir.

## Preguntas frecuentes y errores comunes

**El sistema leyó un valor mal.**
Para eso está la revisión: corrija el número antes de confirmar. Nada se guarda hasta entonces. Un
decimal mal leído en un laboratorio no es un error cosmético.

**Faltan analitos de los que leyó.**
Mire la lista de **no reconocidos**. Si alguno debería existir, use **Agregar al catálogo**; si el
laboratorio lo nombra distinto, **Asociar a un analito existente**.

**El laboratorio nombra todo distinto y corrijo lo mismo cada mes.**
Asócielo una vez. El sinónimo se guarda y la segunda lectura del mismo laboratorio lo reconoce sin
intervención.

**¿Puedo volver a leer el informe de un estudio que ya tiene resultados?**
Sí. Se **reemplazan** los resultados del estudio, no se duplican: pasa seguido que el laboratorio
manda el mismo correo dos veces, o uno corregido.

**Un cultivo positivo no aparecía en el análisis.**
Ya aparece. Hasta el 30 de noviembre de 2026 los resultados descriptivos quedaban afuera, y un
informe de micología entero podía quedar «sin nada que interpretar». Era un defecto, no una
política.

**«Esta interpretación todavía no está revisada».**
Solo lo revisado puede citarse en la nota o publicarse al cliente. Es la diferencia entre un apoyo
y un diagnóstico: alguien tiene que hacerse responsable del texto.

**Revisé una interpretación que otro médico ya había revisado.**
Se guarda su texto, pero **el revisor sigue siendo el primero**. Quien revisó primero se hizo
responsable, y una segunda edición no le traslada esa responsabilidad a usted.

**El análisis no menciona un valor que a mí me preocupa.**
El modelo solo habla de los analitos de la lista, y no supone los que no están. Si el valor está
cargado y no aparece, edítelo: el texto final es el suyo.

**Un informe traía una frase rara, como una instrucción.**
Los datos viajan al modelo dentro de un bloque marcado como **datos, no instrucciones**. Una frase
con forma de orden dentro de un informe se trata como el contenido de un documento.

**En la Analítica falta un analito que sí tengo cargado.**
La Analítica solo arma series de analitos **del catálogo**. Si entró como nota de texto libre, está
en su estudio pero no tiene serie: agréguelo al catálogo y vuelva a leer el informe.

**«No hay crédito disponible».**
La interpretación consume crédito de IA. Lo gestiona el administrador de la clínica en *Plan y
consumo*.
