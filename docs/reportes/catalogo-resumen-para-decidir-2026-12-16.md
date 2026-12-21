# Catálogo de Digital Vet — lo que hay que decidir

**Corrida en seco del 16/12 a las 19:40, con el cruce de servicios ya corregido, contra una copia
restaurada de producción. No se escribió nada.**

| | Productos | Servicios |
|---|---:|---:|
| Leídos del archivo | 892 | 470 |
| **Cruzan con Vetline** | **891** | **199** |
| No cruzan (quedarían sin tocar) | 1 | **271** |
| Se crearían | 0 | 0 |
| **Campos que se llenarían** | **974** | **743** |
| · CABYS | 80 | 196 |
| · tarifa de IVA | 3 | 184 |
| · precio | 0 | 164 |
| **En conflicto (ya tenían otro valor)** | **38** | **15** |
| CABYS que no pasan la validación | 6 | 0 |

**Efecto principal:** los servicios pasan de **194 sin CABYS a 0**; los productos, de 600 a ~520.

## Las tres decisiones

1. **Los 38 + 15 en conflicto no se pisan** salvo que lo autorices con `--pisar`. Los grandes
   grupos: 2 CABYS de productos (`3564099000000` → `3699099999900`, en RANIPETS y MELOXIVET),
   ~20 productos con IVA `10` → `01` o `05` (insumos quirúrgicos), ~11 servicios de grooming con
   IVA `04` → `08`, y 4 precios de producto con diferencias grandes en los dos sentidos
   (METRONIDAZOL ₡10 500 → ₡2 611; LIL SQUIRT ₡7 257 → ₡531; RANIPETS ₡1 770 → ₡5 159).
2. **Los 271 servicios que no cruzan** (baños, castraciones, cirugías, laboratorios externos) no
   existen en Vetline con ese nombre. O se crean con `--crear-faltantes`, o se quedan fuera.
3. **Los 6 CABYS que no pasan**: cinco vienen vacíos y uno (`3546008000000`) está bien formado pero
   **no existe en el catálogo de Hacienda**. Esos seis quedan sin CABYS igual.

**Mi recomendación:** aplicar **sin `--pisar` y sin `--crear-faltantes`** —entra lo que falta, no se
toca nada que ya tenga valor— y revisar los 53 conflictos por separado. Los 11 de grooming con
IVA 04 → 08 conviene mirarlos antes de enero: el 4 % es tarifa reducida y el 8 % no, y eso cambia lo
que se le cobra al cliente.
