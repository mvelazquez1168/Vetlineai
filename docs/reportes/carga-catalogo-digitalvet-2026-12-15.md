# Carga del catálogo de Digital Vet — corrida en seco

**Fecha:** 15 de diciembre de 2026, 23:45 (hora de Costa Rica)
**Prompt:** `docs/prompts/carga-catalogo-digitalvet-2026-12-15.md`
**Cómo se midió:** una corrida **de solo lectura contra producción** (`SET TRANSACTION READ ONLY`),
con los dos archivos reales de Digital Vet. **No se escribió nada**, y los archivos se borraron del
servidor al terminar.

---

## Lo primero: NO SE PUEDE APLICAR LA PARTE DE SERVICIOS TODAVÍA

La corrida encontró un defecto **mío**, y es el que justifica que esto se haga en seco antes de
tocar nada.

El código de un servicio importado se ve así: **`DV-2RXIMAGENESD-1`**. Yo crucé por ese número
final creyendo que era el Id de Digital Vet. **No lo es: es un consecutivo alfabético de la propia
importación.** Y `inv_servicios.origen_id`, pese al nombre, **no guarda un id: guarda el nombre del
servicio** cortado a 60 caracteres.

Con ese cruce:

| En Vetline | Emparejaba con | Precio que le habría puesto |
|---|---|---|
| `DV-2RXIMAGENESD-1` · 2 RX IMAGENES DIAGNOSTICAS · ₡50 000 | Id 1 de Digital Vet = **GROOMING COMPLETO** | ₡12 123,89 |
| `DV-2TOMASRXINVE-2` · 2 TOMAS RX INVET · ₡53 000 | Id 2 = **CONSULTA GENERAL** | ₡21 000 |

Los **«157 precios distintos de 159»** que reportó la corrida no eran precios por corregir: eran
157 emparejamientos mal hechos. Aplicarlo le habría puesto a cada servicio el precio, el CABYS y la
tarifa de IVA **de otro servicio**, en la caja y en la facturación de enero.

**Ya está corregido** (commit de esta misma noche): el cruce va por nombre normalizado —entero y
cortado a 60, como lo guardó la importación— y el Id de Digital Vet se guarda en una columna nueva,
`origen_codigo`, para que el próximo cruce sea por un id de verdad. **Pero los números de abajo
para servicios son los del cruce viejo y hay que volver a correrla.**

También se corrigió otro defecto mío de la misma corrida: el módulo consultaba `fact_cabys`, y la
tabla se llama **`fact_cat_cabys`**. Con el nombre equivocado la validación del CABYS contra el
catálogo de Hacienda reventaba antes de empezar.

---

## Productos — los números sí son buenos

| | |
|---|---:|
| Leídos del archivo | 892 |
| **Cruzan con Vetline** | **891** |
| No cruzan | 1 (`1875 LUBRIDROP`) |
| CABYS nuevo (estaba vacío) | **80** |
| CABYS **en conflicto** (ya tenía otro) | **2** |
| CABYS que no pasan la validación | 6 |
| Tarifa de IVA nueva | 3 |
| Tarifa **en conflicto** | **30** |
| Precio distinto | 6 |

**Los 2 conflictos de CABYS** son el mismo caso: `INYECTABLE RANIPETS 1 ML` y `MELOXIVET INYECTABLE
20 ML` tienen hoy `3564099000000` y el archivo trae `3699099999900`. No se pisan sin tu visto bueno.

**Los 6 CABYS que no pasan**: cinco vienen **vacíos** en el archivo (ids 58, 92, 93, 223, 758) y uno
—id 520, `3546008000000`— tiene 13 dígitos pero **no existe en el catálogo de Hacienda**. Ese es
justamente el caso que la validación existe para atrapar: bien formado y falso.

**Las 30 tarifas en conflicto** hay que mirarlas: son productos que ya tienen una tarifa cargada en
Vetline y el archivo trae otra. Treinta es poco: conviene revisarlas una por una antes de decidir si
se pisan.

**Los 6 precios distintos**, con el actual y el del archivo:

| Producto | Vetline | Digital Vet |
|---|---:|---:|
| INYECTABLE RANIPETS 1 ML | 1 769,91 | 5 159,29 |
| MELOXIVET INYECTABLE 20 ML | 1 230,09 | 716,81 |
| METRONIDAZOL DOSIS | 10 500,00 | 2 610,62 |
| LIL SQUIRT PADS 30 UN | 7 256,64 | 530,97 |
| SCIENCE DIET SMALL BITES ADULTO CHICKEN BARLEY 2.04 KG | 13 570,80 | 13 535,40 |
| GENTANAZOL SPRAY 60ML | 7 933,63 | 4 725,66 |

Cuatro de los seis son diferencias grandes en los dos sentidos. **No las toco sin que las mires**:
un precio de catálogo es lo que la caja va a cobrar mañana.

---

## Servicios — con el cruce corregido hay que volver a medir

Lo que sí quedó claro, y no depende del cruce:

| | |
|---|---:|
| Leídos del archivo | 470 |
| Servicios en Vetline | 197 (los 197 con `precio_por_revisar`) |
| Se crearían (están en Digital Vet y no en Vetline) | ~311 |

**Los 311 que faltan** son reales: `INCINERACION 50-75 KG`, `TOMA DE BIOPSIA`, `CONSULTA
ONCOLOGICA`, `ENDOSCOPIA`, `MEDICIÓN DE GLUCOSA`, `TEST FELV / FIV`… Son servicios que Medicavet
presta y que Vetline no tiene en el catálogo porque **la importación de ventas solo creó los que
aparecieron vendidos** en el período importado.

---

## Cómo queda el conteo de «sin CABYS»

| | Ahora | Después de la carga |
|---|---:|---:|
| Productos | **600 de 1 409** | ~520 |
| Servicios | **194 de 196** | ~47 |

**Los productos apenas mejoran, y el motivo importa:** el archivo de Digital Vet trae 892 productos y
Vetline tiene 1 409. Los ~517 restantes **solo existen en Vetline** —los creó la importación de
ventas a partir de lo vendido— y Digital Vet no tiene nada que decir sobre ellos. Su CABYS hay que
resolverlo por otro camino (el punto del BACKLOG sobre los CABYS de los servicios aplica igual acá).

---

## Qué necesito de vos

1. **Volver a correr la parte de servicios** con el cruce corregido, y recién entonces decidir. Lo
   hago apenas tenga el entorno local de vuelta (ver la bitácora de la noche).
2. **Los 2 CABYS en conflicto y las 30 tarifas en conflicto**: ¿se pisan con lo de Digital Vet o
   gana lo que ya está en Vetline?
3. **Los 6 precios distintos**: la tabla de arriba, uno por uno.
4. **¿Se crean los 311 servicios que faltan?** Mi recomendación es que sí, porque son servicios que
   la clínica presta, pero entran al catálogo 311 líneas nuevas y eso se ve en todas las pantallas.

Y el orden, que es lo que descubrí midiendo los cargos: **primero esto, después completar los 49 109
cargos importados.** Al revés, 26 220 cargos quedarían sin CABYS y habría que pasar dos veces.
