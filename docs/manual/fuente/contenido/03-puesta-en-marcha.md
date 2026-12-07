---
id: puesta-en-marcha
titulo: Puesta en marcha de una clínica, en orden
icono: lista
resumen: Lo que hay que configurar antes de operar, en el orden en que conviene hacerlo y qué deja de funcionar si se salta un paso.
bajada: Una clínica recién abierta tiene que configurar diez cosas antes de atender. Están en orden y cada una dice qué deja de funcionar si se la saltan.
origen: sistema
---

## Cómo usar este capítulo

Los pasos están **en el orden en que conviene hacerlos**: cada uno se apoya en el anterior. No hace
falta terminarlos todos el mismo día, pero sí saber qué queda cojo mientras tanto, y eso es lo que
dice la columna final de cada paso.

Todo lo de este capítulo lo hace **quien administra la clínica**. El resto del equipo no ve estas
pantallas.

:::consejo
Si prefiere una lista corta para ir tachando, esta es:

1. Datos de la clínica · 2. Apariencia · 3. Personal y roles · 4. Horario de atención ·
5. Salas y equipos · 6. Tipos de cita · 7. Servicios y precios · 8. Productos y bodegas ·
9. Emisor de facturación y [[CABYS]] · 10. Caja · 11. Políticas · 12. Avisos a los clientes.
:::

## 1 · Los datos de la clínica

**Dónde:** **Administración › Clínica › Datos**.

{{captura puesta-clinica-datos | **Administración › Clínica › Datos**: el nombre, el contacto, la zona horaria y la numeración de casos.}}

:::pasos
1. Entre a **Administración › Clínica › Datos**.
2. Complete **Nombre de la clínica**, **Ciudad**, **Idioma principal** y **Zona horaria**.
   > El país no se toca: se fija en el registro, y para cambiarlo hay que escribirle al soporte.
3. Complete **Contacto**: teléfono, correo y dirección.
4. Si viene de otro sistema y quiere seguir su numeración de casos, escriba desde qué número
   seguir en **El próximo caso será…** y presione **Aplicar**.
   > La numeración **solo va hacia adelante**: no se puede retroceder sobre casos ya emitidos.
5. **Guardar Cambios**.
:::

**Si se salta este paso:** la zona horaria decide qué día es «hoy» para toda la clínica —el cierre
de caja, los recordatorios, los reportes—. Con la zona equivocada, a partir de las seis de la tarde
el sistema empieza a contar el día siguiente. El resto de los datos sale en los correos a los
clientes y en los documentos.

## 2 · La apariencia

**Dónde:** **Administración › Clínica › Apariencia**.

El logo y el color con los que todo el equipo ve el sistema, y que además salen en los correos y
los documentos que reciben los clientes.

**Si se salta este paso:** no se rompe nada. Los correos salen con el nombre de la clínica y sin
logo.

## 3 · El personal y sus roles

**Dónde:** **Administración › Personas**.

{{captura puesta-personas | **Administración › Personas**, con sus tres pestañas.}}

La pantalla tiene tres pestañas: **Personal** (quién trabaja), **Invitaciones** (a quién se invitó
y todavía no entró) y **Roles y permisos** (qué puede hacer cada [[rol]]).

:::pasos
1. Entre a **Administración › Personas › Personal** y use **Invitar**.
2. Escriba el **nombre** y el **correo** de la persona y elija su [[rol]] o sus roles.
   > La persona recibe un correo con un enlace. Ella misma elige su contraseña: nadie se la
   > escribe. Hasta que la acepte, la invitación figura en **Invitaciones**.
3. Si invita a un médico, el sistema le va a pedir el **número de colegiatura** cuando acepte.
4. Para un médico, asígnele además sus **Agentes de IA** desde su ficha.
   > Un médico sin agentes entra al sistema, pero su **Área de trabajo** solo muestra el aviso de
   > que todavía no tiene ninguno.
:::

**Si se salta este paso:** solo quien registró la clínica puede entrar. Nadie más tiene usuario, y
una clínica con un solo usuario no deja rastro de quién hizo cada cosa.

:::importante
Cada médico ocupa un **cupo** del plan de la clínica. Si no quedan cupos, la invitación no se crea
y el sistema lo dice. Los cupos se ven en **Administración › Plan y suscripción**.
:::

## 4 · El horario de atención

**Dónde:** **Administración › Clínica › Agenda › Horario**.

{{captura puesta-horario | El horario, día por día, con sus tramos.}}

:::pasos
1. Entre a **Administración › Clínica › Agenda**.
2. Para cada día, escriba la hora de apertura y la de cierre. Un día sin horas queda **Cerrado**.
3. Si cierra al mediodía, use **+ Otro tramo** y cargue los dos: mañana y tarde.
4. En **Feriados y bloqueos** cargue los días en que no se atiende.
:::

**Si se salta este paso:** la [[agenda]] no sabe cuándo la clínica está abierta y deja agendar a
cualquier hora. Una [[cita]] tiene que **empezar y terminar dentro de un tramo**: con cierre a las
17:00, una de 30 minutos a las 16:50 no entra y una a las 16:30 sí.

## 5 · Las salas y los equipos

**Dónde:** **Administración › Clínica › Salas y equipos**.

Cargue cada [[sala]] —Consultorio 1, Consultorio 2, Quirófano— y los equipos que se reservan junto
con la cita, como el de rayos X.

**Si se salta este paso:** la agenda no puede avisar que dos citas se pisan en el mismo espacio, y
la vista por sala queda vacía.

## 6 · Los tipos de cita

**Dónde:** **Administración › Clínica › Agenda › Tipos de cita**.

Cada tipo —consulta, vacunación, control, cirugía, baño— trae su **duración** y su **color**, y
puede quedar ligado a un servicio del catálogo.

**Si se salta este paso:** todas las citas duran lo mismo y la agenda del día se lee peor.

## 7 · Los servicios y sus precios

**Dónde:** **Inventario › Servicios**.

Un [[servicio]] es lo que la clínica hace y cobra: la consulta, la radiografía, el baño. Cada uno
necesita **nombre**, **precio**, **[[línea de negocio]]** y, para poder facturarlo, su código
[[CABYS]] y su [[tarifa de IVA]].

A un servicio se le pueden cargar sus **[[insumo|insumos]]**: los productos que consume cada vez
que se hace. Así una vacunación descuenta la jeringa sin que nadie la anote.

**Si se salta este paso:** no hay nada que cobrar. La caja permite cargar una línea escrita a mano,
pero ese camino es para la excepción, no para el día a día: sin catálogo no hay precios
consistentes, ni margen, ni reportes por servicio.

## 8 · Los productos y las bodegas

**Dónde:** **Inventario › Bodegas** y **Inventario › Catálogo**.

{{captura puesta-bodegas | **Inventario › Bodegas**: dónde está guardado cada producto.}}

:::pasos
1. Entre a **Inventario › Bodegas** y cree sus [[bodega|bodegas]].
   > El **código** es corto porque es con lo que se elige la bodega al mover existencias:
   > `FARM`, `QUIR`. Una queda marcada como **PRINCIPAL**: ahí va todo movimiento que no elija otra.
2. Entre a **Inventario › Catálogo** y cargue los [[producto|productos]]: nombre,
   [[presentación]], precio, [[tipo clínico]], CABYS y tarifa de [[IVA]].
3. Cargue las existencias iniciales con una **toma física** (**Inventario › Toma física**), no con
   un ajuste producto por producto.
:::

**Si se salta este paso:** no se puede recetar ni dispensar desde el expediente, los servicios no
pueden descontar insumos, y la caja no tiene productos que vender.

:::consejo
El **[[tipo clínico]]** —vacuna, antiparasitario, medicamento, insumo u otro— es lo que hace que la
acción «Vacuna» de una atención muestre vacunas y no bolsas de alimento. Es distinto de la
categoría, que cada clínica nombra a su gusto.
:::

## 9 · El emisor de facturación y los CABYS

**Dónde:** **Facturación electrónica › Emisor y credenciales**.

Este paso es el más largo y el único que depende de un tercero: Hacienda. La pantalla lleva su
propia lista de verificación, **¿Se puede facturar ya?**, con diez puntos y cuántos faltan.

{{captura puesta-emisor | **¿Se puede facturar ya?**: la lista que el sistema lleva solo, con lo que falta y cómo se resuelve.}}

:::pasos
1. Complete los **Datos fiscales**: tipo y número de identificación, razón social, nombre
   comercial, actividad económica de seis dígitos y correo.
   > Tienen que **coincidir con lo inscrito en el ATV**. Si no coinciden, Hacienda rechaza el
   > comprobante.
2. Cargue las **actividades económicas** que la clínica tenga inscritas y marque la predeterminada.
   > Un comprobante declara **una sola** actividad. Si la clínica tiene dos —servicios veterinarios
   > y venta de productos—, acá se cargan las dos y se dice cuál le toca a cada línea de negocio.
3. Complete la **ubicación** (provincia, cantón, distrito, barrio y otras señas) y el teléfono.
4. En **Numeración y ambiente**, deje **Sucursal** `001` y **Terminal** `00001` si tiene un solo
   local, y elija el **ambiente**: pruebas mientras se prueba, producción cuando se facture de
   verdad.
5. Cargue las **credenciales de Hacienda**: el usuario y la contraseña que Hacienda entrega para que los sistemas se conecten —se generan en el
   ATV y llegan al buzón electrónico— y la **llave criptográfica .p12** con su PIN.
   > Lo que se carga queda cifrado y **no se puede volver a ver**. Si se pierde, se carga de nuevo.
   > La llave tiene que ser RSA de 2048 o 4096 bits; si no, se avisa al cargarla.
6. Resuelva lo que la lista marque como **FALTA**. Casi siempre son tres cosas: servicios o
   productos sin **CABYS**, sin **tarifa de IVA**, o con una tarifa distinta de la que su CABYS
   sugiere.
   > Cada punto tiene **Ir a resolverlo**, que lleva a la cola donde se arregla en bloque.
:::

**Si se salta este paso:** no se puede emitir ni un [[comprobante electrónico]]. La caja cobra
igual, pero la venta queda sin documento legal y hay que emitirlo después.

:::importante
Una **tarifa distinta de la que sugiere el CABYS** no siempre es un error: hay servicios exentos.
Por eso el sistema no las corrige solo: se aceptan en bloque o se dejan con su motivo.
:::

## 10 · La caja

**Dónde:** **Caja › Configuración**.

{{captura puesta-caja-config | **Caja › Configuración**: topes de descuento, motivos, denominaciones y comisiones del datáfono.}}

Cuatro cosas, en esta pantalla:

| Qué | Para qué |
|---|---|
| **Hasta cuánto puede descontar cada rol** | El tope de [[descuento]] sin autorización. Vale **el menor de tres**: el del producto, el del rol y el general de la clínica |
| **Por qué se da un descuento** | Los motivos que el cajero elige. Cada uno lleva el código que Hacienda exige, y nadie en el mostrador tiene que conocerlos |
| **Billetes y monedas del arqueo** | Las denominaciones de la planilla de conteo. Vienen las del BCCR; quite las que su clínica no recibe |
| **Lo que cobra el banco por cada tarjeta** | La comisión por [[medio de pago]]. Cada cobro guarda la comisión del día, así que cambiarla acá no altera los cobros ya hechos |

**Si se salta este paso:** se puede cobrar igual, pero nadie puede dar un [[descuento]] sin
autorización, el [[arqueo]] se cuenta sin planilla de denominaciones y el [[margen]] de lo cobrado
con tarjeta queda sin descontar la comisión del banco.

## 11 · Las políticas

**Dónde:** **Administración › Clínica › Políticas**.

{{captura puesta-politicas | Las políticas: cada una con su explicación, de dónde sale su valor y su historial.}}

Son las reglas con las que trabaja la clínica, agrupadas por tema: caja y ventas, recordatorios a
los clientes, análisis, CRM. Cada una dice **de dónde sale su valor** —`DE LA CLÍNICA` si alguien
la cambió, `POR OMISIÓN` si es la de fábrica— y guarda su **Historial**.

Las que conviene mirar el primer día:

| Política | Por qué |
|---|---|
| Descuento máximo sin autorización | Define cuándo se pide permiso para rebajar un precio |
| Contar la caja sin ver el esperado | Es lo que convierte el [[arqueo]] en una medición y no en una copia |
| Alerta de cuentas abiertas | A partir de cuántos días una [[cuenta]] abierta se marca como atrasada |
| Cuántos dueños reciben recordatorios por día | Evita que el primer día después de una [[migración]] salgan cientos de correos de golpe |

**Si se salta este paso:** el sistema trabaja con los valores de fábrica. Ninguno es peligroso, pero
varios no son los de su clínica.

## 12 · Los avisos a los clientes

**Dónde:** **Administración › Clínica › Notificaciones y servicios de IA**, y
**Administración › Envíos a clientes**.

Acá se enciende o se apaga cada aviso automático —el [[recordatorio]] de una [[vacuna]], la
confirmación de una [[cita]]— y se ajustan sus parámetros.

**Si se salta este paso:** no sale ningún aviso. Las vacunas vencidas se acumulan en el tablero y
nadie se entera afuera de la clínica.

:::importante
Un aviso no sale si el cliente no aceptó recibirlo, ni fuera del horario permitido. Cuando el
sistema no manda algo, **lo dice y deja el registro de por qué**: no desaparece en silencio.
:::

## Cómo saber si quedó todo

Tres lugares lo dicen sin que haya que acordarse:

- **Facturación electrónica › Emisor** lleva la lista de los diez puntos de facturación.
- **Administración › Calidad de datos** junta lo que quedó incompleto: fichas sin terminar,
  productos sin clasificar, [[precio|precios]] sin cargar, posibles duplicados.
- **Administración › Estado de Vetline Clinic** muestra qué módulos tiene encendidos la clínica.

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «No todavía: N por configurar acá y M que dependen de la clínica o de Hacienda.» | La lista de facturación todavía tiene puntos sin resolver | Cada punto trae **Ir a resolverlo** |
| «Sin CABYS no se puede emitir esa línea.» | Un servicio o un producto no tiene su código [[CABYS]] | Asígnelo con el buscador de CABYS, en **Calidad de datos** o en la ficha |
| «El país se fija en el registro. Para cambiarlo, contacte a soporte.» | Intentó cambiar el país de la clínica | El país define los impuestos y los catálogos fiscales; lo cambia el soporte |
| «No se puede retroceder sobre casos ya emitidos.» | Pidió una numeración de casos menor que la actual | La numeración solo va hacia adelante |

## Preguntas frecuentes

**¿Puedo empezar a atender sin haber terminado todo esto?**
Sí. Con los datos de la clínica, el personal y el horario ya se puede agendar y atender. Lo demás
se puede ir completando, sabiendo qué queda sin funcionar mientras tanto.

**¿Qué pasa si mi clínica todavía no factura electrónicamente?**
La caja cobra igual y la venta queda registrada. Lo que falta es el documento legal, que se emite
cuando el emisor esté listo.

**¿Tengo que cargar todo el inventario antes de abrir?**
No. Conviene cargar primero lo que se receta y se vende todos los días, y completar el resto con la
primera [[toma física]].

**¿Quién puede cambiar estas configuraciones después?**
Solo quien administra la clínica. Cada cambio de una política queda en su **Historial**, con quién
lo hizo y cuándo.

:::sedes
Esta puesta en marcha se hace **una vez para la clínica**. Cuando se abre un segundo local, lo que
se vuelve a configurar **para cada sede** es:

| Se configura por sede | Sigue siendo de la clínica |
|---|---|
| El **horario de atención** y los feriados | Los **datos** y la **apariencia** |
| Las **salas** y los equipos | Los **tipos de cita** |
| Las **bodegas** | El **catálogo** de servicios y productos |
| La **caja** | Las **políticas** |
| El **resguardo de controlados** y su responsable | El **emisor** de facturación (lo que cambia por sede es la sucursal de Hacienda) |
| Los **precios**, si esa sede lleva lista propia | Los **avisos a los clientes** |

Una sede nueva **nace con el horario y los parámetros copiados de la clínica**, y después se
ajusta. Ver [Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Inicio, el menú, el buscador y el asistente](cap:inicio)
- [Qué es Vetline Clinic y cómo entrar](cap:entrar)
- [Agenda y citas](cap:agenda?)
- [Inventario](cap:inventario?)
- [Facturación electrónica](cap:facturacion?)
- [Caja y cobros](cap:caja?)
- [Personal, roles, turnos y comisiones](cap:personal?)
- [Varias sucursales](cap:sucursales)
