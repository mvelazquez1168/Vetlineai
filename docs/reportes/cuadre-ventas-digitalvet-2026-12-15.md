# Cuadre de ventas: Vetline contra Digital Vet — 2026-12-15

Solo lectura sobre producción. Ningún dato cambiado, nada cargado.
Clínica: Medicavet (`0a1815b7-9b00-47f3-89b9-e8dc5e649f85`).

Fuentes:

- `datos-locales/digitalvet/ventas-gravado-exento-2026-01-01_11-30.xls` — 2 345 documentos.
- `datos-locales/digitalvet/ventas-gravado-exento-2026-12-01_15.xls` — 102 documentos (del 2 al 14).
- Producción: `vta_cuentas` + `vta_cargos` con `origen_sistema = 'digital_vet'`.

Los dos archivos son **HTML con nombre `.xls`** (un GridView de ASP.NET), no una planilla.

---

## 1. La respuesta corta

**No hay un problema de montos. Hay un día sin subir.**

De los 2 447 documentos que Digital Vet emitió en 2026 hasta el 14 de diciembre, Vetline tiene
**2 418**. Los 29 que faltan son **todos del 12 y del 14 de diciembre**. De los 2 418 que sí están,
**ninguno** difiere en más de un colón, y **ninguno** sobra: cero ventas en Vetline que Digital Vet
no tenga.

---

## 2. Antes que nada: los dos números no eran comparables

El planteo era «Digital Vet ₡4 770 533 con IVA (₡4 438 263 sin IVA) contra Vetline ₡3 958 290». Los
tres números son correctos y ninguno de los dos «sin IVA» es el bueno para comparar.

- ₡4 770 533 es la suma de `montototal`, y **₡4 438 263 = `montototal − totalimpuesto`**. Ese par
  se reproduce exacto, así que es el que se usó.
- Pero `montototal` **no es consistente dentro del propio Digital Vet**: en **29 de las 102 filas de
  diciembre**, `gravado + exento + totalimpuesto ≠ montototal`. En esas filas `montototal` viene
  **sin** el impuesto (vale lo mismo que `gravado`), así que restarle el impuesto lo deja por
  debajo de la base real. Ejemplo verificable: factura 2402 del 14/12 — gravado 40 000,00,
  impuesto 1 600,00, montototal 40 000,00.
- El control bueno es **`gravado + exento`**: la base imponible. Contra ese, los 2 418 documentos
  calzan uno por uno.

Esto no es un defecto de Vetline ni de la importación: es cómo exporta Digital Vet. Pero obliga a
fijar el control, y a no volver a usar `montototal − impuesto` para cuadrar.

---

## 3. Qué mide «Ingresos» en Vetline

Una sola definición, en un solo lugar: `INGRESO_CARGO` en `backend/src/finanzas/costos.ts:208`.

```
(cantidad × precio_unitario) − descuento + valor_reconocido_del_paquete
```

| Pregunta | Respuesta | Dónde se decide |
|---|---|---|
| ¿Con o sin IVA? | **Sin IVA.** El importador guarda el unitario sin impuesto (`etapa2Ventas.ts:170`: «EL PRECIO ES EL UNITARIO SIN IVA») y `INGRESO_CARGO` no suma impuesto. | `costos.ts:208` |
| ¿Cobrado o facturado? | **Facturado.** Se cuenta el cargo, no el cobro; una venta importada ni siquiera tiene cobro en Vetline (`sesion_id` en nulo). | `CARGOS_DEL_PERIODO` |
| ¿Con o sin descuentos? | **Neto de descuentos.** Se resta `descuento`. | `costos.ts:208` |
| ¿Las anuladas? | **Excluidas**, donde la consulta une la cuenta (`CUENTA_NO_ANULADA`). En diciembre hay 0 anuladas. | `costos.ts` |
| ¿Los paquetes prepagados? | **Suma** el valor reconocido del consumo, que se cobró antes. | `costos.ts:208` |

**Pendiente de construir:** la pantalla no dice nada de esto. Hay que rotularlo donde se muestra
el número — «Ingresos facturados, sin IVA, netos de descuento» — y no solo en un diccionario
aparte.

---

## 4. El cuadre de los doce meses

Control de Digital Vet: `gravado + exento`.

| Mes | DV doc | DV con IVA | DV base | VL doc | VL ingreso | Dif. doc | Dif. monto | Causa |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| 2026-01 | 231 | 10 974 960,77 | 10 307 910,20 | 231 | 10 307 910,20 | 0 | 0,00 | — |
| 2026-02 | 203 | 9 180 423,64 | 8 605 809,22 | 203 | 8 605 808,92 | 0 | 0,30 | redondeo |
| 2026-03 | 236 | 9 320 270,78 | 8 595 827,52 | 236 | 8 595 827,20 | 0 | 0,32 | redondeo |
| 2026-04 | 198 | 7 112 642,24 | 6 586 654,56 | 198 | 6 586 654,82 | 0 | −0,26 | redondeo |
| 2026-05 | 231 | 9 386 174,59 | 8 768 877,36 | 231 | 8 768 877,37 | 0 | −0,01 | redondeo |
| 2026-06 | 189 | 10 191 242,74 | 9 595 818,64 | 189 | 9 595 818,63 | 0 | 0,01 | redondeo |
| 2026-07 | 218 | 10 588 808,47 | 9 925 538,38 | 218 | 9 925 537,61 | 0 | 0,77 | redondeo |
| 2026-08 | 208 | 9 512 018,37 | 8 934 690,18 | 208 | 8 934 690,22 | 0 | −0,04 | redondeo |
| 2026-09 | 224 | 11 616 194,13 | 10 946 320,18 | 224 | 10 946 319,57 | 0 | 0,61 | redondeo |
| 2026-10 | 214 | 9 888 657,25 | 9 346 764,28 | 214 | 9 346 763,82 | 0 | 0,46 | redondeo |
| 2026-11 | 193 | 7 676 346,60 | 7 226 158,47 | 193 | 7 226 158,42 | 0 | 0,05 | redondeo |
| **2026-12** | **102** | **5 211 744,96** | **4 947 534,75** | **73** | **3 958 289,53** | **29** | **989 245,22** | **12 y 14 sin importar** |
| TOTAL | 2 447 | 110 659 484,54 | 103 787 903,74 | 2 418 | 102 798 656,31 | 29 | 989 247,43 | |

Las diferencias de céntimos son el redondeo de 2 418 documentos a dos decimales; ninguna supera
un colón y ninguna es acumulativa.

**Once de los doce meses cuadran en documentos y en monto.** No hizo falta bajar a documento por
mes: se hizo igual para todo el año (ver §5) y no apareció ninguna compensación escondida.

---

## 5. El cuadre por documento, año completo

Clave de cruce: **familia de documento + año + número**. La familia hay que normalizarla porque
**los dos reportes nombran distinto el mismo tipo**: el reporte diario dice «Factura electrónica» y
«Tiquete electrónico», y el de gravado/exento dice «factura» y «tiquete». Cruzar por el texto crudo
da 100 % de falsos faltantes.

| | Documentos |
|---|---:|
| En Digital Vet (1/1 al 14/12) | 2 447 |
| En Vetline | 2 418 |
| **En Digital Vet y NO en Vetline** | **29** |
| **En Vetline y NO en Digital Vet** | **0** |
| Presentes en ambos con diferencia > ₡1 | **0** |

### Diciembre, día por día

| Día | | DV doc | DV base | VL doc | VL ingreso | Estado |
|---|---|---:|---:|---:|---:|---|
| 01 | martes | 0 | 0,00 | 0 | 0,00 | sin ventas |
| 02 | miércoles | 9 | 535 929,20 | 9 | 535 929,27 | OK |
| 03 | jueves | 6 | 887 255,35 | 6 | 887 255,32 | OK |
| 04 | viernes | 7 | 499 417,30 | 7 | 499 417,30 | OK |
| 05 | sábado | 10 | 424 681,40 | 10 | 424 681,40 | OK |
| 06 | domingo | 0 | 0,00 | 0 | 0,00 | sin ventas |
| 07 | lunes | 7 | 215 960,18 | 7 | 215 960,20 | OK |
| 08 | martes | 6 | 132 929,22 | 6 | 132 929,23 | OK |
| 09 | miércoles | 11 | 285 774,37 | 11 | 285 774,29 | OK |
| 10 | jueves | 5 | 253 388,06 | 5 | 253 388,06 | OK |
| 11 | viernes | 12 | 722 954,46 | 12 | 722 954,46 | OK |
| **12** | **sábado** | **16** | **586 882,35** | **0** | **0,00** | **NO IMPORTADO** |
| 13 | domingo | 0 | 0,00 | 0 | 0,00 | sin ventas |
| **14** | **lunes** | **13** | **402 362,86** | **0** | **0,00** | **NO IMPORTADO** |

El 1, el 6 y el 13 no tienen ventas **en Digital Vet tampoco** — el 6 y el 13 son domingos. Así que
«del 1 al 13 faltan 16 documentos» es exactamente «falta el sábado 12».

### Los 29 documentos que faltan

Sábado 12 de diciembre — 16 documentos, ₡586 882,35 de base:

| Tipo | N.º | Cliente | Base |
|---|---:|---|---:|
| tiquete | 945 | CLIENTE CONTADO | 13 097,35 |
| tiquete | 946 | CLIENTE CONTADO | 21 256,64 |
| factura | 2381 | ANDREA ALFARO ESCALANTE | 13 097,35 |
| factura | 2382 | FLORY IVETTE OVIEDO VARGAS | 3 000,00 |
| factura | 2383 | MARILYN JEANIN ALFARO MONTERO | 167 258,34 |
| factura | 2384 | GUSTAVO ADOLFO HERRERA ELIZONDO | 23 976,83 |
| factura | 2385 | ADRIANA SCHMITT MATA | 16 017,70 |
| factura | 2386 | JORGE EDUARDO CARRION MORA | 54 180,18 |
| factura | 2387 | FERNANDO VEGA MANLEY | 44 160,00 |
| factura | 2388 | LUIS MAURICIO TREJOS GONGORA | 64 835,40 |
| factura | 2389 | DANY GUTIERREZ VARGAS | 26 194,69 |
| factura | 2390 | SARA CARVAJAL BATRES | 45 120,00 |
| factura | 2391 | DAVID JOSUE ZUÑIGA HERNANDEZ | 3 035,40 |
| factura | 2392 | MARCO VINICIO MADRIGAL SEAS | 17 699,12 |
| factura | 2393 | MARIA FERNANDA VALVERDE MONTERO | 46 000,00 |
| factura | 2394 | NATALIE VIVIANA SANCHEZ ULATE | 13 097,35 |

Lunes 14 de diciembre — 13 documentos, ₡402 362,86 de base: tiquetes 947 a 950 y facturas 2395 a
2403 (SEIDY GABRIELA GARRO VINDAS, PAULINA VANESSA MADRIZ ROJAS, KAREN DAYANA MORA SANABRIA,
CYNTHIA VANESSA AGUILAR SALAZAR, SANDER THOMAS GARITA SALAS, MARILYN PAMELA NAVARRO SOLANO,
SANTIAGO MATAMOROS ROJAS, KAROLIN IVON GUERRERO BOZA, JOSE PABLO MONTERO ALFARO).

---

## 6. La causa, con su prueba

**La importación diaria es manual y nadie subió el archivo desde el 12 de diciembre.** No es un
defecto del importador: es que el paso depende de que alguien entre a la pantalla.

`mig_importaciones_diarias` en producción, las cuatro subidas que existen:

| Desde | Hasta | Líneas | Docs nuevos | Total archivo | Total importado | Quién | Cuándo |
|---|---|---:|---:|---:|---:|---|---|
| 2026-11-30 | 2026-12-05 | 132 | 32 | 2 833 345 | 2 504 940 | Miguel Velásquez | 09/12 16:45 |
| 2026-12-07 | 2026-12-07 | 17 | 7 | 237 915 | 237 915 | Miguel Velásquez | 08/12 15:28 |
| 2026-12-08 | 2026-12-10 | 44 | 22 | 734 354 | 734 354 | Miguel Velásquez | 11/12 22:02 |
| 2026-12-11 | 2026-12-11 | 29 | 12 | 775 080 | 775 080 | Miguel Velásquez | 12/12 17:07 |

Las cuatro las subió Miguel. **La última fue el 12 a las 17:07 y cubría solo el día 11.** Después no
hubo ninguna.

Causas descartadas, cada una con su medición:

- **Importación parcial:** no. Los diez días importados cuadran al céntimo.
- **Tiquetes excluidos:** no. De los 23 tiquetes de diciembre están los 17 que caen en días
  importados, y la familia «tiquete» cruza igual que «factura».
- **Anulaciones:** no. Cero cuentas `anulada` en diciembre.
- **Notas de crédito:** no. Ninguna en los dos archivos (el importador sí las maneja, por tipo de
  documento y no por signo).
- **Ventas de otro tipo:** no. Las 102 filas son `Colones`, y no hay moneda extranjera.
- **La diferencia de ₡328 405 en la primera subida:** es **benigna y explicada**. `total_archivo`
  suma **todos** los documentos del archivo y `total_importado` solo los que escribió. Esa subida
  iba del 30/11 al 05/12 y el 30/11 ya lo había traído la carga histórica (que llega hasta el
  30/11), así que esos 12 documentos contaron en uno y no en el otro: ₡323 285 con IVA, más el
  resto por documentos repetidos entre subidas. **Pero no se distingue de una importación
  realmente parcial**, y eso sí es un defecto del aviso: ver §8.3.

### El sistema ya lo sabía

`diasSinImportar()` —el código desplegado, llamado directo en producción— contesta hoy:

```
["2026-12-14","2026-12-13","2026-12-12","2026-12-06"]
```

Está bien: el 13 y el 6 son domingos sin ventas, y el 12 y el 14 son los que faltan de verdad. La
pantalla `/ventas/importar-digital-vet` **los muestra**. El aviso existe y funciona; lo que no hay
es nada que lo ponga delante de alguien que no abra esa pantalla.

---

## 7. El IVA: qué reporte se usa hoy y cuál hace falta

> Esto responde el punto «relevamiento del IVA desde Digital Vet» de la cola. **No se construye
> nada.**

**Hoy la importación diaria consume «Ventas detallado con precio costo»**, un reporte **por línea**
(`backend/src/migracion/ventasDiarias.ts:26`). Columnas que lee: `nofactura`, `Fecha`, `Cliente`,
`Identificación`, `item`, `Cantidad`, `montounitario`, `iv`/`IVA`, `descuentolinea`, `montototal`.

**El reporte de gravado/exento que se usó para este cuadre es otro y es por documento.** Sirve para
controlar totales; no sirve para importar, porque no trae las líneas.

### El hallazgo

**La importación lee el IVA de cada línea y lo tira.** El `INSERT` en `vta_cargos`
(`ventasDiarias.ts:428`) escribe descripción, cantidad, precio, descuento y su código — y **no
escribe `codigo_tarifa_iva`**. Medido en producción sobre los 5 875 cargos importados de 2026:

| Columna | Cargos con dato |
|---|---:|
| `codigo_tarifa_iva` | **0** de 5 875 |
| `codigo_cabys` | **0** de 5 875 |
| `linea_negocio` | **0** de 5 875 |
| `paciente_id` | **0** de 5 875 |
| `descuento > 0` | 117 |

Consecuencias, en orden de gravedad:

1. **Vetline no puede reportar IVA de las ventas importadas.** Ni el recaudado ni la tarifa por
   línea. Para enero, cuando la facturación electrónica tenga que declarar, el histórico no tiene
   de dónde sacarlo.
2. **`linea_negocio` está en nulo en los 5 875 cargos.** Esto golpea de frente lo que sigue en la
   cola: **el Pareto por línea de negocio y la matriz de volumen/margen no tienen datos de las
   ventas importadas.** Hay que decidir si se derivan de `servicio_id` o si se quedan vacíos — va
   como PENDIENTE abajo.
3. `paciente_id` en nulo es el mismo hallazgo ya anotado de los 842 cargos dentales: ninguna venta
   importada sabe de qué mascota es.

### Qué reporte haría falta

Para el IVA no hace falta un reporte nuevo: **el que ya se usa trae la columna `iv` por línea**. Lo
que falta es guardarla. Lo que sí haría falta pedirle a Digital Vet, y no existe en ninguno de los
dos reportes, es **el código CABYS por ítem** — sin eso la tarifa se puede guardar pero no se puede
justificar ante Hacienda.

---

## 8. La corrección propuesta

Nada de esto se ejecuta sin que Miguel lo apruebe.

### 8.1 Completar lo que falta (datos)

Subir por la pantalla que ya existe el reporte **«Ventas detallado con precio costo» del 12 y del
14 de diciembre**, que Miguel tiene que descargar de Digital Vet. El de gravado/exento **no sirve
para esto**: no trae las líneas.

**Es idempotente por número de documento y eso ya está construido y probado.** `claveDelDocumento`
(`etapa2Ventas.ts:110`) arma `tipo|año|número` y `previsualizar` descarta los repetidos antes de
escribir; subir un archivo que ya se importó no duplica nada y lo dice («Todos los documentos de
este archivo ya estaban importados»). Así que el archivo se puede subir con rango amplio —del 12 al
15— sin riesgo: entra solo lo que falta.

Si Miguel prefiere, se puede subir **un rango que cubra todo diciembre**: el resultado es el mismo y
cierra de una vez cualquier día que se haya escapado.

### 8.2 Que el hueco no dependa de que alguien abra la pantalla

Lo que falta no es la detección —existe y acierta— sino que **salga de esa pantalla**:

1. **Aviso en la campana** al administrador de la clínica cuando haya un día sin importar con más
   de 24 horas, una vez por día y no una por carga de pantalla.
2. **Tarjeta en Inicio**, junto a las que ya están, con los días pendientes y el enlace directo.
   Es el mismo criterio de la §12 de la guía: un aviso al que hay que ir a buscar no es un aviso.

### 8.3 Que la importación verifique contra el total del reporte

Hoy guarda los dos números y los muestra en el historial, con el aviso en ámbar cuando difieren
(`ImportarVentasDigitalVet.tsx:219`). Tres cosas que le faltan:

1. **Decir por qué difieren.** Hoy dice «el archivo decía X» y deja que el lector adivine. En la
   primera subida la diferencia era íntegramente «documentos que ya estaban», que es lo esperado, y
   se ve igual que una pérdida real. Hay que separar los dos sumandos: **lo que no entró porque ya
   estaba** (normal) y **lo que no entró por otra cosa** (defecto). Solo el segundo se pinta como
   problema.
2. **Comparar en la misma unidad.** `total_archivo` y `total_importado` suman `montototal` —con
   IVA—, y lo que el sistema después reporta como ingreso es la base sin IVA. Son dos magnitudes
   distintas con el mismo nombre de «total», y es exactamente la confusión que arrancó este cuadre.
   Hay que guardar y mostrar **las dos**, rotuladas.
3. **Un control contra el reporte de gravado/exento**, que es el que de verdad cierra: poder subir
   ese segundo archivo —el de documentos— y que el sistema diga, por día, si el conteo y la base
   coinciden con lo que tiene. Es el cuadre de este informe, hecho desde la pantalla en vez de a
   mano.

Y en los tres casos, el control tiene que compararse contra **`gravado + exento`** y no contra
`montototal − impuesto`, por lo de la §2.

### 8.4 Verificador

`backend/src/scripts/verificar_ventas_diarias.ts` ya existe. Hay que sumarle:

- que `claveDelDocumento` normalice la familia del documento, para que «Factura electrónica» y
  «factura» crucen (hoy no cruzan, y es lo que hizo falta para este informe);
- que una subida con documentos ya importados reporte la diferencia **como repetidos y no como
  pérdida**;
- que `diasSinImportar` incluya los domingos (ya lo hace; queda como aserción de regresión);
- que el importador escriba `codigo_tarifa_iva` cuando el archivo trae la columna.

---

## 9. PENDIENTES que necesitan una decisión de Miguel

1. **¿Se suben el 12 y el 14?** Hace falta que descargues de Digital Vet el reporte **«Ventas
   detallado con precio costo»** de esos dos días (o del 12 al 15 completo, da igual: no duplica).
   Yo no lo puedo descargar. Mientras tanto, diciembre reporta ₡989 245 de menos.
2. **`linea_negocio` en nulo en los 5 875 cargos importados.** El Pareto por línea y la matriz 2×2
   que siguen en la cola no tienen datos de ahí. ¿Se derivan de `servicio_id` —y con qué regla—, o
   esas pantallas muestran solo lo que se cobre en Vetline desde enero y lo dicen explícitamente?
   **No lo decido yo.**
3. **El IVA del histórico.** ¿Se rehace la importación de 2026 para guardar `codigo_tarifa_iva`
   —lo cual significa volver a escribir 5 875 cargos reales—, o se guarda solo de enero en adelante
   y el histórico queda sin IVA, dicho en la pantalla?
