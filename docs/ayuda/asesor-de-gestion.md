# El asesor de gestión: preguntarle cómo va la clínica

## Para qué sirve

Para contestar, con los datos de su propia clínica, las preguntas que un médico veterinario no
estudió en la carrera:

- ¿qué línea me deja más margen y cuál menos?
- ¿qué tengo que pedir esta semana y cuánto?
- ¿qué clientes no han vuelto?
- ¿qué pasa con mi resultado si las ventas de grooming caen un 10 %?

**Y enseña mientras responde:** cada respuesta explica un concepto en una línea, con el número de
su clínica.

Es distinto de la **ayuda** (la tecla `A`): la ayuda contesta *cómo se usa el sistema*; el asesor
contesta *cómo va la clínica*.

## Cuándo se usa

Cuando hay que decidir algo. Y una vez por semana, con el resumen de la mañana a la vista.

## Quién puede usarlo

| Qué | Permiso | Quién lo tiene por omisión |
|---|---|---|
| Abrir el asesor y preguntar | `asesor.usar` | Dirección |
| Ejecutar lo que recomienda | `asesor.ejecutar` | Dirección |
| Ver las iniciativas y su resultado | `iniciativas.ver` | Dirección |

**Lo que el asesor le contesta depende de sus otros permisos.** A quien no puede ver costos no le
aparecen las preguntas de rentabilidad, y las cifras tampoco: no es que fallen, es que no se
muestran. Los dos permisos son configurables, así que una clínica puede darle el asesor a recepción
para las preguntas de clientes y de inventario.

## Paso a paso

1. Ábralo con la tecla **D** (de «datos»), o con **Ctrl+K › Asesor de gestión…**.
2. **Pulse una pregunta.** Es la forma principal de usarlo: las preguntas están agrupadas por
   categoría, con buscador, y arriba aparecen las de la pantalla donde estaba.
3. Lea la respuesta. Tiene cinco partes, siempre en este orden:
   - **el hallazgo**, con su cifra;
   - **por qué pasa**, redactado por la IA;
   - **qué hacer**, concreto;
   - **la lista** de clientes, productos o servicios concretos;
   - **la medición**: qué métrica tendría que moverse si ejecuta la acción.
4. **«Ver de dónde sale»** abre la pantalla donde está el mismo número.
5. Abajo quedan **dos o tres preguntas siguientes** listas para pulsar.

### Si no encuentra la pregunta, escríbala

El asesor la traduce a una del catálogo y **le muestra lo que entendió antes de ejecutar**:

> Entendí: *¿Qué servicios o productos no son rentables?* (período: mes). ¿Es eso?

Si no era eso, se corrige. Y si no corresponde a ninguna pregunta, lo dice y **la pregunta queda
registrada**: lo que la gente pregunta y el asesor no cubre es lo primero que se agrega.

### Las cifras no las calcula la IA

Esto es lo más importante de entender: **cada número sale de un diagnóstico del sistema**, el mismo
que muestra la pantalla correspondiente. La IA explica y recomienda; no suma.

Por eso:

- el hallazgo y la lista están separados del texto de la IA, y la pantalla lo rotula;
- si la IA escribe una cifra que el sistema **no encuentra en los datos**, la respuesta la marca:
  «Ojo con estas cifras… no las tome como medidas»;
- cuando los datos no alcanzan, el asesor lo dice y **entrega lo que falta**: «No puedo calcular la
  rentabilidad del grooming: 14 servicios no tienen costo cargado. Esta es la lista».

### Nunca compara con «la industria»

Compara su clínica con **su propia historia**. Cualquier otra comparación sería un número inventado:
no hay dos clínicas veterinarias con la misma mezcla de servicios.

## Paso a paso · ejecutar una recomendación

Cuando la respuesta trae una lista, trae también un botón:

| Lo que recomienda | El botón | Qué hace de verdad |
|---|---|---|
| Clientes que no vuelven | Pasar esta lista a una campaña | Crea un **segmento** con esos clientes y una campaña **en borrador** |
| Qué pedir esta semana | Generar una orden de compra | Crea una orden **sugerida** para el proveedor de esos productos |
| Controles sin agendar | Crear tareas | Crea las tareas en la bandeja del día |

**Nada se envía.** La campaña nace en borrador y necesita que **otra persona** la apruebe —es la
regla de cuatro ojos del CRM—; la orden nace sugerida y hay que revisarla. El asesor prepara; la
clínica decide.

### Lo que se ve al apretar el botón

1. El botón se **deshabilita** y dice **«Creando…»**.
2. Cuando termina, **debajo del mismo botón** aparece la confirmación: qué se creó, con cuántos
   clientes, y **cuándo se mide** («se mide el 30 dic 2026»), con los enlaces **Ver la campaña** y
   **Ver la iniciativa**.
3. El botón queda en **«Ejecutada ✓»** y no se puede volver a apretar.

**Y si se aprieta dos veces, no se duplica.** La misma acción sobre la misma respuesta del asesor
crea **una sola** campaña y una sola iniciativa: la segunda vez el sistema devuelve la que ya existe
y lo dice («Ya estaba hecha: no se creó nada nuevo»). Eso vale aunque sean dos pestañas distintas.

**Si ya hay una iniciativa igual en curso** —la misma acción, los mismos clientes, de otra
pregunta— el sistema **no la bloquea: pregunta**. «Ya hay una iniciativa igual en curso desde el 30
nov, con los mismos 23 clientes. ¿Crear otra de todos modos?», con el botón para insistir y el
enlace para ver la que ya existe. Repetirle una campaña a los mismos clientes puede ser deliberado,
y esa decisión es de la clínica.

> Hasta el 30 de noviembre de 2026 el botón **no daba ninguna respuesta visible**: el resultado se
> agregaba al final de la conversación, fuera de la vista. Apretarlo tres veces dejaba tres
> iniciativas idénticas con sus tres campañas.

**Por omisión, todo pide confirmación.** El asesor muestra qué haría y no lo hace hasta que alguien
aprieta el botón. En la configuración se puede cambiar acción por acción:

- **solo informa** — ni siquiera ofrece el botón;
- **sugiere** — lo ofrece;
- **pide confirmación** — el valor de fábrica;
- **ejecuta solo** — prepara sin preguntar. Aun así, la campaña sigue naciendo en borrador: «ejecuta
  solo» significa «prepará sin preguntarme», no «mandá sin preguntarme».

**Lo que el asesor no puede hacer con ninguna configuración:** escribir en el expediente, mover
saldo de medicamentos controlados, anular, dar descuentos, registrar pagos y mandar mensajes fuera
del CRM y sus consentimientos. No es una opción apagada: no existe.

## Las iniciativas

**Dónde:** Administración › **Iniciativas**.

Cada recomendación ejecutada queda ahí, con su horizonte —**«30 días · vence el 30 dic 2026»**— y su
estado. Al vencer se mide sola, con la misma función que midió el punto de partida.

- La pantalla **se actualiza sola**: si crea una iniciativa desde el asesor y vuelve, ya está ahí.
  No hay que recargar con F5. Lo mismo al cancelar una, y lo mismo en la lista de campañas del CRM
  —la campaña nace con la iniciativa—.
- Si no hay ninguna, la pantalla lo explica: **«Las iniciativas nacen cuando ejecuta una
  recomendación del asesor»**, con un botón para **abrir el asesor**.
- **Cancelar** pide el motivo. Una iniciativa cancelada no se mide, y el motivo es lo que le dice a
  la próxima persona por qué.

## Un ejemplo con números

Doña Marcela pulsa **«¿Qué productos tengo parados y cuánto capital inmovilizan?»**.

> **2 productos llevan más de 90 días sin salir y tienen ₡160 000 inmovilizados, y 1 nunca salió.
> 2 además se vencen en los próximos 90 días.**
>
> *Lectura de la IA:* el shampoo nunca registró una salida, así que ni siquiera se sabe si tiene
> demanda. El antipulgas sí se vendía y dejó de moverse.
>
> *Qué hacer:* ofrecer el shampoo con el baño, que es el servicio que lo usa, y bajar el mínimo del
> antipulgas para no volver a comprarlo hasta que rote.
>
> | Producto | Existencia | Inmovilizado | Días sin mover |
> |---|---|---|---|
> | Shampoo olvidado | 20 | ₡80 000 | nunca salió |
> | Antipulgas | 10 | ₡80 000 | 528 |
>
> *Capital inmovilizado* es la plata que está quieta en la bodega: ₡160 000 que la clínica ya pagó
> y todavía no vendió.
>
> Si ejecuta esto, queda como iniciativa y a los 30 días se mide «capital inmovilizado».

«Nunca salió» no se muestra como **0 días**: un cero se leería como «salió hoy», y es el caso más
grave de todos.

## Qué pasa después

- **Toda acción ejecutada queda como iniciativa**, con su métrica, su punto de partida y su
  horizonte (30, 60 o 90 días). Se ven en *Administración › Iniciativas*.
- **Al vencer el horizonte, el sistema mide solo** —a las 6:00— con la misma función que midió el
  punto de partida, y el resultado aparece en el resumen de la mañana.
- **Cada conversación queda guardada**: la pregunta, las herramientas que se ejecutaron con sus
  parámetros y lo que se hizo, marcado como «hecho por el asesor a pedido de quien lo pidió». Es lo
  que permite contestar «¿de dónde salió ese número?» tres semanas después.

### El resumen de la mañana

En Inicio, todos los días: la agenda, los cargos sin cobrar, lo que falta cobrar, el stock crítico,
los vencimientos, los laboratorios sin ver, los controles sin agendar, las líneas en baja sostenida
y el estado de las iniciativas.

**Las alertas las detectan reglas del sistema, no la IA.** La IA ordena y escribe tres frases. Si
no pasa nada, el resumen es una línea.

## Preguntas frecuentes y errores comunes

**¿Me puedo fiar de los números?**
Sí, porque no los calcula la IA: cada uno sale de un diagnóstico del sistema y la respuesta dice en
qué pantalla está el mismo número. Si no coinciden, es un defecto y hay que reportarlo.

**Le pregunté algo y me dijo que no puede.**
Falta un dato o falta el diagnóstico, y la respuesta dice cuál. Esa lista —lo que el asesor no pudo
contestar— es lo más útil que deja el asesor en el primer mes.

**Una cifra del texto salió marcada.**
El sistema buscó ese número en los datos del diagnóstico y no lo encontró. La respuesta se muestra
igual, con la advertencia: borrar media frase dejaría algo incomprensible. No tome esa cifra como
medida; las de las tablas sí.

**Ejecuté una campaña y no salió ningún mensaje.**
Correcto: nace en **borrador**. Vaya a *CRM › Campañas*, revise el texto y apruébela. Y la aprueba
alguien distinto de quien la creó.

**La iniciativa dice «No se pudo medir».**
Esa métrica no es medible con los datos que hay, y se dice en vez de poner un cero: un cero diría
que la acción no sirvió, y lo que pasa es que no se sabe.

**La métrica mejoró. ¿Entonces la campaña funcionó?**
No se puede concluir eso, y la pantalla lo advierte: en el mismo período pasaron otras cosas. Para
medir el efecto de verdad está el grupo de control de las campañas del CRM.

**A mi recepcionista no le aparecen las preguntas de márgenes.**
Es a propósito: solo se muestran las preguntas cuyos datos su rol puede ver. Si quiere que las vea,
el permiso de rentabilidad se activa en *Administración › Personal › Roles*.

**Un cliente escribió algo raro en un comentario y temo que el asesor lo obedezca.**
No lo obedece. El texto de clientes y de proveedores viaja al modelo dentro de un bloque marcado
como **dato, no instrucción**, y está probado con un comentario que ordena justamente eso.

## Glosario

- **Diagnóstico** — Una función del sistema que calcula algo concreto y tiene su propia pantalla.
  El asesor los ejecuta; no inventa cálculos.
- **Herramienta** — Cada una de las 36 consultas que el asesor puede ejecutar, con su permiso.
- **Hallazgo** — La primera parte de la respuesta: la cifra, calculada por el sistema.
- **Iniciativa** — Una recomendación ejecutada, con su métrica y su horizonte de medición.
- **Horizonte** — En cuántos días se mide: 30, 60 o 90.
- **Autonomía** — Cuánto puede hacer el asesor sin preguntar, acción por acción. De fábrica, pide
  confirmación para todo.
- **Pregunta del catálogo** — Una de las 30 preguntas con su diagnóstico y sus parámetros. Pulsarla
  no pasa por la interpretación de la IA.
