---
id: preventivos
titulo: Vacunas y desparasitaciones
icono: paciente
resumen: Aplicar, cargar lo de antes, saber cuándo toca la próxima y avisarle al dueño.
bajada: Lo preventivo se registra dentro de la atención, fija solo la próxima fecha y de ahí salen el carné y el recordatorio al dueño.
origen: sistema
modulo: expediente
---

## Para qué sirve

Es la parte del [[expediente]] que mira hacia adelante. Cada [[vacuna]] y cada
[[desparasitación]] que se aplica deja dos cosas: el registro de lo que se hizo —con su
[[lote]], que es lo que va en la cartilla— y **cuándo toca la próxima**, que el sistema calcula
con el [[protocolo preventivo]] de la especie.

De esa próxima fecha salen después el [[recordatorio]] al dueño, la tarjeta **Vacunas por vencer**
de Inicio y la lista de **Por recuperar** del CRM. Por eso conviene registrarlo bien: es lo que
hace que el cliente vuelva.

**Quién lo usa.** El médico aplica; recepción y el resto leen el carné y lo mandan.

## Antes de empezar

:::antes
- Una [atención abierta](cap:expediente#abrir-la-atencion): **lo preventivo se registra adentro de
  la atención**, no desde la pestaña del paciente.
- La vacuna o el antiparasitario [en el catálogo](cap:puesta-en-marcha#8-los-productos-y-las-bodegas),
  **con su [[tipo clínico]]**: es lo que hace que aparezcan acá y no la bolsa de alimento.
- Al menos un [[lote]] cargado de esa vacuna. **El lote es obligatorio.**
- Los [[protocolo preventivo|protocolos preventivos]] de la clínica, si quiere cambiar los que
  vienen de fábrica.
:::

## Aplicar una vacuna

{{captura preventivos-panel-vacuna | El panel **Aplicar una vacuna**, ya elegida la vacuna.}}

:::pasos
1. Con la atención abierta, presione {{tecla Alt+V}} o el botón **Vacuna**.
2. Busque la vacuna por nombre, código, principio activo o código de barras.
   > Desde dos letras. **También sirve el lector de código de barras: apunte y dispare.** Los
   > productos sin [[tipo clínico]] aparecen igual, marcados **SIN CLASIFICAR**.
3. Elija la vacuna.
4. Revise el **Nombre en la cartilla**.
   > Es el nombre que va a leer el dueño en el carné, que no tiene por qué ser el del catálogo.
5. Elija el **Lote**.
   > Cada lote muestra su vencimiento y uno viene marcado **sugerido**: es el que vence primero
   > ([[FEFO]]). Se puede elegir otro.
6. Revise la **Cantidad** y la fecha **Próxima**.
   > La próxima viene **sugerida por el protocolo de la especie** y se puede cambiar.
7. **Registrar**.
:::

:::importante
**El lote es obligatorio y no es un capricho.** Es lo que va en la cartilla de vacunación, y es por
donde se rastrea un producto si el laboratorio retira un lote del mercado.
:::

**Qué pasa en el resto del sistema.** Al cerrar la atención: la vacuna queda en la pestaña
**Vacunas** del paciente, su [[cargo]] pasa a la [[cuenta]] del cliente, la dosis descuenta
[[existencia]] del lote elegido, y la fecha **Próxima** entra en el calendario de preventivos de
donde sale el [[recordatorio]].

## Registrar una desparasitación

{{captura preventivos-panel-desparasitacion | El panel **Registrar una desparasitación**.}}

Es el mismo camino con {{tecla Alt+D}}. El buscador trae los antiparasitarios —y los sin
clasificar— con su principio activo a la vista: «Desparasitante interno (praziquantel) — Tableta ·
33 en existencia · ₡4 500,00 · FARM-002 · praziquantel 50 mg».

## Cargar lo que se aplicó antes

{{captura preventivos-historico | **Registrar una vacuna histórica**.}}

Cuando el dueño llega con la cartilla de otra clínica, o con lo que se aplicó antes de usar el
sistema, se carga como **histórico**:

:::pasos
1. Entre a la pestaña **Vacunas** (o **Desparasitaciones**) del paciente.
2. Presione **Registrar histórico**.
   > El panel lo aclara: «Algo aplicado antes de usar el sistema, o en otro lugar. **No genera
   > cargo ni mueve el inventario: acá no se aplicó nada.**»
3. Elija qué se aplicó, la fecha y, si la tiene, el lote.
4. **Registrar**.
:::

:::importante
Un [[preventivo histórico]] **no se cobra y no descuenta [[existencia]]**. Sirve para que el
expediente esté completo y para que la próxima fecha se calcule bien. Si lo carga como una
aplicación normal, le va a cobrar al cliente algo que no se le hizo acá y le va a descontar al
inventario un frasco que nunca se abrió.
:::

## El carné y los avisos

{{captura preventivos-pestana-vacunas | La pestaña **Vacunas** del paciente.}}

La pestaña **no registra**: lo dice de entrada —«Para registrar una vacuna, vaya a la atención:
Vacuna (Alt+V)»— y ofrece lo que sí se hace desde acá:

| Botón | Qué hace |
|---|---|
| **Registrar histórico** | Cargar algo aplicado antes o en otro lugar |
| **Certificado de vacunas** | Genera el carné en PDF, con lo aplicado y lo que viene |
| **Enviárselo al cliente** | Se lo manda por correo |
| **Ir a la atención abierta** | Lleva a la atención en curso, que es donde se registra |

El bloque **Para la app del cliente** explica qué parte de esto ve el dueño en su teléfono.

## Estados de un preventivo

| Estado | Qué significa |
|---|---|
| **Al día** | La próxima fecha todavía no llegó |
| **Por vencer** | Vence dentro de 30 días. Es lo que cuenta la tarjeta de Inicio |
| **Vencido** | Pasó la fecha y no se aplicó |
| **Sin registro** | Nunca se registró esa serie en este paciente. **No quiere decir que no se le aplicó**: quiere decir que acá no está |

:::consejo
**Sin registro** y **Vencido** no son lo mismo, y conviene no tratarlos igual al llamar al cliente.
Un «sin registro» suele ser un paciente migrado de otro sistema: lo que corresponde es pedirle la
cartilla y cargarla como histórico.
:::

## Vacunas por vencer

{{captura preventivos-vacunas-por-vencer | **Pacientes › Vacunas por vencer**, con sus tres estados de revisión.}}

{{partes
1. **Se van a avisar**: las que generan recordatorio.
2. **Por revisar**: «vencidas hace más de 90 días».
3. **Fuera de la lista**: las que no generan ningún aviso.
4. **Los filtros**: por estado de la vacuna, por estado de revisión, por especie y «solo clientes
   que vinieron este año».
}}

«Lo que vence en los próximos 30 días y lo que ya venció.»

:::importante
**Lo vencido hace más de 90 días necesita que alguien lo revise antes de que se le avise al
dueño.** Una vacuna vencida hace dos años puede ser un paciente que se mudó, que falleció o que
se vacuna en otro lado: escribirle al dueño sin mirar es la forma más rápida de quedar mal.

Por eso cada fila dice si está **aceptada a mano**, **aceptada por omisión** o **por revisar**, y
**Quitar** la saca de la lista.
:::

:::consejo
El contador de Inicio lleva **a esta lista y no al fichero entero**: el número de arriba y lo que
se abre son lo mismo.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Para registrar una vacuna, vaya a la atención: Vacuna (Alt+V).» | Está en la pestaña del paciente, que solo muestra | Abra la atención. **Ir a la atención abierta** lleva directo |
| «Lote (obligatorio)» sin ninguno en la lista | La vacuna no tiene lotes cargados en inventario | Reciba la compra con su lote y su vencimiento, o cárguelo en el inventario |
| **SIN CLASIFICAR** al lado de un producto | Ese producto no tiene [[tipo clínico]] | Se lo pone en el catálogo. Mientras tanto aparece igual y se puede elegir |
| «No genera cargo ni mueve el inventario: acá no se aplicó nada.» | Está en el formulario de histórico | No es un error: es la diferencia entre un histórico y una aplicación |

## Preguntas frecuentes

**¿Puedo cambiar la fecha de la próxima que sugiere el sistema?**
Sí. La sugiere el [[protocolo preventivo]] de la especie y se puede cambiar en cada aplicación.

**El dueño perdió el carné.**
**Certificado de vacunas** lo vuelve a generar, y **Enviárselo al cliente** se lo manda por correo.

**¿Por qué una vacuna que apliqué no sale en la cartilla?**
Porque la atención todavía está en borrador. Se firma al cerrarla.

**Apliqué media dosis.**
Cámbielo en **Cantidad** antes de registrar: lo que descuenta del inventario es lo que diga ahí.

**El paciente falleció y el dueño sigue recibiendo recordatorios.**
No debería: un paciente marcado como fallecido deja de generar **todos** los avisos. Si llega
alguno, el estado de la ficha no está puesto.

:::sedes
La dosis descuenta [[existencia]] de una [[bodega]] **de la sede donde se aplicó**, y el
[[cargo]] se cobra en la caja de esa sede.

El carné del paciente y las próximas fechas son **de la clínica**: una mascota vacunada en una
sede y desparasitada en otra tiene un solo carné, y el [[recordatorio]] sale una sola vez, firmado
con la dirección y el teléfono de la sede de su última visita.
:::

## Relacionado

- [Expediente y atención](cap:expediente)
- [Receta y validación con IA](cap:receta)
- [Clientes y pacientes](cap:pacientes)
- [Recordatorios y envíos](cap:envios?)
- [Inventario](cap:inventario?)
