# Corregir un estudio cargado

## Para qué sirve

Arreglar un estudio que ya está en el expediente: el **tipo**, la **fecha de la muestra**, el
**laboratorio externo**, el **médico que lo pidió**, las **observaciones** y los **archivos**.

Antes no se podía. Un estudio cargado quedaba así para siempre, y el único camino era cargarlo de
nuevo: ahí se perdía quién lo pidió, cuándo se tomó la muestra y el archivo que vino con él.

Pasó de verdad: dos ultrasonidos quedaron cargados como **Hemograma**, y uno con el laboratorio
escrito **Ibeitar** en lugar de **Albeitar**.

## Cuándo se usa

En cuanto alguien nota el error. Un estudio con el tipo equivocado no es un detalle de
presentación: aparece en la pestaña que no le toca, se cuenta como laboratorio pendiente de
revisar y sale así en el reporte.

## Quién puede usarla

El **médico que lo cargó** y los **administradores de la clínica**. No cualquier médico: el
estudio es parte de la historia clínica que alguien firmó.

Si el estudio no tiene médico asignado —los importados de otro sistema suelen no tenerlo—, lo
corrige un administrador.

## Paso a paso

1. **Pacientes** › la ficha del paciente › pestaña **Laboratorio** (o **Imágenes y documentos**,
   si es un ultrasonido o una radiografía).
2. En la tarjeta del estudio, clic en **Corregir**.
3. Cambie lo que haga falta. El **tipo** acepta texto libre y sugiere los más comunes.
4. Para los **archivos**: **Quitar** saca uno del estudio, y el selector de abajo agrega otros.
5. **Guardar la corrección**.

El aviso de arriba dice qué cambió.

## Un ejemplo con números

Un estudio cargado el 6 de diciembre como **Hemograma**, externo, laboratorio **Ibeitar**.

Se corrige el tipo a **Ultrasonido abdominal** y el laboratorio a **Albeitar**. Al guardar:

- el aviso dice *«Por ser un estudio de imágenes, ahora está en «Imágenes y documentos» y ya no
  cuenta como laboratorio por revisar»*;
- la franja de alertas del paciente pasa de **2 resultados de laboratorio sin revisar** a no decir
  nada;
- la pestaña **Laboratorio** queda vacía y lo dice: *«Los ultrasonidos y radiografías están en
  Imágenes y documentos»*;
- la historia del estudio suma una línea: *«Tipo de estudio: de «Hemograma» a «Ultrasonido
  abdominal» · Dra. Demo Vetline el 8/12/2026, 4:06 a. m.»*

## Qué pasa después

- **El tipo decide la pestaña.** Un ultrasonido, una radiografía, una ecografía, un ecocardiograma,
  una tomografía, una resonancia, un TAC o una endoscopia van a **Imágenes y documentos** con sus
  archivos, y dejan de contar como laboratorio pendiente de revisar —no tienen analitos ni rangos
  que revisar—. Todo lo demás queda en **Laboratorio**. No hay que mover nada a mano: el sistema lo
  deduce del nombre del tipo.
- **Cada cambio queda registrado** con el valor que tenía antes, quién lo hizo y cuándo. Se ve con
  **Ver las N correcciones**, dentro del mismo modal. Esa historia **no se puede editar ni borrar**.
- **Desmarcar «laboratorio externo» borra el nombre del laboratorio.** Si no, la lista terminaría
  diciendo «interno: Albeitar».
- **Quitar un archivo lo desprende del estudio, no lo borra del expediente.** Sigue estando en
  **Imágenes y documentos** del paciente.
- Los **resultados cargados** (los analitos con sus valores) no se tocan acá. Para reemplazarlos,
  vuelva a leer el informe con **Leer el informe**.

## Anular un estudio cargado por error

Dentro del modal, abajo: **Anular este estudio (se cargó por error)**. Pide **por qué**.

El estudio **no se borra**: queda marcado como anulado, con el motivo y con quién lo anuló a la
vista en su tarjeta, y deja de contar como pendiente de revisar. Es historia clínica: si alguien ya
lo vio y decidió algo con ese dato, un hueco en la historia no se puede explicar después.

Un estudio anulado ya no se corrige. Si hace falta el dato bien, cárguelo de nuevo.

## Preguntas frecuentes y errores comunes

**Corregí el tipo y el estudio desapareció de Laboratorio.**
Está en **Imágenes y documentos**. La pestaña Laboratorio lo dice cuando queda vacía por eso.

**«Solo el médico que cargó el estudio o un administrador de la clínica pueden corregirlo».**
Es a propósito. Pídaselo al médico que lo cargó —su nombre está en la tarjeta, en *pedido por*— o a
un administrador.

**El desplegable «Médico que lo pidió» no tiene a quien busco.**
Lista los médicos **activos** de la clínica. Si la persona está inactiva, un administrador la
reactiva en **Administración › Personas**.

**Cambié la fecha de la muestra y la tendencia del analito se movió.**
Es lo correcto: la tendencia ordena por fecha de muestra, no por cuándo se cargó. Era justamente lo
que estaba mal.

**Un archivo se llamaba «MÃ©ndez…pdf».**
Eso ya está arreglado al subir, y los nombres que estaban dañados se repararon. Si vuelve a ver uno
así, avise: es un archivo que entró antes de la corrección.
