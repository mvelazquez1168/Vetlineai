# Carga del catálogo de Digital Vet: CABYS, IVA, precios y existencias

**Sesión:** Principal (rama `integracion/2026-11-28`)
**Fecha:** 15/12/2026
**Prioridad:** primer punto de la cola, después de la segunda tanda de esta noche y de lo que tiene que estar antes del jueves 17 a las 10:00.

## Contexto

El catálogo de Vetline se cargó desde Digital Vet, pero sin CABYS ni tarifa de IVA. Hoy les falta el CABYS a 194 de 196 servicios y a 600 de 1 409 productos. Además, los 197 servicios tienen `precio_por_revisar = true`, porque su precio salió de promediar lo vendido. Esto frena la caja, la facturación de enero y la marcha blanca.

Miguel y Claude bajaron de Digital Vet, en solo lectura, el catálogo completo. Está en `datos-locales/digitalvet/`. Los archivos son HTML con extensión `.xls`:

| Archivo | Contenido |
|---|---|
| `productos-migracion-digitalvet-2026-12-15.xls` | 892 productos: Id, Código, Descripción, Existencia, Costo, precio venta (siv), porcentaje impuesto, código de barras, Unidad Medida, Proveedor, cantidad fracción, TipoImpuestoDGTD, TipoTarifaDGTD, UnidadMedidaDGTD, CodigoDGTD (CABYS, con un apóstrofo adelante), precios B a E |
| `servicios-migracion-digitalvet-2026-12-15.xls` | 470 servicios: Id, Servicio, clasificación, monto sin iva, Tipo Impuesto DGTD, Tipo Tarifa DGTD, unidad medida dgtd, codigo dgtd (CABYS, con apóstrofo), servicio médico |
| `productos-cabys-digitalvet-2026-12-15.xls` | Id, Insumo, IVA, CABYS y descripción del CABYS |
| `servicios-cabys-digitalvet-2026-12-15.xls` | Código, Servicio, IVA, servicio médico, CABYS y descripción del CABYS |

Conteos medidos: 887 de 892 productos y 459 de 470 servicios traen el CABYS de 13 dígitos. 307 productos tienen existencia (5 796 unidades, unos ₡4,76 millones a costo). No hay lotes ni composición de insumos por servicio en Digital Vet.

## Lo que tiene que quedar

1. **Una carga del catálogo, idempotente,** que lea esos archivos y actualice `inv_productos`, `inv_presentaciones` e `inv_servicios` de Medicavet:
   - **CABYS** y **tarifa de IVA** (código de Hacienda: 01 a 08), con el porcentaje que corresponda.
   - **Precio sin IVA:** en los servicios se reemplaza el precio promedio y se apaga `precio_por_revisar`. En los productos se actualiza solo donde difiere, y la diferencia va en el informe.
   - **Unidad de medida de Hacienda** y la marca de **servicio médico**, si Vetline tiene dónde guardarlas.
2. **El cruce:**
   - **Productos:** por el Id de Digital Vet, o por el código (sin ceros a la izquierda o con la forma `DV-<id>`), o por el código de barras.
   - **Servicios:** por el Id de Digital Vet del `codigo` sintético (`DV-...-<id>`), o por el nombre en `origen_id` si el Id no alcanza.
   - Guarda de una vez el Id de Digital Vet en cada producto y servicio, para que los próximos cruces sean directos.
3. **Los servicios de Digital Vet que no están en Vetline** (unos 273 de 470) se crean, con su CABYS, su IVA y su precio, y quedan marcados como venidos de Digital Vet. Si alguno se ve claramente obsoleto, va en el informe y no se crea.
4. **Los 518 productos que están solo en Vetline** no se tocan. Van en el informe.
5. **Validación:** el CABYS tiene 13 dígitos y, si el catálogo de Hacienda está cargado en la base, existe en él. Un CABYS que no pasa la validación no se carga y va en el informe.
6. **No se sobrescribe sin avisar:** si un producto o servicio ya tiene un CABYS, un IVA o un precio distinto en Vetline, la corrida en seco lo lista y la carga real no lo cambia salvo que Miguel lo apruebe.
7. **Auditoría:** una tabla con el valor anterior y el nuevo de cada campo cambiado, por corrida, para poder deshacerla completa.
8. **La carga de existencias se construye, pero no se aplica:** lee la existencia y el costo del archivo de productos y genera el movimiento de inventario inicial en una clínica y bodega indicadas. En la Medicavet real **no se aplica ahora**, porque Digital Vet sigue vendiendo y los saldos quedarían viejos. Se va a usar en el corte de la marcha blanca, con un archivo bajado ese mismo día. Que deje la bodega «Farmaciaa» como «Farmacia» y como bodega por omisión.

## Cómo se entrega

- Primero, una **corrida en seco** contra una copia local de producción, con el informe en `docs/reportes/carga-catalogo-digitalvet-2026-12-15.md`. Tiene que decir cuántos productos y servicios cruzan, cuántos reciben CABYS, IVA o precio nuevo, cuántos tenían un valor distinto (con la lista), cuántos se crearían, cuántos quedan sin cruzar y cuántos CABYS no pasan la validación. También, cómo queda el conteo «sin CABYS» después de la carga.
- Los verificadores en verde, commit y push.
- **En producción no se aplica nada hasta que Miguel vea la corrida en seco y lo autorice.** Cuando lo autorice: respaldo antes y la carga en la ventana nocturna.
- Si algo bloquea, lo dejas anotado y sigues con la cola: 9b, 4e, 4b, 27, 22, 21, 15, 13, 4i y 4g.
