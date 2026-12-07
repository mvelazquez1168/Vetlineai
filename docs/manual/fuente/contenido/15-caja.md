---
id: caja
titulo: Caja y cobros
icono: caja
resumen: Abrir la caja, cobrar, llevar las cuentas abiertas y cerrar el día con el arqueo.
bajada: Donde el trabajo de la clínica se convierte en plata: la sesión de caja, el cobro, las cuentas que quedan abiertas y el cierre.
origen: sistema
modulo: ventas
---

## Para qué sirve

La caja es donde se cobra. Todo lo que el equipo carga durante el día —los [[cargo|cargos]] de una
[[atención]], una venta de mostrador, un [[paquete prepagado]]— llega acá, a la [[cuenta]] del
cliente, y acá se cobra.

El día entero vive dentro de una **[[sesión de caja]]**: se abre a la mañana con un fondo, se
cobra, y se cierra a la noche contando la plata. Lo que se cobre fuera de una sesión abierta no se
puede cobrar: el sistema no deja.

**Quién lo usa.** Caja, sobre todo. También cobran el médico, recepción y farmacia; el contador
solo mira.

| Rol | Qué puede hacer |
|---|---|
| Caja | Abrir y cerrar la sesión, cobrar, mover efectivo, emitir comprobantes |
| Médico, recepción, farmacia | Cobrar |
| Administración | Todo, y además aprobar lo que otros piden |
| Contador | Solo mirar |

## Antes de empezar

:::antes
- El módulo **ventas** habilitado.
- Al menos una [caja configurada](cap:puesta-en-marcha#10-la-caja), con sus denominaciones y sus
  motivos de descuento.
- Los [servicios y productos del catálogo](cap:puesta-en-marcha#7-los-servicios-y-sus-precios),
  con su [[precio]] y su [[CABYS]].
- Para emitir el [[comprobante electrónico]], el
  [emisor configurado](cap:puesta-en-marcha#9-el-emisor-de-facturacion-y-los-cabys).
:::

## La pantalla

{{captura caja-del-dia | **Caja › Caja del día**, con la sesión abierta.}}

{{partes
1. **La sesión**: qué caja es, quién la abrió, cuándo y con qué fondo.
2. **Movimiento de efectivo**: entradas y salidas que no son ventas.
3. **Cerrar con arqueo**: el cierre del día.
4. **Cobrar**: abre una cuenta nueva y lleva a la pantalla de [[cobro]].
5. **Cobrado hoy**, repartido por [[medio de pago]]: efectivo, tarjetas, SINPE Móvil, efectivo en
   dólares, a crédito y contra [[anticipo]].
}}

## Cómo se hace cada cosa

### Abrir la caja

:::pasos
1. Entre a **Caja › Caja del día**.
2. Si no hay sesión abierta, presione **Abrir caja**.
3. Cuente el fondo con el que arranca y escríbalo, en colones y en dólares si la clínica recibe
   las dos monedas.
4. Confirme.
   > La sesión queda abierta a su nombre, con la fecha y la hora.
:::

### Cobrar una cuenta

{{captura caja-cobro | La pantalla de cobro.}}

:::pasos
1. En **Caja del día**, presione **Cobrar**, o busque la cuenta en **Cuentas abiertas** y presione
   **Cobrar** en su fila.
2. En **Cliente de la cuenta**, busque al cliente por nombre, cédula, teléfono o **nombre de la
   mascota**. Si es una venta de paso, **Venta sin cliente (contado)**.
3. En **Qué se lleva**, escriba el producto, el servicio o el paquete.
   > Con el foco en ese campo, **el lector de código de barras escribe solo**: apunte y dispare.
4. Ponga la **Cantidad** y presione **Agregar**.
5. Repita por cada cosa que se lleva.
6. Presione **Cobrar (F4)**.
7. Elija el o los [[medio de pago|medios de pago]] y confirme.
   > Una misma cuenta se puede pagar con varios medios: parte en efectivo y parte con tarjeta.
:::

:::consejo
**Cliente de la cuenta** no es lo mismo que a nombre de quién sale el comprobante. El primero
decide de quién son los [[paquete prepagado|paquetes]], el [[saldo]] a favor, los beneficios y la
[[cuenta corriente]]; el [[receptor]] del comprobante se elige después, al emitir.
:::

### Cambiar la lista de precios de una venta

En **Lista de precio de esta venta** se elige con qué [[lista de precios]] se cobra: el precio base
del catálogo, un convenio, una tarifa nocturna.

:::importante
La lista **rige las líneas que se agreguen de ahí en adelante**. Las ya cargadas no se vuelven a
tasar, y el sistema lo dice: «el precio con el que entró una línea es un hecho». Si se equivocó de
lista, quite las líneas y vuelva a cargarlas.
:::

### Las cuentas que quedan abiertas

{{captura caja-cuentas-abiertas | **Cuentas abiertas**, ordenadas por antigüedad.}}

Una [[cuenta]] puede quedar abierta varios días acumulando [[cargo|cargos]] —es lo normal en un
internado—. La lista las muestra con su antigüedad y avisa cuántas pasaron el plazo:
«5 lleva(n) más de 3 día(s) sin cobrarse».

El plazo lo fija la [política **Alerta de cuentas abiertas**](cap:puesta-en-marcha#11-las-politicas).

### Mover efectivo que no es una venta

**Movimiento de efectivo** registra lo que entra o sale de la caja sin ser un cobro: la compra de
cloro, el retiro del mediodía a la caja fuerte. Cada movimiento lleva quién lo hizo y por qué, y
entra en la cuenta del [[arqueo]].

### Cerrar el día con arqueo

{{captura caja-lo-que-deberia-haber | **Lo que debería haber**: lo que el sistema calculó, contra lo que se va a contar.}}

El bloque **Lo que debería haber** es el cálculo del sistema, separado por medio de pago. Es con lo
que se compara el conteo.

:::pasos
1. Presione **Cerrar con arqueo**.
2. Cuente el efectivo **por denominación**, en la planilla que trae las denominaciones que la
   clínica configuró.
3. Confirme el conteo.
   > Recién ahí el sistema muestra **lo esperado**, la **[[diferencia de arqueo|diferencia]]** y
   > pide el motivo. Es lo que convierte el arqueo en una medición y no en una copia — y se puede
   > cambiar en las [políticas](cap:puesta-en-marcha#11-las-politicas).
4. Explique la diferencia, si la hay, y cierre.
5. **Comprobante del cierre** baja el documento del cierre.
:::

:::importante
Una diferencia **no impide cerrar**: queda anotada con su motivo y con quién cerró. Lo que sí puede
pedir autorización es una diferencia mayor que el **umbral** que la clínica haya puesto.
:::

### Lo que hay que pedirle a alguien

{{captura caja-aprobaciones | **Caja › Aprobaciones**.}}

Anular un cobro, pasar el tope de [[descuento]] o cerrar con una diferencia grande son cosas que
el cajero **pide** y otra persona **resuelve**. La pantalla lo dice: «Quien pide no puede aprobar
su propia solicitud: tiene que resolverla otra persona».

Cada solicitud muestra **qué se pide**, el motivo, el monto, quién lo pidió y —lo más útil— **qué
va a pasar al aprobar**: «Se anula el cobro y sale la nota de crédito. El dinero lo devuelve el
cajero».

## Estados de una cuenta

| Estado | Qué significa |
|---|---|
| **Abierta** | Acumula cargos. Puede quedar así varios días |
| **Atrasada** | Abierta más días que el plazo de la política |
| **Cobrada** | Se pagó, total o parcialmente con [[abono\|abonos]] |
| **Anulada** | Se dejó sin efecto, con su aprobación y su [[nota de crédito]] |

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Sin sesión de caja: abra una para poder cobrar» | La pantalla de cobro no recibió la sesión | Vuelva a **Caja › Caja del día** y entre por **Cobrar**. Ver el aviso de abajo |
| «Todavía no hay nada en la cuenta.» | La cuenta está vacía | Agregue lo que se lleva. Con la cuenta en cero, **Cobrar** no se habilita |
| «Asocie el cliente a la cuenta para ver sus paquetes y poder venderle uno.» | La cuenta es sin cliente | Busque al cliente en **Cliente de la cuenta** |
| «Quien pide no puede aprobar su propia solicitud» | Intentó aprobar lo que usted mismo pidió | Lo resuelve otra persona con permiso |

:::importante
**Entre a cobrar siempre desde «Caja del día».** Si llega a la pantalla de cobro por otro camino
—el buscador {{tecla Ctrl+K}} con «Cobrar», o el botón **Nueva venta** del tiquete ya impreso—, la
pantalla abre **sin la sesión**: muestra el aviso de arriba y el botón **Cobrar (F4)** no se
habilita, aunque la clínica tenga la caja abierta y la cuenta tenga cargos. Está anotado como
V-015.
:::

{{captura caja-sin-sesion | El encabezado de la pantalla de cobro cuando se llegó sin la sesión.}}

## Preguntas frecuentes

**¿Puedo cobrar parte ahora y parte después?**
Sí: eso es un [[abono]]. La cuenta queda con [[saldo]] y se termina de cobrar después.

**El cliente paga con dos tarjetas.**
Se puede: en el cobro se cargan varios [[medio de pago|medios de pago]].

**Me equivoqué en un cobro ya hecho.**
Se pide la anulación desde el cobro. La aprueba otra persona y sale la [[nota de crédito]].

**¿Qué pasa si cierro la caja y después llega un cliente?**
Lo que cobre después entra en la sesión del día siguiente. Si todavía no cerró, no cierre.

**El efectivo no cuadra por ₡500.**
Cierre igual y explique el motivo. Lo que no hay que hacer es «acomodar» el conteo: la diferencia
anotada es lo que después permite encontrar de dónde salió.

:::sedes
La [[sesión de caja]], el [[arqueo]], la caja chica y los movimientos de efectivo son **de cada
sede**: cada local abre y cierra la suya, y su arqueo cuenta solo su plata.

La [[cuenta]] del cliente, su [[cuenta corriente]] y sus [[paquete prepagado|paquetes]] son **de la
clínica**: una cuenta abierta en una sede se puede cobrar en otra, y un paquete comprado en
cualquiera se consume en todas.

La numeración de cuentas es **por sede**, así que dos cajas de dos locales cobrando a la vez no se
pisan.
:::

## Relacionado

- [Facturación electrónica](cap:facturacion?)
- [Presupuestos](cap:presupuestos?)
- [Paquetes prepagados](cap:paquetes?)
- [Descuentos](cap:descuentos?)
- [Finanzas](cap:finanzas?)
- [Expediente y atención](cap:expediente)
- [Varias sucursales](cap:sucursales)
