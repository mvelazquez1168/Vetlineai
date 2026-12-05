# Emitir un comprobante electrónico

## Para qué sirve

Para emitir la factura, el tiquete o la nota de crédito que Hacienda exige, firmada y enviada desde
el sistema. No hay que salir a otro programa ni volver a escribir lo que ya está en la cuenta del
cliente.

La mayoría de los comprobantes **salen solos**: cuando la caja cobra, emite. Esta pantalla
—**Facturación › Emitir**— es para los casos en que hace falta armar el comprobante a mano: una
factura a nombre de una empresa, un cobro que no pasó por la caja, una nota de crédito.

## Cuándo se usa

- Cuando el cliente pide **factura a nombre de otra persona o de su empresa** y no se eligió al
  cobrar.
- Cuando hay que facturar algo que **no está en una cuenta** de la caja.
- Para una **nota de crédito** que corrige un comprobante ya emitido.

## Quién puede usarla

| Qué | Permiso | Quién lo tiene por omisión |
|---|---|---|
| Emitir y consultar comprobantes | `facturacion.emitir` | Dirección y caja |
| Ver los comprobantes y sus estados | `facturacion.ver` | Dirección, caja y el contador |
| Cargar el certificado y las credenciales de Hacienda | `facturacion.configurar` | Dirección |

## Paso a paso · emitir

1. **Facturación › Emitir.**
2. **Tipo de comprobante**: factura (01), tiquete (04) o nota de crédito (03). Una **factura exige
   un receptor identificado**; un tiquete puede ir sin receptor.
3. **Condición de venta** y **medio de pago**. Si es a crédito, el plazo en días.
4. **Moneda del comprobante.** Por omisión colones. Si elige **dólares**:
   - el sistema **propone el tipo de cambio** que la clínica tiene registrado, y dice **de qué
     fecha es y de qué fuente salió**;
   - se puede **cambiar**: el que vale en un comprobante es el que las partes acordaron;
   - el tipo de cambio **queda guardado en el comprobante** y viaja en el XML. Hacienda lo exige, y
     es lo que permite reconstruir la factura años después;
   - si la clínica **no tiene** tipo de cambio registrado, la pantalla lo dice y se puede escribir
     a mano. Para que se proponga solo, cárguelo en **Caja › Configuración**.
5. **Receptor**: el dueño, un perfil de facturación guardado, otro cliente, o uno nuevo.
6. **Las líneas.** Una por cada cosa que se cobra:
   - **CABYS**: escriba el código si lo sabe, o use **buscar en CABYS** —tres letras y aparece la
     lista; se mueve con las flechas, se elige con Enter y se cierra con Escape—. Al elegir un
     código, el sistema **sugiere su tarifa de IVA**, y se puede cambiar.
   - **Detalle**: lo que va impreso. Admite hasta **200 caracteres** (y al menos 3, los dos
     límites son de Hacienda); el contador aparece cuando se acerca al tope.
   - cantidad, unidad, precio, descuento e impuesto.
7. **Vista previa**: los totales como van a salir, calculados por el mismo motor que emite.
8. **Emitir.** El sistema firma el XML con el certificado de la clínica, lo manda a Hacienda y
   guarda la respuesta.

## Qué pasa después

El comprobante va pasando por sus estados, y todos se ven en **Facturación › Comprobantes**:

| Estado | Qué significa |
|---|---|
| **borrador** | Se armó y todavía no se emitió. No consumió consecutivo. |
| **firmado** | Tiene su XML firmado con el certificado de la clínica. |
| **en_cola** | Hacienda no contestó todavía; el sistema reintenta solo (1, 5, 15… minutos). |
| **enviado** | Se entregó y se espera la respuesta. |
| **aceptado** | Hacienda lo aceptó. Es el estado final bueno. |
| **aceptado_parcial** | Lo aceptó con observaciones: léalas. |
| **rechazado** | Lo rechazó. El XML firmado **se conserva**, así que se puede corregir y reenviar. |
| **error** | Falló antes de llegar a Hacienda (una credencial vencida, por ejemplo). |

**Un comprobante aceptado no se edita ni se borra.** Para corregirlo se emite una **nota de
crédito** que lo referencia: es lo que la ley pide y lo que deja la historia completa.

Si Hacienda está caída, el comprobante entra en **contingencia** y la pantalla de ese nombre
muestra lo que quedó pendiente de enviar.

## ¿Se puede facturar ya?

**Dónde:** **Facturación** › **Emisor y credenciales**, arriba de todo.

Una lista con todo lo que hace falta para emitir, cada punto con **cómo se resuelve** y un enlace a
donde se resuelve. Antes la respuesta estaba repartida en cinco pantallas y dos tablas, y nadie
podía contestar «¿puede esta clínica emitir hoy?» sin recorrerlas.

Los puntos vienen en tres estados:

- **Listo.**
- **Falta** — se configura acá: la actividad económica predeterminada, los consecutivos, el
  catálogo CABYS, las tarifas.
- **Lo trae la clínica** — no lo puede resolver nadie del sistema: la **llave criptográfica** del
  ATV, el **usuario de Hacienda**, la **actividad económica inscrita**. Son trámites de la clínica
  ante Hacienda.

Por omisión la lista muestra **solo lo que falta**; **Ver los N puntos** muestra todo.

> La lista **no emite nada y no habla con Hacienda**: lee la configuración y la compara con lo que
> un comprobante necesita.

### Tarifas que no cuadran con su CABYS

**Dónde:** **Administración** › **Calidad de datos** › **Tarifas y precios**.

Cada código CABYS trae la tarifa de impuesto que le corresponde. Un servicio con un CABYS de tarifa
reducida y 13 % cargado emite un comprobante que **Hacienda puede rechazar días después**.

La cola los junta y permite **aceptar la tarifa sugerida en bloque**. No se corrige solo, y es a
propósito: hay excepciones legítimas —un servicio exento— y la tarifa es una decisión fiscal de la
clínica.

En la misma pantalla están los **precios por revisar**: los que la importación calculó promediando
el acumulado del período entre las unidades vendidas. Confirmarlos **no cambia ningún precio**: dice
que la clínica ya los miró.

## Preguntas frecuentes

**El cliente quiere la factura en dólares pero paga en colones.**
Se puede: la moneda del **comprobante** y la moneda con la que **paga** son dos cosas distintas. El
comprobante sale en dólares con su tipo de cambio, y la caja registra lo que entró en colones.

**La búsqueda de CABYS no encuentra nada.**
Escriba al menos tres letras. Si dice que el catálogo no está cargado, hace falta importarlo: son
más de veinte mil códigos y vienen de la planilla del Banco Central.

**¿Puedo poner un detalle más largo?**
No: 200 caracteres es el máximo que admite el XSD de Hacienda. Si hace falta más, use el campo de
observaciones del comprobante (500 caracteres).

**Emití una factura con la cédula equivocada del cliente.**
La factura emitida no cambia —guarda su propio registro del receptor—. Corrija la identificación en
la ficha del cliente (queda anotado en su línea de tiempo) y emita una nota de crédito más la
factura nueva si el monto ya se cobró.

## Glosario

- **CABYS** — el catálogo de bienes y servicios del Banco Central. Hacienda exige su código en cada
  línea.
- **Clave** — el identificador de 50 dígitos del comprobante; es lo que se consulta en el QR.
- **Consecutivo** — el número del comprobante dentro de su serie (20 dígitos).
- **Tipo de cambio** — cuántos colones vale una unidad de la otra moneda. Queda guardado en el
  comprobante.
- **Nota de crédito** — el comprobante que corrige o anula otro ya emitido.
