# Paquetes prepagados

## Para qué sirve

Para vender varios servicios juntos, cobrados **antes** de entregarlos: cinco baños, el plan
preventivo del cachorro, el chequeo del perro viejo. El cliente paga menos que comprándolos
sueltos y la clínica cobra hoy y se asegura las próximas cinco visitas.

Hay una idea que ordena todo lo demás y conviene entenderla antes de armar el primer paquete:

> **Mientras el cliente no consuma lo que pagó, la clínica se lo debe.** Lo cobrado y no entregado
> no es ganancia: es una **deuda**. Se llama **pasivo**, y Vetline lo muestra con ese nombre.

De ahí salen las dos palabras que se repiten en todas las pantallas:

- **Valor de referencia** — cuánto vale cada sesión *dentro* del paquete. Con él se reconoce el
  ingreso cuando el cliente usa una sesión, y con él se calcula el reembolso si cancela.
- **Pasivo** — el valor de referencia de todo lo que el cliente pagó y todavía no usó.

## Cuándo se usa

- **Armar un paquete** (el catálogo): una vez, y se revisa cuando cambian los precios.
- **Vender uno**: en la caja, o durante la atención si el médico lo recomienda.
- **Usar una sesión**: cada vez que el cliente viene por algo que el paquete cubre.
- **Mirar el pasivo y la rentabilidad**: al cerrar el mes, junto con el resto de las finanzas.

## Quién puede usarlo

| Qué | Permiso | Quién lo tiene por omisión |
|---|---|---|
| Armar y editar paquetes del catálogo | `paquetes.configurar` | Dirección |
| Vender un paquete | `paquetes.vender` | Dirección, caja y recepción |
| Usar una sesión del paquete | (ninguno extra) | Todo el personal de la clínica |
| Saltear el intervalo mínimo entre usos | `paquetes.ajustar` | Dirección |
| Congelar o extender la vigencia | `paquetes.congelar_extender` | Dirección |
| Transferir a otra mascota o cliente | `paquetes.transferir` | Dirección |
| Cancelar un paquete vendido | `paquetes.cancelar` | Dirección |
| Corregir el saldo a mano | `paquetes.ajustar` | Dirección |
| Ver el pasivo y la rentabilidad | `finanzas.resultados.ver` | Dirección y el contador |

**Vender no es configurar**, a propósito: quien atiende el mostrador tiene que poder vender un
paquete, y no tiene por qué poder cambiarle el precio.

## Paso a paso · armar un paquete

1. **Fidelización › Paquetes › Catálogo › Nuevo paquete**.
2. **Código, nombre, categoría y precio.** El nombre es lo que el cliente va a leer.
3. **Qué incluye.** Una línea por cosa: qué es, cuántas sesiones, y dos campos opcionales que
   importan:
   - **intervalo mínimo** — por ejemplo 30 días en una desparasitación. No es una regla
     administrativa: es la indicación del producto. Se puede saltear con permiso y queda
     registrado con el motivo;
   - **valor de referencia** — si lo deja vacío, Vetline reparte el descuento del paquete en
     proporción al precio de lista de cada servicio. Para la mayoría de los casos eso es lo
     correcto.
4. **Mire el cuadro de la economía**, que aparece solo mientras arma el paquete:

   | | |
   |---|---|
   | Precio de lista | lo mismo, comprado suelto |
   | Ahorro del cliente | la diferencia, en plata y en porcentaje |
   | Costo de entregarlo | lo que le va a costar a la clínica |
   | Margen | lo que le queda, contra el mínimo de la clínica |

   Si algún componente no tiene costo cargado, el cuadro lo dice: **ese margen está calculado con
   un costo incompleto y es mejor de lo que va a ser.** Y si el margen queda por debajo del mínimo
   de la clínica, hay que autorizarlo con su usuario; queda registrado quién lo autorizó.
5. **Las reglas:** para qué mascotas, vigencia, qué pasa al vencer, política de cancelación y
   cuándo se factura.
6. **El CABYS y la tarifa de impuesto** — ver abajo. Sin ellos el paquete **no se puede activar**
   si factura al vender.
7. **Guardar.**

### El impuesto del paquete

**Cuándo se factura** decide quién paga el IVA y cuándo, y son dos caminos distintos:

| | Al vender el paquete | A medida que se consume |
|---|---|---|
| La venta | Es una **línea del comprobante**, con su CABYS y su tarifa | Entra como **saldo a favor del cliente, sin IVA** |
| El IVA | Se cobra **de una vez**, al venderlo | Lo paga **cada sesión**, con la tarifa del servicio que se usa |
| Cada sesión usada | La línea queda en **₡0**: ya se pagó | La línea queda en **su valor de referencia, con su IVA** |
| Hace falta CABYS y tarifa | **Sí**, obligatorios | No: la venta no es una línea de factura |

**Cuál elegir es una decisión de su contador, no de software.** Vetline hace las dos.

**Facturando al vender, el paquete no se activa sin CABYS y sin tarifa**, y la pantalla lo avisa
mientras lo arma. No es burocracia: sin la tarifa el paquete se cobraría sin impuesto y el
comprobante lo declararía igual, así que la clínica le quedaría debiendo a Hacienda un impuesto que
nunca cobró. **Si el paquete de verdad no lleva IVA, la tarifa es «exenta»**, que también se
declara: no declarar nada no es lo mismo que no cobrar IVA.

Un paquete que ya está **apagado siempre se puede dejar apagado**: lo que se valida es encenderlo.

**Editar un paquete que ya se vendió crea una versión nueva.** Quien compró «5 baños» sigue
teniendo 5 aunque mañana el paquete pase a 4. La pantalla lo avisa antes de guardar.

## Paso a paso · venderlo

1. En **Caja**, con el cliente asociado a la cuenta, busque el bloque **Paquetes del cliente**.
2. Elija el paquete y para cuál mascota. Si la mascota no cumple las restricciones —es gato y el
   paquete es de perros, o tiene 2 años y el paquete es senior— la pantalla dice **todos** los
   motivos antes de que usted apriete nada.
3. **Agregar a la cuenta.** El paquete entra como una línea más y se cobra con el flujo normal de
   la caja: medios de pago, vuelto, comprobante.
4. El cliente recibe un mensaje con el detalle: qué incluye, cuánto le queda y hasta cuándo.

### Venderlo desde la atención, con el animal en la mesa

Es el momento en que más sentido tiene: el plan de cinco baños se acaba de conversar.

1. En la atención, **Vender un paquete**. Solo aparecen los paquetes que la clínica habilitó para
   venderse en el consultorio: uno de hotelería no se vende acá.
2. Elija el paquete. Si la mascota no cumple las restricciones, los motivos salen escritos para
   poder leérselos al dueño.
3. **Vender y cargar a la cuenta.**

**No hace falta que la cuenta exista.** Durante la atención todavía no hay ninguna —se abre al
cerrar la consulta—, así que el sistema usa la cuenta que el cliente ya tenga abierta o le abre
una. El paquete y lo que se cargue después en la consulta terminan en la misma, que es lo que el
cajero espera encontrar.

El aviso de «vendido» trae **Ver la cuenta**: quien vende es el médico y quien cobra está en el
mostrador.

> Hasta el 3 de diciembre de 2026 esto **no funcionaba**: el aviso rojo decía «invalid input
> syntax for type uuid». La venta desde la atención nunca llegaba a hacerse.

**Lo que bloquea la venta, y lo dice:**

| Si pasa esto | La pantalla dice |
|---|---|
| La mascota no tiene dueño registrado | «Para vender un paquete hace falta saber a quién» |
| No se pudo comprobar si el paquete es para este paciente | Lo avisa y **no deja vender** hasta poder comprobarlo |
| No se pudo traer la lista de paquetes | Lo avisa, con **Reintentar** — no es que la clínica no tenga |

## Paso a paso · usar una sesión

1. Arme la cuenta como siempre: agregue el baño, la vacuna, lo que sea.
2. En el bloque **Paquetes del cliente** aparece: «Esta cuenta tiene 1 línea que el paquete
   cubre».
3. **Usar del paquete.** La línea queda en **₡0** y la sesión se descuenta del saldo.
4. Si el paquete se terminó con ese uso, la pantalla lo dice para que pueda ofrecer la renovación
   en el mismo momento.

**Si hay más de un paquete que cubre lo mismo, se usa el que vence antes.** Al revés, el cliente
perdería sesiones de uno mientras gasta las del otro.

**Se puede no usarlo.** Si el cliente prefiere pagar esta vez aparte y guardarse la sesión, no
apriete el botón. Nada se descuenta solo.

## Paso a paso · congelar, extender, transferir, cancelar

Todo desde **Fidelización › Paquetes › Vendidos**, botón **Ver y operar**.

- **Congelar** — la mascota se enfermó o la familia viaja. La vigencia se extiende exactamente los
  días que estuvo congelado.
- **Extender** — se le suman días a la vigencia.
- **Transferir** — a otra mascota del cliente, o a otro cliente, si la plantilla lo permite.
- **Cancelar** — el paquete queda cancelado y la pantalla **muestra el reembolso antes** de
  apretar. Puede quedar como crédito a favor del cliente (lo aplica la caja como medio de pago) o
  devolverse por caja o por una nota de crédito.
- **Corregir el saldo** — para arreglar un error, no para regalar sesiones.

**Las cinco piden un motivo escrito.** Un paquete extendido tres veces sin motivo es un paquete
que alguien regaló, y a fin de mes nadie se acuerda de por qué.

## Un ejemplo con números

**Grooming 5 baños.** El baño suelto cuesta ₡10 000, así que cinco a precio de lista son
**₡50 000**. El paquete se vende a **₡40 000**.

| | |
|---|---|
| Precio de lista | ₡50 000 |
| Precio del paquete | ₡40 000 |
| Ahorro del cliente | ₡10 000 (20 %) |
| **Valor de referencia por baño** | **₡8 000** (₡40 000 ÷ 5) |
| Pasivo al venderlo | ₡40 000 — la clínica debe los cinco baños |

**Después de tres baños:**

| | |
|---|---|
| Ingreso reconocido | 3 × ₡8 000 = **₡24 000** |
| Pasivo que queda | 2 × ₡8 000 = **₡16 000** |
| Lo cobrado | ₡40 000 — y ₡24 000 + ₡16 000 = ₡40 000, siempre |

**Si vence con dos baños sin usar**, pasa lo que diga la política del paquete:

- **se pierde** → los ₡16 000 se reconocen como ingreso del mes en que venció. La clínica ya no
  debe nada;
- **crédito a favor** → los ₡16 000 quedan como saldo del cliente y los puede usar en cualquier
  cosa. La clínica sigue debiéndolos, solo que ya no en baños;
- **prórroga** → se le dan los días extra que diga la plantilla, **una sola vez**.

**Si cancela después de tres baños**, con la política «lo no usado menos un 10 %»:

| | |
|---|---|
| Valor no consumido | ₡16 000 |
| Cargo por cancelar (10 %) | −₡1 600 |
| **A devolver** | **₡14 400** |

## Qué pasa después

- El cliente recibe un aviso cuando le queda **una sola sesión**, cuando el paquete está **por
  vencer** con sesiones sin usar, cuando le **toca** una sesión del calendario (la vacuna del mes)
  y cuando se **agota**, con la oferta de renovarlo. Son mensajes de servicio, con su interruptor,
  y no se le mandan a una mascota fallecida ni a un cliente en duelo.
- En **Fidelización › Paquetes › Pasivo y rentabilidad** está lo que la clínica debe, lo que ya
  reconoció como ingreso y el margen de cada paquete.
- En la **ficha del cliente** y en la **cabecera de su mascota** aparece la insignia: «Grooming:
  quedan 3 de 5 · vence 15 may».

## La sesión se reserva al agendar

Entre pedir la cita y venir a la cita pasan días, y en ese rato el cliente ya comprometió una
sesión. Vetline la **reserva**:

- Al agendar una cita de un servicio que el paquete cubre, la pantalla avisa: *«Cubierta por el
  paquete “Plan de 3 baños”: quedan 2 de 3, 1 reservada»*.
- El **disponible baja**, así que no se le pueden agendar seis baños contra un paquete de cinco.
- Lo **usado no se mueve**: la sesión se gasta cuando el servicio se hace, no cuando se promete. En
  las finanzas, el pasivo sigue intacto hasta que la atención se cierra.
- Si la cita se **cancela** o el cliente **no viene**, la reserva se libera sola, con el motivo
  («cita cancelada» o «no se presentó»). No hay que acordarse de nada: lo hace la base de datos, y
  por eso vale igual si la cita se cancela desde la agenda, desde el centro de comando, desde la
  lista de espera o desde el detalle de la cita.

Guardar dos veces la misma cita no compromete dos sesiones.

## Preguntas frecuentes

**El paquete se vendió sin IVA.**
Pasaba hasta el 1.º de diciembre de 2026 y era un defecto: las plantillas no tenían tarifa porque
la pantalla no pedía ese dato. Ya se pide, y una plantilla que factura al vender no se activa sin
él. Los paquetes vendidos antes **quedaron como están**: no se les cambia el precio a una venta ya
cobrada. Si hay que regularizar el impuesto de esas ventas, es una conversación con el contador, no
un botón.

**«Este paquete no se va a poder activar».**
Le falta el CABYS o la tarifa de impuesto, y factura al vender. El aviso dice cuál de los dos.

**¿Por qué la línea del paquete queda en ₡0 y no desaparece?**
Porque el servicio se entregó y tiene que quedar registrado: en el expediente de la mascota, en el
inventario (la vacuna salió del inventario con su lote) y en el comprobante del cliente. El cero
dice «esto ya estaba pagado».

**¿Entonces la clínica no gana nada en esa visita?**
Gana ₡8 000, que es el valor de referencia del baño. El dinero entró el día de la venta; el
**ingreso** se reconoce el día en que se entrega. Es la misma plata contada una sola vez.

**¿Conviene que el cliente no use las sesiones?**
Para la caja de este mes, sí. Para la clínica, no: un paquete con el 50 % de consumo significa que
el cliente pagó y no volvió, y eso no se repite el año que viene. Por eso la **tasa de consumo**
va al lado del margen en la pantalla de rentabilidad.

**¿Cuándo se factura un paquete?**
Lo elige la clínica en cada plantilla: al vender (cobra el IVA de una vez) o a medida que se
consume (lo cobra sesión por sesión). **Confirme esta opción con su contador**: es una decisión
fiscal, no de software.

**Un cliente quiere pasarle el paquete a la mascota de su hermana.**
Se puede si la plantilla permite transferir. Hace falta el permiso y un motivo.

**Me equivoqué y usé una sesión que no correspondía.**
Con el permiso de ajustar se corrige el saldo, con motivo. El movimiento queda asentado: no se
borra, se corrige.

## Glosario

- **Valor de referencia** — cuánto vale una sesión dentro del paquete. Se congela al vender: si
  mañana sube el precio del baño, el paquete que ya se vendió sigue con el suyo.
- **Pasivo (paquetes por consumir)** — lo que la clínica cobró y todavía no entregó. Es una deuda,
  no una ganancia.
- **Ingreso reconocido** — la parte del paquete que ya se entregó y por lo tanto ya es ingreso.
- **Crédito a favor** — saldo del cliente a su favor, que la caja aplica como medio de pago.
  Puede venir de un paquete cancelado, de un paquete vencido o del programa de referidos.
- **Tasa de consumo** — qué parte de lo vendido se usó de verdad.
- **Intervalo mínimo** — los días que tienen que pasar entre dos usos de la misma cosa. Sale de la
  indicación del producto.
