---
id: laboratorio
titulo: Estudios y laboratorio
icono: clinico
resumen: Registrar un estudio, cargar su resultado y ver cómo evoluciona cada valor en el tiempo.
bajada: Lo que se pidió, lo que llegó, lo que nadie miró todavía, y la evolución de cada analito a lo largo de los años.
origen: sistema
modulo: expediente
---

## Para qué sirve

Guarda los [[estudio|estudios]] del paciente —un hemograma, una química, un urianálisis, una
radiografía— con su archivo, su interpretación y sus valores.

Hace dos cosas distintas, y conviene tenerlas separadas en la cabeza:

- **Estudios**: lo que trajo cada informe, uno por uno, con su fecha y su PDF.
- **Analítica**: cómo ha ido **cada analito** en el tiempo, cruzando todos los informes.

**Quién lo usa.** El médico registra e interpreta. El resto del equipo ve los resultados en el
expediente.

## Antes de empezar

:::antes
- Una [atención abierta](cap:expediente#abrir-la-atencion), si va a registrar un estudio nuevo.
- El servicio del [[catálogo]] con el que se cobra el estudio, si se cobra
  ([Hemograma completo, Radiografía…](cap:puesta-en-marcha#7-los-servicios-y-sus-precios)).
:::

## Registrar un estudio

{{captura lab-panel-registrar | El panel **Registrar laboratorio**, con {{tecla Alt+E}} desde la atención.}}

:::pasos
1. Con la atención abierta, presione {{tecla Alt+E}} o el botón **[[Laboratorio]]**.
2. Escriba qué **Estudio** es.
3. Marque **Lo hizo un laboratorio externo** si la muestra se mandó afuera.
4. Elija el **Servicio del catálogo (para cobrarlo)**, o deje **Sin cargo: no se cobra aparte**.
   > «Si elige un servicio, su [[cargo]] entra a la cuenta de esta atención como cualquier otra
   > cosa que se hizo».
5. Ponga la **Fecha de la toma de la muestra**.
6. Adjunte el **Resultado (PDF o foto)** y escriba el **Comentario o interpretación**.
7. Si el resultado todavía no llegó, marque **Todavía no tengo el resultado: dejarlo pendiente**.
8. **Registrar**.
:::

:::consejo
La fecha que se pide es la de **la toma de la muestra**, no la del día en que se carga el
resultado. Importa cuando el informe llega tres días después: la evolución del analito tiene que
quedar en el día en que se sacó la sangre.
:::

## Cargar un resultado que estaba pendiente

{{captura lab-estudios | Los estudios del paciente, con sus estados.}}

Un estudio sin resultado queda **PENDIENTE DE RESULTADO** y con el botón **Cargar el resultado**.
Cuando llega:

:::pasos
1. Entre a la pestaña **Laboratorio** del paciente.
2. En el estudio pendiente, presione **Cargar el resultado**.
3. Adjunte el archivo y escriba la interpretación.
:::

Un estudio con resultado cargado que **nadie abrió todavía** sale como **RESULTADO SIN REVISAR**,
con dos botones: **Leer el informe** y **Marcar visto**.

:::importante
Los resultados sin revisar se cuentan en **El resumen de la mañana** de Inicio, con una frase que
explica por qué están ahí: «Un resultado que nadie miró es un resultado que no sirvió de nada».
**Marcar visto** es lo que los saca de esa lista.
:::

## Leer el informe

Cada estudio tiene el botón **Leer el informe**: el sistema **lee el PDF o el CSV del laboratorio
y propone los valores**, uno por uno, para que el médico los confirme.

:::importante
**Nada se guarda hasta que el médico confirma.** La lectura propone; la firma es de quien la
revisa.
:::

:::pasos
1. En el estudio, presione **Leer el informe**.
2. Si el estudio **trae su archivo**, lo lee en el momento y muestra los analitos reconocidos.
3. Revise fila por fila y **confirme**.
:::

### Cuando el estudio no trae archivo

{{captura lab-leer-informe-sin-archivo | **Leer el informe** sobre un estudio sin archivo adjunto: ofrece subirlo.}}

Es lo que pasa con los estudios que **llegaron importados de otro sistema** o que alguien capturó
a mano: el estudio existe, el informe no. La pantalla **no da un error**: lo dice y ofrece la
salida.

> «Este estudio **no tiene un informe adjunto que leer**. Suba el archivo —PDF o CSV— y se lee en
> el momento, o cierre y capture los valores a mano.»

:::consejo
Un estudio **que ya tiene valores también se puede volver a leer**: si el laboratorio manda un
informe corregido, los valores se reemplazan en vez de duplicarse.
:::

## Corregir un estudio cargado

Cada estudio tiene **Corregir**. Sirve para lo que se cargó mal: la fecha, el laboratorio, los
valores.

:::importante
**La corrección se ve.** No reemplaza en silencio: queda constancia de que ese estudio se
corrigió, igual que todo lo demás del [[expediente]].

Un estudio **anulado ya no se corrige**, y quién puede corregirlo lo decide el sistema: el médico
que lo cargó o un administrador.
:::

### El estudio es de un paciente, y de uno solo

Al registrar o corregir, el médico **elige dónde va el estudio**. El sistema no deja que un
estudio quede colgado del paciente equivocado: es el error que después hace que alguien lea el
hemograma de otro animal.

## La analítica: cómo evoluciona cada valor

{{captura lab-analitica | **Analítica**: cada analito, su último valor, su referencia y su tendencia.}}

Esta vista cruza todos los informes del paciente y arma una fila por analito:

| Columna | Qué dice |
|---|---|
| **Analito** | El nombre y su sigla: Creatinina (CREA), Leucocitos (LEU), Nitrógeno ureico (BUN) |
| **Último valor** | El más reciente, con su unidad |
| **Referencia** | El rango normal para la especie |
| **Estado** | **ALTERADO** si está fuera del rango, **NORMAL** si no |
| **Variación** | Cuánto cambió respecto de la medición anterior: «+52,6 %». Si solo hay una, dice «una sola medición» |
| **Tendencia** | Hacia dónde va |
| **Fecha** | De cuándo es el último valor |

Arriba, el contador de lo que importa —«3 analito(s) fuera de rango»— y los filtros por tipo de
informe: **todos**, **hemograma**, **química**.

:::consejo
**Estudios** y **Analítica** contestan preguntas distintas. «¿Qué decía el informe del 26 de
noviembre?» se contesta en Estudios. «¿La creatinina de este paciente viene subiendo?» se contesta
en Analítica, y es la que sirve en un crónico.
:::

## Lo que el laboratorio le dice a la receta

Los valores fuera de rango no se quedan en esta pestaña: la
[revisión con IA de la receta](cap:receta#pedirle-una-segunda-lectura-a-la-ia) los lee y avisa
antes de que se firme una dosis que el riñón de ese paciente no va a poder eliminar. Cada
observación cita el estudio, la fecha y el valor con su rango.

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Para registrar un estudio, vaya a la atención: Estudio (Alt+E).» | Está en la pestaña, que solo muestra | **Ir a la atención abierta** |
| **PENDIENTE DE RESULTADO** | El estudio se registró sin archivo | **Cargar el resultado** cuando llegue |
| **RESULTADO SIN REVISAR** | Llegó y nadie lo abrió | **Leer el informe** y después **Marcar visto** |
| «una sola medición» en Variación | No hay con qué comparar todavía | Se llena con el segundo estudio |

## Preguntas frecuentes

**El cliente trae un estudio de otra clínica.**
Se registra igual, marcando **Lo hizo un laboratorio externo** y dejando **Sin cargo**.

**¿Puedo registrar un estudio sin cobrarlo?**
Sí: **Sin cargo: no se cobra aparte**. Es lo normal cuando el estudio ya está incluido en un
servicio que se cobró.

**¿Quién ve que hay resultados sin revisar?**
Quien entra a Inicio con permiso de ver el resumen de la mañana. El contador también está en la
franja de alertas de la ficha del paciente.

**¿El dueño ve los resultados en la app?**
Solo lo que la clínica publique. Nada sale del expediente por su cuenta.

:::sedes
El estudio queda en el [[expediente]], que es de la clínica: se pide en una sede y el resultado se
lee en otra sin hacer nada.

El [[cargo]] del estudio, en cambio, se cobra en la caja de la sede donde se atendió.
:::

## Relacionado

- [Expediente y atención](cap:expediente)
- [Receta y validación con IA](cap:receta)
- [Imágenes y documentos](cap:documentos)
- [Clientes y pacientes](cap:pacientes)
