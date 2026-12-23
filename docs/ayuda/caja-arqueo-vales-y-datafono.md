# Cerrar la caja: conteo, vales y datáfono

## Para qué sirve

Que el cierre de caja explique la diferencia en vez de solo mostrarla: contar el efectivo billete
por billete, dejar registrados los vales de caja con quién recibió la plata, y comparar lo que el
sistema cobró con tarjeta contra el lote que imprime el datáfono.

Y que todo eso salga en un papel que se firma, porque la caja cambia de manos.

## Cuándo se usa

Al cerrar el turno. El **comprobante del cierre** se puede bajar también con la caja abierta, para
contar antes de cerrar.

## Quién puede usarla

Quien tiene la caja abierta. La **configuración** —qué billetes se cuentan, cuánto cobra el banco—
es de un administrador.

## Paso a paso

### Contar el efectivo billete por billete

1. **Caja** › **Cerrar con arqueo**.
2. En **Conteo por denominación**, escriba **cuántos** billetes y monedas hay de cada valor.
3. El total se calcula solo, y **el campo del efectivo declarado se bloquea**: sale de esta suma.

> Si prefiere escribir solo el total, no complete el conteo. La clínica elige cuál de las dos formas
> es la predeterminada en **Caja › Configuración**.

### Contar sin ver el esperado (arqueo ciego)

Hay dos formas de cerrar, y la clínica elige cuál usa:

- **A la vista** (como viene de fábrica): el esperado está al lado del campo donde se escribe lo
  contado, para comparar.
- **A ciegas**: quien cuenta **no ve cuánto debería haber** hasta que confirma su conteo.

Se enciende en **Administración** › **Clínica** › **Políticas** › *«Contar la caja sin ver el
esperado»*. **Viene apagado**: encenderlo cambia cómo se cierra la caja, y esa es una decisión de la
clínica, no del sistema.

Con el arqueo ciego, el cierre tiene dos pasos:

1. **Caja** › **Cerrar con arqueo**. La tabla muestra **qué** contar —efectivo en colones, dólares,
   tarjeta, SINPE— y **no cuánto**: no hay columna «Esperado».
2. Cuente y escriba lo contado. **Confirmar el conteo**.
3. Ahí aparecen el esperado, la diferencia y, si no cuadra, los campos para el motivo.
4. **Cerrar la caja**.

Lo contado **queda sellado con su hora** al confirmar, y desde ese momento no se puede cambiar: si
intenta cerrar con otro número, el sistema lo rechaza. Es justamente lo que el arqueo ciego viene a
impedir —contar, ver el esperado y «corregir» el conteo para que cuadre—.

Si alguien se equivocó de verdad al contar, un administrador (permiso de aprobar cajas) usa
**Contar otra vez**: borra el conteo, el esperado vuelve a esconderse y se cuenta de nuevo.

### Un vale de caja

1. **Caja** › **Movimiento de efectivo**.
2. Elija **Gasto de caja chica** (o el retiro que corresponda), el **monto** y el **motivo**.
3. **Quién recibió la plata**: alguien del personal, de la lista; o **escriba el nombre** si es de
   afuera (la mensajería, el ferretero).
4. **Registrar**.

El vale baja el efectivo esperado del arqueo y sale en el comprobante del cierre, con el nombre de
quien lo recibió.

### El lote del datáfono

1. En el cierre, **Lote del datáfono** › **+ Agregar línea**.
2. Copie lo que imprime el papel: **banco**, **tipo de tarjeta**, **cuántas transacciones**, el
   **monto** y el **número de lote**.
3. Si carga el lote, **el declarado de tarjeta sale de esa suma**, igual que con las
   denominaciones.

### El comprobante del cierre

**Comprobante del cierre** baja un PDF con el arqueo, el conteo billete por billete, los vales, las
tarjetas contra el lote y **dos líneas de firma**: quien entrega y quien recibe.

## Un ejemplo con números

El turno cerró con **₡182 500 esperados en efectivo**. La cajera cuenta: 8 billetes de ₡10 000,
20 de ₡5 000, 2 de ₡1 000 y ₡500 en monedas → **₡182 500**. No hay diferencia y no hay nada que
justificar.

En tarjetas el sistema dice **₡340 000**; el datáfono imprime **12 transacciones por ₡338 000**. La
diferencia de **₡2 000** aparece en el cierre y hay que justificarla: revisando cobro por cobro,
aparece una venta cobrada como tarjeta que en realidad se pagó por SINPE.

Con la comisión de BAC crédito al **3,25 %**, el comprobante dice que de esos ₡338 000 el banco va a
retener **₡10 985**: el depósito va a llegar por **₡327 015** y no por el total cobrado.

## Qué pasa después

- El conteo, los vales y el lote **quedan guardados con el cierre** y salen en su comprobante.
- Cada diferencia lleva **su justificación**; si la diferencia total pasa el umbral de la clínica, la
  caja no cierra hasta que un administrador lo apruebe.
- Cada cobro con tarjeta guarda **su comisión y el neto esperado** con la comisión vigente **de ese
  día**: si el banco renegocia después, los cobros viejos no cambian.
- La comisión es el **costo financiero** que después usa la rentabilidad.

## Preguntas frecuentes y errores comunes

**No me deja escribir el efectivo declarado.**
Porque hay un conteo por denominación cargado, y el declarado sale de ahí. Para volver a escribirlo
a mano, use **Borrar el conteo de CRC y volver a declarar el total a mano**.

**El billete que recibo no está en la lista.**
Se agrega en **Caja › Configuración › Billetes y monedas del arqueo**. Las que trae el sistema son
la emisión vigente del BCCR; la clínica puede agregar o quitar.

**La conciliación de tarjetas muestra «sin banco» y la diferencia entera.**
Son cobros hechos antes de que existiera esta función, que no tienen banco cargado: no se pueden
comparar línea por línea. Mire la fila **Total de tarjetas**, que sí es comparable siempre. El
comprobante dice cuántos cobros están en ese caso.

**El cobro con tarjeta no muestra comisión.**
La clínica no cargó la comisión de ese banco y tipo de tarjeta, o el cobro no dice de qué banco es.
El sistema **no inventa un porcentaje**: una comisión supuesta ensuciaría la rentabilidad con un
costo que nadie cobró.

**Conté a ciegas y me equivoqué: ¿puedo arreglar el número?**
No por su cuenta, y es a propósito. Pida a un administrador **Contar otra vez** desde el mismo
cierre: queda registrado que se volvió a contar.

**Encendí el arqueo ciego y la caja que ya estaba abierta sigue mostrando el esperado.**
Si esa sesión ya tenía el conteo confirmado, sí: a partir de ahí el esperado se puede ver. La
política afecta a las sesiones cuyo conteo todavía no se confirmó.

**¿El vale necesita el respaldo escaneado?**
No es obligatorio. Lo que sí queda es quién lo recibió, quién lo registró y el motivo, que es lo
que se firma.

---

**No me aparecen los paquetes del cliente, ni su saldo a favor.**
Mire si la cuenta tiene **cliente asociado** —la tarjeta de arriba—. Sin cliente, la caja no sabe
de quién son los paquetes, y la sección no tiene nada que mostrar. Hasta el 1.º de diciembre de
2026 esto pasaba **siempre** en una venta de mostrador, porque la pantalla no tenía dónde
asociarlo: era un defecto, no una configuración.

**Busco al cliente por el nombre de su perro y no lo encuentro.**
Escriba al menos dos letras del nombre del animal. Si aparece una lista de personas que no se
parecen a lo que escribió, mire la línea de abajo de cada una: dice *«dueño de …»* y ahí está el
animal que coincidió.

## La pantalla de la caja, de arriba abajo

Desde el 30 de noviembre de 2026 la caja está ordenada así:

1. **Las tarjetas de arriba**: lo cobrado por medio de pago en esta sesión.
2. **Dos columnas**: a la izquierda **Lo que debería haber** —calculado por el sistema, para
   comparar al cerrar—, a la derecha **Movimientos de efectivo** —lo que entra y sale sin ser una
   venta—.
3. **A todo el ancho, la lista de cuentas abiertas**, con una fila por cuenta: paciente y cliente,
   número, cuántos cargos, el detalle recortado (el completo aparece al pasar el mouse), cuánto
   lleva abierta, el monto y un botón **Cobrar**.

Antes eran tres columnas y la del medio era la lista, que se alargaba tanto como cuentas hubiera:
con doce cuentas, las dos de al lado quedaban con medio metro de blanco al costado.

La lista se puede **ordenar** por antigüedad o por monto —un clic en la cabecera, otro invierte el
sentido—, **buscar** por cliente, paciente o número de cuenta, y se **pagina** de diez en diez.

### Las cuentas atrasadas

Una cuenta abierta por más de **3 días** se marca en ámbar, y la pantalla dice cuántas hay. Esos
días son una política de la clínica: se cambian en **Administración › Clínica › Políticas**, en
«Alerta de cuentas abiertas». Una clínica con hospitalizados puede subirla; una de mostrador,
bajarla a 1.

La misma alerta aparece en el **resumen de la mañana** y en la **bandeja del día**, con su monto
total. De todo lo que esos dos enumeran, es lo único donde la clínica **ya puso la plata**: el
servicio se entregó y nadie lo cobró.

Una cuenta abierta **sin cargos** no entra en la alerta: no hay nada que cobrar. Esas las limpia el
cierre.

### Por qué una cuenta pagada puede seguir abierta

Porque le falta una parte. El caso que apareció en la revisión: una cuenta de ₡50 000 de servicios
con ₡50 000 cobrados **seguía abierta**, y la razón era el **impuesto**: el total era ₡52 000. La
cuenta se cierra sola cuando el saldo llega a cero, así que cobrar el precio de lista y no el total
deja la cuenta abierta por la diferencia. Si ve una cuenta que debería estar cerrada, ábrala y mire
el saldo: va a estar ahí.

## Después de cobrar: el tiquete

Al terminar el cobro, el sistema muestra el **tiquete de caja** con sus dos acciones arriba, a la
vista: **Imprimir** y **Nueva venta**.

El tiquete está pensado para una **térmica de 80 mm** y **cualquiera se puede reimprimir** desde
Caja, diciendo lo mismo que el original —el contenido lo arma el servidor, no la pantalla—.

Lo que se ve en pantalla es **del tamaño del papel**: el texto se dibuja sobre 72 mm, que es el
ancho que de verdad alcanza el cabezal de una térmica de 80 (los 4 mm de cada borde no se
imprimen). Si la vista previa entra, el papel entra.

**Si sale cortado, borroso o con las líneas partidas**, el problema está en la configuración de la
impresora, no en el tiquete:

- en el diálogo de impresión, **márgenes en «Ninguno»** y **escala al 100 %** (no «Ajustar a la
  página»: eso lo encoge);
- el **tamaño de papel** de la impresora, en 80 mm;
- la **densidad** del cabezal, en medio o alto. Un rollo viejo o guardado al sol también imprime
  tenue, y se nota porque sale igual de gris con cualquier documento.

> El 23 de diciembre de 2026 Medicavet reportó que el tiquete salía cortado por la izquierda —se
> perdían las primeras letras de «Caja», «Cajero» y «Fecha»—, con las líneas separadoras partidas
> en dos renglones y el texto tenue. Eran tres cosas del tiquete, no de la impresora: se dibujaba
> a 80 mm cuando el cabezal solo alcanza 72, los separadores eran guiones escritos que el navegador
> partía al no caber, y la letra era demasiado chica y de trazo fino. Las tres están corregidas.

> Hasta el 1.º de diciembre de 2026, al generar el tiquete la pantalla **parecía en blanco**: el
> tiquete estaba más arriba y la página se quedaba donde estaba la cuenta anterior, que era larga.
> No era del tiquete: ninguna pantalla volvía arriba al navegar. Ya lo hacen todas.

## El cliente de la cuenta

**Dónde:** Caja › **Cobrar** › tarjeta **Cliente de la cuenta**, arriba de «Qué se lleva».

**De quién es la cuenta.** De ahí salen cuatro cosas que no funcionan sin él:

- sus **paquetes prepagados** —venderle uno y usar una sesión—;
- sus **beneficios de referidos**;
- su **saldo a favor** como medio de pago;
- su **cuenta corriente**.

**Cómo se asocia.** Escriba en el buscador: encuentra por **nombre**, **cédula**, **teléfono** y
**nombre de la mascota**. Lo último es lo que más se usa en el mostrador —«la dueña de Nube»—, y
cuando la coincidencia vino por ahí, la lista lo dice: *«dueño de Nube»*.

**Venta sin cliente (contado).** Es un botón, no un olvido: una venta de mostrador a alguien que
pasa no necesita cliente. La cuenta queda marcada así y se cobra igual.

**Si la cuenta viene de una atención o de una cita**, el cliente **ya llega puesto** —lo pone el
sistema con el dueño del paciente— y la tarjeta lo muestra con un botón **Cambiar**.

**Queda guardado en la cuenta**, no en la pantalla: si recarga, se va y vuelve, o la cobra otra
persona desde otra computadora, el cliente sigue asociado.

### «Marta ya tiene la cuenta #118 abierta»

Si al asociar un cliente el sistema avisa eso, es a propósito y hay que decidir: **cóbrele o
cierre** esa cuenta, o **siga cargando en ella**. Dos cuentas abiertas del mismo cliente reparten
los cargos de una misma visita, y en caja se cobra una sola: la otra queda ahí con servicio
entregado y sin cobrar.

### El cliente de la cuenta no es el receptor de la factura

Son dos cosas, y las dos están en la pantalla:

| | Qué decide | Dónde está |
|---|---|---|
| **Cliente de la cuenta** | De quién es la cuenta: paquetes, saldo, beneficios, crédito | Arriba, antes de las líneas |
| **A nombre de quién sale** | Qué datos van en el comprobante | Abajo, en el panel de cobro |

Lo normal es que sean el mismo, y por eso el receptor viene propuesto con el cliente. Pero la
factura puede salir a nombre de **su empresa, una fundación o un familiar** sin que la cuenta ni el
expediente cambien de dueño.

## Armar la cuenta: productos, servicios y paquetes

**Dónde:** Caja › **Cobrar**.

El buscador de arriba encuentra **las tres cosas** del catálogo, con un solo
cuadro:

- **productos**, por el nombre del producto o de su presentación (y por el lector
  de código de barras: con el foco en el buscador, el lector escribe solo);
- **servicios**, por nombre o código — la consulta, el baño, la radiografía;
- **paquetes prepagados**, que aparecen con su etiqueta.

Un **paquete** no se agrega desde el buscador: necesita saber **para cuál
mascota** y pasa por sus restricciones de especie, edad y peso. Al elegirlo, el
buscador lo deja preseleccionado en el panel **Paquetes** de más abajo, donde se
elige la mascota y se agrega.

**F2** vuelve el foco al buscador. **F4** abre el cobro.

## Corregir una línea ya cargada

Cada línea tiene **Editar** y **Quitar**.

**Editar** abre una ventana con cuatro cosas: la cantidad, el precio (si tiene el
permiso), el descuento con su motivo, y el detalle que sale impreso en el
comprobante.

Dos reglas que conviene conocer de antemano:

1. **Bajar el precio se registra como descuento.** Si escribe un precio menor al
   que tenía la línea, la línea se guarda al precio anterior y la diferencia pasa
   a la columna de descuento, con su motivo y su código. El comprobante dice
   «₡15 000 menos ₡1 000» en vez de un ₡14 000 sin explicación: el cliente ve
   cuánto le rebajaron, y la rebaja respeta el mismo tope que cualquier
   descuento. Subir el precio sí se guarda como precio.
2. **Cambiar la cantidad de una línea que ya movió producto** devuelve la línea
   al lote y la vuelve a cargar con la cantidad nueva. En el kardex van a quedar
   tres movimientos —salieron 3, volvieron 3, salieron 2— porque eso es lo que
   de verdad pasó. La línea vieja queda anulada, nunca borrada.

**Quitar** no borra: anula la línea con su motivo y, si movía producto, lo
devuelve al lote del que salió. Es el mismo camino que una anulación de cobro.

**Lo que no se puede editar**, y por qué:

| Caso | Qué hacer |
|---|---|
| La línea la cubre un **paquete prepagado** | Deshaga el consumo desde el panel de paquetes. Editada en la caja, el saldo del paquete quedaría mintiendo. |
| La cuenta **ya se cobró** | Se anula el cobro. Una línea de una cuenta cobrada ya salió en un comprobante. |

## El permiso de cambiar el precio

Se llama **«Cambiar el precio de una línea al cobrar»** y, por omisión, lo tiene
solo el administrador de la clínica. Se puede dar a caja, farmacia o a quien
corresponda desde **Administración › Roles y permisos**.

Sin ese permiso, el campo de precio no aparece y el camino para cobrar menos es
el descuento, que tiene su tope y su autorización.

## Cobrar

**A la pantalla de cobro se llega por donde sea.** Desde **Caja del día**, desde el buscador
{{Ctrl+K}} con «Cobrar», o con **Nueva venta** después de imprimir un tiquete: en los tres casos la
pantalla busca sola la caja que está abierta. Mientras la busca dice «Buscando la caja abierta…», y
solo si de verdad no hay ninguna avisa **«Sin sesión de caja: abra una para poder cobrar»**.

> Antes no era así: entrando por el buscador o por «Nueva venta», la pantalla decía que no había
> sesión —con la caja abierta— y el botón de cobrar quedaba muerto. Si todavía ve ese aviso con la
> caja abierta, recargue la página.

**Cobrar (F4)** abre una ventana con los medios de pago, el comprobante, a nombre
de quién sale, la moneda y el vuelto. El vuelto va en grande, abajo, al lado del
botón de confirmar: mal leído es plata perdida en el mostrador.

Se puede pagar con **varios medios a la vez** (efectivo y tarjeta, por ejemplo)
con *Otro medio*. La ventana no se cierra con un clic afuera, para no perder lo
cargado; **Esc** o **Cancelar** la cierran.
