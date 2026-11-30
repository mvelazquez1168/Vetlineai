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

## Paso a paso · encender el programa

1. **Fidelización › Referidos › El programa**.
2. **Elija los dos beneficios.** Uno para quien refiere y otro para el referido. Cada uno puede
   ser: crédito a favor en colones, un descuento porcentual, un servicio gratis, una sesión extra
   en un paquete vigente, o ninguno.
3. **La condición para calificar.** La primera visita pagada, con un monto mínimo opcional y un
   plazo en días desde que se registró el código.
4. **El vencimiento del beneficio** y **el tope de referidos premiados por cliente al año.**
5. **El mensaje para compartir.** El código y el enlace se agregan solos.
6. **Guardar.** Mientras el interruptor esté apagado no se otorga nada: el código sirve para saber
   quién trajo a quién, y la página pública del enlace no promete ningún beneficio.

**El tope de descuento de la clínica también rige acá.** Si pide un 20 % de descuento y el tope de
la clínica sin autorización es del 10 %, al guardar se rechaza y se le dice cuál es el tope. Si no
fuera así, el programa de referidos sería la forma de saltearlo.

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
Sí: un servicio gratis, un porcentaje de descuento, o una sesión extra en un paquete vigente. Y
también «ninguno» en uno de los dos lados, si la clínica solo quiere premiar a una de las partes.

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
