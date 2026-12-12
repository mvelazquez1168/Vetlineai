# Facturación electrónica de Medicavet con Hacienda (v4.4) — relevamiento y plan

11 de diciembre de 2026. Objetivo: **emitir desde Vetline el 1 de enero** y cerrar Digital Vet.

Todo lo de acá está medido contra el código y contra la base de producción, en solo lectura.
`FE_CR_CLAVE_CIFRADO` **no se toca**.

---

## 1. Qué está listo y qué falta

La parte difícil **ya está construida**. Hay 34 tablas `fact_`, 31 módulos en
`backend/src/facturacion/` y seis pantallas. Lo que falta no es el motor: es **ponerlo en marcha
con los datos de Medicavet**.

| pieza | estado | dónde |
|---|---|---|
| Emisor y actividades económicas | **construido** | `fact_emisores`, `fact_emisor_actividades`, `actividades.ts` |
| Consecutivos y clave numérica | **construido** | `claveConsecutivo.ts` (15 exports), `fact_consecutivos` |
| Tipos de documento | **construido** | `fact_cat_tipo_comprobante` |
| Firma XAdES | **construido** | `firma.ts` |
| Envío a Hacienda | **construido, con proveedor intercambiable** | `haciendaReal.ts` / `haciendaSimulado.ts`, `proveedorActivo.ts` |
| Recepción de la respuesta | **construido** | `fact_comprobante_eventos`, `recibidos.ts` |
| Notas de crédito | **construido** | `notas.ts`, `fact_comprobante_referencias` |
| Mensajes de receptor | **construido** | `recibidos.ts`, `fact_recibidos` |
| Correo al cliente | **construido** | `entrega.ts` |
| Validación contra XSD | **construido** | `validacionXsd.ts`, los XSD en `backend/esquemas` |
| Carga de la llave `.p12` y el usuario de API | **construido**, por ambiente | `ConfiguracionEmisor.tsx:144-158`, `credenciales.ts` |
| Contingencia | **parcial** | hay `bloqueoEmision.ts` y `fact_emision_bloqueada`; falta el flujo de emitir en contingencia y regularizar después |

**El proveedor real está apagado a propósito**: `proveedorActivo.ts:21` usa el simulado salvo que
se pida `FE_CR_PROVEEDOR=real`. Encenderlo es una variable de entorno, no código.

### Lo que de verdad falta, medido en Medicavet

| | cantidad |
|---|---|
| Emisores cargados | **0** |
| Credenciales cargadas | **0** |
| Comprobantes emitidos | **0** |
| **Servicios con CABYS** | **3 de 197** |
| Productos con CABYS | 809 de 1 409 |
| Catálogo CABYS disponible | 20 506 códigos |

**Ese 3 de 197 es el camino crítico.** Sin CABYS por servicio no se puede emitir una consulta, una
vacuna ni un grooming, que es casi todo lo que Medicavet factura. Los productos están al 57 %.

---

## 2. CABYS por servicio: la propuesta para aprobar

Sube a prioridad. Entregable: **una propuesta de código CABYS por cada uno de los 197 servicios**,
para que Miguel y la clínica la aprueben; **no se aplica nada sin esa aprobación**.

- Se arma cruzando el nombre del servicio contra los 20 506 códigos del catálogo del BCCR.
- Cada fila lleva **el código propuesto, su descripción oficial, la tarifa de IVA que implica y
  cuán seguro es el cruce**, para que revisar sea leer y marcar, no adivinar.
- Los que no tengan un cruce claro salen **marcados como «hay que decidirlo»**, no con un código
  inventado: un CABYS equivocado es una declaración equivocada ante Hacienda.
- Formato: Excel por descarga autenticada. **No va al repositorio ni al chat.**

---

## 3. Configuración del emisor: ya existe, falta usarla

La pantalla **ya carga la llave `.p12` con su PIN, por ambiente** (pruebas y producción), y la
llave y el PIN **no se muestran nunca** después de guardados. Lo que falta:

- que **Miguel cargue las credenciales reales de Medicavet** desde esa pantalla —no por el chat,
  no por el repositorio, no por correo—;
- revisar que la pantalla diga **cuándo vence la llave** y avise con tiempo;
- un repaso de que el ambiente de pruebas y el de producción **no se puedan confundir** en la
  pantalla.

---

## 4. Plan de pruebas en el ambiente de Hacienda

Con los casos reales de Medicavet. Lista para ir marcando:

| # | caso | esperado | resultado |
|---|---|---|---|
| 1 | Factura electrónica a cliente con cédula | aceptada | |
| 2 | Tiquete electrónico (cliente de contado, sin identificación) | aceptado | |
| 3 | Factura a nombre de empresa (cédula jurídica) | aceptada | |
| 4 | Nota de crédito sobre la factura 1 | aceptada, referencia correcta | |
| 5 | Mensaje de receptor sobre una factura de proveedor | aceptado | |
| 6 | Comprobante en **dólares** con tipo de cambio | aceptada, montos en CRC correctos | |
| 7 | **Anticipo** y su posterior aplicación | aceptada | |
| 8 | Comprobante con **descuento** por línea | aceptada, descuento declarado | |
| 9 | Servicio **exento** y servicio al 13 % en el mismo comprobante | aceptada, dos tarifas | |
| 10 | Comprobante rechazado a propósito (CABYS inválido) | **rechazo legible en pantalla** | |
| 11 | Hacienda caída: emitir y reintentar | queda pendiente y se reenvía solo | |
| 12 | Correo al cliente con XML y PDF | llega y abre | |

El 10 y el 11 no son opcionales: **lo que hay que probar no es que funcione, sino qué pasa cuando
falla**, porque eso es lo que va a pasar un martes a las 11 de la mañana.

---

## 5. Plan de corte del 1 de enero

| cuándo | qué | quién |
|---|---|---|
| Semana del 14 | Aprobar los CABYS de los 197 servicios | **Miguel + la clínica** |
| Semana del 14 | Cargar credenciales de **pruebas** en la pantalla del emisor | **Miguel** |
| Semana del 14 | Correr los 12 casos en el ambiente de pruebas | yo, con Miguel mirando |
| Semana del 21 | Corregir lo que salga, repetir los casos que fallaron | yo |
| Semana del 21 | Cargar credenciales de **producción** | **Miguel** |
| 31 de diciembre | **Último comprobante en Digital Vet.** Anotar el consecutivo final de cada tipo | **la clínica** |
| 31 de diciembre, noche | Cargar en `fact_consecutivos` el número siguiente al último de Digital Vet | yo, con el dato de la clínica |
| 31 de diciembre, noche | Encender `FE_CR_PROVEEDOR=real`, respaldo previo | yo |
| **1 de enero** | Primer comprobante real, verificado contra el portal de Hacienda | yo + **Miguel** |
| Primeros días | Revisar aceptados y rechazados todas las mañanas | **la clínica**, yo de respaldo |

**El riesgo que hay que mirar de frente:** el consecutivo. Si el número que carguemos no continúa
exactamente donde quedó Digital Vet, Hacienda rechaza o —peor— se duplica una numeración que ya
existe. Ese dato lo tiene que dar la clínica el 31, por escrito, y lo verificamos contra el portal
antes de emitir.

**Lo que falta decidir y no decide el código:** si el 1 de enero se emite con contingencia
disponible o no. Hoy el flujo de contingencia está a medias; si la clínica puede vivir sin él las
primeras semanas, no bloquea el corte. Si no, hay que construirlo antes del 31.
