---
id: glosario
titulo: Glosario
origen: sistema
---

## Adenda
corta: Una nota que se agrega a una atención ya firmada, sin borrar nada de lo anterior.
ejemplo: Firmó la atención y después llegó el resultado del hemograma. No se reabre la atención: se le agrega una adenda con el resultado y su interpretación, con su fecha y su autor.
relacionado: atención, expediente

Un expediente clínico no se reescribe. Cuando hace falta corregir o completar algo de una
[[atención]] ya cerrada, lo que se agrega es una **adenda**: un texto nuevo, con su fecha y su
autor, que queda al lado de lo firmado. Lo anterior sigue visible tal como se firmó.

## Alergia
corta: Una reacción del paciente a un medicamento o a un alimento, anotada en su ficha.
ejemplo: «Penicilina (grupo penicilinas) — Grave». Al recetar algo de ese grupo, la validación lo avisa antes de emitir.
relacionado: paciente, receta, expediente
## Anticipo
corta: Plata que el cliente deja por adelantado, antes de que exista lo que se le va a cobrar.
ejemplo: Deja ₡50 000 el lunes para la cirugía del jueves. El jueves, cuando se arma la cuenta, ese anticipo se aplica y solo se cobra la diferencia.
relacionado: cuenta, abono, saldo

Dinero que entra a la caja **antes** de que haya un [[cargo]] que cubrir. No es un pago de una
cuenta: es un adelanto que queda a favor del cliente hasta que se aplica.

## Abono
corta: Un pago parcial contra una cuenta que ya existe.
ejemplo: La cuenta es de ₡120 000 y el cliente paga ₡50 000 hoy. Eso es un abono: la cuenta queda con ₡70 000 de saldo.
relacionado: cuenta, saldo, anticipo, cuenta corriente

## Arqueo
corta: Contar la plata que hay en la caja y compararla con lo que el sistema dice que debería haber.
ejemplo: Al cerrar el día el sistema dice ₡312 000 en efectivo. Se cuentan los billetes, hay ₡311 000, y la diferencia de ₡1 000 queda registrada con su explicación.
relacionado: caja, cierre de caja, diferencia de arqueo

Es la comprobación de que la plata física coincide con la registrada. Se cuenta por
denominación —cuántos billetes de ₡20 000, cuántos de ₡10 000— y el sistema calcula el total y la
diferencia. Una diferencia no impide cerrar: queda anotada, que es justamente lo que sirve para
encontrarla después.

## Atención
corta: La consulta registrada: lo que se preguntó, lo que se encontró, lo que se hizo y lo que se cobra.
ejemplo: Nala entra por vómitos. La atención guarda el motivo, el peso, el examen, el diagnóstico, la receta y los dos servicios que se le van a cobrar.
relacionado: expediente, cargo, adenda

Mientras está **en borrador** se edita libremente. Al **cerrarla** se firma y ya no se edita: una
corrección posterior es una [[adenda]]. Al cerrarla, además, sus [[cargo|cargos]] pasan a la
[[cuenta]] del cliente.

## Bodega
corta: Un lugar físico donde se guarda mercadería, con su propia existencia.
ejemplo: La clínica tiene «Farmacia» (lo que está al alcance del mostrador) y «Depósito» (lo que está guardado atrás). El mismo producto puede tener 12 unidades en una y 60 en la otra.
relacionado: existencia, inventario, movimiento de inventario

No es una categoría ni una estantería: es un lugar que **cuenta su propia existencia**. Mover algo
de una bodega a otra no cambia cuánto hay en total, pero sí dónde está.

## Cargo fugado
corta: Algo que la clínica hizo y nunca cobró.
ejemplo: Se aplicó una vacuna en la consulta, la atención se cerró y nadie la pasó a la cuenta. El trabajo se hizo, el producto salió de la bodega y no entró un colón.
sinonimos: cargo sin cobrar
relacionado: cargo, cuenta, atención, resultados

Es distinto de una cuenta por cobrar: ahí el cliente debe y lo sabe. Un cargo fugado **nadie
lo reclama**, porque nadie se enteró.
## Cargo
corta: Una línea de lo que se le va a cobrar al cliente. Todavía no es un cobro.
ejemplo: La consulta (₡18 000) y la vacuna (₡14 500) son dos cargos en la cuenta de Ana Rodríguez. Mientras nadie cobre, la cuenta sigue abierta.
relacionado: cuenta, cobro, atención

## Catálogo
corta: La lista de todo lo que la clínica vende: productos y servicios, con su precio.
ejemplo: «Consulta general», «Vacuna séxtuple», «Alimento renal 2 kg». Si algo no está en el catálogo, no se puede elegir al cobrar ni al recetar.
relacionado: producto, servicio, precio

## CABYS
corta: El código que Hacienda le pone a cada cosa que se vende en Costa Rica, para saber qué IVA le toca.
ejemplo: «Consulta veterinaria» tiene un código CABYS de 13 dígitos. Sin ese código, el comprobante electrónico de esa consulta no se puede emitir.
relacionado: comprobante electrónico, IVA, tarifa de IVA, catálogo

Es el **Catálogo de Bienes y Servicios** del Banco Central. Cada producto y cada servicio del
[[catálogo]] necesita el suyo: es lo que le dice a Hacienda qué se vendió y con qué [[tarifa de IVA]].

## Cierre de caja
corta: Terminar la sesión de caja del día: se cuenta la plata, se explica la diferencia y la caja queda cerrada.
ejemplo: A las 18:00 se hace el arqueo, se guarda el efectivo y se cierra. Lo que se cobre después ya entra en la sesión del día siguiente.
relacionado: arqueo, caja, sesión de caja

## Cobro
corta: El momento en que el cliente paga, y con qué.
ejemplo: La cuenta de ₡32 500 se cobra con ₡20 000 en efectivo y ₡12 500 con tarjeta. Eso es un cobro con dos medios de pago.
relacionado: cargo, cuenta, medio de pago

## Comprobante electrónico
corta: La factura (o tiquete, o nota) que se le manda a Hacienda por internet y tiene validez legal.
ejemplo: Se cobran ₡32 500 y se emite una factura electrónica. Hacienda la acepta y el cliente la recibe por correo en PDF y XML.
relacionado: factura, tiquete electrónico, nota de crédito, emisor, receptor, consecutivo

En Costa Rica ninguna venta se documenta en papel suelto: se emite un comprobante electrónico,
Hacienda lo acepta o lo rechaza, y esa respuesta queda guardada. Hay varios tipos —factura,
tiquete, [[nota de crédito]], nota de débito— y cada uno tiene su [[consecutivo]].

## Conciliar
corta: Comparar dos listas de movimientos de plata y encontrar en qué no coinciden.
ejemplo: El estado de cuenta del banco trae 42 movimientos del mes; el sistema tiene 40. Conciliar es encontrar los dos que faltan y por qué.
relacionado: cuenta bancaria, cierre del mes

## Consecutivo
corta: El número correlativo de los comprobantes, que no puede saltarse ni repetirse.
ejemplo: La factura 00100001010000000123 es la 123 de esa sucursal y ese terminal. La siguiente tiene que ser la 124.
relacionado: comprobante electrónico, emisor

Hacienda exige que los comprobantes se numeren en orden, sin huecos, por cada combinación de
sucursal, terminal y tipo de comprobante. El sistema lo lleva solo; por eso un comprobante no se
borra: se anula con una [[nota de crédito]].

## Consentimiento
corta: El permiso del dueño, firmado, para hacerle algo a su mascota o para escribirle.
ejemplo: Antes de la cirugía, el dueño firma el consentimiento quirúrgico en la tableta. Queda guardado en el expediente con la fecha y la hora.
relacionado: expediente, firma a distancia

En el manual la palabra aparece con dos sentidos y conviene no confundirlos: el **consentimiento
clínico** (el permiso para un procedimiento) y el **consentimiento de contacto** (si el cliente
acepta recibir avisos, y por qué canal).

## Costo promedio
corta: Lo que en promedio le costó a la clínica cada unidad que tiene en existencia.
ejemplo: Compró 10 frascos a ₡4 000 y después 10 a ₡5 000. El costo promedio es ₡4 500, y ese es el número con el que se calcula el margen de lo que venda.
relacionado: margen, existencia, lote

No es el precio de la última compra ni el de la lista del proveedor: es el promedio ponderado de
lo que hay. Cada entrada de mercadería lo recalcula.

## Cuenta
corta: Donde se acumulan los cargos de un cliente hasta que paga.
ejemplo: Ana trae dos mascotas el mismo día. Las dos atenciones cargan a la misma cuenta y se cobra una sola vez.
relacionado: cargo, cobro, saldo

## Cuenta corriente
corta: Lo que un cliente debe de visitas anteriores, cuando la clínica le fía.
ejemplo: Un criadero lleva seis consultas en el mes y paga a fin de mes. Mientras tanto, esas cuentas viven en su cuenta corriente.
relacionado: cuenta, saldo, abono, cuenta por cobrar

## Cuenta por cobrar
corta: Plata que a la clínica le deben y todavía no entró.
ejemplo: La cuenta corriente del criadero, ₡340 000, es una cuenta por cobrar hasta que la pague.
relacionado: cuenta corriente, saldo, cobranza

## Cuenta por pagar
corta: Plata que la clínica le debe a un proveedor y todavía no salió.
ejemplo: Recibe 40 cajas de vacuna con factura a 30 días. Esos ₡480 000 son una cuenta por pagar hasta que se le pague al proveedor.
relacionado: proveedor, orden de compra, flujo de caja

Cuando se recibe una compra con factura, el sistema crea la cuenta por pagar solo: no hay que
anotarla aparte. Lo que queda por hacer es pagarla, y registrar ese pago.

## Devengado
corta: Contar un ingreso o un gasto en el mes en que ocurrió, no en el mes en que entró o salió la plata.
ejemplo: La consulta es del 30 de noviembre y el cliente paga el 3 de diciembre. Devengado, el ingreso es de noviembre; en el flujo de caja, de diciembre.
relacionado: flujo de caja, cierre del mes, resultados

## Emisor
corta: Quién factura: los datos de la clínica ante Hacienda.
ejemplo: Cédula jurídica, nombre comercial, actividad económica y la llave criptográfica con la que se firman los comprobantes.
relacionado: comprobante electrónico, receptor, consecutivo

## Existencia
corta: Cuántas unidades hay de un producto, en una bodega.
ejemplo: 12 frascos de antibiótico en Farmacia y 60 en Depósito: la existencia total es 72, pero el que está al alcance de la mano es 12.
relacionado: bodega, movimiento de inventario, toma física

## Expediente
corta: Toda la historia clínica de un paciente: atenciones, vacunas, estudios, recetas, documentos.
ejemplo: Abrir el expediente de Nala muestra sus seis años de consultas, sus vacunas al día y las tres radiografías de la cadera.
relacionado: paciente, atención, adenda

## Firma a distancia
corta: Mandarle al dueño un enlace para que firme un documento desde su teléfono.
ejemplo: El dueño dejó a la mascota y se fue. Se le manda el consentimiento por correo, lo firma con el dedo en su teléfono y la firma entra al expediente.
relacionado: consentimiento, expediente

## Flujo de caja
corta: Cuándo entra y cuándo sale la plata, por fecha real de movimiento.
ejemplo: Diciembre vende bien pero cobra en enero, y la factura del proveedor vence el 5. El flujo de caja es lo que muestra ese hueco antes de que pase.
relacionado: devengado, cuenta por pagar, cuenta por cobrar

## IVA
corta: El impuesto sobre las ventas que se le cobra al cliente y se le entrega a Hacienda.
ejemplo: Una consulta de ₡18 000 con IVA del 4 % se cobra a ₡18 720. Esos ₡720 no son de la clínica: se declaran y se pagan.
relacionado: tarifa de IVA, CABYS, comprobante electrónico

## Tarifa de IVA
corta: El porcentaje de IVA que le toca a cada cosa, según su código CABYS.
ejemplo: En Costa Rica los servicios veterinarios y varios medicamentos de uso animal llevan tarifas reducidas, no el 13 % general. La tarifa la define el CABYS, no la clínica.
relacionado: IVA, CABYS

## Buscador
corta: El cuadro de arriba que encuentra cualquier cosa del sistema escribiendo unas letras.
ejemplo: Escriba «Toby» y aparecen el paciente, su dueño y sus citas; escriba «cobrar» y aparece la acción. Se abre con Ctrl+K.
sinonimos: búsqueda global, Ctrl+K
relacionado: módulo, paciente, cliente
## Kárdex
corta: El historial de un producto: cada entrada, cada salida y con qué existencia quedó.
ejemplo: Del antibiótico: entraron 50 el 2 de octubre, salieron 3 el 4, 2 el 5… y hoy quedan 12. El kárdex es esa lista, en orden.
relacionado: existencia, movimiento de inventario, bodega

Sirve para dos cosas: encontrar dónde se perdió una unidad, y demostrar ante una auditoría cómo
se llegó a la existencia actual.

## Línea de negocio
corta: La parte del negocio a la que pertenece cada ingreso y cada gasto.
ejemplo: «Clínica», «Farmacia», «Estética», «Alimentos». Sirve para saber cuál deja plata y cuál no.
relacionado: centro de costo, margen, resultados

## Centro de costo
corta: El lugar o el área al que se le carga un gasto, para saber qué parte del negocio lo generó.
ejemplo: El recibo de la luz del mes se reparte entre Clínica y Estética según los metros de cada una.
relacionado: línea de negocio, gasto, resultados

## Lote
corta: El grupo de unidades de un producto que llegó junto y vence junto.
ejemplo: 40 dosis de vacuna, lote A2291, vencen en agosto. El número de lote va en la cartilla de vacunación.
relacionado: vencimiento efectivo, FEFO, existencia

## FEFO
corta: Sale primero lo que vence primero.
ejemplo: Hay dos lotes del mismo antibiótico, uno que vence en marzo y otro en septiembre. El sistema descuenta del de marzo, salvo que alguien elija otro a mano.
relacionado: lote, vencimiento efectivo

## Vencimiento efectivo
corta: La fecha en que un lote deja de servir de verdad, que puede ser antes de la del envase.
ejemplo: El frasco dice «vence en 2027», pero se abrió el lunes y dura 30 días abierto: su vencimiento efectivo es dentro de 30 días.
relacionado: lote, FEFO, envase abierto

## Margen
corta: Lo que queda de una venta después de restarle lo que costó.
ejemplo: Vende el alimento a ₡18 000 y le costó ₡13 500. El margen es ₡4 500, un 25 % del precio.
relacionado: costo promedio, precio, resultados, margen de contribución

## Margen de contribución
corta: Lo que deja una línea después de pagar lo que costó producirla, antes de tocar el alquiler y los servicios.
ejemplo: Grooming vendió ₡88 000 y gastó ₡20 000 en insumos: su margen de contribución es ₡68 000. El alquiler del local no entra en esa cuenta.
sinonimos: contribución marginal
relacionado: margen, línea de negocio, resultados, costo promedio

Es la medida principal de la pantalla de resultados porque **no depende de cómo se repartan los
gastos generales**: repartir el alquiler por ingresos o por metros cambia qué línea *parece*
rentable, y no cambia ni un colón del margen de contribución.

## Medio de pago
corta: Con qué paga el cliente: efectivo, tarjeta, transferencia, SINPE, crédito de la clínica.
ejemplo: Una misma cuenta se puede pagar con dos medios: parte en efectivo y parte con tarjeta.
relacionado: cobro, caja

## Módulo
corta: Una parte del sistema que se enciende o se apaga para cada clínica.
ejemplo: Una clínica que todavía no lleva inventario tiene el módulo apagado: no le aparece en el menú y nadie puede entrar aunque escriba la dirección.
relacionado: permiso, rol

Vetline Clinic tiene siete: **expediente**, **inventario**, **ventas** (la caja), **facturación**,
**CRM**, **finanzas** y **app del cliente**. Lo que su clínica no tenga encendido, no aparece.

## Movimiento de inventario
corta: Cada vez que algo entra, sale o se mueve de bodega, con su motivo.
ejemplo: Una entrada por compra, una salida por una atención, un traslado de Depósito a Farmacia, una baja por vencimiento.
relacionado: existencia, kárdex, bodega

Los movimientos **solo se agregan**: no se borran ni se editan. Un error se corrige con otro
movimiento que lo compense, y los dos quedan a la vista. Es lo que hace que el [[kárdex]] sirva.

## Nota de crédito
corta: El comprobante que anula o rebaja una factura ya emitida.
ejemplo: Facturó ₡32 500 de más por error. La factura no se borra —Hacienda ya la tiene—: se emite una nota de crédito por ₡32 500 que la deja sin efecto.
relacionado: comprobante electrónico, consecutivo, factura

## Orden de compra
corta: El pedido que la clínica le hace a un proveedor, antes de que llegue la mercadería.
ejemplo: Se le piden 40 cajas de vacuna a la droguería. La orden queda abierta hasta que llega el camión y se recibe.
relacionado: proveedor, cuenta por pagar, recepción

## Oportunidad
corta: Algo que el sistema detectó que se le puede ofrecer a un cliente, con su valor estimado.
ejemplo: «A Toby le vence la antirrábica en 20 días»: es una oportunidad de ₡12 000, y alguien la tiene que llamar.
relacionado: CRM, campaña, segmento, cliente

No es una venta: es una venta **posible**. Por eso se asigna a una persona, se trabaja y se
cierra —o no—, y eso es lo que después permite medir si el CRM sirve.
## Paciente
corta: El animal. En el sistema, cada mascota es un paciente con su propio expediente.
ejemplo: Ana Rodríguez es la propietaria; Nala y Simón son dos pacientes, con dos expedientes.
relacionado: propietario, expediente

## Permiso
corta: El derecho a hacer una cosa concreta en el sistema.
ejemplo: «Cobrar», «dar descuento», «ver los costos». Dos personas con el mismo puesto pueden tener permisos distintos.
relacionado: rol, módulo

Los permisos no se dan uno por uno a cada persona: vienen con el [[rol]]. La clínica puede
cambiar algunos.

## Rol
corta: El puesto que una persona tiene en el sistema, y que decide qué ve y qué puede hacer.
ejemplo: Recepción, Caja, Médico, Farmacia, Administrador. Una misma persona puede tener dos.
relacionado: permiso, módulo, personal

## Pasivo
corta: Algo que la clínica debe: plata, o trabajo que ya cobró y todavía no hizo.
ejemplo: Un paquete de cinco baños vendido es un pasivo de ₡45 000 hasta que se den los cinco baños. La plata entró; el trabajo no se hizo.
relacionado: paquete prepagado, saldo, cuenta por pagar, resultados

No es una deuda en el sentido de una factura impaga: es **lo que la clínica le debe a
alguien**, y por eso el ingreso de un paquete no se cuenta entero el día que se cobra.
## Precio
corta: Lo que la clínica le cobra al cliente por un producto o un servicio.
ejemplo: El alimento renal de 2 kg se vende a ₡18 000. Ese es su precio de lista; un convenio puede tener otro.
relacionado: catálogo, lista de precios, margen

## Lista de precios
corta: Un juego de precios distinto del de lista, para un grupo de clientes.
ejemplo: Los criaderos tienen un 10 % menos en alimentos. Esa es una lista de precios, no un descuento que alguien recuerda dar.
relacionado: precio, descuento, catálogo

## Producto
corta: Algo que se vende y se cuenta: existe en una bodega y se agota.
ejemplo: Un frasco de antibiótico, una bolsa de alimento, una jeringa.
relacionado: servicio, existencia, catálogo

## Servicio
corta: Algo que se vende y no se cuenta: trabajo de la clínica.
ejemplo: Una consulta, una radiografía, un baño. No tiene existencia, pero sí puede consumir productos.
relacionado: producto, catálogo, insumo

## Proveedor
corta: A quién le compra la clínica.
ejemplo: La droguería que trae las vacunas, la distribuidora del alimento, el laboratorio externo.
relacionado: orden de compra, cuenta por pagar

## Receptor
corta: A nombre de quién se emite un comprobante.
ejemplo: Si el cliente pide la factura a nombre de su empresa, el receptor es la empresa, con su cédula jurídica, aunque quien pague sea él.
relacionado: emisor, comprobante electrónico, propietario

## Propietario
corta: El dueño de la mascota. En el sistema, el cliente.
ejemplo: Ana Rodríguez, con su identificación, su teléfono y su correo. Sus dos mascotas cuelgan de ella.
relacionado: paciente, cliente, receptor

## Saldo
corta: Lo que falta pagar de una cuenta, o lo que queda a favor.
ejemplo: Cuenta de ₡120 000 con un abono de ₡50 000: el saldo es ₡70 000.
relacionado: cuenta, abono, cuenta corriente

## Segmento
corta: Un grupo de clientes que cumplen una condición, armado por el sistema y siempre al día.
ejemplo: «Dueños de perros mayores de 8 años que no vienen hace un año». El segmento se recalcula solo: quien deja de cumplir, sale.
relacionado: campaña, CRM

## Campaña
corta: Un mensaje que se le manda a un segmento de clientes.
ejemplo: Mandarle el recordatorio de la vacuna antirrábica a los 230 dueños cuya mascota la tiene vencida.
relacionado: segmento, CRM, consentimiento

## Sincronizar
corta: Hacer que dos sistemas tengan lo mismo, en los dos sentidos.
ejemplo: Una cita que se crea en Vetline aparece en el Google Calendar del médico, y un bloqueo que él ponga en Google le tapa ese rato en la agenda.
relacionado: agenda, calendario

## Importar
corta: Traer datos de otro sistema o de un archivo, una sola vez o cada día.
ejemplo: Traer las ventas del día del sistema anterior, o cargar el catálogo de productos desde una planilla.
relacionado: migración, catálogo

## Toma física
corta: Contar lo que de verdad hay en la bodega y ajustar lo que el sistema decía.
ejemplo: El sistema dice 12 frascos y hay 10. La toma física deja la existencia en 10 y guarda el ajuste de -2 con su motivo.
relacionado: existencia, movimiento de inventario, bodega

## Sesión de caja
corta: El período entre que se abre la caja y se cierra; todo lo que se cobra adentro pertenece a ella.
ejemplo: Se abre a las 8:00 con ₡50 000 de fondo y se cierra a las 18:00. Los 37 cobros del día son de esa sesión.
relacionado: caja, arqueo, cierre de caja

## Insumo
corta: El producto que se gasta al hacer un servicio y sale del inventario sin venderse aparte.
ejemplo: La jeringa y el algodón de una vacunación. No se le cobran al cliente por separado, pero sí bajan del inventario.
relacionado: servicio, producto, existencia

## Envase abierto
corta: Un frasco ya empezado, del que se saca de a poco.
ejemplo: Un frasco de 10 ml del que se usan 0,5 ml por paciente. El sistema lleva cuánto queda adentro y cuándo vence ya abierto.
relacionado: vencimiento efectivo, lote, medicamento controlado

## Medicamento controlado
corta: Un medicamento que la ley obliga a llevar en un libro aparte, con cada entrada y cada salida.
ejemplo: Los anestésicos y los opioides. Cada dosis que se usa se anota con el paciente, el médico y la cantidad exacta.
relacionado: libro de controlados, sustancia controlada, arqueo

## Libro de controlados
corta: El registro, en orden y sin huecos, de todo lo que entró y salió de un medicamento controlado.
ejemplo: Entraron 20 ampollas el 3 de octubre; salieron 2 el 5 para la cirugía de Nala, con la firma del médico. El saldo tiene que cuadrar con lo que hay en el resguardo.
relacionado: medicamento controlado, arqueo, sustancia controlada

## Sustancia controlada
corta: El principio activo que la ley controla, no la marca del producto.
ejemplo: «Ketamina» es la sustancia; «Ketalar 50 mg/ml» es el producto que la contiene. El libro se lleva por sustancia.
relacionado: medicamento controlado, libro de controlados

## Paquete prepagado
corta: Un conjunto de servicios que el cliente paga por adelantado y va consumiendo.
ejemplo: «Plan cachorro»: cuatro consultas y tres vacunas por un precio. Se paga una vez y se va descontando en cada visita.
relacionado: saldo, cuenta, fidelización

## Presupuesto
corta: Lo que algo va a costar, por escrito y antes de hacerlo, para que el dueño decida.
ejemplo: La cirugía con anestesia, los exámenes previos y la internación: ₡285 000. El dueño lo aprueba y recién entonces se opera.
relacionado: cargo, cuenta, consentimiento

## Registro
corta: Dejar algo anotado en el sistema, con su fecha y quién lo hizo.
ejemplo: Registrar un pago, registrar una vacuna aplicada, registrar la salida de un paciente.
relacionado: expediente, auditoría

## Ítem en la base
corta: Cada cosa que el sistema guarda como una fila propia: un paciente, un producto, una cita.
ejemplo: Si dos personas cargaron el mismo producto con nombres distintos, en la base hay dos ítems y las existencias quedan partidas en dos.
relacionado: catálogo, calidad de datos

## Auditoría
corta: El registro de quién hizo qué y cuándo, que no se puede borrar.
ejemplo: Quién anuló la factura del martes, a qué hora y con qué motivo.
relacionado: registro, permiso

## Cierre del mes
corta: Dejar el mes cuadrado: todo cobrado o anotado como pendiente, los gastos cargados y los números firmes.
ejemplo: El 3 de cada mes se revisa que no queden cuentas abiertas del mes anterior, se cargan los gastos y recién entonces se mira el resultado.
relacionado: devengado, conciliar, resultados

## Resultados
corta: Cuánto entró, cuánto salió y cuánto quedó en un período.
ejemplo: En noviembre entraron ₡8,4 millones, salieron ₡6,9 y quedaron ₡1,5.
relacionado: margen, línea de negocio, devengado

## Gasto
corta: Plata que sale y no es compra de mercadería para vender.
ejemplo: El alquiler, la luz, los salarios, el contador.
relacionado: centro de costo, cuenta por pagar, flujo de caja

## Diferencia de arqueo
corta: Lo que sobra o falta al contar la caja, comparado con lo que el sistema esperaba.
ejemplo: Esperaba ₡312 000 y hay ₡311 000: faltan ₡1 000. Queda anotado con quién cerró y qué explicación dio.
relacionado: arqueo, cierre de caja

## Descuento
corta: Rebajar el precio de algo, con un motivo y, si pasa cierto tope, con autorización.
ejemplo: Se le hace un 15 % a un cliente de siempre. Si el tope sin permiso es 10 %, el sistema pide que alguien lo autorice.
relacionado: precio, permiso, margen

## Tipo de cambio
corta: A cuántos colones equivale un dólar el día de la operación.
ejemplo: Una factura del proveedor viene en dólares. Se registra con el tipo de cambio del día, y en colones queda ese monto.
relacionado: comprobante electrónico, cuenta por pagar

## Tiquete electrónico
corta: El comprobante que se emite cuando el cliente no pide factura a su nombre.
ejemplo: Alguien compra una bolsa de alimento y se va. Se emite un tiquete electrónico, que también va a Hacienda.
relacionado: comprobante electrónico, factura, receptor

## Factura
corta: El comprobante emitido a nombre de un receptor identificado.
ejemplo: El cliente da su cédula para deducir el gasto: se emite una factura electrónica a su nombre, no un tiquete.
relacionado: comprobante electrónico, receptor, tiquete electrónico

## Cobranza
corta: El trabajo de conseguir que paguen lo que deben.
ejemplo: Llamar a los cuatro clientes cuya cuenta corriente pasó los 60 días.
relacionado: cuenta por cobrar, cuenta corriente, saldo

## Cuenta bancaria
corta: Cada cuenta del banco que la clínica usa, registrada en el sistema para poder conciliar.
ejemplo: La cuenta en colones del BAC y la de dólares. Las transferencias que entran caen en una de las dos.
relacionado: conciliar, medio de pago

## Recepción (de una compra)
sinonimos: recepción, recibir una compra
corta: Dar por recibida la mercadería que llegó, con su lote, su vencimiento y su costo.
ejemplo: Llegan 40 cajas de vacuna: se reciben contra la orden, se anota el lote y el vencimiento, y la existencia sube.
relacionado: orden de compra, lote, existencia, cuenta por pagar

## Migración
corta: Traer la historia de la clínica desde el sistema que usaba antes.
ejemplo: Seis años de clientes, mascotas, consultas y ventas del sistema anterior, cargados de una vez.
relacionado: importar, calidad de datos

## Dispensar
corta: Entregar el medicamento en la clínica, en vez de que el cliente lo compre afuera.
ejemplo: La receta tiene tres líneas; dos se dispensan (se cobran y bajan del inventario) y una se la lleva escrita para comprarla en otro lado.
relacionado: receta, existencia, cargo

## Receta
corta: Lo que el médico indica que el paciente debe tomar, por escrito y firmado.
ejemplo: Amoxicilina 250 mg, media tableta cada 12 horas, 7 días.
relacionado: posología, dispensar, expediente

## Posología
corta: Cómo se toma un medicamento: cuánto, por dónde, cada cuánto y por cuántos días.
ejemplo: «12,5 mg por kilo, por boca, cada 12 horas, 7 días».
relacionado: receta, dosis por kilo

## Dosis por kilo
corta: Una dosis que depende del peso del animal.
ejemplo: 12,5 mg por kilo en un perro de 18,4 kg son 230 mg. El sistema hace la cuenta y muestra los dos números, no solo el resultado.
relacionado: posología, receta

## Preventivo
corta: Lo que se le aplica al paciente sano para que no se enferme, y que se repite cada tanto.
ejemplo: Las vacunas, las desparasitaciones y —desde diciembre de 2026— la limpieza dental. Los tres tienen su próxima fecha y su aviso al dueño.
relacionado: vacuna, desparasitación, protocolo preventivo, recordatorio

Lo que distingue a un preventivo de cualquier otro servicio es que **el sistema sabe cuándo toca el
siguiente**: cada uno fija su próxima fecha al aplicarse, y de esa fecha sale el [[recordatorio]] al
dueño. Por eso tienen pestaña propia en el expediente y aparecen en
**Lo que se enviaría**.

## Protocolo preventivo
corta: Cada cuántos meses toca la próxima vacuna o desparasitación.
ejemplo: La séxtuple se repite cada 12 meses. Si la última fue en marzo, el sistema sabe que la próxima es en marzo del año que viene.
relacionado: vacuna, desparasitación, recordatorio

## Preventivo histórico
corta: Una vacuna o desparasitación aplicada antes de usar el sistema, o en otra clínica.
ejemplo: El dueño trae la cartilla con una vacuna de 2024 puesta en otro lado. Se carga para que el expediente esté completo.
relacionado: protocolo preventivo, expediente

No genera [[cargo]] ni mueve el inventario: acá no se aplicó nada.

## Tipo clínico
corta: Qué es un producto para la clínica: vacuna, antiparasitario, medicamento, insumo u otro.
ejemplo: Marcar «Vacuna séxtuple» como vacuna es lo que hace que aparezca cuando el médico registra una vacunación, y no la bolsa de alimento.
relacionado: producto, catálogo, vacuna

## Presentación
corta: La forma en que se vende un producto.
ejemplo: «Caja de 20 tabletas», «Frasco de 100 ml», «Dosis». El precio y la cantidad se cuentan en presentaciones, no en tabletas sueltas.
relacionado: producto, precio, existencia

## Recordatorio
corta: Un aviso automático que el sistema le manda al cliente en una fecha.
ejemplo: «A Nala le toca la vacuna el 12 de marzo». Sale solo, si el cliente aceptó recibir avisos.
relacionado: campaña, consentimiento, protocolo preventivo

## Cliente
corta: El dueño de la mascota, visto desde el mostrador. Es la misma ficha que el propietario.
ejemplo: En la agenda y en el expediente se le dice propietario; en la caja y en el CRM, cliente. Es la misma persona y la misma ficha.
relacionado: propietario, cuenta, CRM

## Caja
corta: La pantalla donde se cobra, y también el punto físico donde se recibe la plata.
ejemplo: Una clínica puede tener una sola caja, o dos: la del mostrador y la de la farmacia.
relacionado: sesión de caja, cobro, arqueo

## Inventario
corta: El módulo que lleva qué hay, dónde está y cuánto costó.
ejemplo: Catálogo, bodegas, existencias, compras, movimientos y toma física.
relacionado: existencia, bodega, kárdex, módulo

## Agenda
corta: El calendario de citas de la clínica.
ejemplo: Quién atiende a qué hora, en qué sala y a qué paciente.
relacionado: cita, sala, sincronizar

## Cita
corta: Un rato reservado en la agenda para atender a un paciente.
ejemplo: Nala, control posquirúrgico, martes 10:30, con la Dra. Ramírez, en el Consultorio 1.
relacionado: agenda, paciente, atención

## Sala
corta: Un espacio de la clínica que la agenda reserva, para que dos citas no se pisen.
ejemplo: Consultorio 1, Consultorio 2, Quirófano.
relacionado: agenda, cita

## CRM
corta: El módulo que lleva la relación con los clientes: a quién hay que llamar, qué campaña mandar, quién dejó de venir.
ejemplo: La bandeja del día muestra los seis clientes con algo pendiente esta semana.
relacionado: segmento, campaña, cliente, módulo

## Calendario
corta: El calendario personal del médico (Google), que se puede conectar con la agenda de la clínica.
ejemplo: Un bloqueo que el médico pone en su Google le tapa ese rato en la agenda de la clínica.
relacionado: sincronizar, agenda

## Vacuna
corta: Una aplicación que protege contra una enfermedad y que se repite cada cierto tiempo.
ejemplo: Séxtuple, antirrábica, triple felina. Cada una con su lote y su próxima fecha.
relacionado: protocolo preventivo, lote, tipo clínico

## Desparasitación
corta: La aplicación de un antiparasitario, interno o externo, que también se repite.
ejemplo: Desparasitación interna cada tres meses en un cachorro.
relacionado: protocolo preventivo, tipo clínico

## Calidad de datos
corta: La pantalla que junta lo que quedó incompleto o duplicado y deja arreglarlo.
ejemplo: Dos fichas de la misma persona, pacientes sin dueño, productos sin CABYS.
relacionado: ítem en la base, migración, catálogo

## Personal
corta: Las personas que trabajan en la clínica y entran al sistema.
ejemplo: Dar de alta a la recepcionista nueva, con su rol y sus permisos.
relacionado: rol, permiso

## Fidelización
corta: Lo que la clínica hace para que el cliente vuelva: puntos, paquetes, referidos, encuestas.
ejemplo: Un programa que da un beneficio a quien trae a un amigo.
relacionado: paquete prepagado, campaña, CRM

## Estudio
corta: Un examen que se le pide al paciente y cuyo resultado entra al expediente.
ejemplo: Un hemograma, una radiografía, una ecografía.
relacionado: expediente, atención, laboratorio

## Laboratorio
corta: Los exámenes de sangre, orina y similares, con sus valores y sus referencias.
ejemplo: Un hemograma con 18 analitos, cada uno con su valor y si está dentro o fuera del rango normal.
relacionado: estudio, expediente

## Línea de tiempo
corta: Todo lo que le pasó a un paciente, en orden y con su fecha.
ejemplo: Visitas, vacunas, estudios, recetas y documentos, uno debajo del otro, del más nuevo al más viejo.
relacionado: expediente, visita

Varias pestañas del expediente son **la misma línea de tiempo filtrada**: Visitas muestra solo las
atenciones, Imágenes y documentos solo los archivos. Por eso todas ordenan y fechan igual.

## Visita
corta: Cada vez que el paciente vino y se le registró una atención.
ejemplo: «Control anual y vacunación · 26 nov 2026 · Dra. Ramírez».
relacionado: atención, línea de tiempo

## Microchip
corta: El identificador que se le implanta al animal bajo la piel y se lee con un lector.
ejemplo: 900111222333444. Va en la ficha del paciente y sale en el certificado de vacunas.
relacionado: paciente, certificado de vacunas

## Certificado de vacunas
corta: El carné del paciente, emitido por la clínica y verificable por quien lo recibe.
ejemplo: La guardería pide el carné: se emite el PDF y se le manda al dueño por correo.
relacionado: vacuna, expediente, microchip

## Estancia
corta: Un paciente que se queda internado en la clínica.
ejemplo: Se opera a las 10:00 y se queda en observación hasta el día siguiente.
relacionado: atención, hospitalización

## Hospitalización
corta: Que el paciente se quede internado. En el sistema se marca como estancia en su atención.
ejemplo: «Se queda en la clínica» en la atención abierta, con el motivo.
relacionado: estancia, atención, línea de negocio
