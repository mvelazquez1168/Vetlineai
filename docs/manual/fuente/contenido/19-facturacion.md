---
id: facturacion
titulo: Facturación electrónica
icono: comprobante
resumen: Lo que se le emite a Hacienda y lo que se recibe de los proveedores.
bajada: Los comprobantes que salen, el estado que Hacienda devuelve, los que llegan de los proveedores y a nombre de quién se factura.
origen: sistema
modulo: facturacion
---

## Para qué sirve

En Costa Rica una venta no se documenta con un papel: se emite un **[[comprobante electrónico]]**,
se le manda a Hacienda, y Hacienda lo acepta o lo rechaza. Esta pantalla es donde se ve todo eso.

Tiene dos mitades:

- **Emitidos**: lo que la clínica le facturó a sus clientes, con **el estado que Hacienda
  devolvió**.
- **Recibidos**: lo que los proveedores le facturaron a la clínica, y el mensaje con el que se
  aceptan o se rechazan.

**Quién lo usa.** Caja emite al cobrar; el contador revisa; la administración configura.

| Rol | Qué puede hacer |
|---|---|
| Caja, médico, farmacia | Emitir |
| Contador | Ver todo, descargar el mes |
| Administración | Además, configurar el [[emisor]] y los perfiles |
| Recepción, asistente, estética | No lo ven en el menú |

## Antes de empezar

:::antes
- El [emisor configurado y sus credenciales](cap:puesta-en-marcha#9-el-emisor-de-facturacion-y-los-cabys).
  La propia pantalla lleva la lista de los diez puntos que faltan.
- El [[CABYS]] y la [[tarifa de IVA]] de cada servicio y producto que se vaya a facturar.
- Los datos del [[receptor]], si se emite una factura y no un tiquete.
:::

## La pantalla

{{captura facturacion-lista | **Comercial › Facturación electrónica**.}}

{{partes
1. El aviso de lo que **todavía no llegó a Hacienda**: «1 comprobante pendiente de transmitir». Se
   reintentan solos cada minuto.
2. **Emitir**: el caso suelto, a mano.
3. **Recibidos**: las facturas de los proveedores.
4. **Emisor** y **Perfiles de facturación**: la configuración.
5. La lista, con el **consecutivo**, el tipo, la fecha, el receptor, el total y **el estado en
   Hacienda**.
}}

:::importante
**Un comprobante pendiente de transmitir no bloquea la venta.** El sistema lo dice: «Se reintentan
solos cada minuto. La venta no se bloquea: el comprobante ya está firmado». Si Hacienda está
caída, se cobra igual y el comprobante sale cuando vuelva.
:::

## El interruptor de envío a Hacienda

{{captura facturacion-interruptor | **Facturación › Emisor y credenciales**: el interruptor, arriba de la lista de verificación.}}

Arriba de todo, en **Emisor y credenciales**, está la decisión más importante de esta pantalla:
**¿se manda a Hacienda, o todavía no?**

> **Enviar comprobantes a Hacienda — ENCENDIDO.** Con el envío apagado, la caja cobra igual y cada
> venta queda con un documento interno sin valor fiscal. Es lo que permite empezar a cobrar antes de
> terminar de configurar la facturación electrónica.

:::pasos
1. Entre a **Ventas › Facturación electrónica › Emisor**.
2. Lea el interruptor de arriba: dice **ENCENDIDO** o **APAGADO**.
3. **Apagar el envío** pide confirmación. **Encenderlo, no.**
   > La diferencia no es un descuido: apagar **cambia lo que el cliente recibe**.
:::

:::importante
**Hay dos apagados y no son lo mismo.**

| Cuál | Quién lo puede encender |
|---|---|
| **El de la clínica** | Usted, desde este interruptor |
| **El de la plataforma** —falta el certificado, la clave venció— | Nadie desde acá: **el botón ni siquiera aparece** |

Es a propósito: ofrecer un botón que va a fallar deja a quien lo aprieta pensando que el problema es
suyo.
:::

:::irreversible
**Lo cobrado mientras el envío estuvo apagado no se manda después.** Emitirlo más tarde duplicaría
el ingreso declarado. Cada una de esas ventas quedó con su
[documento interno](cap:caja#cuando-la-clinica-todavia-no-factura-electronicamente), y quien
necesite factura electrónica tiene que pedirla en la clínica.
:::

Debajo del interruptor está **¿Se puede facturar ya?**, la lista de verificación de diez puntos, con
el conteo de los que están listos —«7 de 10 listos»— y, por cada uno que falta, **qué falta,
cómo se resuelve** y un **Ir a resolverlo** que lleva hasta ahí.

## Los tipos de comprobante

| Tipo | Cuándo |
|---|---|
| **Factura electrónica** | El cliente da su identificación y la quiere a su nombre |
| **[[Tiquete electrónico]]** | Venta sin identificar. Es el que corresponde cuando no hay datos del receptor |
| **Nota de crédito electrónica** | Anula o rebaja una factura ya emitida |
| **Nota de débito electrónica** | Aumenta una factura ya emitida |
| **Recibo electrónico de pago** | El pago de una venta a crédito |

:::consejo
**Un comprobante emitido no se borra** — Hacienda ya lo tiene y el [[consecutivo]] no puede
saltarse. Lo que corrige un error es una [[nota de crédito]].
:::

## Estados en Hacienda

| Estado | Qué significa | Qué hacer |
|---|---|---|
| **Aceptado por Hacienda** | Listo | Nada |
| **Aceptado parcialmente** | Hacienda lo aceptó con observaciones | Revisar el detalle |
| **Esperando respuesta** | Se mandó y Hacienda todavía no contesta | Esperar |
| **Pendiente de transmitir** | Firmado, todavía no salió | Se reintenta solo |
| **Rechazado** | Hacienda lo rechazó | Ver el motivo, corregir y emitir de nuevo |
| **Con error** | Falló antes de llegar | Ver el detalle |
| **Borrador (sin numerar)** | Se guardó sin emitir | No consumió consecutivo |

## Emitir un comprobante a mano

{{captura facturacion-emitir | **Emitir un comprobante**.}}

La pantalla aclara para qué es: «Para el caso suelto. **Lo normal es que caja emita** por la API».

:::pasos
1. Entre a **Facturación electrónica › Emitir**.
2. Elija el **Tipo**, la **Condición de venta**, el **[[Medio de pago]]** y la **Moneda**.
3. Elija el **Receptor**: búsquelo, o **Registrar a quién se le factura** si es nuevo.
   > «Una factura necesita identificación. **Sin ella, se emite tiquete**».
4. Si quiere, cargue la **Dirección del receptor**. Es opcional; si la pone, va en el XML y en el
   PDF.
5. Cargue las líneas.
   > Los **Totales** los calcula el mismo motor que emite, con las reglas del Anexo de Hacienda:
   > son los que va a tener el comprobante, no una estimación.
6. **Emitir y enviar**, o **Guardar borrador**.
:::

:::consejo
Mientras falte algo, el botón de emitir lo dice en una lista concreta: «Una factura exige la
identificación del receptor», «Línea 1: falta el detalle». No hay que adivinar qué falta.
:::

## A nombre de quién se factura: los perfiles

{{captura facturacion-perfiles | **Perfiles de facturación**.}}

A veces el que paga no es el dueño de la mascota: su empresa, una fundación, un familiar. Para eso
están los **perfiles de facturación**.

:::pasos
1. Entre a **Facturación electrónica › Perfiles de facturación**.
2. **Nuevo perfil**: nombre o razón social, tipo y número de identificación, correo, teléfono y
   dirección.
3. **Ligar a un cliente** para que aparezca como opción cuando se le facture a esa persona.
:::

:::importante
El perfil cambia **a nombre de quién sale el comprobante**, nada más. «La [[cuenta]] y el
[[expediente]] siguen siendo del dueño».
:::

## Los comprobantes que llegan de los proveedores

{{captura facturacion-recibidos | **Comprobantes recibidos**.}}

:::pasos
1. Entre a **Facturación electrónica › Recibidos**.
2. **Cargar un XML** con el archivo que le mandó el proveedor.
   > El sistema lo valida contra el esquema de Hacienda.
3. Acepte o rechace. El sistema responde con el **mensaje receptor**, que es lo que Hacienda
   espera de quien recibe una factura.
:::

**Descargar el mes (XML)** baja todos los del período, que es lo que suele pedir el contador.

:::consejo
Desde un comprobante recibido se puede registrar la compra en inventario sin volver a escribir las
líneas. Ver [Compras y proveedores](cap:compras?).
:::

## Cuando a un ítem le falta el CABYS

Un servicio o un producto **sin [[CABYS]] o sin [[tarifa de IVA]] no se puede facturar**. Hasta el
14 de diciembre eso obligaba a salir del cobro, ir al catálogo, arreglarlo y volver a empezar.

Ahora **se asigna sin salir del cobro**: el sistema dice **qué ítems están incompletos y qué les
falta** —el CABYS, la tarifa o las dos cosas—, se completan ahí mismo y la venta sigue.

:::importante
**Lo que se asigna queda en el catálogo**, no solo en esa factura. Si no, el mismo servicio
volvería a frenar el cobro mañana.
:::

:::importante
**En un [[paquete prepagado]] el CABYS se valida ítem por ítem, no en el paquete.** Un paquete de
cinco baños más una consulta son dos cosas distintas para Hacienda, y cada una lleva el suyo.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Una factura exige los datos del receptor. Para una venta sin identificar, el comprobante que corresponde es el tiquete.» | Eligió factura sin receptor | Cargue la identificación o emita un tiquete |
| «Línea 1: falta el detalle.» | Una línea está incompleta | Complete la descripción |
| «N comprobante(s) pendiente(s) de transmitir» | Hacienda no contestó todavía | Se reintenta solo cada minuto |
| **Rechazado** en la lista | Hacienda encontró algo mal | Abra el comprobante: el motivo viene de Hacienda. Lo más común son datos del emisor que no coinciden con el ATV |
| «Sin CABYS no se puede emitir esa línea.» | El servicio o producto no tiene su código | Asígneselo en **Calidad de datos** o en su ficha |

## Preguntas frecuentes

**¿Tengo que emitir a mano cada venta?**
No. La caja emite sola al cobrar. Esta pantalla es para el caso suelto y para mirar lo emitido.

**Hacienda rechazó una factura. ¿Pierdo la venta?**
No. La venta está cobrada; lo que falta es el documento. Se corrige el motivo y se emite de nuevo.

**El cliente quiere la factura a nombre de su empresa.**
Cree un **perfil de facturación** con los datos de la empresa y lígueselo.

**¿Qué pasa si se me cae internet?**
Se cobra igual y el comprobante queda **pendiente de transmitir**. Sale solo cuando vuelve. Para
el corte largo está **Caja › Contingencia**.

**¿Dónde bajo los XML para el contador?**
**Recibidos › Descargar el mes (XML)** para los de proveedores; los emitidos se descargan desde la
lista.

:::sedes
Cada sede tiene su **código de sucursal de Hacienda** —`001`, `002`…— y el [[consecutivo]] se
lleva por `(emisor, sucursal, terminal, tipo)`, así que dos locales facturando a la vez no se
pisan.

El **emisor es uno solo para toda la clínica**: la misma cédula jurídica y las mismas
credenciales. Lo que cambia por sede es la sucursal.

No se puede crear una sede con un código de sucursal repetido: el sistema lo rechaza.
:::

:::consejo
Un comprobante en dólares se registra con el **[[tipo de cambio]]** del día de la
operación, y en colones queda ese monto: el del día en que se emitió, no el de hoy.
:::

## Relacionado

- [Caja y cobros](cap:caja)
- [Puesta en marcha: el emisor](cap:puesta-en-marcha#9-el-emisor-de-facturacion-y-los-cabys)
- [Compras y proveedores](cap:compras?)
- [Finanzas](cap:finanzas?)
- [Varias sucursales](cap:sucursales)
