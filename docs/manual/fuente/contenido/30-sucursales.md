---
id: sucursales
titulo: Varias sucursales
icono: clinica
resumen: EN DESARROLLO · Cómo va a trabajar una clínica con más de un local: qué es de cada sede y qué es de la clínica entera.
bajada: EN DESARROLLO. El cliente y su expediente van a ser de la clínica; la caja, la bodega y la agenda, de cada local. Esa sola frase explica casi todo el capítulo.
origen: especificacion
modulo: expediente
---

:::importante
**Esto todavía no está disponible.** El soporte para varias sucursales **está en desarrollo**: se
construyó en una rama aparte y **no está en el sistema que usted usa hoy**.

Este capítulo describe **cómo va a funcionar**, y está escrito desde la especificación: sus
ilustraciones son **esquemas**, no capturas de pantallas que existan. Hasta que se una, una clínica
con dos locales se maneja como hasta ahora.
:::

## Para qué sirve

Una clínica puede tener **más de un local**: la sede de siempre y la que abrió en Escazú, o cuatro
sucursales de una cadena. Vetline Clinic las maneja **como una sola clínica con varias sedes**, y
no como varias clínicas separadas.

La diferencia no es un detalle técnico, es la razón de ser de todo el capítulo:

:::importante
**El cliente y su mascota son de la clínica, no de la sucursal.** La señora que lleva a Toby a
Curridabat el martes y a Escazú el viernes es **una clienta con un expediente**. En Escazú ven la
historia completa: las vacunas, las alergias, la cirugía del año pasado y lo que debe.

Si cada sucursal fuera una clínica aparte, ese expediente quedaría partido en dos. Eso es
exactamente lo que no se quiere.
:::

**Quién lo usa.** La dirección crea y configura las sedes. Todo el personal elige en cuál está
trabajando.

## Antes de empezar

:::antes
- Esto aparece **solo si la clínica tiene más de un local**. Con uno solo, nada de este capítulo
  se ve en pantalla.
- Los [datos de la clínica](cap:puesta-en-marcha#1-los-datos-de-la-clinica) cargados: la sede que
  ya existe se arma con ellos.
- Si factura electrónicamente, el **código de sucursal** que Hacienda le asignó a cada local
  (`001`, `002`…).
:::

## Lo primero que hay que entender: qué es de quién

| Es de **la clínica entera** | Es de **cada sede** |
|---|---|
| Los **clientes** y sus datos de contacto | La **caja**: sesiones, arqueos, caja chica, vales |
| Los **pacientes** y todo el [[expediente]] | Las **bodegas** y lo que hay en cada una |
| Los **consentimientos** y las preferencias de aviso | La **agenda**: salas, equipos y horario de atención |
| La **[[cuenta corriente]]** y el [[saldo]] del cliente | Los **medicamentos controlados**: resguardo, responsable y libro |
| Los **[[paquete prepagado\|paquetes prepagados]]** | Las **órdenes de compra** |
| El **catálogo** de servicios, productos y medicamentos | Los **precios**, si esa sede tiene lista propia |
| La **marca** de la clínica: nombre, logo, colores | La **dirección**, el teléfono y el WhatsApp del local |
| La **fidelización** y los referidos | |

Dos consecuencias que se notan todos los días:

- **Un paquete de cinco baños comprado en Curridabat se consume en Escazú.** Es del cliente, no
  del local.
- **La plata en la caja de Escazú es de Escazú.** Se abre, se arquea y se cierra ahí, y no se
  mezcla con la de Curridabat.

## Las sedes

{{esquema sedes-configuracion | **Configuración › Sedes**: los locales de la clínica.}}

Cada sede tiene **un código corto** —el que usa el equipo—, un nombre, su dirección, su teléfono,
su WhatsApp y, si la clínica factura, **su código de sucursal de Hacienda**.

### La sede principal

Una de ellas es **la principal**, y es más que un rótulo: es **a dónde va lo que no dice de qué
sede es**. Un cliente cargado antes de abrir el segundo local, un reporte de hace dos años, un
dato que llega sin sede: todo eso cuelga de la principal.

:::importante
**La sede principal no se puede desactivar.** Si un local cierra, se desactiva esa sede —deja de
aparecer para elegir— pero **no se borra**: lo que se atendió y se cobró ahí sigue en su lugar,
con el nombre del local que lo hizo.
:::

### Crear una sede

:::pasos
1. Entre a **Configuración › Sedes**.
2. **Nueva sede**.
3. Póngale **código** y **nombre** —«ESC», «Escazú»—.
4. Cargue **dirección, teléfono y WhatsApp**: son los que salen en los avisos a los clientes de
   esa sede, no los de la casa matriz.
5. Si factura, escriba el **código de sucursal de Hacienda**. No puede repetirse dentro de la
   clínica.
6. Guarde, y **asigne a las personas** que trabajan ahí.
:::

:::consejo
Cuando crea la **segunda** sede es cuando aparece todo lo demás: el selector en la barra, la
columna de sede en las listas y el selector de los reportes. Antes de eso, el sistema se ve igual
que siempre.
:::

## Elegir en qué sede está trabajando

{{esquema selector-de-sede | El selector de sede en la barra de arriba, y la misma barra en una clínica de un solo local.}}

{{partes
1. **El selector**, al lado del buscador. Dice en qué local está parado el sistema en este
   momento.
2. **Todas las sedes**, que solo ven quienes tienen el permiso de cadena —la dirección, la
   contabilidad—.
}}

La sede elegida **queda guardada para cada persona**, igual que la pantalla de entrada y el aviso
sonoro: mañana entra donde la dejó. Una recepcionista de Escazú no tiene que elegir su local todos
los días.

### Qué cambia según la sede elegida

| Pantalla | ¿Filtra por sede? |
|---|---|
| [Agenda](cap:agenda), [caja](cap:caja), [inventario](cap:inventario), la bandeja de [WhatsApp](cap:whatsapp) | **Sí.** Muestran lo de la sede activa |
| [Clientes](cap:pacientes) y [expediente](cap:expediente) | **No.** El cliente es de la clínica |
| [Reportes](cap:finanzas) y tableros | Tienen **su propio selector**: «Todas las sedes» o una |

:::importante
En los reportes el selector es aparte **a propósito**: ahí la pregunta suele ser justamente
comparar un local con otro, y mirarlos de a uno obligaría a sumar a mano.
:::

## Quién entra a qué sede

Cada persona tiene **las sedes en las que trabaja**, asignadas desde su ficha en
[Administración › Personas](cap:puesta-en-marcha#3-el-personal-y-sus-roles). En el selector solo
aparecen esas.

Los roles de cadena —dirección, administración, contabilidad— llevan además el permiso de **ver
todas las sedes**, que es lo que habilita la opción «Todas las sedes» y los reportes consolidados.

:::importante
**Los permisos de siempre no cambian.** Quien puede cobrar sigue pudiendo cobrar, y quien no,
tampoco. Lo único que agrega la sede es **sobre qué locales** se aplica ese permiso.
:::

## El inventario, bodega por bodega

Cada bodega **pertenece a una sede**. Las [[existencia|existencias]], los movimientos, el [[kárdex]] y las
alertas de mínimo son de la bodega, así que son de la sede: el frasco que está en Heredia no
aparece como disponible en Curridabat.

Una sede puede tener más de una bodega —el dispensario y la farmacia, por ejemplo— y la clínica
puede marcar una como **bodega central**, la que surte a las demás.

### Pasar mercadería de una sede a otra

{{esquema traslado-entre-sedes | Un traslado entre dos sedes, con la mercadería en tránsito.}}

:::pasos
1. En la sede que envía, registre el **traslado**: la bodega de origen, la sede y la bodega de
   destino, y lo que sale, con su [[lote]].
2. La mercadería queda **en tránsito**.
3. Cuando llega, la sede que recibe **confirma la entrada**. Recién ahí suma en su bodega.
:::

:::importante
**Mientras está en tránsito no cuenta como existencia de nadie.** Es la única forma de que el
inventario de la cadena cuadre mientras la caja va en el carro: si sumara en las dos puntas,
habría frascos de más; si no estuviera en ninguna, parecerían perdidos.

Si lo que llega **no es lo que salió**, la sede que recibe anota lo que recibió de verdad y **la
diferencia queda registrada con su motivo**. Nadie la hace desaparecer ajustando una existencia a
mano.
:::

## La caja y la facturación

- **Cada caja es de una sede.** Se abre, se arquea y se cierra en su local.
- **Los números de cuenta no chocan.** Dos cajas de dos sedes cobrando al mismo tiempo no se pisan
  el [[consecutivo]].
- **Cada sede factura con su código de sucursal de Hacienda.** La clínica tiene **un solo emisor**
  —una cédula, un certificado— con **una sucursal por local**, que es como Hacienda espera que se
  haga.
- En la factura queda **en qué sede se cobró**, y no se deduce de la caja: una caja puede mudarse
  de local, y el comprobante ya se emitió.

:::importante
**El próximo número de cada clínica no cambia al abrir una segunda sede.** La numeración que venía
corriendo pasa a la sede principal y sigue donde iba. Un salto en el consecutivo de Hacienda es
una pregunta que nadie quiere contestar.
:::

### Los precios

El **precio del catálogo es el de la sede principal**. Una sede puede tener **su propia lista de
precios** —el alquiler de Escazú no es el de Heredia— y, cuando no la tiene, cobra el del
catálogo.

## La agenda

Cada sede tiene **sus salas, sus equipos y su horario de atención**, y cada médico tiene **en qué
sedes atiende y en qué horario de cada una**. Al agendar una cita se elige la sede, con la activa
ya puesta.

En la [app del cliente](cap:app-cliente), el dueño **elige la sucursal al reservar** y ve las
franjas de esa sede: su horario y sus médicos.

## Los medicamentos controlados

Son el caso más estricto, y por eso van por sede sin excepción: **el resguardo, el responsable y
el libro de control son de cada local**. Lo que entra y sale en Escazú se asienta en el libro de
Escazú.

:::importante
Un libro por establecimiento no es una preferencia de la clínica: es lo que se inspecciona en el
local. Mezclar dos sedes en un solo libro deja un libro que no cuadra con ninguna de las dos.
:::

## Los reportes

Todo tablero y todo reporte tiene «**Todas las sedes**» o una sola, y **la suma de las sedes es
igual al consolidado**. Quien no tiene el permiso de cadena ve únicamente las sedes que tiene
asignadas.

La [estacionalidad y la proyección](cap:finanzas), y las herramientas del asesor, se pueden mirar
por sede y comparar entre locales: de eso se trata tener una cadena.

## Los avisos a los clientes

Un recordatorio de cita **sale firmado con la sede de esa cita**: su dirección y su teléfono. Al
cliente no le sirve la dirección de la casa matriz para ir a Heredia.

Los segmentos y las campañas del [CRM](cap:crm) se pueden filtrar por sede, tomando **la sede de
la última atención** del cliente.

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| No aparece el selector de sede | La clínica tiene un solo local | Es lo previsto: con una sede, el selector no se dibuja |
| Una sede no aparece en el selector | Esa persona no la tiene asignada | Agréguesela desde su ficha en **Personas** |
| «Ya hay una sede con ese código de sucursal» | Dos locales con el mismo `001` | Cada sede lleva el código que Hacienda le asignó, y no se repite |
| No se puede desactivar la sede | Es la principal | Primero marque otra como principal |
| El traslado no suma en la bodega de destino | Nadie confirmó la entrada | La sede que recibe tiene que confirmarla |
| Un producto figura en cero y usted lo vio ayer | Está en la bodega de otra sede, o en tránsito | Mire la existencia **de la cadena**, no la de su sede |

## Preguntas frecuentes

**¿Tengo que cargar al cliente otra vez en la otra sede?**
No. El cliente, la mascota y el expediente son de la clínica.

**¿El cliente puede pagar en una sede lo que debe de otra?**
Sí: la cuenta corriente es de la clínica.

**¿Y un paquete de baños?**
Se consume donde quiera. También es del cliente.

**¿Cada sede necesita su propia cédula jurídica?**
No. La clínica factura con **un emisor** y cada local usa **su código de sucursal**.

**Tengo un solo local. ¿Esto me cambia algo?**
Nada. Con una sola sede no hay selector, no hay columna nueva y los números siguen donde iban.

**¿Puedo ver todo junto?**
Con el permiso de cadena, sí: **Todas las sedes**, en el selector y en los reportes.

**Abrí un local nuevo. ¿Pierdo el historial?**
No. Todo lo que había queda en la sede principal, y el local nuevo empieza con su caja, su bodega
y su agenda.

## Relacionado

- [Puesta en marcha](cap:puesta-en-marcha)
- [Inventario](cap:inventario)
- [Caja](cap:caja)
- [Facturación electrónica](cap:facturacion)
- [Medicamentos controlados](cap:controlados)
- [Agenda y citas](cap:agenda)
