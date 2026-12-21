---
id: pacientes
titulo: Clientes y pacientes
icono: paciente
resumen: El fichero de dueños y mascotas, y la ficha donde vive todo lo del paciente.
bajada: Dar de alta a un cliente y a su mascota, encontrarlos después, y leer la ficha del paciente antes de atenderlo.
origen: sistema
---

## Para qué sirve

Son dos ficheros que van juntos. En **Propietarios** está la gente: quién es, cómo se le escribe,
cuánto gastó y qué debe. En **Pacientes** están los animales, cada uno con su número de expediente
y colgando de su dueño.

La distinción importa porque el sistema trata a cada uno como lo que es: **se le cobra a la
persona y se atiende al animal**. Una misma persona puede tener cinco mascotas y las cinco cargan
a la misma [[cuenta]].

**Quién lo usa.** Casi todo el equipo. Recepción es quien da de alta y corrige; el médico lee la
ficha antes de atender.

| Rol | Qué puede hacer |
|---|---|
| Recepción, administración | Ver, crear y editar clientes y pacientes |
| Médico, asistente, estética, caja, farmacia | Ver las dos pantallas |
| Contador | No las ve en el menú |

Quien solo puede ver no encuentra **+ Nuevo propietario** ni **Editar ficha**.

:::consejo
En el sistema la misma persona se llama **propietario** en la agenda y en el expediente, y
**cliente** en la caja y en el CRM. Es la misma ficha: el formulario de alta se titula «Nuevo
cliente» y el botón que lo abre dice «+ Nuevo propietario». Ver [[cliente]] y [[propietario]] en
el glosario.
:::

## Antes de empezar

:::antes
Nada. Estas dos pantallas funcionan desde el primer día, sin configuración previa. Lo que sí
conviene tener listo antes de cargar mucha gente:

- Los [tipos de identificación](cap:puesta-en-marcha#9-el-emisor-de-facturacion-y-los-cabys), si
  piensa facturar a nombre del cliente.
- Las [políticas de contacto](cap:puesta-en-marcha#11-las-politicas), que deciden cuándo se le
  puede escribir.
:::

## Los propietarios

{{captura propietarios-lista | **Clínica › Propietarios**: el fichero de clientes.}}

{{partes
1. **El buscador**: por nombre, teléfono, correo o número de identificación. Tolera errores leves
   de escritura y no distingue tildes ni mayúsculas.
2. **Filtros**: acota la lista y permite guardar el resultado como un [[segmento]] del CRM.
3. **+ Nuevo propietario**: da de alta a un cliente.
4. **Exportar**: baja la lista como archivo.
5. **Las columnas**: identificación, teléfono, correo, cuántas mascotas tiene, cuándo ingresó y
   cuándo fue su última visita.
6. **Riesgo**: qué tan probable es que el cliente deje de venir — **Bajo**, **Medio**, **Alto** o
   **Sin historial** cuando todavía no hay visitas suficientes para decir nada.
}}

### Dar de alta a un cliente

{{captura propietario-nuevo | El formulario **Nuevo cliente**: lo esencial arriba, la dirección y lo fiscal plegados.}}

:::pasos
1. En **Clínica › Propietarios**, presione **+ Nuevo propietario**.
   > Se abre **Nuevo cliente**. Lo esencial está arriba; la dirección y los datos de facturación
   > vienen plegados en **+ Dirección y datos de facturación**.
2. Escriba el **Nombre completo** y el **Teléfono**.
3. Elija el **Tipo de identificación** y escriba el **Número de identificación**.
4. Escriba el **Correo**.
5. Elija **¿Cómo nos conoció?**.
6. **Registrar cliente**.
:::

| Campo | Qué es | ¿Obligatorio? | Ejemplo | Si se deja vacío o se equivoca |
|---|---|---|---|---|
| Nombre completo | Cómo se llama el cliente | Sí | Ana María Rodríguez Jiménez | No deja registrar |
| Teléfono | Por donde se le llama o se le escribe | Sí | 8888 7777 | Sin teléfono no hay a dónde mandarle un recordatorio por mensaje |
| Tipo de identificación | Cédula de identidad, DIMEX, Pasaporte o **Sin registrar** | No | Cédula de identidad | Queda **Sin registrar**: se puede atender y cobrar, pero no facturar a su nombre |
| Número de identificación | El número | Solo si eligió un tipo | 112345678 | Hacienda rechaza un comprobante con una identificación que no existe |
| Correo | Por donde le llegan el comprobante y los avisos | No | ana@…  | Sin correo no recibe ni factura ni recordatorios |
| ¿Cómo nos conoció? | De dónde vino el cliente | No | Referido por un cliente | Se pierde el dato que alimenta los reportes de dónde viene la gente |

:::importante
**La identificación no se puede cambiar después.** Es con lo que se emiten los
[[comprobante electrónico|comprobantes]] a su nombre, y cambiarla dejaría facturas viejas
apuntando a alguien que ya no es. Si está mal, se corrige con el soporte.
:::

### La ficha del cliente

Al hacer clic en el **nombre** de la lista se abre su ficha, con seis pestañas.

{{captura propietario-ficha | **Ficha del propietario**, pestaña **Resumen**.}}

| Pestaña | Qué trae |
|---|---|
| **Resumen** | Gasto acumulado, [[saldo]] pendiente, cuántas visitas y cada cuánto viene, en qué gasta, los últimos doce meses y sus mascotas |
| **Datos y mascotas** | Los datos de contacto y la lista de sus animales, para editarlos |
| **Línea de tiempo** | Todo lo que pasó con ese cliente, en orden |
| **Consentimientos** | Qué aceptó recibir y por qué canal |
| **Visión 360 (CRM)** | La ficha comercial: oportunidades, campañas y por qué está en los segmentos en que está |
| **Paquetes y referidos** | Sus [[paquete prepagado\|paquetes]] y a quién refirió |

:::consejo
**Valor del cliente** y el [[margen]] solo se ven con el permiso de ver costos. Sin ese permiso la
tarjeta aparece igual y dice que hace falta el permiso, en vez de mostrar un hueco.
:::

## Los pacientes

{{captura pacientes-lista | **Clínica › Pacientes**: el fichero de animales.}}

{{partes
1. **El buscador**: por nombre del paciente, número de expediente o nombre del propietario.
2. **Las dos tarjetas**: cuántos pacientes activos hay —sin contar los fallecidos ni los dados de
   baja— y cuántas [[vacuna|vacunas]] están por vencer.
3. **+ Nuevo paciente**.
4. **Solo las fichas por completar**: deja a la vista los que les falta algún dato.
5. **Las columnas**: número de expediente, especie y raza, sexo, edad, propietario y estado.
}}

Cada paciente tiene un **N.º de expediente** propio de la clínica, que el sistema asigna solo y no
se repite. Es por donde lo busca quien tiene el carné en la mano.

### Dar de alta un paciente

{{captura paciente-nuevo | El formulario de un paciente nuevo.}}

:::pasos
1. En **Clínica › Pacientes**, presione **+ Nuevo paciente**.
2. Elija el **propietario**. Si todavía no existe, créelo primero.
3. Escriba el **nombre** del animal, la **especie** y la **raza**.
4. Cargue la **fecha de nacimiento** si se sabe.
   > Con la fecha, el sistema calcula la edad solo y la mantiene al día. Si no se sabe, se carga la
   > edad y nunca conviven las dos cosas.
5. Complete lo demás: **sexo**, si está **entero** o castrado, **color**, **microchip**.
6. **Guardar**.
:::

**Qué pasa en el resto del sistema.** El paciente queda disponible para agendarle una [[cita]],
abrirle una [[atención]] y registrarle [[vacuna|vacunas]]. Si cargó la especie y la raza, su ficha
va a mostrar las predisposiciones raciales; sin raza, no.

:::consejo
**Lo que falta no bloquea.** Un paciente se puede crear con el nombre, la especie y el dueño, y
completarse después. Los que tienen huecos salen marcados **FICHA POR COMPLETAR** en la lista y
se juntan en **Administración › Calidad de datos**.
:::

## La ficha del paciente

Es la pantalla más importante del expediente: lo que el médico mira antes de tocar al animal.

{{captura paciente-ficha | La ficha de Toby, N.º 2.}}

{{partes
1. **La franja de alertas**, arriba de todo y antes del nombre: alergias, alertas de manejo,
   hallazgos del groomer, laboratorios sin revisar y problemas crónicos. Es lo que hay que leer
   antes de atender. Cuando no hay nada, lo dice: «Sin alertas».
2. **El nombre, el N.º de expediente y la ficha corta**: especie, raza, sexo, si está entero y la
   edad. Al lado, si el cliente tiene un [[paquete prepagado]] que cubre a este animal, cuántas
   sesiones le quedan y cuándo vence.
3. **Las acciones**: **Registrar atención**, **Caso de IA abierto…**, **Avisar al equipo**,
   **Editar ficha** y **Dar de baja**.
4. **Datos del paciente**: nacimiento, microchip, color y alergias.
5. **Propietario**, con **Cambiar de dueño** y **Dejar sin dueño**.
}}

Más abajo, fuera de lo que entra en la captura, está **Tendencias**: peso, temperatura y condición
corporal a lo largo del tiempo. Salen **solo de las visitas firmadas** —una [[atención]] en
borrador todavía no cuenta, porque el peso puede estar a medio escribir—.

### Cómo se dice la edad

{{captura paciente-edad-en-meses | Dos mascotas que se llaman igual, y la de abajo tiene un año y dos meses.}}

La edad **no se escribe: se deriva de la fecha de nacimiento**, y el sistema la dice como la diría
una persona, nunca con decimales:

| Qué edad tiene | Cómo se lee |
|---|---|
| Menos de 1 semana | «menos de 1 semana» |
| Menos de 1 mes | En **semanas** — «3 semanas» |
| De 1 a 11 meses | En **meses** — «6 meses» |
| De 1 a 2 años | **Años y meses** — «1 año y 2 meses» |
| 2 años o más | En **años** — «5 años» |

:::importante
**Se dice en semanas y no en días** porque así habla la clínica: el calendario de vacunas de un
cachorro se cuenta en semanas, y «3 semanas» se entiende de un vistazo mejor que «21 días».

Y **la edad se dice igual en todas partes** —la ficha, el encabezado, las listas, la receta, el
informe, los mensajes y la app del cliente—, porque la arma un solo lugar. Antes, un cachorro de
seis meses aparecía como «0,5 años», que no es una edad que nadie use.
:::

### Las pestañas del expediente

{{captura paciente-ficha-pestanas | Las doce pestañas del expediente de un paciente.}}

| Pestaña | Qué hay |
|---|---|
| **Resumen** | Lista de problemas, medicación activa, alergias, predisposiciones raciales, evolución de peso y preventivos por tipo |
| **Atención actual** | La consulta abierta en este momento, si la hay |
| **[Línea de tiempo](cap:expediente#la-linea-de-tiempo)** | Todo lo que le pasó al paciente, en orden, con su detalle al lado |
| **Vacunas** · **Desparasitaciones** | Lo aplicado y cuándo toca lo siguiente |
| **Limpieza dental** | Las limpiezas hechas y cuándo toca la próxima: desde diciembre es un [[preventivo]] más, con su propio aviso al dueño |
| **Laboratorio** | [[estudio\|Estudios]] pedidos y sus resultados |
| **Imágenes y documentos** | Radiografías, fotos y archivos adjuntos |
| **Prescripciones** | Las [[receta\|recetas]] emitidas |
| **Grooming** | Baños, cortes y los hallazgos del groomer |
| **Casos de Vetline Ai** | Las consultas hechas al agente sobre este paciente |
| **Consentimientos** | Lo que el dueño firmó |

### Cuatro bloques del Resumen que conviene entender

- **Lista de problemas**: el hilo que une visitas separadas en el tiempo. Un problema nace en una
  consulta, se trata en varias y se resuelve en otra. Se puede **marcar crónico** o **resolver**.
- **Medicación activa**: lo recetado cuya duración todavía no terminó. Una duración que el sistema
  no puede interpretar se muestra igual, marcada: desaparecer de la lista sería peor.
- **Alergias y reacciones**: son **estas** las que avisan al recetar. La nota libre de la ficha se
  lee en la franja de arriba, pero no puede dispararse sola.
- **Predisposiciones raciales**: salen de la base de conocimiento de Vetline Ai, no de un texto
  escrito a mano. Si el paciente es mestizo o no tiene raza, el bloque lo dice en vez de mostrar
  las de una raza elegida al azar.

### Cambiarle el dueño a una mascota

:::pasos
1. En la ficha del paciente, en el bloque **Propietario**, presione **Cambiar de dueño**.
2. Busque al nuevo propietario y elíjalo.
3. Confirme.
   > La mascota pasa a colgar del nuevo dueño. **El expediente clínico no se parte**: la historia
   > sigue siendo una sola y queda registrado el cambio, con la fecha.
:::

**Dejar sin dueño** sirve para el caso en que la mascota todavía no tiene a quién asignarse —un
rescate, una ficha migrada a medias—. El paciente sigue existiendo y se le puede atender.

### Dar de baja a un paciente

**Dar de baja** saca al paciente de las listas y de los avisos sin borrar nada. Se usa cuando el
animal falleció o cuando el cliente se fue de la clínica.

:::importante
Un paciente marcado como **fallecido** deja de generar **todos** los avisos automáticos, sin
excepción: no se le recuerda una vacuna a un dueño que perdió a su mascota.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| **FICHA POR COMPLETAR** en la lista | Al paciente le faltan datos (raza, microchip, alergias…) | Abra la ficha: **Completar la ficha** dice cuáles faltan. No es un error y no bloquea nada |
| **SIN HISTORIAL** en la columna Riesgo | Todavía no hay visitas suficientes para estimar si el cliente se va a ir | Se llena solo con las visitas |
| «El paciente es mestizo o no tiene raza registrada.» | La ficha no tiene raza | Cárguela en **Editar ficha**, si se sabe |
| «La identificación no se puede cambiar.» | Intentó corregir la identificación de un cliente | Es a propósito: ya puede haber comprobantes emitidos a ese número |

## Preguntas frecuentes

**Una mascota de dos dueños, ¿cómo se carga?**
Cuelga de uno solo, el que paga. El otro se puede anotar en las notas de la ficha.

**El cliente cambió de teléfono y de correo. ¿Pierdo algo?**
No. Lo único que no se cambia es la identificación.

**¿Puedo borrar un cliente o un paciente?**
No se borran: se **dan de baja**. Un expediente clínico no se borra, y una ficha de cliente puede
tener facturas colgando.

**Busco «Mylo» y la mascota se llama «Maylo». ¿Lo encuentro?**
Sí. El buscador tolera una letra de más, de menos o cambiada, y las tildes.

**¿Por qué el gasto del cliente no coincide con lo que recuerdo?**
**Gasto acumulado** es lo que se le cobró, no lo que pagó. Lo que debe está en **Saldo pendiente**.

:::sedes
El [[cliente]], el [[paciente]] y su [[expediente]] son **de la clínica, no de una sede**. La misma
mascota se atiende en cualquiera de los locales y su historia es una sola: eso no cambia con varias
sucursales.

Lo que sí aparece es **de qué sede fue cada visita**, en la línea de tiempo y en las visitas, y los
reportes de clientes se pueden mirar consolidados o por sede.

Los [[paquete prepagado|paquetes prepagados]] y la [[cuenta corriente]] también son de la clínica:
un paquete comprado en una sede se consume en cualquier otra.
:::

## Relacionado

- [Agenda y citas](cap:agenda)
- [Expediente y atención](cap:expediente?)
- [CRM](cap:crm?)
- [Caja y cobros](cap:caja?)
