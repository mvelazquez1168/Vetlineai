# Catálogo de Digital Vet — aplicado, y lo que queda para revisar

**16 de diciembre, 19:50.** Aprobado por Miguel a las 19:35: **sin `--pisar` y sin
`--crear-faltantes`**. Respaldo previo verificado: `vetplatform-20261217-013611.dump`.

## Cómo quedaron los conteos

| | Antes | Después |
|---|---:|---:|
| **Productos sin CABYS** | 600 | **520** |
| Productos sin tarifa de IVA | 518 | 515 |
| **Servicios sin CABYS** | 194 | **4** |
| **Servicios sin tarifa de IVA** | 181 | **2** |

Productos: 1 409 · Servicios: 197. Dos corridas con auditoría —`dcc01465…` (productos) y
`54d7224a…` (servicios)— y **1 717 cambios** en `mig_catalogo_cambios`, reversibles con `--deshacer`.

Los 520 productos que siguen sin CABYS son los que el archivo de Digital Vet no trae (892 de 1 409)
más los 6 cuyo CABYS no pasó la validación. Los 4 servicios y los 2 sin IVA son de los que no
cruzaron.

## Los 49 121 cargos importados, corregidos después

| Campo | Se completaron | Quedan vacíos |
|---|---:|---:|
| Tarifa de IVA | **41 416** | 7 695 |
| CABYS | **41 243** | 7 872 |
| Línea de negocio | **49 108** | 1 |
| Paciente | **15 208** | — (solo clientes con UNA mascota activa) |

**El orden importó**: antes de la carga del catálogo se completaban 31 669 de IVA y 22 889 de CABYS.
Correrlo al revés habría dejado 26 220 cargos sin CABYS y habría hecho falta pasar dos veces.

## Lo que queda para que Miguel decida — NO se aplicó nada

Dos listados en este mismo directorio, con punto y coma y BOM para que Excel los abra directo:

- **`catalogo-conflictos-2026-12-16.csv`** — 55 filas: tipo, nombre, campo, valor en Vetline, valor
  en Digital Vet. Por campo: **42 tarifa de IVA**, 6 precio de venta, 3 unidad de medida,
  2 `origen_codigo`, 2 CABYS.
- **`catalogo-servicios-sin-cruzar-2026-12-16.csv`** — los 271, con su precio, su CABYS y su tarifa
  en Digital Vet, y **el servicio de Vetline más parecido cuando lo hay: 127 de los 271 traen una
  sugerencia** con su porcentaje de coincidencia.

### Dos cosas que hay que leer con cuidado

1. **Eran 53 conflictos y ahora son 55.** Los dos nuevos son de `origen_codigo`: la carga le escribió
   un id a cada producto, y en RANIPETS y MELOXIVET el archivo trae **dos ids distintos para el
   mismo nombre** (549 contra 215, 392 contra 216). No es un error de la carga: es que esos dos
   productos están dos veces en el archivo de Digital Vet.
2. **El código de tarifa `08` es la tarifa general del 13 %**, no 8 % —corrección de Miguel—. Así
   que los ~11 servicios de grooming son **4 % en Vetline contra 13 % en Digital Vet**, y Digital Vet
   factura el grooming al 13 %. Son 42 conflictos de tarifa en total y es el grupo que más conviene
   revisar antes de enero: cambia lo que se le cobra al cliente.
