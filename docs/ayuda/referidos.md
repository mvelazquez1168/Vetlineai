# Referidos: cuando un cliente trae a otro

## Para qué sirve

Para que el cliente que está contento traiga clientes nuevos, y para que la clínica sepa **quién
trajo a quién**. Cada cliente tiene un código y un enlace; cuando alguien llega con ese código y
paga su primera visita, los dos reciben un beneficio.

Dos palabras que se usan todo el tiempo:

- **Calificar** — el referido cumplió la condición (su primera visita pagada). Hasta que no
  califica, no se otorga nada.
- **Crédito a favor** — saldo del cliente a su favor, que la caja aplica como medio de pago. Es la
  forma más común de premiar a quien refiere.
- **Versión del programa** — la foto de lo que el programa prometía en un momento. Cada referido
  queda atado a la versión con la que se registró, y cobra **esa** promesa aunque el programa
  cambie después.
- **Regla por línea de negocio** — una promesa distinta según en qué estrenó el referido: grooming
  puede regalar un grooming mientras clínica da un descuento.

## Cuándo se usa

- **Configurar el programa**: una vez, y se revisa cuando se quiere cambiar el beneficio.
- **Compartir el código**: cuando el cliente está contento. Al salir de una consulta que fue bien,
  no en un correo masivo.
- **Registrar el referido**: cuando el cliente nuevo llega a la clínica y menciona el código.
- **Mirar los reportes**: una vez al mes, con el resto de la fidelización.

## Quién puede usarlo

| Qué | Permiso | Quién lo tiene por omisión |
|---|---|---|
| Encender el programa y fijar los beneficios | `referidos.configurar` | Dirección |
| Registrar un referido y aplicar su beneficio | `referidos.gestionar` | Dirección, caja y recepción |
| Ver el código de un cliente y su enlace | (ninguno extra) | Todo el personal de la clínica |
| Ver el reporte de embajadores | `referidos.configurar`, `referidos.gestionar` o `crm.ver` | Dirección, caja, recepción |
| Cambiar las reglas por línea y abrir una versión | `referidos.configurar` | Dirección |
| Comparar versiones | `referidos.configurar`, `referidos.gestionar` o `crm.ver` | Dirección, caja, recepción |

## Paso a paso · encender el programa

1. **Fidelización › Referidos › El programa**.
2. **Elija los dos beneficios.** Uno para quien refiere y otro para el referido. Cada uno puede
   ser: crédito a favor en colones, un descuento porcentual, un servicio gratis, una sesión extra
   en un paquete vigente, **un producto del inventario gratis**, o ninguno.

   Según el tipo, aparecen sus límites:

   | Tipo | Lo que se puede limitar |
   |---|---|
   | Descuento porcentual | **tope en colones**, **margen mínimo a proteger**, a qué líneas aplica y cuáles nunca |
   | Servicio gratis | cuál servicio y un **valor máximo** |
   | Producto gratis | cuál producto, **cuántas unidades** y un valor máximo |
   | Crédito | el monto, sin límites: es plata |

   **Lo que se deja vacío no se limita.** Un tope vacío es «sin tope», no «el tope de siempre».
3. **La condición para calificar.** La primera visita pagada, con un monto mínimo opcional y un
   plazo en días desde que se registró el código.
4. **El vencimiento del beneficio** y **el tope de referidos premiados por cliente al año.**
5. **El mensaje para compartir.** El código y el enlace se agregan solos.
6. **Guardar.** Mientras el interruptor esté apagado no se otorga nada: el código sirve para saber
   quién trajo a quién, y la página pública del enlace no promete ningún beneficio.

**El tope de descuento de la clínica también rige acá.** Si pide un 20 % de descuento y el tope de
la clínica sin autorización es del 10 %, al guardar se rechaza y se le dice cuál es el tope. Si no
fuera así, el programa de referidos sería la forma de saltearlo.

**Por qué conviene poner el margen mínimo.** Un 20 % sobre una consulta no duele; el mismo 20 %
sobre un saco de alimento que la clínica paga a ₡38 000 y vende a ₡45 000 **vende por debajo del
costo**. Con el margen mínimo en 15 %, la caja descuenta hasta donde puede —₡1 300 en ese saco— y
le dice al cajero qué lo recortó. Si esa línea no tiene costo cargado en el catálogo, el beneficio
se aplica igual y la caja avisa que no pudo verificar el margen.

## Paso a paso · una promesa distinta por línea de negocio

1. **Fidelización › Referidos › Reglas por línea.**
2. Arriba está **la promesa por defecto** —la misma de «El programa»—, que es la que se usa cuando
   la línea del referido no tiene regla propia. **No se puede quitar.**
3. Abajo, elija una **línea de negocio** y **para quién** es la regla, y presione **Agregar la
   regla**. Configure su beneficio como cualquier otro.
4. **Guardar y abrir la versión nueva.**

**Manda la línea de la primera compra del referido**, la de mayor monto de esa cuenta. Si estrenó
con un baño de ₡10 000 y una bolsa de alimento de ₡3 000, es una visita de grooming y cobra la
regla de grooming — aunque después gaste todo en consultas.

## Paso a paso · las versiones del programa

Cambiar el beneficio, el monto mínimo, el plazo o una regla **abre una versión nueva**: la anterior
queda cerrada con su fecha y no se borra.

- **Los referidos que ya estaban esperando conservan su promesa.** Si alguien entró en marzo con
  «₡10 000 de crédito» y en abril la clínica lo baja a ₡5 000, cuando ese referido vuelva en mayo
  cobra **₡10 000**. Es exactamente para lo que existen las versiones.
- **El código y el enlace del cliente no cambian nunca**, ni al cambiar de versión.
- **Mientras nadie haya entrado con la versión vigente, se corrige en su lugar** en vez de abrir
  otra: armar el programa guardando tres veces no deja tres versiones en el tablero.
- **Lo que no abre versión**: encender o apagar el programa, el nombre y el mensaje para compartir.
  No son una promesa, son redacción.
- **Quitar una regla no le quita el beneficio a nadie.** Lo ya otorgado está otorgado.

En **Comparar versiones** se ven una al lado de la otra: qué prometía cada una, cuántos referidos
trajo, cuántos se premiaron, qué facturaron esos clientes, qué costó —separando lo que aportó un
patrocinador, cuando eso exista— y cuántos colones de venta trajo cada colón que costó.

Una advertencia que la pantalla repite: **una versión recién abierta tiene conversión baja porque
sus referidos todavía están dentro del plazo para calificar**, no porque la promesa sea mala.

## Paso a paso · compartir el código

1. Abra la **ficha del cliente › Paquetes y referidos**.
2. Ahí está su código —por ejemplo **LAURA-4821**— y su enlace. **Copiar el enlace**.
3. Mándeselo por WhatsApp o por correo con el texto que configuró la clínica.

El código **es siempre el mismo** para ese cliente: dos personas que lo miren el mismo día ven lo
mismo.

**La página del enlace** se abre sin cuenta, lleva el nombre y el logo de la clínica, dice quién lo
recomendó (solo el nombre de pila), cuál es el beneficio de bienvenida, y deja el código a la vista
con los botones para escribir por WhatsApp, llamar o mandar un correo. **Abrir el enlace no
registra nada ni reserva una cita**: el código se registra cuando la persona llega a la clínica.

## Paso a paso · registrar el referido

1. Dé de alta al cliente nuevo como siempre.
2. En **«¿Cómo nos conoció?»** elija **Referido por un cliente** y escriba el código, o busque al
   cliente que lo refirió.
3. El referido queda **pendiente**.

Vetline rechaza, y dice por qué:

- **referirse a sí mismo**;
- **un código que no existe**;
- **alguien que ya tiene historial en la clínica** — no es un cliente nuevo;
- **alguien con el mismo teléfono o correo que quien refiere** (se puede desactivar, pero es la
  forma más común de referirse a uno mismo);
- **el tope anual** de quien refiere, ya alcanzado.

## Qué pasa después

Cuando el referido **paga su primera visita**, el mismo día o esa noche:

1. El referido pasa a **premiado**.
2. **Se otorgan los dos beneficios**, el de quien refiere y el del referido.
3. El **crédito a favor** queda como saldo del cliente, visible en su ficha y en la caja, y se
   aplica como medio de pago. Los **descuentos y servicios gratis** quedan como beneficios
   pendientes que la caja aplica al cobrar el servicio que corresponda (ver «Aplicar un beneficio
   en la caja», abajo).
4. Quien refirió recibe un mensaje: «Gracias: Laura llegó con su código y ya tiene su beneficio».
5. Queda el evento en la línea de tiempo de los dos clientes.

Si el referido **no vuelve dentro del plazo**, queda **vencido** y no se otorga nada. Si el
beneficio otorgado no se usa antes de su vencimiento, también vence, y deja de aparecer en la caja.

## Paso a paso · aplicar un beneficio en la caja

Cuando el cliente llega a pagar, el panel de paquetes y beneficios de la caja muestra lo que tiene
pendiente: «20 % de descuento en su primera visita».

1. Cargue primero lo que se lleva: el beneficio se aplica **a una línea**, no a la cuenta entera.
2. En el recuadro verde del beneficio, elija **a cuál línea** y presione **Aplicar**.
3. La línea queda con su precio de lista y el descuento al lado. El total baja y el beneficio pasa
   a **aplicado**.

Tres cosas que conviene saber:

- **El tope de descuento de la clínica no lo frena.** El beneficio lo autorizó el programa cuando
  el referido calificó, no quien está cobrando. Un programa del 20 % contra un tope del 10 %
  funciona igual; el mismo 20 % puesto a mano sí pide autorización.
- **Un «servicio gratis» no deja la línea en cero**: la deja con su precio y un descuento del
  100 %. Así el comprobante dice lo que se regaló y la clínica puede medirlo.
- **Un beneficio de crédito no se aplica a una línea**: ya está en el saldo del cliente. Se cobra
  con el medio de pago «Saldo a favor del cliente», y el modal de cobro muestra cuánto tiene antes
  de que usted elija con qué paga.
- **Si el beneficio tiene límites, la caja los aplica y lo dice en la misma frase**: «Se le
  descontó ₡5 000 de Saco de alimento: el 20 % daba más, y lo recortó el tope de ₡5 000». Es lo que
  le permite explicárselo al cliente mientras lo tiene enfrente.
- **Si el beneficio no cubre esa línea, la caja no lo aplica y dice por qué**: porque la línea está
  excluida, porque el regalo era otro servicio o producto, o porque esa línea ya está en su precio
  mínimo. Elija otra línea de la cuenta.
- **Un producto de regalo se carga en la cuenta como cualquier venta** y el beneficio lo deja en
  cero: así descarga inventario y queda su costo. Hoy lo aporta siempre la clínica.

El beneficio es **del cliente al que se le otorgó**: si lo intenta aplicar en la cuenta de otro, la
caja lo rechaza y lo dice.

## Un ejemplo con números

La clínica configura: **₡10 000 de crédito** para quien refiere y **10 % de descuento** para el
referido; califica con la primera visita pagada, sin monto mínimo, dentro de 90 días.

1. **Laura** tiene el código LAURA-4821 y se lo manda a su vecina.
2. La vecina llega el martes, se da de alta con el código y queda **pendiente**.
3. Ese mismo martes la atienden y paga la consulta: **₡25 000 menos el 10 % = ₡22 500**.
4. Esa noche el referido pasa a **premiado**: Laura queda con **₡10 000 de crédito a favor** y la
   vecina ya usó su descuento.
5. La próxima vez que Laura venga, la caja le aplica sus ₡10 000 como medio de pago: si la visita
   son ₡18 000, paga ₡8 000.

En el reporte: **«Laura trajo 2 clientes que suman ₡620 000 en 12 meses»**, con el costo del
programa (₡20 000 otorgados) al lado del ingreso que generó.

## Preguntas frecuentes

**¿Por qué el beneficio no se otorga cuando se registra el código?**
Porque entonces el programa premiaría a quien se da de alta y no vuelve. La condición es la primera
visita **pagada**: es lo que distingue un cliente de un registro.

**Un cliente trajo diez personas en una semana. ¿Está bien?**
Puede estar bien —alguien que trabaja en una guardería trae clientes de verdad— o puede ser abuso.
El reporte lo muestra como **alerta** con su motivo, para que una persona lo mire. El sistema no
castiga a nadie por su cuenta.

**¿Se puede premiar sin dar plata?**
Sí: un servicio gratis, un porcentaje de descuento, una sesión extra en un paquete vigente o un
producto del inventario. Y también «ninguno» en uno de los dos lados, si la clínica solo quiere
premiar a una de las partes.

**Cambié el programa. ¿Qué pasa con los referidos que estaban esperando?**
Cobran la promesa con la que entraron. Lo que cambió rige para los que lleguen de ahora en más. En
**Comparar versiones** se ve cada versión con sus referidos y su costo.

**¿Puede un proveedor pagar el producto de regalo?**
Todavía no. El aporte de un patrocinador —un proveedor con su cupo y su vigencia— llega con el
programa «comparte y gana»; el sistema ya distingue quién aporta cada beneficio para no tener que
rehacer nada entonces. Si lo intenta elegir, se lo dice con ese motivo.

**El cliente perdió el mensaje con su enlace.**
El código no cambia: vuelva a la ficha del cliente y cópielo de nuevo.

**¿El reporte dice cuánto costó el programa?**
Sí: beneficios **otorgados** y beneficios **usados**, por separado. No son lo mismo: un crédito que
nadie usó no le costó plata a la clínica todavía, pero sigue siendo una deuda.

El **usado** es lo que la caja descontó de verdad al aplicar cada beneficio. Antes del 30 de
noviembre de 2026 esa cifra contaba solo los créditos, así que un descuento del 20 % figuraba como
costo cero; ahora cuenta todo lo aplicado, con la línea y el comprobante donde quedó.

**¿Por qué el beneficio tiene su propio motivo de descuento?**
Porque cobrar menos que la lista siempre lleva motivo y código de Hacienda, y porque un beneficio
de referido («Beneficio de referido») y uno de un programa de fidelización («Beneficio de
fidelización») son dos cosas distintas para la clínica. El comprobante no las confunde y el reporte
puede separarlas.

**¿Y si el referido cancela y pide la plata de vuelta?**
El beneficio ya otorgado no se revierte solo. Es una decisión de la clínica, y el crédito se puede
ajustar desde la caja.

## Glosario

- **Código de referido** — nombre más cuatro dígitos (LAURA-4821). Sale del identificador del
  cliente, así que es siempre el mismo.
- **Pendiente / calificado / premiado / vencido / rechazado** — los estados de un referido. Se
  avanza solo con la primera visita pagada.
- **Calificar** — cumplir la condición del programa.
- **Crédito a favor** — saldo del cliente a su favor; la caja lo aplica como medio de pago. Es un
  pasivo de la clínica hasta que se use o venza.
- **Embajador** — un cliente que trajo a otros. El reporte los ordena por lo que sus referidos
  facturaron.
- **Versión del programa** — la foto de lo que el programa prometía, con su fecha de inicio y de
  cierre. Cada referido queda atado a la suya.
- **Regla por defecto** — la promesa que se aplica cuando la línea de negocio del referido no tiene
  una regla propia. Toda versión tiene las dos (quien refiere y el referido).
- **Tope en colones / valor máximo** — hasta cuánto llega el descuento o el regalo, por grande que
  sea la cuenta.
- **Margen mínimo** — el margen sobre el costo que el descuento no puede romper. Con 15, el precio
  final nunca baja de costo más 15 %.
