# Conciliación de la migración de Medicavet — punto 28

**Fecha:** 2026-12-05 · **Solo lectura sobre producción** · Nada se corrigió

---

## Resumen para Miguel, en una página

**Lo que cuadra, y cuadra bien:**

- **las líneas de venta: 48 851 de 49 005** del origen (−154), y las 154 que faltan se explican:
  **147 filas del origen están exactamente repetidas** (misma factura, mismo artículo, misma cantidad
  y mismo monto);
- **las consultas: 4 355 atenciones de 4 522** consultas (−167), que son las ya conocidas «consultas
  sin destino» del punto 16 —medidas entonces en 168—;
- **los clientes: 2 939 importados de 2 942** del archivo (−3);
- **los pacientes con ficha: 526 de 526**, con su fecha de nacimiento, y 441 de 443 caninos y 83 de
  83 felinos (los 2 que faltan están marcados como fallecidos);
- **ninguna fecha imposible**: cero nacimientos futuros, cero preventivos antes de nacer, cero
  preventivos con fecha futura, cero preventivos sin paciente;
- **ninguna identificación repetida** en producción, cuando el origen traía **138 repetidas en 311
  filas**: la importación las unificó;
- **cero correos con formato inválido** y cero teléfonos de menos de ocho dígitos.

**Lo que NO cuadra, y hay que decidir:**

| # | Hallazgo | Tamaño | Qué decidir |
|---|---|---|---|
| **1** | **El número de factura se usó como identificador sin el año ni el tipo**, así que documentos distintos quedaron en la misma cuenta | **1 021 cuentas** con cargos de más de un día, **958** con cargos de varios años, **5 556 cargos** afectados; la peor cuenta tiene **45 cargos** | Si se recarga la venta con una clave que incluya tipo y año, o si se deja así |
| **2** | **Los descuentos no se importaron**: cero cargos con descuento | la venta aparece **₡6 154 303 más alta** en total (0,9 %) | Si se corrigen los 48 851 cargos o se asume |
| **3** | **782 de 1 308 pacientes (60 %) no tienen especie, raza, sexo ni edad** | los 782 tienen atenciones; **347** tienen preventivos | Cómo se completan: a mano, o preguntando al dueño cuando llame |
| **4** | **El destino tiene 970 correos más que el archivo de clientes** | 2 273 contra 1 303 | De dónde salieron: hay que confirmar si hubo otro export |
| **5** | **El destino tiene 1 518 teléfonos menos**: 1 424 contra 2 942 | **607 clientes quedaron sin ningún medio de contacto** | Si se recargan los teléfonos del archivo |
| **6** | **Digital Vet no tiene un registro de vacunas** | lo importado (2 160 vacunas, 1 024 desparasitaciones) sale de **3 477 + 85 líneas de venta** | Confirmar que el criterio es el correcto |

**Para el 16:** de los **449 dueños** que entrarían a los recordatorios en los próximos 30 días,
**290 tienen al menos una mascota sin especie**, 70 no tienen teléfono, 13 no tienen un correo
utilizable y 2 tienen una mascota marcada como no activa. La lista con nombres está en el Excel,
fuera del repositorio.

---

## 1. Conciliación por cantidades

### 1.1 Clientes

| | Origen (`Clientes.xlsx`) | Destino | Δ |
|---|---|---|---|
| Clientes | **2 942** | 2 939 importados (+1 propio) | −3 |
| Con identificación | 2 942 | 2 281 | **−661** |
| Identificaciones distintas | 2 769 | 2 281 | — |
| Identificaciones repetidas | **138 en 311 filas** | **0** | ✔ unificadas |
| Con correo | 1 303 | **2 273** | **+970** |
| Con teléfono | 2 942 | **1 424** | **−1 518** |
| Sin ningún contacto | 0 | **607** | **+607** |

**La fuente correcta es `Clientes.xlsx`, no `Clientes.xls`.** El `.xls` trae solo las 463 filas de
«VEL ALFA S.A HISTORICO»; el `.xlsx` trae las 2 942 de toda la clínica. Es una confusión fácil y
cambia la conclusión por completo: contra el `.xls`, el destino parecería tener 2 477 clientes
inventados.

**El export está paginado**: repite su cabecera cada tantas filas, y por eso el archivo tiene 3 057
filas para 2 942 clientes (115 cabeceras). El guion las descarta por su primera columna.

**Lo de los correos es un hallazgo sin explicación**, y por eso se reporta como tal: el destino tiene
970 correos más que la única fuente de clientes que encontré. **No parecen inventados**: los dominios
son los mismos y en la misma proporción (gmail 826 → 1 350, hotmail 231 → 445, yahoo 50 → 100,
incluso el mismo `gamil.com` mal escrito, 13 → 23), y **ninguno** contiene «test», «ejemplo»,
«vetline» ni «noreply». Pero no pude identificar de dónde salieron: hace falta saber si hubo otro
export de clientes.

### 1.2 Pacientes

| | Origen | Destino | Δ |
|---|---|---|---|
| Con ficha (`pacientes.xls`) | **526** | 526 con fecha de nacimiento | **0** |
| Caninos | 443 | 441 activos + 2 fallecidos | ✔ |
| Felinos | 83 | 83 | ✔ |
| Expedientes nombrados en consultas | **1 275** | 1 308 pacientes | — |
| De esos, **fuera** del archivo de pacientes | **820** | **782 sin especie** | — |
| Nacimientos futuros | 0 | 0 | ✔ |

**El origen no tiene un listado completo de mascotas.** `pacientes.xls` trae 526 —las que tenían
ficha—, pero las consultas hablan de **1 275 expedientes**, y **820 de ellos no están en ese
archivo**. La importación creó esas mascotas para no perder sus consultas, y de ahí vienen los **782
pacientes sin especie, sin raza, sin sexo y sin edad**: la consulta no trae ninguno de esos datos.

No es un error de la importación —perder 4 522 consultas habría sido peor—, pero **el 60 % de la
ficha de pacientes de Medicavet está vacía de lo básico**, y eso se ve en la pantalla, limita al
agente y afecta a los recordatorios de 347 de ellos.

**No hay mascotas en una «ficha de paso»**: cero pacientes cuelgan de un dueño genérico. Cada uno
tiene su dueño real, que es lo que se buscaba al limpiar esa cola.

### 1.3 Ventas

Con la **misma base** en los dos lados —subtotal sin impuesto, que en el origen es `montocobrado ×
cantidad` (comprobado con las filas de cantidad mayor que uno: 12 123,89 × 2 + IVA 3 152,21 =
27 400, que es el `montototal`)—:

| Año | Líneas origen | Líneas destino | Δ | Origen sin descuento | Destino | Δ | Descuento del origen |
|---|---|---|---|---|---|---|---|
| 2020 | 1 838 | 1 838 | **0** | 29 587 923,16 | 29 815 977,32 | +228 054,16 | 228 054,18 |
| 2021 | 6 895 | 6 828 | −67 | 88 410 256,92 | 89 651 987,89 | +1 241 730,97 | 1 475 785,72 |
| 2022 | 8 921 | 8 859 | −62 | 109 911 666,92 | 112 078 165,15 | +2 166 498,23 | 2 321 367,30 |
| 2023 | 9 665 | 9 642 | −23 | 130 094 209,97 | 131 097 230,90 | +1 003 020,93 | 1 066 295,43 |
| 2024 | 8 740 | 8 738 | −2 | 119 862 996,53 | 120 602 567,50 | +739 570,97 | 746 207,93 |
| 2025 | 7 270 | 7 270 | **0** | 116 279 040,45 | 116 767 141,03 | +488 100,58 | 488 100,70 |
| 2026 | 5 676 | 5 676 | **0** | 98 840 366,96 | 99 127 693,75 | +287 326,79 | 287 326,98 |
| **Total** | **49 005** | **48 851** | **−154** | **692 986 460,92** | **699 140 763,54** | **+6 154 302,62** | **6 613 138,24** |

**La diferencia de cada año ES el descuento de ese año** —2020: +228 054,16 contra 228 054,18;
2025: +488 100,58 contra 488 100,70—. Comprobado en la base: **cero cargos con descuento, suma de
descuentos en cero**. La importación tomó el precio unitario **antes** del descuento y no guardó el
descuento, así que toda venta con descuento quedó más alta.

**Las 154 líneas que faltan**: en el origen hay **147 filas exactamente repetidas** (misma factura,
artículo, cantidad y monto). La atribución por año de esas 154 no es exacta porque las colisiones de
documentos (§1.4) mezclan el conteo, pero el orden de magnitud coincide.

### 1.4 El hallazgo central: documentos distintos en la misma cuenta

| Cómo se cuentan los documentos del origen | Cuántos |
|---|---|
| Por **tipo + número + año** (lo correcto) | **21 309** |
| Por tipo + número | 20 557 |
| Por **número de factura solo** | **19 605** |
| **Cuentas en producción** | **19 602** |

El destino coincide con «número de factura solo». Y se ve en la base: la cuenta cuyo documento de
origen es el **3** está fechada el **2024-08-21** y tiene cargos hasta el **2025-10-15** — porque la
factura 3 de 2025 se le pegó encima.

**Alcance medido:** 1 021 cuentas tienen cargos de más de un día, **958 de varios años**, con
**5 556 cargos** involucrados; la peor cuenta tiene **45 cargos**.

**Lo que esto sí afecta y lo que no:**

- **la fecha de cada línea está bien**: cada cargo guarda su fecha original, y por eso el total por
  año cuadra línea por línea (§1.3);
- **la fecha de la cuenta está mal** para esas 1 021: es la del primer documento que usó ese número.
  Todo lo que lea «cuándo fue la venta» desde la cuenta —y no desde el cargo— ve el año equivocado;
- **1 707 documentos no existen como cuenta propia**, así que un número de factura de Digital Vet no
  se puede buscar de forma unívoca en Vetline.

### 1.5 Vacunas y desparasitaciones

**Digital Vet no tiene un registro de vacunas.** Se buscó en los diez archivos: lo que hay son
**líneas de venta** cuyo artículo las nombra (32 artículos distintos de vacuna, 4 de
desparasitante) y **texto libre** dentro de las consultas (de 102 a 159 menciones por año).

| | Origen (líneas de venta) | Destino (`cuidados_preventivos`) |
|---|---|---|
| Vacunas | **3 477** | **2 160** |
| Desparasitaciones | **85** | **1 024** |

Los dos lados difieren mucho, y es esperable: una línea de venta de «VACUNA ANUAL (MULTIPLE + TOS +
RABIA)» es **una** venta y **tres** vacunas, y las desparasitaciones casi siempre se aplican sin
cobrarse aparte —de ahí que el destino tenga 12 veces más—. **Esto no se puede conciliar uno a
uno**; lo que hay que confirmar con la clínica es que el criterio de interpretación sea el correcto.

### 1.6 Consultas, laboratorio y servicios

| | Origen | Destino |
|---|---|---|
| Consultas | **4 522** (318/562/573/724/743/827/775 por año) | **4 355** atenciones (282/525/550/702/719/812/765) |
| Consultas con exámenes de laboratorio | **577** | **1 440** estudios cargados |
| Servicios del catálogo | 198 líneas del reporte de ventas por servicio | (medido aparte) |

Las **167 consultas** que no llegaron son las que el punto 16 ya había medido en 168: la diferencia
de una es un redondeo de criterio, no un dato nuevo.

## 2. Consistencia interna

| Lo que tiene que cumplirse siempre | Resultado |
|---|---|
| Ningún paciente activo sin dueño real | ✔ 0 en ficha de paso; todos con dueño |
| Ninguna vacuna o desparasitación con fecha futura | ✔ 0 |
| Ninguna anterior al nacimiento de la mascota | ✔ 0 |
| Ninguna mascota con nacimiento futuro | ✔ 0 |
| Ningún cliente con identificación duplicada sin marcar | ✔ 0 grupos repetidos |
| Correos con formato inválido | ✔ 0 |
| Teléfonos de menos de 8 dígitos | ✔ 0 |
| Clientes sin ningún medio de contacto | ✘ **607** (ver §1.1) |
| Preventivos sin paciente | ✔ 0 |
| Números de expediente idénticos a Digital Vet | ✔ 1 308 distintos, ninguno vacío |

## 3. La muestra para revisar a mano

**30 pacientes**, estratificada y **determinista** —sin azar, para que dos corridas den la misma
muestra y se pueda volver a mirar—: 8 caninos con ficha y vacuna reciente, 6 felinos, 5 caninos sin
vacuna reciente, 8 sin especie (los creados desde las consultas) y 3 de clientes con más de dos
mascotas.

Cada fila trae lo que dice **Vetline**: dueño, identificación, correo, teléfono, mascota, especie,
raza, sexo, nacimiento, estado, última visita, cuántas atenciones, cuántas vacunas y la última,
cuántas desparasitaciones y la última, y las líneas y el monto del último año. Y dos columnas
vacías: **«coincide_con_digitalvet»** y **«observaciones»**.

**Está fuera del repositorio, porque lleva nombres y correos de clientes reales:**

```
C:\AI-VET\importaciones\conciliacion\muestra-30-pacientes-2026-12-05.csv
```

Es un CSV con punto y coma y BOM: Excel lo abre con doble clic y respeta los acentos. **No es un
.xlsx**; si hace falta el formato nativo, se guarda como tal desde Excel.

**Para las 8 filas sin especie, Digital Vet no trae con qué comparar**: esas mascotas solo existen
en las consultas. Lo que se puede revisar ahí es el dueño, el número de expediente y las fechas.

## 4. Lo que importa para el 16

De los **449 dueños** que entrarían a la tanda de recordatorios en los próximos 30 días (la tanda
diaria son 50, así que son unos nueve días de envíos):

| | Cuántos |
|---|---|
| Con al menos una mascota **sin especie** | **290** |
| Sin teléfono | 70 |
| Sin un correo utilizable | 13 |
| Con una mascota marcada como **no activa** | 2 |
| Sin ninguna venta registrada | 9 |

**Los 290 son el número a mirar.** Un recordatorio de vacuna para una mascota de la que el sistema
no sabe ni la especie se puede mandar —el aviso habla de la mascota por su nombre—, pero si el dueño
contesta y abre la ficha, no hay nada. La decisión es de Miguel: revisar esas fichas antes del 16,
o encender igual y completarlas cuando el dueño llame.

**Un dato para confirmar, no un hallazgo:** no hay **ningún** consentimiento de correo otorgado de
forma explícita en `crm_consentimientos`. El verificador del arranque pasa y arma su tanda de 50
dueños, así que el consentimiento implícito de la política de la clínica está funcionando; queda
dicho porque si algún día `puedeEnviar` pasara a exigirlo explícito, el 16 no saldría ni un correo.

## 5. Cómo se midió, y qué se puede volver a correr

Dos guiones, los dos **sin datos** y en el repositorio:

- **`backend/src/scripts/conciliar_origen_digitalvet.ts`** — lee los archivos de Digital Vet y
  imprime solo cantidades y sumas. Los archivos **no entran al repositorio**: viven en
  `C:\AI-VET\importaciones\` y se copian al contenedor con `docker cp` para leerlos.
- **`backend/src/scripts/conciliar_destino_medicavet.ts`** — **solo lectura** sobre la base, con los
  mismos cortes. Ningún nombre, correo ni teléfono sale por ahí.

Dos cosas que el propio trabajo enseñó, y que están escritas en los guiones:

1. **los `.xls` de Digital Vet no son Excel**: son tablas HTML con esa extensión, que es lo que
   escupe un ASP.NET al «exportar a Excel». Los `.xlsx` sí son zips de verdad;
2. **ese `.xlsx` empieza en la columna B** y deja las celdas vacías sin escribir, así que indexar por
   posición corre las columnas: la primera versión leía 25 correos en vez de 1 303.

## 6. Lo que este punto NO hizo

- **No corrigió nada.** Ni un dato de producción se tocó: las seis decisiones son de Miguel.
- **No reconstruyó las cuentas colisionadas** ni cargó los descuentos: las dos cosas son una recarga
  de la venta, no un parche, y hay que decidirla.
- **No revisó la muestra contra Digital Vet**: eso es el trabajo a mano que la planilla habilita.
- **No concilió el reporte de ventas por servicio** (`ventasxservicio.xls`, 198 servicios,
  ₡155 519 654) contra el catálogo: ese archivo suma por servicio y por compañía con otro criterio
  de período, y cruzarlo pide una decisión previa sobre qué período representa.
