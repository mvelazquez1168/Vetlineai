---
id: inventario
titulo: Inventario
icono: inventario
resumen: Qué hay, dónde está, cuánto costó y cuándo se vence.
bajada: El catálogo, las bodegas, cada movimiento que mueve existencia, la toma física y las alertas de lo que hay que pedir o rotar.
origen: sistema
modulo: inventario
---

## Para qué sirve

El inventario contesta cuatro preguntas: **qué hay**, **dónde está**, **cuánto costó** y **cuándo
se vence**. De ahí sale todo lo demás: lo que la [[receta]] puede [[dispensar]], lo que la caja
puede vender, el [[margen]] de cada venta y la lista de lo que hay que pedir.

La regla que ordena todo: **las [[existencia|existencias]] solo se mueven con un movimiento registrado**. No hay
una casilla para «corregir» un número; hay movimientos que suman y movimientos que restan, y
todos quedan.

**Quién lo usa.** Farmacia vive acá. El médico mira existencias; caja vende; el contador consulta.

| Rol | Qué puede hacer |
|---|---|
| Farmacia | Catálogo, movimientos, compras, toma física, precios |
| Administración | Todo, y aprueba los ajustes por encima del umbral |
| Médico | Ver, y mover existencia desde la [[atención]] |
| Caja, contador | Ver |
| Recepción, estética | No lo ven en el menú |

## Antes de empezar

:::antes
- El módulo **inventario** habilitado.
- Las [bodegas creadas](cap:puesta-en-marcha#8-los-productos-y-las-bodegas), con una marcada como
  principal.
- Los productos cargados con su [[presentación]], su [[tipo clínico]], su [[CABYS]] y su
  [[tarifa de IVA]].
:::

## La pantalla

{{captura inventario-catalogo | **Comercial › Inventario › Catálogo**.}}

{{partes
1. **Las cuatro secciones**, arriba: **Catálogo**, **Existencias**, **Toma física** y
   **Compras**, más el contador de **Aprobaciones**.
2. **Las pantallas de la sección** que esté abierta. En Catálogo: **Productos**, **Servicios**,
   **Precios** y **Sin clasificar**, con su contador.
3. **Nuevo producto**.
4. Los cuatro números de arriba: **valor del inventario** a costo, cuántos están **bajo el
   mínimo**, cuántos **vencen en 60 días** y cuántos **ajustes esperan aprobación**.
5. Los filtros: por [[línea de negocio]], por [[bodega]], por mínimo y por vencimiento.
6. La lista, con la existencia de cada producto y cuándo vence su lote más próximo.
}}

### Cómo está organizado

Diez pantallas en **cuatro secciones**, y cada una contesta una pregunta distinta:

| Sección | Qué hay | La pregunta |
|---|---|---|
| **Catálogo** | Productos · Servicios · Precios · Sin clasificar | ¿Qué vende la clínica? |
| **Existencias** | Bodegas · Movimientos · Kárdex · Alertas | ¿Qué hay, dónde, y qué pasó con eso? |
| **Toma física** | Toma física | ¿Lo que dice el sistema es lo que hay? |
| **Compras** | Órdenes de compra · Facturas de proveedores | ¿Qué estoy pidiendo y qué me facturaron? |

:::consejo
**Los contadores viven en su pantalla, no al costado de todo.** «Alertas» y «Sin clasificar»
llevan su número sobre la pantalla que los explica: un contador que vive aparte obliga a recordar
cuál abría cuál.

Las direcciones viejas siguen funcionando: si tenía guardado un enlace a una pestaña, lo lleva a
su lugar nuevo.
:::

:::importante
**Todo el stock se guarda en unidad base.** Un producto que se compra por caja de 20 y se vende
por tableta se guarda en tabletas. Por eso una existencia puede verse como «2 216 241 ml» de
alcohol: son mililitros, no frascos. La [[presentación]] es la que traduce al vender.
:::

## Los movimientos

{{captura inventario-movimientos | **Inventario › Movimientos**: primero qué se registra, después los datos de ese movimiento.}}

La pantalla pregunta primero **qué necesita registrar**, y recién después pide los datos. Son
siete:

| Movimiento | Cuándo |
|---|---|
| **Ajuste positivo** | Hay más de lo que dice el sistema |
| **Ajuste negativo** | Hay menos de lo que dice el sistema |
| **Merma** | Rotura, derrame o pérdida |
| **Consumo interno** | Lo que usa la clínica y no se vende |
| **Traslado entre bodegas** | Sale de una y entra a otra |
| **Baja por vencimiento** | Se venció y no se puede usar |
| **Devolución a proveedor** | Vuelve al proveedor |

:::pasos
1. Entre a **Inventario › Movimientos**.
2. Elija **qué necesita registrar**.
3. Elija el **producto** y la **cantidad**, y escriba el motivo.
   > **El lote lo elige el sistema por vencimiento ([[FEFO]])**. Si no alcanza con uno, reparte
   > entre varios.
4. Registre.
:::

:::importante
Los ajustes por encima del umbral de la clínica **esperan aprobación antes de mover nada**, y la
pantalla lo avisa antes de enviarlos. Mientras tanto la existencia no cambia.
:::

:::consejo
Elegir bien el movimiento no es burocracia: **la merma y el vencimiento se reportan aparte** de
los ajustes. Registrar una rotura como «ajuste negativo» la esconde del reporte de mermas, que es
justamente el número que dice cuánto se está perdiendo.
:::

## El kárdex

{{captura inventario-kardex | **Inventario › Kardex**.}}

El [[kárdex]] es **todos los movimientos**, de todos los productos, en orden: entradas, salidas,
traslados y ajustes aplicados. Se filtra por tipo y por producto, y se **exporta**.

Los tipos que aparecen: inventario inicial, compra, devolución de cliente, ajuste positivo,
traslado entrante, venta, atención, consumo interno, merma, vencimiento, ajuste negativo, traslado
saliente, premio entregado y devolución a proveedor.

:::consejo
Es la pantalla a la que hay que ir cuando «faltan tres frascos». El kárdex dice **quién** los
movió, **cuándo** y **por qué**, y con qué existencia quedó cada movimiento.
:::

## La toma física

{{captura inventario-toma-fisica | **Inventario › Toma física**: abrir un conteo.}}

:::pasos
1. Entre a **Inventario › Toma física** y elija la **bodega**.
2. Elija el tipo de conteo:
   - **Toma inicial de la bodega** — la que fija la existencia de partida. **Se usa una sola vez
     por bodega.**
   - **Contar un grupo** — lo normal: «hoy, farmacia». Se agrupa por [[línea de negocio]], por
     categoría, o **solo los controlados**.
   - **Conteo total** — contar todo de una vez.
3. Escriba **por qué se hace** y abra el conteo.
   > **Al abrirlo se congela la existencia de la bodega, lote por lote.** Eso es lo que después se
   > compara con lo contado.
4. Cuente y cargue lo contado.
5. Cierre el conteo. Las diferencias se aplican como ajustes.
:::

:::importante
La **toma inicial** es distinta de las demás: sus diferencias **no son mermas** —se anotan con el
motivo «toma inicial», aparte del reporte de mermas—, y por eso puede arrancar de existencias en
cero o en negativo sin ensuciar los números del mes.
:::

:::consejo
«Lo que queda afuera no se toca.» Un conteo por grupo deja constancia de **qué abarcó**, así que
seis meses después se sabe qué se contó y qué no.
:::

El **conteo cíclico (ABC)** está deshabilitado a propósito: la clasificación ABC se calcula con la
rotación, y sin ella «contar los A» no significaría nada.

## Las alertas

{{captura inventario-alertas | **Inventario › Alertas**: lo que hay que atender hoy.}}

Seis listas, y cada una dice **qué significa** y **qué hacer**:

| Alerta | Qué significa |
|---|---|
| **Lotes vencidos con existencia** | No se pueden vender ni aplicar. Hay que darlos de baja por vencimiento |
| **Envases abiertos vencidos** | El [[lote]] puede estar en fecha; el **envase** no |
| **Bajo el mínimo** | Hay menos de lo que la clínica definió. **Ya es tarde para pedir** |
| **En punto de reorden** | Todavía alcanza, pero **es el momento de pedir** |
| **Vencen en 30 / 60 / 90 días** | Lotes a rotar. Los de 60 **incluyen** los de 30, y los de 90 incluyen a los dos |

:::consejo
«Bajo el mínimo» y «en punto de reorden» no son lo mismo y conviene no confundirlos: el primero es
que **ya es tarde**, el segundo es que **es el momento**. Una clínica que solo mira el primero
siempre compra tarde.
:::

## Los productos sin clasificar

{{captura inventario-sin-clasificar | **Inventario › Sin clasificar**, con la clasificación en bloque.}}

El [[tipo clínico]] decide **en qué acción de la atención aparece cada producto**: las vacunas en
«Vacuna», los antiparasitarios en «Desparasitación», los medicamentos en la receta.

Los que no lo tienen **se pueden usar igual** —el buscador los muestra con la etiqueta «sin
clasificar»—, pero clasificarlos hace que el médico los encuentre primero.

:::pasos
1. Entre a **Inventario › Sin clasificar**.
2. Use **Marcar sugeridos: vacuna / antiparasitario / medicamento / insumo / otro**.
   > El sistema propone por el nombre: al lado de cada producto dice **QUIZÁ MEDICAMENTO**,
   > **QUIZÁ ANTIPARASITARIO**, **QUIZÁ OTRO**…
3. Revise lo elegido y presione **Clasificar los elegidos como**.
   > **Solo escribe los que no tienen tipo: no pisa lo que alguien ya clasificó a mano.**
:::

## Las listas de precio

{{captura inventario-precios | **Inventario › Precios**.}}

«El precio base vive en el producto y el servicio. Una [[lista de precios]] lo **reemplaza** para
los ítems que carga, mientras está vigente.»

Cada lista tiene su **código**, su **vigencia** y cuántos ítems cubre: «2 de 915 ítems con precio
propio». La tabla muestra **todo lo vendible**, no solo lo que la lista cubre: **un campo vacío
significa que ese ítem se cobra al precio base**.

**Actualizar por porcentaje** sube o baja en bloque.

## La receta de insumos de un servicio

{{captura inventario-receta-insumos | La receta de insumos de una castración, con su costo y su margen.}}

Cada servicio puede declarar **qué consume cada vez que se realiza**: «Lo que el servicio consume
cada vez que se realiza. **La atención lo va a descargar sola**».

Cada línea trae el producto, su [[presentación]], la cantidad, el **costo unitario** y el **costo
de la línea**. Abajo, los tres números juntos:

| Número | Qué es |
|---|---|
| **Costo de la receta** | La suma de los insumos |
| **Precio del servicio** | Lo que se cobra |
| **Margen** | La diferencia, con su porcentaje |

:::importante
**Un insumo sin costo no vale cero.** Cuando falta alguno, la línea lo dice —«sin costo»— y hay
que saber que entonces **el costo de abajo está por debajo del real y el margen por encima**.
Presentarlo como el costo completo sería mentir sobre el margen, que es justo el número por el
que se mira esta pantalla.
:::

:::consejo
La lista de servicios tiene una columna **Costo de insumos**: un servicio en ₡0,00 es un servicio
**sin receta cargada**, no uno que no consume nada.
:::

## Existencias por producto

{{captura inventario-existencias-por-producto | **Inventario › Existencias**: cuánto queda, en qué lote y dónde.}}

Contesta la pregunta de mostrador: **«¿cuánto me queda de esto y dónde está?»**, con el detalle
por [[lote]] y por [[bodega]].

## Tres cosas del inventario que conviene saber

| Qué | Por qué importa |
|---|---|
| **El [[kárdex]] lleva [[saldo]]** | Cada movimiento dice con cuánto quedó el producto, así que se puede seguir de dónde salió una diferencia sin sumar a mano |
| **Una lista de precios no puede bajar del costo** | El sistema lo rechaza: una lista con convenio no es una forma de vender por debajo de lo que costó |
| **Si falta en una bodega y sobra en otra, no se compra: se traslada** | La orden sugerida lo dice, y ofrece el traslado en vez de pedirle al proveedor algo que la clínica ya tiene |

:::consejo
El kárdex muestra **hasta 500 movimientos** y lo avisa cuando se corta: «acote el período o
exporte». La exportación llega hasta 20 000 filas, y también avisa si se corta.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Los ajustes por encima del umbral de la clínica esperan aprobación antes de mover nada» | El ajuste pasa el umbral | Lo aprueba un administrador en **Caja › Aprobaciones** |
| **SIN CLASIFICAR** al lado de un producto | No tiene [[tipo clínico]] | Clasifíquelo, en bloque o en su ficha |
| «Ninguno de estos productos tiene categoría cargada, así que el filtro por categoría no ayuda acá» | La migración no trajo categorías | Busque por nombre |
| El conteo cíclico aparece deshabilitado | La clasificación ABC necesita la rotación, que llega con los dashboards | Use el conteo por grupo |
| Una existencia en negativo | Se vendió o se aplicó más de lo que el sistema tenía cargado | Se corrige con una **toma física**, no con un ajuste suelto |

## Preguntas frecuentes

**¿Por qué no puedo editar la existencia a mano?**
Porque entonces el [[kárdex]] dejaría de explicar cómo se llegó al número. Todo se mueve con un
movimiento, y todos quedan.

**El sistema eligió un lote y yo usé otro.**
El [[FEFO]] es la propuesta, no una obligación: el lote se puede cambiar donde el movimiento lo
pide.

**¿Cuándo uso una toma física y cuándo un ajuste?**
El ajuste es para una diferencia puntual y explicada. La toma física es para **contar**: congela,
compara y aplica todo junto.

**¿El alimento y los accesorios van en inventario?**
Sí, con su [[línea de negocio]] —pet shop— y su [[tipo clínico]] «otro».

**¿Qué pasa si vendo algo sin existencia?**
Queda en negativo y aparece en las alertas. El sistema no lo bloquea: una venta real no se detiene
porque el dato esté viejo.

:::sedes
Las [[bodega|bodegas]] son **de cada sede**, y la existencia, los movimientos, el [[kárdex]] y las
alertas de mínimo se miran **por la sede activa**. Con el permiso de ver todas las sedes hay una
vista consolidada.

Los **traslados entre bodegas de distintas sedes** llevan salida y entrada ligadas, con un estado
**en tránsito** hasta que la sede destino recibe: la mercadería no está en dos lugares a la vez ni
desaparece en el camino.

Una sede puede tener una **bodega central** desde la que se surte a las demás, y sus parámetros de
inventario —mínimos, puntos de reorden— pueden ser propios, con los de la clínica como valor por
omisión.
:::

## Relacionado

- [Compras y proveedores](cap:compras?)
- [Medicamentos controlados](cap:controlados?)
- [Caja y cobros](cap:caja)
- [Receta y validación con IA](cap:receta)
- [Puesta en marcha](cap:puesta-en-marcha#8-los-productos-y-las-bodegas)
- [Varias sucursales](cap:sucursales)
