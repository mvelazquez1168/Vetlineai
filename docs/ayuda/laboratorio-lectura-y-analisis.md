# Leer el informe y analizarlo con IA

## Para qué sirve

Dos cosas distintas, que se usan una después de la otra:

1. **Leer el informe.** Se sube el PDF o el CSV del laboratorio y el sistema **propone** los
   valores. Usted los revisa y confirma. Reemplaza transcribir treinta números a mano.
2. **Analizarlo con IA.** Un apoyo para interpretar el estudio, que considera la especie, la raza,
   la edad, el peso, la **medicación activa** y los estudios anteriores del paciente.

## Cuándo se usa

Cuando llega el resultado de un laboratorio, interno o externo.

## Quién puede usarlo

**Solo un médico.** Pide la lectura, pide el análisis, lo revisa y decide si se le publica al
dueño. El documento lleva su criterio: por eso no lo hace nadie más.

## Paso a paso · leer el informe

1. **Pacientes** › la ficha › pestaña **Laboratorio**.
2. En el estudio, **Leer el informe**.
3. Suba el **PDF** o el **CSV**.
4. Aparecen los valores leídos, **editables**. Revise cada uno contra el papel y corrija lo que
   haga falta.
5. **Confirmar los valores**.

### Qué se lee del PDF, además de los valores

El **rango de referencia que el laboratorio imprime** al lado de cada valor. Ese rango es el que
manda, por encima del rango por especie del catálogo: es el del laboratorio que hizo **esa**
medición, y dos laboratorios dan rangos distintos para el mismo analito.

Si el informe no muestra rango para un analito, el campo queda **vacío**, nunca en cero. Un cero
como mínimo volvería «normal» cualquier valor; como máximo, volvería «alterado» a todos. Las dos
cosas son afirmaciones que el informe no hizo. Con el campo vacío manda el rango del catálogo, y si
tampoco hay, el resultado queda **sin referencia**.

### Qué pasa con un PDF escaneado

Un informe fotocopiado o fotografiado **no tiene texto que leer**. El sistema lo dice y no llama a
la IA: los valores hay que capturarlos a mano. El archivo queda adjunto igual.

### Lo que no se cargó

La pantalla muestra aparte lo que **no entró**, con el motivo:

- un analito que **no está en el catálogo** de la clínica;
- un valor que **no es un número medido**: un «< 5», un «negativo», un «no reactivo»;
- un valor que se leyó mal.

Esto es a propósito: un informe del que entraron doce de veinte analitos **sin decir cuáles
faltaron** es peor que uno que no se leyó, porque usted creería que están todos.

## Paso a paso · analizar con IA

1. En un estudio **con resultados cargados**, **Analizar con IA**.
2. Aparece el análisis, marcado **«Sin revisar · generada por IA»**, con cinco secciones: resumen
   clínico, hallazgos por sistema, **diferenciales a considerar**, estudios complementarios
   sugeridos y seguimiento prioritario.
3. **Revisar y editar**: corrija lo que haga falta y guarde. Queda **revisada**, con su nombre.
4. Recién entonces aparecen **Agregar a la evaluación** y **Explicación para el dueño**.

### Por qué los cualitativos no se interpretan

Un «negativo» no es un número. Si se convirtiera a 0 para mandarlo al modelo, se leería como un
valor **por debajo del rango**, y el análisis hablaría de una alteración que nadie midió. Lo mismo
con los analitos que no están en el catálogo: sin código no hay rango con el que compararlos.

El análisis **dice cuáles quedaron afuera y por qué**. Si el estudio solo tiene cualitativos, se lo
dice y **no se consume crédito**.

### Un analito sin rango no es un analito normal

Si un resultado no tiene rango —ni del informe ni del catálogo—, el análisis lo nombra como **sin
rango de referencia declarado**. Nunca como «dentro de lo esperado»: no hay criterio con el que
decirlo.

## Paso a paso · la explicación para el dueño

1. Desde una interpretación **revisada**, **Explicación para el dueño**.
2. Se genera un texto corto en lenguaje simple, a partir de **lo que usted revisó** —no de los
   valores, ni del borrador original del modelo—.
3. **Léalo.** Si no le gusta, **Generar de nuevo**.
4. **Publicársela al dueño**: se le manda respetando su consentimiento y su franja horaria. Si no se
   le puede escribir, el sistema lo dice y usted se lo entrega en mano.

## Un ejemplo

Toby, canino de 6 años, llega por decaimiento. Se pide un hemograma y una química.

1. Llega el PDF del laboratorio. **Leer el informe** › el PDF. Se leen 14 valores con sus rangos.
   El hematocrito dice **42.5 %** con referencia **37–55** del laboratorio.
2. Un valor se leyó como `1,42` y en el papel dice `14.2`. Se corrige a mano y se confirma.
3. «Dirofilaria: negativo» aparece en **no se cargaron**, porque no es un número.
4. **Analizar con IA**. El análisis señala la leucocitosis (24.8 con referencia 6–17), la compara
   con la del estudio anterior (18.4) y sugiere un frotis. Dice que **no interpretó** la dirofilaria
   ni los reticulocitos, y por qué.
5. Se edita una frase y se marca **revisada**.
6. **Agregar a la evaluación**: el texto entra en la nota de la atención abierta.
7. **Explicación para el dueño** › se lee › **Publicársela al dueño**.

## Qué pasa después

- Los valores confirmados quedan en el estudio, con su bandera de alto o bajo, y alimentan el
  **gráfico de tendencia** con su banda de referencia.
- Cada análisis queda guardado **aparte**: pedirlo de nuevo no borra el anterior. Si corrigió un
  valor y volvió a analizar, puede comparar los dos.
- El consumo de IA se atribuye a usted y a la clínica, como cualquier otro.

## El costo en créditos

Cada lectura de un PDF y cada análisis son **una llamada al modelo** y consumen crédito. Lo que
**no** consume:

- leer un **CSV** (no pasa por el modelo);
- un **PDF escaneado** (no hay texto que mandar);
- pedir el análisis de un estudio **sin valores numéricos**.

La clínica puede dejar el análisis **automático al confirmar los resultados**, pero viene
**apagado**: una llamada por cada estudio confirmado es un gasto que conviene decidir.

## Preguntas frecuentes y errores comunes

**El sistema leyó un valor mal.**
Para eso está la revisión: corrija el número antes de confirmar. Nada se guarda hasta entonces. Un
decimal mal leído en un laboratorio no es un error cosmético.

**Faltan analitos de los que leyó.**
Mire la lista **no se cargaron**, al final. Si alguno debería existir, agréguelo al catálogo de
analitos y vuelva a leer el informe.

**¿Puedo volver a leer el informe de un estudio que ya tiene resultados?**
Sí. Se **reemplazan** los resultados del estudio, no se duplican: pasa seguido que el laboratorio
manda el mismo correo dos veces, o uno corregido.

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

**«No hay crédito disponible».**
El análisis consume crédito de IA. Lo gestiona el administrador de la clínica en *Plan y consumo*.
