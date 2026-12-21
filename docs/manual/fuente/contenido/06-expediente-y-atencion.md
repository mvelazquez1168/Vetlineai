---
id: expediente
titulo: Expediente y atención
icono: clinico
resumen: La consulta de punta a punta: abrirla, examinar, registrar lo hecho y firmarla.
bajada: La atención es la bisagra del sistema: lo que el médico escribe acá se convierte solo en los cargos de la caja, el descuento del inventario y el recordatorio del dueño.
origen: sistema
modulo: expediente
---

## Para qué sirve

Una [[atención]] es el registro de una [[visita]]: lo que el dueño cuenta, lo que el examen encuentra,
la evaluación y el plan. Es **la bisagra del sistema**: mientras está abierta es una hoja de
trabajo, y al cerrarla todo lo que se cargó en ella sale hacia los demás módulos sin que nadie lo
vuelva a escribir.

**Quién lo usa.** El médico. El asistente puede cargar signos; el resto del equipo lee.

| Rol | Qué puede hacer |
|---|---|
| Médico | Abrir, escribir, cargar lo realizado, recetar y firmar |
| Asistente técnico | Cargar peso y signos en el check-in. **No firma ni escribe contenido clínico** |
| Estética | Registra grooming y sus hallazgos, no contenido clínico |
| Recepción, caja, farmacia | Leen el expediente; no escriben en la atención |

## Antes de empezar

:::antes
- El [paciente dado de alta](cap:pacientes#dar-de-alta-un-paciente), con su dueño.
- Los [servicios y productos del catálogo](cap:puesta-en-marcha#7-los-servicios-y-sus-precios): es
  de ahí que salen los [[cargo|cargos]], con su precio y su código fiscal.
- El módulo **expediente** habilitado para la clínica.
:::

## Abrir la atención

{{captura atencion-sin-abrir | La pestaña **Atención actual** cuando no hay ninguna abierta.}}

:::pasos
1. Abra la ficha del paciente y entre a la pestaña **Atención actual**.
   > Si no hay ninguna abierta, el sistema explica qué es una atención y ofrece el tipo de consulta.
2. Elija el **Tipo de consulta**: Consulta general, Control, Urgencia, Cirugía, Vacunación,
   Dermatología…
3. Presione **Registrar atención de \<nombre\>**.
   > La atención queda abierta, en **borrador**. Si el paciente no tenía [[cita]], el sistema la
   > crea solo.
:::

:::consejo
También se abre desde la ficha con el botón **Registrar atención**, sin pasar por la pestaña, y
desde la agenda cuando el paciente entra a consulta.
:::

## La pantalla de la atención

{{captura atencion-abierta | Una atención en curso: el encabezado, la barra de atajos y el comienzo del registro.}}

{{partes
1. **Atención en curso · \<tipo\>**, y debajo la barra de atajos: `Alt+S` servicio, `Alt+P`
   producto, `Alt+V` vacuna, `Alt+D` desparasitación, `Alt+R` receta, `Alt+E` laboratorio,
   `Alt+C` cerrar — **y «se guarda solo»**.
2. **Entró a las…**, con cuánto lleva el paciente adentro, **Marcar la salida** y **Se queda en la
   clínica**.
3. **Dictar la consulta**: hable de corrido y la IA lo ordena como borrador.
}}

Debajo empiezan los cuatro bloques del registro, que es donde se escribe la consulta.

:::importante
**No hay botón de guardar: se guarda solo.** Lo que escribe queda a medida que escribe. Lo que sí
hay que hacer una vez es **cerrar y firmar** la atención, que es otra cosa.
:::

### Los cuatro bloques del registro

| Bloque | Qué va | Campos |
|---|---|---|
| **Subjetivo** | Lo que cuenta quien trae al paciente | Motivo de consulta, Anamnesis |
| **Objetivo** | Los signos y el examen por sistemas | Peso, Temperatura, Condición corporal, FC, FR, Mucosas, y los 13 sistemas |
| **Evaluación** | Diagnósticos presuntivos y definitivos | Agregar diagnóstico, y una nota libre |
| **Plan** | Qué se hace y qué sigue | Tratamiento, Indicaciones al cliente, Control el…, Motivo del control |

{{captura atencion-examen | El examen por sistemas: trece aparatos, cada uno en **No evaluado**, **Normal** o **Anormal**.}}

Cada sistema arranca en **No evaluado**, y el contador de abajo lleva la cuenta: «0 normales · 0
anormales · 13 sin evaluar». Dos botones ahorran trabajo:

- **Todo normal** marca los trece de una vez, para después cambiar solo los que no lo estén.
- **Examen en PDF** baja el examen firmado para entregárselo al dueño.

:::consejo
**No evaluado** no es lo mismo que **Normal**. Dejar un sistema sin evaluar dice la verdad —no se
revisó—; marcarlo normal sin haberlo mirado es escribir algo que no pasó. El contador existe
justamente para que se vea cuántos quedaron sin mirar.
:::

:::importante
**El examen por sistemas aparece siempre**, sea cual sea el motivo de la consulta y sea cual sea la
clínica. Hasta el 17 de diciembre no era así: seis de los doce motivos —gastro, desparasitación,
enfermedad, herida, certificado y grooming— no tenían plantilla, y en esas consultas la tarjeta
**Objetivo** salía sin la lista de sistemas.

Ahora la lista se arma con una cascada: **los sistemas del motivo**, si no los de **consulta
general** —que la clínica puede editar—, si no **los trece de base**. Y se arma también **al abrir
una atención que ya estaba empezada**, así que las que quedaron a medias muestran su lista sin que
nadie tenga que hacer nada.
:::

:::importante
El **Control el…** del plan no es una nota: **se agenda como una [[cita]] al cerrar la atención**,
y de esa cita sale el [[recordatorio]] al dueño. Si escribe el control y no pone la fecha, no se
agenda nada.
:::

### Los campos de números

Los siete campos numéricos de la consulta —**Peso**, **Temperatura**, **Condición corporal**,
**FC**, **FR**, **Dolor** y **Llenado capilar**— no son cuadros de texto cualquiera:

| Qué hace | Por qué |
|---|---|
| **No deja teclear letras ni símbolos** | «120 lpm» no se puede escribir: la unidad ya está en la etiqueta |
| **La coma vale como punto** | «38,5» es 38,5. Así se escribe en Costa Rica y así sale el teclado del teléfono |
| **Avisa el rango al escribir, no al guardar** | Un «380» en temperatura se marca en rojo **en el momento**, con el rango en la frase |

:::importante
**Un número mal escrito ya no se lleva puesto lo que estaba escribiendo al lado.** Hasta el 17 de
diciembre, un valor que la base no podía leer hacía rebotar **todo el guardado**, y con él la
evaluación que viajaba en el mismo envío: en la pantalla se veía escrita y en el expediente no
estaba. Ahora el campo inválido **se aparta y todo lo demás se guarda**.

El valor fuera de rango **no se borra**: se queda a la vista, en rojo, y no se manda. Vaciarlo «para
arreglarlo» sería perderle el dato delante de los ojos a quien lo escribió.
:::

:::consejo
**La condición corporal se mide en la escala de la clínica.** Si la clínica mide en 9 y alguien
escribe «3/5», el sistema **no lo convierte** —pasar un 3 de 9 a escala de 5 con una regla de tres
sería inventar una medición que nadie hizo—: avisa que esa clínica mide en otra escala y pide
escribir el valor en la suya, o cambiarla en **Configuración**. Y admite **medios puntos** —3,5
vale— pero no cuartos.
:::

## Cargar lo realizado

Es la parte que se convierte en plata y en movimiento de inventario.

{{captura atencion-lo-realizado | **Lo realizado**: las seis acciones, el adjunto, el presupuesto y el total que va corriendo.}}

| Botón | Atajo | Qué agrega |
|---|---|---|
| **Servicio** | {{tecla Alt+S}} | Una consulta, una radiografía, un procedimiento |
| **Producto** | {{tecla Alt+P}} | Algo que sale del [[inventario]] |
| **Vacuna** | {{tecla Alt+V}} | Una [[vacuna]], con su [[lote]] y su próxima fecha |
| **Desparasitación** | {{tecla Alt+D}} | Una [[desparasitación]] |
| **Receta** | {{tecla Alt+R}} | Una [[receta]], que se puede [[dispensar]] o no |
| **Laboratorio** | {{tecla Alt+E}} | Un [[estudio]] |
| **Adjuntar** | — | Una foto, una radiografía, un archivo |
| **Presupuesto** | — | Un [[presupuesto]] para que el dueño apruebe antes |

{{captura atencion-panel-servicio | El panel de **Servicio**, abierto con {{tecla Alt+S}}.}}

Todo se elige **del catálogo**, y el sistema lo dice: «Elegido del catálogo: así tiene precio,
código fiscal y descarga de inventario». Abajo va el total corriendo —**Va en ₡…**— con una
aclaración que conviene leer: **«Sin impuesto: el IVA lo calcula la caja con la tarifa de cada ítem
al cobrar»**. Lo que ve el médico no es lo que va a pagar el cliente; el [[IVA]] lo pone la caja.

## El contexto del paciente

{{captura atencion-contexto | La columna de la derecha, mientras se escribe.}}

A la derecha, siempre a la vista, el sistema recuerda lo que no debería olvidarse:

- **Hay que tener cuidado**: las alergias y las alertas de manejo.
- **Problemas permanentes**: la [lista de problemas](cap:pacientes#cuatro-bloques-del-resumen-que-conviene-entender) del paciente.
- **Última visita** y **Último peso**, con si viene estable, subiendo o bajando.

## Dictar la consulta

:::pasos
1. Presione **Dictar la consulta**.
2. Hable de corrido: motivo, signos, examen, diagnóstico, tratamiento y control.
3. Revise el borrador que la IA ordenó y acéptelo.
   > **Nada se registra hasta que usted lo acepte.** Lo dictado entra como borrador en los campos
   > que corresponden, y usted corrige lo que haga falta antes de aceptarlo.
:::

También se puede dictar **un campo a la vez**: párese en el campo y presione {{tecla Alt+M}}.

## Cerrar y firmar

{{captura atencion-cerrar | El cierre: lo que va a pasar, antes de que pase.}}

:::pasos
1. Presione **Cerrar la atención** —abajo de **Lo realizado**— o use {{tecla Alt+C}}.
   > Se abre un resumen que dice **qué va a pasar al cerrar**, antes de que pase: cuántos cargos van
   > a caja, qué falta y que después de firmar no se edita.
2. Lea las dos listas —la roja y la ámbar— y, si algo falta, **Seguir editando**.
3. **Cerrar y firmar**.
:::

**Lo rojo traba; lo ámbar, no.** El resumen separa las dos cosas:

| Color | Título en la pantalla | Qué significa |
|---|---|---|
| **Rojo** | — | **Impedimentos**: de verdad no dejan cerrar. Son dos: la atención ya está cerrada, o quien mira no es quien firma |
| **Ámbar** | «Falta esto, y cierra igual. Queda anotado para revisarlo después» | Lo que falta y **no impide** cerrar |

Cada línea de las dos listas trae **dónde está** lo que falta y un **Ir al campo** que deja el cursor
adentro, no solo baja la pantalla.

:::importante
**Desde el 17 de diciembre el cierre no se traba nunca.** Antes, tres cosas lo impedían —la
evaluación ausente, la [[receta]] transcrita sin confirmar y el [[medicamento controlado]] sin dosis
o sin lote— y una clínica estuvo **dos días sin poder cerrar atenciones**. Ahora esas tres, más dos
que antes ni se anotaban, quedan escritas como faltantes:

- «Se cerró **sin evaluación**: no quedó escrito qué se concluyó de la consulta.»
- «Se cerró con N línea(s) de **receta transcrita sin confirmar**.»
- «Se cerró con N **medicamento(s) controlado(s)** sin los datos que el libro necesita.»
- «Se cerró con N **sistema(s) marcados anormales sin describir** el hallazgo.»
- «Se cerró **sin diagnóstico**.»

La atención queda marcada **cerrada sin completar**, con la lista de lo que falta, **en la misma
operación que el cierre**. Y lo que falta se lee después en
[Consultas por completar](#consultas-por-completar).

Las frases de arriba son las que **quedan guardadas**. Las que se leen **antes** de cerrar están
escritas en presente y dicen dónde ir: «Falta la evaluación: es lo que queda en el expediente, y
cierra igual. Escríbala en la tarjeta Evaluación, debajo de los diagnósticos».
:::

:::consejo
**El precio de esto está dicho.** Dos de esos faltantes tienen consecuencia legal —la receta sin
confirmar y el controlado sin lote—, así que ahora el [[libro de controlados]] puede quedar con un
asiento sin lote. Eso **se descubre en la revisión de consultas por completar**, no en una
inspección: por eso esa pantalla tiene un filtro propio para ellos.
:::

## Consultas por completar

{{captura consultas-por-completar | **Clínica › Consultas por completar**. La captura la muestra vacía porque hoy sale siempre vacía: ver el aviso de más abajo.}}

Es donde se lee lo que quedó sin llenar. La pantalla lo dice en una línea:

> Se cerraron con algo sin llenar. **La consulta está firmada; lo que falta se corrige con una
> [[adenda]].**

:::pasos
1. Entre a **Clínica › Consultas por completar**.
2. Elija **Cerradas en**: últimos 7, 30 o 90 días, o **Todas**.
3. Marque **Solo las que tocan el libro de controlados** si quiere ver primero las que no pueden
   esperar al [[arqueo]].
4. Abra la consulta y agregue la **adenda** con lo que faltaba.
:::

:::importante
**Hoy esta lista sale siempre vacía, y es un defecto.** Está comprobado en la clínica de
demostración: se cerró una consulta sin evaluación y sin diagnóstico, los dos faltantes quedaron
bien guardados, y la pantalla igual contesta «no hay consultas por completar en este rango». Queda
anotado como **V-026** en la lista de hallazgos.

**Mientras tanto**, lo que falta se revisa desde la ficha del paciente: la consulta cerrada sin
completar **sí** aparece en su [línea de tiempo](#la-linea-de-tiempo), y la [[adenda]] se agrega
desde ahí.
:::

:::consejo
Cuando el defecto esté corregido, una lista vacía **sí** va a querer decir que no hay nada
pendiente: la pantalla lo aclara —«la marca aparece solo cuando alguien cierra con algo sin
llenar»—.
:::

:::irreversible
**Pasa todo junto o no pasa nada**, y después de firmar **la atención no se edita**. Una corrección
posterior es una [[adenda]]: se agrega al lado, con su fecha y su autor, sin borrar lo firmado.
:::

**Qué pasa en el resto del sistema al cerrar**, todo de una vez:

| Qué | Dónde se ve |
|---|---|
| Los [[cargo\|cargos]] pasan a la [[cuenta]] del cliente | **Caja** |
| Los productos y los insumos descuentan [[existencia]] | [[kárdex\|Kárdex]] e [[inventario]] |
| Las [[vacuna\|vacunas]] y [[desparasitación\|desparasitaciones]] fijan su próxima fecha | Pestañas **Vacunas** y **Desparasitaciones** del paciente |
| La [[receta]] queda firmada | Pestaña **Prescripciones** |
| El control del plan se agenda | **Agenda**, y de ahí sale el [[recordatorio]] |
| El peso y la temperatura entran en las tendencias | **Resumen** de la ficha |
| Si el producto es [[medicamento controlado]], se escribe su asiento | [[libro de controlados\|Libro de control]] |

## La línea de tiempo

{{captura paciente-linea-tiempo | La línea de tiempo de Toby: la lista a la izquierda, el evento elegido a la derecha.}}

Es la pestaña que contesta «¿qué le pasó a este paciente?» sin tener que abrir siete pestañas:
**todo junto, de lo más reciente a lo más antiguo**, agrupado por año y con el número total de
eventos arriba.

Entra todo lo que le pasó: **visitas, vacunas, desparasitaciones, prescripciones, laboratorios,
grooming, documentos, consentimientos, casos de Vetline Ai y hasta los cambios de dueño**. Cada
evento trae su fecha y quién lo hizo.

:::pasos
1. Abra la pestaña **Línea de tiempo** del paciente.
2. Filtre si hace falta: por **tipo**, por **fechas** o escribiendo en **Buscar en la historia**.
3. **Toque un evento** y se abre completo al lado, sin perder la lista.
:::

:::consejo
La lista y el detalle conviven: se puede recorrer la historia de arriba abajo leyendo cada cosa
**sin volver atrás cada vez**. Es la diferencia con ir pestaña por pestaña.
:::

:::importante
**La fecha de un evento es la del hecho, no la de cuando se cargó.** Una atención importada de
otro sistema aparece el día en que se atendió al paciente, que es lo que alguien busca cuando
revisa una historia.
:::

### El historial que viene de otro sistema

Las atenciones **importadas de Digital Vet** entran en la misma línea de tiempo, con su fecha
original y su médico. Se abren enteras: el motivo, el examen **sistema por sistema**, los
consentimientos y los adjuntos.

:::importante
**Una atención importada se puede completar, pero no se reescribe.** Lo que llegó firmado se
conserva; lo que llegó vacío se puede llenar. La nota de una visita importada **solo se llena si
estaba vacía**: nunca se reemplaza lo que el otro sistema traía escrito.
:::

## Volver a una atención cerrada

Una atención firmada **se puede leer, imprimir y continuar**. No se abre para reescribirla: se
abre para verla entera —el examen uno por uno, los consentimientos y los adjuntos— y, si hace
falta seguir trabajando sobre ese caso, se continúa desde ahí.

:::importante
Lo que se registra en una atención **se ve de inmediato**, sin recargar: un medicamento cargado no
se pierde mientras el médico sigue escribiendo.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Falta la evaluación o la nota médica: es lo que queda en el expediente.» | Va a firmar sin diagnóstico ni nota | **Seguir editando** y escriba la evaluación. Es un aviso, no un bloqueo |
| «Ningún cargo va a caja.» | No cargó nada en **Lo realizado** | Si la visita no se cobra, está bien. Si se cobra, agregue el servicio antes de firmar |
| «Después de firmar no se edita: la corrección es una adenda.» | Es el aviso del cierre | Revise antes de firmar |
| «Sigue en la atención que ya estaba abierta.» | El paciente ya tenía una abierta | No se crean dos: se sigue la misma |
| «Este paciente ya tiene un caso de Vetline Ai abierto» | Hay una consulta al agente en curso | **Continuar el caso** o **Abrir uno nuevo** |

## Preguntas frecuentes

**Me equivoqué y ya firmé. ¿Cómo lo corrijo?**
Con una [[adenda]], desde la visita. Lo firmado no se toca: la adenda queda al lado, con su fecha y
su autor. Es la forma correcta, porque un expediente clínico no se reescribe.

**¿Puedo dejar la atención abierta y seguir mañana?**
Sí: se guarda sola. Mientras esté en borrador no manda nada a caja ni descuenta inventario, y el
paciente figura en **En la clínica ahora** hasta que se marque la salida.

**El paciente se quedó internado.**
Use **Se queda en la clínica** en vez de **Marcar la salida**. Así deja de figurar como alguien a
quien se olvidaron adentro.

**¿Por qué el total de la atención no coincide con lo que cobró la caja?**
Porque el de la atención es **sin [[IVA]]**. La caja le suma la [[tarifa de IVA]] de cada ítem.

**¿El asistente puede cargar el peso?**
Sí, en el check-in. Lo que no puede es escribir contenido clínico ni firmar.

:::sedes
La [[atención]] guarda **en qué sede se hizo**, y los [[cargo|cargos]] que genera entran en la
cuenta del cliente —que es de la clínica— pero se cobran en la caja de **esa** sede.

Los productos que la atención descuenta salen de una [[bodega]] **de la sede donde se atendió**: si
el médico atiende en Escazú, el frasco sale del depósito de Escazú y no del de Guadalupe.

El [[expediente]] no se parte: la historia del paciente es una sola, con la sede anotada en cada
visita.
:::

## Relacionado

- [Clientes y pacientes](cap:pacientes)
- [Receta y validación con IA](cap:receta?)
- [Vacunas y desparasitaciones](cap:preventivos?)
- [Caja y cobros](cap:caja?)
- [Agenda y citas](cap:agenda)
