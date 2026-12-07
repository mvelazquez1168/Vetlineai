---
id: descuentos
titulo: Descuentos
icono: ajustes
resumen: Hasta cuánto puede rebajar cada quien, con qué motivo y quién lo autoriza.
bajada: Un descuento no es bajar un número: es una decisión con un tope, un motivo y, pasado cierto punto, la firma de otra persona.
origen: sistema
modulo: ventas
---

## Para qué sirve

Un [[descuento]] rebaja el precio de algo. El sistema lo trata como lo que es —una decisión que
cuesta plata— y por eso le pone tres cosas: **un tope**, **un motivo** y **una autorización**
cuando se pasa del tope.

**Quién lo usa.** Quien cobra aplica el descuento; quien tiene permiso lo autoriza. La
administración fija los topes y los motivos.

## Antes de empezar

:::antes
- Los [topes y motivos configurados](cap:puesta-en-marcha#10-la-caja), en **Caja › Configuración**.
- La [política **Descuento máximo sin autorización**](cap:puesta-en-marcha#11-las-politicas).
:::

## El tope: vale el menor de tres

{{captura descuentos-topes | **Caja › Configuración**: hasta cuánto puede descontar cada rol.}}

Hay tres topes que se miran a la vez, y **gana el más bajo**:

| Tope | Dónde se fija |
|---|---|
| El del **producto o servicio** | En su ficha del catálogo |
| El del **rol** | En **Caja › Configuración** |
| El **general de la clínica** | En **Clínica › Políticas** |

:::consejo
Dejar el tope de un rol **vacío** no significa «sin límite»: significa «sin tope propio», o sea
que le rigen los otros dos. El tope general de la clínica sigue valiendo siempre.
:::

Al lado de cada rol hay una casilla, **Puede autorizar por encima del tope de otros**: es lo que
convierte a ese rol en quien resuelve las solicitudes.

## El motivo: el cajero elige, el sistema traduce

{{captura descuentos-motivos | Los motivos de descuento, cada uno con su código de Hacienda.}}

Cada motivo lleva pegado el **código que Hacienda exige** en el
[[comprobante electrónico]]. La pantalla lo dice bien: «El cajero elige el motivo y el comprobante
electrónico sale con el código que Hacienda exige. **Nadie en el mostrador tiene que conocer esos
códigos**».

| Motivo | Código |
|---|---|
| Cliente frecuente | 08 |
| Promoción vigente · Campaña de temporada | 06 · 05 |
| Descuento comercial | 07 |
| Compra por volumen | 04 |
| Muestra o bonificación | 03 |
| **Cortesía de la clínica** | 99 — *siempre con autorización* |
| **Rescate o albergue** | 99 — *siempre con autorización* |
| Beneficio de referido · Beneficio de fidelización | 06 |

:::importante
Dos motivos piden autorización **siempre**, sin importar el monto: **Cortesía de la clínica** y
**Rescate o albergue**. Son los dos que no tienen una razón comercial detrás, y por eso los firma
alguien.
:::

## Aplicar un descuento

:::pasos
1. En la [pantalla de cobro](cap:caja#cobrar-una-cuenta), con la línea cargada, abra su descuento.
2. Escriba el porcentaje o el monto.
3. Elija el **motivo**.
4. Si está dentro de su tope, la línea se rebaja y listo.
   > Si se pasa, el sistema no lo rechaza: **crea una solicitud** y avisa que falta la
   > autorización.
:::

## Cuando hace falta autorización

La solicitud aparece en **[Caja › Aprobaciones](cap:caja#lo-que-hay-que-pedirle-a-alguien)** con
qué se pide, el monto, quién lo pidió y qué va a pasar al aprobar.

:::importante
**Quien pide no puede aprobar su propia solicitud.** No es configurable: lo resuelve otra persona
con el permiso de autorizar.
:::

## Lo que un descuento toca más allá del precio

| Qué | Dónde se ve |
|---|---|
| El [[margen]] de esa venta | **Resultados y rentabilidad** |
| El código del descuento en el comprobante | El [[comprobante electrónico]] emitido |
| Quién lo dio y con qué motivo | La [[auditoría]] |
| El aviso de margen bajo | **Análisis**, si la venta queda por debajo del margen mínimo |

:::consejo
El sistema **avisa** cuando una venta queda por debajo del [[margen]] mínimo, pero **no la
bloquea**: hay productos que se venden al costo a propósito. El aviso es para que sea una decisión
y no un descuido.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| El descuento queda pendiente de autorización | Se pasó del menor de los tres topes | Espere a que alguien con permiso lo resuelva en **Aprobaciones** |
| «Quien pide no puede aprobar su propia solicitud» | Intentó autorizar lo suyo | Lo resuelve otra persona |
| Un beneficio de referido es rechazado al guardar | El programa de referidos intentaba pasar el tope de la clínica | Se avisa cuál es el tope. El programa de referidos no puede saltearlo |
| El sistema avisa que no pudo verificar el margen | La línea no tiene costo cargado | Cargue el costo del producto para que el control sirva |

## Preguntas frecuentes

**¿Puedo descontar un monto fijo en vez de un porcentaje?**
Sí. El tope se compara igual.

**Le di un descuento y el comprobante ya salió. ¿Lo puedo cambiar?**
No sobre el comprobante emitido: eso se corrige con una [[nota de crédito]].

**¿El descuento de un paquete o de un referido cuenta contra mi tope?**
Los beneficios tienen sus propias reglas, pero **no pueden pasar el tope de la clínica**: al
guardarlos, el sistema los rechaza y dice cuál es el tope.

**¿Quién ve los descuentos que di?**
Quedan en los reportes de ventas y en la auditoría, con su motivo y su monto.

:::sedes
Los **topes de descuento** se pueden fijar por sede: un local con convenios puede tener un tope
distinto del otro.

La autorización la resuelve quien tenga el permiso, **de cualquier sede**: lo que no cambia es que
quien pide no aprueba.
:::

## Relacionado

- [Caja y cobros](cap:caja)
- [Facturación electrónica](cap:facturacion?)
- [Paquetes prepagados](cap:paquetes)
- [Resultados y rentabilidad](cap:resultados?)
