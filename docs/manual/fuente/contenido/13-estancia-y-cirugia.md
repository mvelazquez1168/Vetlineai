---
id: estancia
titulo: Hospitalización y cirugía
icono: hora
resumen: El paciente que se queda, y el recorrido de una cirugía de punta a punta.
bajada: Cómo se marca que un paciente se queda internado, y cómo se arma una cirugía desde el presupuesto hasta el cobro.
origen: sistema
modulo: expediente
---

## Para qué sirve

Dos cosas que van juntas en la práctica aunque el sistema las trate por separado:

- **El paciente que se queda.** Mientras una [[atención]] está abierta, el paciente figura **en la
  clínica**. Si se queda internado, se lo marca como **estancia**: deja de parecer alguien a quien
  se olvidaron adentro y pasa a ser lo que es.
- **La cirugía.** No es un módulo aparte: es una [[atención]] de tipo cirugía, con su
  [[presupuesto]] antes, su [[consentimiento]] firmado, sus insumos cargados y su cobro.

**Quién lo usa.** El médico. Recepción ve quién está adentro desde **Inicio**.

## Antes de empezar

:::antes
- Una [atención abierta](cap:expediente#abrir-la-atencion) del paciente.
- Para la cirugía: el [[servicio]] en el catálogo con sus
  [[insumo|insumos]], la plantilla de [consentimiento](cap:consentimientos) y —si el dueño la pide
  antes— el [[presupuesto]].
:::

## El paciente que está adentro

{{captura estancia-ingreso-salida | El bloque de ingreso y salida, arriba de la atención.}}

Arriba de la atención, el sistema lleva la cuenta: **Entró a las…** y cuánto tiempo lleva. Al lado,
dos botones:

| Botón | Cuándo se usa |
|---|---|
| **Marcar la salida** | El paciente se fue. Deja de figurar en la clínica |
| **Se queda en la clínica** | El paciente queda internado. Pide una observación: por qué se queda |
| **Ya no se queda** | Se quita la marca de estancia. Vuelve a contar como alguien que está de paso |

Una vez marcada, la salida se puede **deshacer** con **Deshacer la salida**, si fue un error. El
tiempo no se edita a mano a propósito: un campo editable invitaría a «corregirlo» para que la
estancia dé otro número.

:::pasos
1. En la atención abierta, presione **Se queda en la clínica**.
2. Escriba por qué se queda: «observación», «preparación para cirugía», lo que corresponda.
3. Confirme.
   > El encabezado pasa a decir **En estancia** y el tiempo sigue corriendo. En **Inicio**, el
   > paciente deja de aparecer con la alerta roja de «sin salida registrada».
:::

:::importante
Si el paciente se queda y **nadie lo marca como estancia**, a las seis horas Inicio lo pinta en
rojo con **SIN SALIDA REGISTRADA** y el tiempo que lleva. No es un error del sistema: es la alerta
funcionando. Se apaga marcando la estancia o la salida, según lo que de verdad haya pasado.
:::

**Quién lo ve.** La lista **En la clínica ahora**, en [Inicio](cap:inicio#en-la-clinica-ahora),
muestra a todos los que entraron y todavía no salieron, con dos botones por paciente: **Avisarle al
médico** y **Marcar salida**.

## Una cirugía, de punta a punta

:::pasos
1. **Agende la cirugía** como una [[cita]] de tipo **Cirugía**, que trae sus 90 minutos y reserva
   el quirófano. Ver [Agenda y citas](cap:agenda#agendar-una-cita).
2. **Arme el [[presupuesto]]** y hágaselo llegar al dueño, si quiere saber antes cuánto va a
   costar. Se hace desde la atención, con el botón **Presupuesto**.
3. **Haga firmar el [consentimiento](cap:consentimientos#firmar-un-consentimiento)** —el de
   cirugía, y el de anestesia si corresponde—. Se puede firmar en pantalla o mandarle el enlace al
   dueño si ya se fue.
4. **Abra la atención** con tipo de consulta **Cirugía**.
5. **Marque la estancia** si el paciente se queda internado.
6. **Cargue lo realizado** mientras opera: el servicio de la cirugía, los
   [[producto|productos]] y los [[insumo|insumos]], la anestesia, la medicación.
   > Si el servicio tiene sus insumos cargados en el catálogo, se descuentan solos: no hay que
   > anotar la jeringa.
7. **Escriba el registro**: lo que se encontró, lo que se hizo, el plan posoperatorio y el
   **Control el…**, que se agenda solo al cerrar.
8. **Marque la salida** cuando el paciente se va.
9. **Cierre y firme la atención.**
   > Ahí pasa todo junto: los [[cargo|cargos]] a la [[cuenta]] del cliente, el descuento del
   > inventario, la [[receta]] firmada y la cita de control agendada.
10. **Cobre en caja**, con el presupuesto ya aprobado como referencia.
:::

:::consejo
El orden importa en un punto: **el consentimiento se firma antes**, no después. Es lo único de
esta lista que no se puede recuperar más tarde si algo sale mal.
:::

## Lo que este capítulo no cuenta

El sistema **no tiene una hoja de [[hospitalización]]** —esa planilla por turnos con las constantes, la
fluidoterapia y la medicación horaria— ni un tablero de internados aparte. Lo que hay es lo de
arriba: la atención abierta, la marca de estancia y el reloj corriendo.

Un paciente internado varios días se registra con su atención abierta, y lo que se le va haciendo
se carga en **Lo realizado** a medida que pasa. Queda anotado en `vacios-encontrados.md`.

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Entró hace más de seis horas y no está marcado como estancia.» | El paciente lleva mucho adentro sin que nadie diga qué pasó | **Marcar salida** si ya se fue, o **Se queda en la clínica** si se quedó |
| «Salida registrada.» / «Salida deshecha.» | Confirmación de los dos botones | No es un error |
| «Ya no es una estancia.» | Se quitó la marca de estancia | El paciente vuelve a contar como alguien que está de paso |

## Preguntas frecuentes

**El paciente se queda tres días. ¿Abro una atención por día?**
No. Una atención, abierta, y se le va cargando lo que se le hace. Se cierra cuando se va.

**¿Puedo cobrar algo antes de que se vaya?**
Sí: la [[cuenta]] del cliente se puede cobrar en partes, con [[abono|abonos]]. Lo que no se puede
es cerrar la atención a medias.

**Marqué la salida por error.**
**Deshacer** la devuelve a la clínica.

**¿La estancia se cobra sola?**
No. La internación es un [[servicio]] del catálogo: se carga en **Lo realizado** como cualquier
otra cosa, tantas veces como días correspondan.

:::sedes
La estancia es de la [[atención]], y la atención tiene su sede: el paciente figura internado **en
la sede donde se abrió**, y es la lista de esa sede la que lo muestra.

Los insumos de la cirugía salen de una [[bodega]] de esa sede, y el cobro entra en su caja.
:::

## Relacionado

- [Expediente y atención](cap:expediente)
- [Consentimientos](cap:consentimientos)
- [Agenda y citas](cap:agenda)
- [Presupuestos](cap:presupuestos?)
- [Caja y cobros](cap:caja?)
