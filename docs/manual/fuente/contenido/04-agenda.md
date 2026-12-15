---
id: agenda
titulo: Agenda y citas
icono: cita
resumen: Agendar, confirmar, recibir al paciente y llevar el día de la clínica.
bajada: El calendario de la clínica: cómo se agenda, cómo avanza una cita durante el día y qué hacer cuando no hay lugar.
origen: sistema
---

## Para qué sirve

La [[agenda]] es el [[calendario]] de la clínica: quién atiende, a qué hora, a qué [[paciente]] y en
qué [[sala]]. No es solo una lista de horas: es por donde pasa el día entero: la [[cita]] se
confirma, el paciente llega, entra a consulta y la cita se cierra cuando se cierra su
[[atención]].

**Quién lo usa.** Recepción vive acá. También la ven el médico, el asistente, la caja y estética.
Farmacia y el contador no.

| Rol | Qué puede hacer |
|---|---|
| Recepción, asistente, estética, médico, administración | Ver la agenda y agendar, mover y cancelar citas |
| Caja | Ver la agenda; no agenda |
| Farmacia, contador | No la ven en el menú |
| Administración | Además, configurar el horario, las salas y los tipos de cita |

Quien no tiene el permiso de agendar ve el calendario y no ve **+ Nueva Cita**.

## Antes de empezar

:::antes
- El [horario de atención](cap:puesta-en-marcha#4-el-horario-de-atencion) de la clínica: una cita
  tiene que caber dentro de un tramo abierto.
- Las [salas y los equipos](cap:puesta-en-marcha#5-las-salas-y-los-equipos), si quiere que el
  sistema avise cuando dos citas se pisan en el mismo espacio.
- Los [tipos de cita](cap:puesta-en-marcha#6-los-tipos-de-cita), que traen la duración y el color.
- El [personal](cap:puesta-en-marcha#3-el-personal-y-sus-roles): sin médicos dados de alta no hay a
  quién agendarle.
:::

## La pantalla

{{captura agenda-calendario | **Agenda › Calendario**, visto por recepción.}}

{{partes
1. **+ Nueva Cita**: abre el formulario vacío.
2. **Las dos tarjetas del día**: cuántas citas hay hoy, cuántas sin confirmar y cuántos pacientes
   están esperando.
3. **Día · Semana · Mes**: cuánto tiempo se ve de una vez.
4. **Ver por**: cómo se reparten las columnas — por **Día**, por **Médico** o por **Sala**.
5. **‹ Hoy ›**: mover el período. **Hoy** vuelve al día de hoy.
6. **Los filtros**: qué médicos, qué salas y qué equipo se muestran. Lo que destilde desaparece de
   la grilla.
}}

La agenda recuerda cómo la dejó: si la cierra en la vista por sala, la próxima vez abre así.

:::consejo
**Ver por médico** sirve para repartir el trabajo del día —se ven los ratos libres de cada uno—.
**Ver por sala** sirve para no pisar el quirófano. **Ver por día** es la vista clásica de semana.
:::

## Cómo se hace cada cosa

### Agendar una cita

:::pasos
1. En **Agenda › Calendario**, haga clic en **+ Nueva Cita**.
   > Se abre el formulario. La fecha y la hora vienen con el **próximo rato libre** del médico: el
   > sistema busca el primer hueco de hoy y, si hoy ya no queda ninguno, el de mañana.
2. En **Paciente**, escriba el nombre, el correo o el teléfono **del dueño**.
   > La lista muestra los propietarios que coinciden, con su correo y su teléfono.
3. Elija al propietario.
   > El campo se reemplaza por **Propietario: …** con un **cambiar** al lado, y debajo aparecen sus
   > mascotas. Si la mascota no está, **+ Registrar nueva mascota**.
4. Elija la mascota.
5. Elija el **Tipo de cita**.
   > Cada tipo trae su duración y dice qué cobra: «Consulta general (30 min) · cobra Consulta
   > general». Si el cliente tiene un [[paquete prepagado]] que lo cubre, el tipo lo dice:
   > «cubierto por paquete».
6. Elija el **Veterinario**, revise **Fecha**, **Hora** y **Duración**, y la **Prioridad**.
7. Si hace falta, elija la **Sala** y los **Equipos**.
8. Escriba el **Motivo de consulta**.
   > Arriba del cuadro de texto están los motivos del catálogo de la clínica —consulta general,
   > control, vacunación, herida o traumatismo, urgencia…—. **Tocar uno lo agrega al texto**, no lo
   > reemplaza: se pueden encadenar varios y seguir escribiendo a mano.
9. **Guardar**.
   > La cita aparece en la grilla, en estado **Programada**.
:::

:::consejo
Más rápido todavía: haga clic en el **rato libre** del calendario donde quiere la cita. El
formulario abre con esa fecha y esa hora ya puestas.
:::

{{captura agenda-nueva-desde-hueco | Al hacer clic en un rato libre, **Nueva Cita** abre con ese día y esa hora.}}

{{captura agenda-nueva-cita | El formulario **Nueva Cita**, recién abierto.}}

{{captura agenda-nueva-cita-mascota | Elegido el propietario, el formulario muestra sus mascotas y los tipos de cita, con lo que cobra cada uno.}}

**Qué pasa en el resto del sistema.** Al guardar, la cita entra en la agenda de ese médico, ocupa
la sala y el equipo elegidos, y —si los avisos están encendidos y el cliente los acepta— dispara la
confirmación al dueño. Si el tipo de cita tiene un servicio asociado, ese servicio es el que se va
a cobrar cuando la atención se cierre.

### Confirmar, recibir y atender

Durante el día, la cita avanza de estado. Se hace desde el panel de detalle, que abre al hacer
clic en la cita.

{{captura agenda-detalle-cita | **Detalle de la Cita**, con los cambios de estado que corresponden en ese momento.}}

:::pasos
1. Haga clic en la cita en la grilla.
   > Se abre **Detalle de la Cita** a la derecha, con la foto de la mascota, el paciente, su dueño
   > —los dos enlazados a su ficha—, el estado, el médico, la sala, los **equipos** reservados, el
   > **paquete** que cubre la cita si lo hay, la fecha, el horario, la prioridad y el motivo.
2. En **Cambiar estado**, presione el botón que corresponda.
   > El panel solo muestra los cambios **válidos desde el estado actual**: no ofrece nada que el
   > sistema vaya a rechazar después.
3. **Editar** abre el formulario para cambiar hora, médico, sala o motivo. **Cerrar** cierra el
   panel sin tocar nada. Si quien mira es **médico**, hay además **Registrar atención**, que abre
   la atención de esa cita sin dar la vuelta por el expediente.
:::

:::importante
**Por dónde se le avisa al dueño, dicho antes de prometerlo.** El panel pregunta por el mismo
camino que usa el envío de verdad y escribe **«Se le avisa por …»** —y **«(no es el canal que
prefiere)»** cuando el consentimiento obliga a usar el otro—, o **«No se le puede avisar: …»** con
el motivo. Es el dato que hace falta antes de decirle al cliente «le mando un WhatsApp».
:::

**Cancelar pide el motivo.** El botón es **Cancelar cita**; abre un cuadro con **Motivo de la
cancelación** y se confirma con **Confirmar cancelación** —o **Volver**, si fue un clic de más—. El
motivo queda guardado y es lo que después se lee en **Agenda › Analíticas**, en
**Motivos de Cancelación**.

### Mover una cita de hora

Arrastre la cita a su nuevo lugar en la grilla. El sistema comprueba tres cosas antes de aceptar:
que el rato esté dentro del horario, que el médico y la sala estén libres, y que el cambio de
estado sea válido. Si algo no cuadra, lo dice y la cita se queda donde estaba.

### Cuando no hay lugar: la lista de espera

{{captura agenda-lista-espera | **Agenda › Lista de espera**.}}

Cuando un cliente quiere venir y no hay hueco, en vez de perderlo se lo anota:

:::pasos
1. Entre a **Agenda › Lista de espera** y presione **+ Agregar a la lista**.
2. Elija el paciente, el motivo, la prioridad —**Alta**, **Media** o **Baja**— y, si lo pidió, el
   médico preferido.
3. **Guardar**.
   > Queda en la lista, filtrable por prioridad y por especie.
:::

Cuando se libera un hueco, se agenda desde la misma lista y la entrada queda marcada como
**agendada**.

### El día, de un vistazo: el centro de comando

{{captura agenda-centro-comando | **Agenda › Centro de comando**: el pulso del día.}}

Es la pantalla para mirar durante el día, no para agendar. Trae seis números —total de hoy, en
sala de espera, en progreso, completadas, no-shows y canceladas, y la duración promedio—, el
**Flujo Clínico de Hoy**, la **Cola de Próximos** y la **Carga de Trabajo Médicos**, que compara
las citas agendadas de cada médico contra su capacidad diaria configurada.

### Las analíticas y los avisos

**Agenda › Analíticas** muestra cómo se comporta la agenda a lo largo del tiempo: ocupación,
no-shows, duración real contra la agendada.

{{captura agenda-analiticas | **Agenda › Analíticas**.}}

**Agenda › Notificaciones** es dónde se ve qué aviso se le mandó a cada cliente y qué pasó con él.

{{captura agenda-notificaciones | **Agenda › Notificaciones**: qué se mandó, a quién y qué pasó.}}

## Cada campo del formulario de una cita

| Campo | Qué es | ¿Obligatorio? | Ejemplo | Si se deja vacío o se equivoca |
|---|---|---|---|---|
| Paciente | Primero el dueño, después su mascota | Sí | Ana María Rodríguez → Toby | Sin mascota elegida no se puede guardar |
| Tipo de cita | Qué se le va a hacer. Trae la duración y el servicio que cobra | No | Consulta general (30 min) | Queda **Sin especificar**: la duración la elige usted y no se precarga ningún servicio |
| Veterinario | Quién atiende | Sí | Dra. Lucía Ramírez | Sin médico no hay agenda donde poner la cita |
| Fecha | El día | Sí | 2026-12-09 | Viene con el próximo rato libre |
| Hora | La hora de inicio | Sí | 09:30 | Si el rato ya pasó, el sistema lo dice |
| Duración | 15, 30, 45 o 60 minutos | Sí | 30 min | Si la elige el tipo de cita, viene puesta |
| Prioridad | Baja, Normal, Alta o Emergencia | Sí | Normal | Viene en Normal |
| Sala | Dónde se atiende | No | Consultorio 1 | Queda **Sin sala asignada** y no se comprueba si el espacio está libre |
| Equipos | El equipo que la cita reserva | No | Ultrasonido | No se reserva nada |
| Motivo de consulta | Por qué viene. Los motivos del catálogo se agregan al texto con un toque | No | Vómitos desde ayer | La cita queda sin contexto para quien la atienda |

## Estados de una cita

{{esquema estados-cita | Los siete estados de una cita y lo que hace pasar de uno al siguiente.}}

| Estado | Qué significa |
|---|---|
| **Programada** | Agendada. El cliente todavía no confirmó |
| **Confirmada** | El cliente dijo que viene |
| **En sala de espera** | Llegó a la clínica y todavía no entró a consulta |
| **En consulta** | Está siendo atendido |
| **Completada** | Terminó. Es un estado final |
| **Cancelada** | No se va a hacer. Estado final |
| **No-show** | No llegó y no avisó. Estado final |

Los tres finales no se deshacen: para volver a atender al paciente se agenda otra cita.

**Dos atajos que el sistema permite a propósito.** Desde **Programada**, **Confirmada** y **En sala
de espera** se puede pasar directo a **Completada**: es lo que necesita quien registra la atención
de alguien que llegó sin cita y no va a ir marcando cada paso. Y **No-show** solo se puede marcar
desde **Programada** o **Confirmada**: si el paciente ya entró, no faltó.

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «No se le puede avisar: Fuera de la franja 08:00–20:00. Se manda a las 08:00.» | La cita se creó fuera del horario en que se le puede escribir al cliente | No hay nada que hacer: el aviso sale solo a la primera hora permitida |
| «Esa fecha y hora ya pasaron.» | Se intentó agendar en el pasado | Elija una fecha y una hora futuras, o registre la atención directamente |
| El aviso de **fuera de horario** al guardar | La cita no cae dentro de un tramo abierto de la clínica | Elija otro rato, o —si tiene el permiso de sobrecargar la agenda— confirme que quiere agendar igual |
| «Descartar los cambios» | Cerró el formulario con algo escrito | **Descartar** pierde lo escrito; **Seguir editando** vuelve al formulario |

## Preguntas frecuentes

**¿Puedo agendar sin elegir el tipo de cita?**
Sí. Queda **Sin especificar** y usted elige la duración. Lo que se pierde es la precarga del
servicio que se va a cobrar.

**¿El cliente recibe un aviso cuando agendo?**
Si los avisos de la clínica están encendidos y el cliente aceptó recibirlos, sí. Lo que se mandó y
qué pasó con cada envío está en **Agenda › Notificaciones**.

**Llegó un paciente sin cita. ¿Tengo que agendarlo primero?**
No hace falta. Se le puede abrir la [[atención]] directamente y el sistema crea la cita solo. Si
prefiere que figure en la agenda del día, agéndela y márquela como **En sala de espera**.

**¿Por qué no veo las citas de mis compañeros?**
Porque en **MÉDICOS**, a la izquierda, solo está marcado **Usted**. Marque a los demás.

**¿Qué pasa si cancelo una cita que ya se cobró?**
El cobro no se toca: la cita y la [[cuenta]] son cosas distintas. Lo que se cobró se devuelve desde
la caja, con una anulación o una [[nota de crédito]].

:::sedes
En una clínica con varios locales, cada [[cita]] pertenece a una **sede**. El calendario muestra el
de la sede activa —la que esté elegida en el selector de la barra de arriba— y al agendar viene
preseleccionada esa sede, que se puede cambiar.

Las [[sala|salas]], los equipos, el horario de atención y los feriados son **de cada sede**: el
Consultorio 1 de Guadalupe no es el de Escazú, y una sede puede abrir los sábados y la otra no. El
horario de una sede nueva nace copiado del de la clínica y después se ajusta.

Cada médico tiene declarado **en qué sedes atiende y en qué horario**, así que al agendar solo
aparecen los que trabajan ese día en esa sede.

El [[paciente]], su dueño y su [[expediente]] son **de la clínica**, no de una sede: la misma
mascota se atiende en cualquiera de los locales y su historia es una sola.
:::

:::consejo
Un médico puede **[[sincronizar]]** su propio calendario externo: la cita que se crea
acá le aparece allá, y un bloqueo que ponga allá le tapa ese rato acá. Va en los dos sentidos, y
lo enciende cada quien para su calendario.
:::

## Relacionado

- [Puesta en marcha de una clínica](cap:puesta-en-marcha)
- [Clientes y pacientes](cap:pacientes?)
- [Expediente y atención](cap:expediente?)
- [Caja y cobros](cap:caja?)
- [Varias sucursales](cap:sucursales?)
