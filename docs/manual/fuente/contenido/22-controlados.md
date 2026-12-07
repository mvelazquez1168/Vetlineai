---
id: controlados
titulo: Medicamentos controlados
icono: candado
resumen: El libro que la ley exige: cada entrada, cada dosis y cada desecho, encadenados y sin huecos.
bajada: Las sustancias, el resguardo, el libro de control, los frascos abiertos, la dispensa con formulario y el arqueo.
origen: sistema
modulo: inventario
---

## Para qué sirve

Un [[medicamento controlado]] es el que la ley obliga a llevar en un libro aparte: cada miligramo
que entra, cada dosis que se administra y cada resto que se desecha, con quién lo hizo y quién lo
presenció.

Lo que distingue a este módulo del [[inventario]] común es que **el libro no se edita**. Cada
asiento se encadena con el anterior, y el sistema lo verifica: si alguien hubiera borrado o
cambiado una línea, la cadena se rompería y la pantalla lo diría.

**Quién lo usa.** Farmacia y los médicos. El regente responde por el resguardo.

| Rol | Qué puede hacer |
|---|---|
| Médico | Prescribir, administrar, ser testigo |
| Farmacia | Recibir, dispensar, ver el libro |
| Administración | Todo: configurar, ajustar, arquear, verificar sustancias |
| El resto | No lo ven en el menú |

## Antes de empezar

:::antes
- El módulo **inventario** habilitado.
- Las [[sustancia controlada|sustancias controladas]] cargadas y **verificadas con la
  autoridad**.
- Los productos del catálogo **asociados a su sustancia**: un producto es controlado cuando se le
  asigna una.
- El **resguardo** —dónde se guardan— y el **responsable** declarados.
:::

## Las sustancias y el resguardo

{{captura controlados-sustancias | **Controlados › Sustancias y resguardo**.}}

La pantalla trae un aviso que conviene tomar en serio: **«Esta lista hay que verificarla con la
autoridad»**. El sistema propone las sustancias de la lista del país y la clínica agrega las que
falten, pero **la lista legal la confirma la clínica, no el sistema**.

:::pasos
1. Entre a **Inventario › Medicamentos controlados › Sustancias y resguardo**.
2. Revise la lista y **verifique** cada sustancia contra la lista oficial de su país.
3. Agregue las que falten y edite las que correspondan.
4. Declare el **resguardo** —dónde se guardan bajo llave— y el **responsable**.
5. En el catálogo, **asigne su sustancia** a cada producto controlado.
   > Desde ese momento, ese producto entra al libro en cada movimiento.
:::

:::importante
El libro se lleva **por sustancia**, no por marca. «Ketamina» es la sustancia; «Ketalar 50 mg/ml»
es el producto que la contiene. Dos marcas de la misma sustancia suman en el mismo libro.
:::

## El libro de control

{{captura controlados-libro | **Controlados › Libro de control**: los saldos de hoy y los asientos.}}

Arriba, dos cosas:

- **Libro íntegro · N asientos** — «Cada asiento encadena con el anterior: nadie lo editó ni le
  quitó una línea».
- **[[saldo|Saldos]] de hoy** — lo que el libro dice que hay, **por producto y por lote**.

Debajo, los asientos, con todo lo que la ley pide en cada uno:

| Columna | Qué guarda |
|---|---|
| Fecha y hora | Cuándo |
| Producto y **lote** | Qué, y de qué [[lote]] |
| Movimiento | Entrada, Administración, Entrega, Desecho, Ajuste, [[Arqueo]] |
| Cantidad y **saldo** | Cuánto, y con cuánto quedó |
| **Responsable** | Quién lo hizo |
| **Testigo** | Quién lo presenció |
| Paciente | A quién se le administró |
| Formulario | El número del formulario oficial, cuando corresponde |

Se filtra por fecha y por tipo de movimiento, y se **descarga en PDF y en Excel**, que es lo que
se presenta en una inspección.

:::importante
**El libro solo se agrega.** Un error no se corrige editando el asiento: se corrige con un
**ajuste**, que queda como un asiento más, con su motivo y su testigo. Los dos quedan a la vista.
:::

## Los movimientos del libro

| Movimiento | Cuándo se escribe |
|---|---|
| **Entrada** | Llega una compra de un producto controlado. Lo escribe la recepción de la compra, por el mismo camino que cualquier mercadería |
| **Administración** | Se le aplica una dosis a un paciente, desde la [[atención]] |
| **Entrega** | Se le dispensa al cliente, con el formulario oficial |
| **Desecho** | El resto del frasco que no se usó |
| **Ajuste** | Una corrección, con su motivo y su testigo |
| **Arqueo** | El conteo físico contra el libro |

:::consejo
No hay que acordarse de escribir en el libro: **se escribe solo**. Recibir la compra, administrar
en la atención o dispensar en la receta dejan su asiento por el mismo camino que usan los
productos comunes.
:::

## Los frascos abiertos

Un frasco de 10 ml del que se sacan 0,5 ml por paciente no se consume de una vez. El sistema lleva
cada **[[envase abierto]]**: cuánto queda adentro y cuándo vence **ya abierto**, que suele ser
mucho antes que la fecha del envase.

La pestaña **Frascos abiertos** los lista, y los que pasaron su
[[vencimiento efectivo]] aparecen además en las
[alertas de inventario](cap:inventario#las-alertas): «El [[lote]] puede estar en fecha; el envase
no».

Lo que sobra al terminar se registra como **Desecho**, con testigo.

## Dispensar con formulario

Cuando el medicamento se le entrega al cliente —no se administra en la clínica— la entrega va con
el **formulario oficial**:

:::pasos
1. En la [[receta]] de la atención, marque la línea como **dispensada**.
2. El sistema pide el **número del formulario** y el **testigo**.
3. Al cerrar la atención, el asiento de **Entrega** entra al libro con el paciente, el
   responsable, el testigo y el número de formulario.
:::

La pestaña **Por entregar** junta lo recetado que todavía no se entregó.

## El arqueo

{{captura controlados-arqueos | **Controlados › Arqueos**.}}

El arqueo compara **lo que el libro dice** con **lo que hay en el resguardo**. La pantalla lleva
la cuenta sola: «Se arquea cada 30 días. Último: 5 dic 2026 · próximo: 3 ene 2027».

:::pasos
1. Entre a **Controlados › Arqueos** y abra uno nuevo.
2. Cuente **producto por producto y lote por lote**, con un **testigo** presente.
3. Cargue lo contado.
   > El sistema muestra el saldo del libro, lo contado y la diferencia.
4. Justifique cada diferencia y cierre el arqueo.
   > Cada diferencia deja su **ajuste** en el libro, con el motivo y el testigo.
:::

:::importante
Un arqueo con diferencias **no se puede cerrar sin justificarlas**, y la diferencia queda avisada
en la pantalla hasta que alguien la revise: «El último arqueo cerró con 1 diferencia(s)». Es lo
que convierte el arqueo en un control y no en un trámite.
:::

## Las alertas y los reportes

El módulo avisa por su cuenta cuando:

- un **arqueo está vencido** —pasaron los días que la clínica configuró—;
- un **envase abierto** pasó su vencimiento efectivo;
- un arqueo **cerró con diferencias** sin revisar;
- un **desecho** quedó pendiente de registrar.

Los reportes salen en el formato que pide la autoridad, por período y por sustancia, desde el
mismo libro.

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Libro íntegro · N asientos» | La cadena verifica: nadie editó ni quitó nada | No es un error; es la comprobación |
| «El último arqueo cerró con N diferencia(s)» | Hubo diferencias y falta revisarlas | **Controlados › Arqueos**, revise la justificación |
| «Esta lista hay que verificarla con la autoridad» | La lista de sustancias viene propuesta, no certificada | Confírmela contra la lista oficial de su país |
| No se puede cerrar el arqueo | Hay diferencias sin justificar | Escriba el motivo de cada una |
| El producto no aparece en el libro | No tiene sustancia asignada | Asígnesela en el catálogo |

## Preguntas frecuentes

**¿Puedo corregir un asiento mal cargado?**
No se edita. Se corrige con un **ajuste**, que queda como un asiento más con su motivo y su
testigo. Los dos se ven.

**¿Hace falta testigo siempre?**
Para los desechos, los ajustes y los arqueos, sí. Para una administración a un paciente, queda
registrado el responsable.

**Se me rompió una ampolla.**
Es un **desecho**, con testigo. No es una merma común: el libro lo pide aparte.

**¿Qué presento en una inspección?**
El libro, descargado en PDF, del período que le pidan, más los arqueos de ese período.

**Dos marcas distintas de la misma sustancia, ¿llevan libros separados?**
No. El libro es **por sustancia**: las dos suman en el mismo.

:::sedes
La configuración, el **resguardo**, el **responsable** y el **libro** son **de cada sede**: cada
local guarda lo suyo bajo llave y responde por su propio libro, que es lo que la ley mira por
establecimiento.

Los saldos, los arqueos y los frascos abiertos se llevan por sede, y la cadena de cada libro es
independiente.
:::

## Relacionado

- [Inventario](cap:inventario)
- [Compras y proveedores](cap:compras)
- [Receta y validación con IA](cap:receta)
- [Expediente y atención](cap:expediente)
- [Varias sucursales](cap:sucursales)
