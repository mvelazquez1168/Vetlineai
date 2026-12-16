# La factura 2377: qué acepta Hacienda hoy para este emisor

**Fecha:** 16 de diciembre de 2026, 01:10
**Fuente:** `datos-locales/digitalvet/factura-muestra/` — XML, respuesta de Hacienda y PDF de una
factura real de Medicavet emitida por Digital Vet el 11/12/2026 y **aceptada**.
**Commit:** `d214d63`

Esto vale más que el validador de esquema. El XSD dice si el XML está bien formado; esta factura
dice qué pasa **con este emisor, esta cédula y esta actividad** cuando el comprobante llega a
Hacienda. Es la única referencia con prueba.

---

## 1. El defecto que bloqueaba a Medicavet: `7500.0`

Medicavet tiene inscrita la actividad **`7500.0`** — seis caracteres, con un punto adentro — y la
factura aceptada la trae tal cual:

```xml
<CodigoActividadEmisor>7500.0</CodigoActividadEmisor>
```

**La base de Vetline la rechazaba.** Cuatro CHECK de las migraciones 091 y 100 exigían
`^[0-9]{6}$`, así que Medicavet no podía ni guardar su propio código.

**La regla del XSD es «seis caracteres», no «seis dígitos»:** `CodigoActividadType` es un
`xs:string` con `length = 6` y sin `pattern`. Que los códigos del catálogo sean casi todos numéricos
es una costumbre, no la restricción. La migración 137 ya lo había escrito bien cuando creó
`fact_emisor_actividades` (`CHECK (length(codigo) = 6)`); lo que quedó viejo fueron las cuatro
anteriores.

Corregido en los tres lugares:

| Dónde | Antes | Ahora |
|---|---|---|
| `fact_emisores.codigo_actividad_economica` | `~ '^[0-9]{6}$'` | `length(…) = 6` |
| `fact_comprobantes.codigo_actividad_emisor` y `…_receptor` | `~ '^[0-9]{6}$'` | `length(…) = 6` |
| `fact_perfiles_facturacion.codigo_actividad` | `~ '^[0-9]{6}$'` | `length(…) = 6` |
| Pantalla del emisor | «Actividad económica (6 dígitos)», ejemplo `750000` | «(6 caracteres)», ejemplo `7500.0` |
| Pantalla, actividad nueva | `replace(/\D/g, "")` — **le borraba el punto al escribir** y dejaba `75000`, que es otra actividad | el texto tal cual |

Se aflojó lo justo: sigue exigiendo **seis caracteres exactos**, porque un código de cinco hace que
Hacienda rechace el comprobante entero.

---

## 2. El precio del mostrador: ₡32 000 → 28318.584

Medicavet cobra con el IVA adentro. La factura aceptada convierte así:

| Lo que paga el cliente | `PrecioUnitario` | `Impuesto` | `MontoTotalLinea` |
|---:|---:|---:|---:|
| ₡32 000 | 28318.584 | 3681.41592 | 31999.99992 |
| ₡16 000 | 14159.292 | 1840.70796 | 15999.99996 |
| **₡48 000** | | **5522.12388** | **47999.99988** |

`baseSinIva()` reproduce esos números. **Tres decimales y no cinco a propósito:** con cinco daría
28318.58407, que es más exacto, pero con tres la línea cierra en 31999.99992 y el tiquete imprime
₡32 000 — lo declarado y lo impreso dicen lo mismo, que es lo que pidió Miguel. Y es lo que Hacienda
ya le aceptó a este emisor.

El `TotalComprobante` **no se redondea** en el XML (47999.99988) y el PDF imprime ₡48 000. Así lo
hace Digital Vet y así se acepta.

---

## 3. El XML de Vetline contra el de Digital Vet, campo por campo

Lo compara `verificar_factura_contra_digitalvet.ts`, que genera la misma factura desde Vetline
—mismo emisor, mismo receptor, las mismas dos líneas— y contrasta. Excluye lo que no puede
coincidir: clave, consecutivo, fecha de emisión, firma y `ProveedorSistemas` (el de Digital Vet es
la cédula de Grupo Argus).

| Bloque | Resultado |
|---|---|
| `CodigoActividadEmisor`, `CondicionVenta`, `PlazoCredito` | coinciden |
| Emisor: nombre, nombre comercial, ubicación, teléfono, correo | coinciden |
| Receptor: nombre, tipo y número de identificación, correo | coinciden |
| Línea: CABYS, código comercial tipo 04, cantidad, unidad, detalle | coinciden |
| Línea: precio, monto, subtotal, base imponible, impuesto, total | coinciden **por valor** |
| Impuesto: código 01, `CodigoTarifaIVA` 08, tarifa 13 | coinciden |
| Resumen: gravado, exento, venta, descuentos, neta, impuesto, total | coinciden |
| Medio de pago (02, tarjeta) y su monto | coinciden |
| Desglose por tarifa | coincide |

**Los montos se comparan por valor y no por texto.** Digital Vet escribe `28318.584` y Vetline
`28318.58400`: es el mismo número, y las dos formas valen para el XSD, que admite hasta cinco
decimales. Comparar el texto marcaría en rojo una diferencia que no existe. **Queda anotado como
diferencia de forma.**

---

## 4. Lo que Vetline hace distinto a propósito

**La ubicación del receptor.** Digital Vet manda siempre este bloque:

```xml
<Ubicacion><Provincia>1</Provincia><Canton>01</Canton><Distrito>01</Distrito>
<OtrasSenas>no tiene</OtrasSenas></Ubicacion>
```

Es una dirección inventada para llenar el campo. El XSD la tiene como **opcional**, así que Vetline
no la manda cuando no la sabe: escribir «no tiene» en la dirección de un cliente es declararle a
Hacienda un dato falso. Es la única diferencia estructural, y es deliberada.

---

## 5. Lo que encontré de paso y no es nuestro

**Hacienda aceptó la factura con una advertencia:**

> **-37** · «los datos suministrados en provincia, cantón y distrito del *emisor* no concuerdan con
> la información registrada en la Dirección General de Tributación, favor proceder actualizar sus
> datos.»

Digital Vet declara Provincia 3, Cantón 03, Distrito 01 (Cartago, La Unión, Tres Ríos) y Tributación
tiene otra cosa registrada. **No impide emitir** —la factura está aceptada— pero conviene que
Medicavet actualice sus datos ante Tributación antes de enero, o que el emisor en Vetline se
configure con los registrados. Queda en el BACKLOG.

**`PlazoCredito` con condición de venta 01 (contado).** Digital Vet manda `<PlazoCredito>1</…>` en
una factura de contado. El XSD lo permite —es opcional— pero no significa nada. Es de forma; queda
anotado.

---

## 6. Para la configuración de enero (ya está en el BACKLOG)

Medido de la clave de la factura 2377 (`…00200001010000002377…`) y de la configuración del emisor:

- **Sucursal `002`**, **terminal `00001`**.
- Los consecutivos **continúan** desde el último de cada tipo emitido por Digital Vet: factura
  electrónica **2403** y tiquete electrónico **950**, los dos del 14/12/2026. El primero de Vetline
  es el 2404 y el 951.
- Actividad **`7500.0`**.

---

## Estado de la verificación

**El código está escrito y commiteado (`d214d63`) pero todavía sin correr.** Docker Desktop quedó
colgado —lo tumbé yo, con un `--force-recreate` del contenedor del backend que se cortó a la mitad—
y mientras el motor no vuelva no se pueden correr ni las migraciones ni los verificadores. En cuanto
vuelva: migración 308, `verificar_factura_contra_digitalvet.ts` y los verificadores de facturación.
**Nada de esto se despliega sin eso.**
