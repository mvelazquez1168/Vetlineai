# Correcciones de la conciliación de Medicavet — punto 29

**5 de diciembre de 2026.** Rama `integracion/2026-11-28`.
Prompt: `docs/prompts/vetline-clinic-correcciones-conciliacion-medicavet.md`.

> **Partes A y B: no había nada que corregir en los datos.** Los dos hallazgos que las motivaban
> —«970 correos de más» y «se perdieron 1 518 teléfonos»— eran **falsos**, y la causa fue un
> defecto de la conciliación del punto 28, no de la importación. Todo lo que sigue está medido
> contra producción; **no se cambió ni un dato de Medicavet**.

---

## A. Los teléfonos (hallazgo 5): no se perdió ninguno

### Lo que decía el hallazgo

> «El destino tiene 1 518 teléfonos menos: 1 424 contra 2 942. 607 clientes quedaron sin ningún
> medio de contacto.»

### Lo que se midió

| Pregunta | Respuesta medida |
|---|---|
| Teléfonos del `Clientes.xlsx` de hoy que faltan en Vetline | **0** |
| De los 1 273 que el archivo tiene, cuántos coinciden con la ficha | **1 273, el mismo número** |
| Teléfonos distintos (editados por alguien o cambiados en el origen) | **0** |
| Clientes sin contacto recuperables de ese archivo | **0** |
| Filas crudas de la importación con teléfono que no llegó a su ficha | **0** |
| Filas crudas con correo que no llegó a su ficha | **0** |

**La importación escribió todo lo que leyó.** El cruce se hizo por `origen_id` contra las 2 939
fichas importadas.

### Por qué el hallazgo daba 2 942

Porque contaba **celdas no vacías**, no teléfonos. En el `Clientes.xlsx` la columna «Tel Dom.»
tiene algo en las 2 939 filas, pero:

| Qué trae la celda | Filas |
|---|---|
| Un teléfono de **8 dígitos** | **1 273** |
| Valores de **1 a 5 dígitos** —de los cuales **505 son literalmente «20»**— | 1 566 |
| Vacía | 100 |

Y «Tel Cel.» solo trae 26 números de ocho dígitos; el resto son valores de 4, 5 y 6 dígitos.

Esos valores cortos no son teléfonos mal escritos: son un residuo del export de Digital Vet (un
contador o un código que cayó en esa columna). La importación hizo bien en descartarlos.

### Pero el archivo de hoy tampoco es el que se importó

Este es el hallazgo de fondo, y explica también la parte B. `mig_filas` guarda **cada fila cruda tal
como se leyó**, con su hash, justamente para poder reprocesar sin volver a pedirle los archivos a la
clínica. Comparando esas filas con el archivo que hoy está en la carpeta:

| | Filas crudas (lo que se importó) | `Clientes.xlsx` de hoy |
|---|---|---|
| Filas de cliente | 2 942 | 2 939 |
| Con correo válido | **2 273** | **1 301** |
| Con teléfono de 8 dígitos | **1 358** (celular) + 28 (domicilio) | **1 273** (en «Tel Dom.») |

El export que está hoy en la carpeta es **posterior y más pobre**: pierde casi mil correos y mueve
los celulares a la columna del teléfono de domicilio. Es otro export, de otra pantalla.

Las columnas que guardó la importación lo confirman —son las del `.xlsx`:
`Id | Email | Nombre | Archivos | Eliminar | Tel Cel. | Tel Dom. | Modificar | Compañía | Tipo
Cliente | No. Expediente | Identificación | Tipo Referencia`.

### Lo que queda

- **607 clientes siguen sin ningún medio de contacto**, y **no son recuperables de ningún archivo
  disponible**. Para recuperarlos hace falta un export nuevo de Digital Vet **con teléfonos** (o el
  export original del 3 de diciembre, si todavía existe).
- **100 filas** en la cola «Teléfonos que no se entendieron». De esas, **99 tienen 4, 5 o 6
  dígitos**: no se corrigen llamando al cliente, no son teléfonos.

---

## B. Los 970 correos de más (hallazgo 4): vienen de una fuente legítima

El prompt daba tres caminos. El que corresponde es el primero: **vienen de Digital Vet, se dejan, y
acá está la prueba**.

| Fuente | Correos que explica |
|---|---|
| Las **filas crudas** que la importación guardó (`mig_filas`) | **2 273**, exactamente los que hay en producción |
| El `Clientes.xlsx` de hoy | 1 301 |
| El `Clientes.xls` (463 filas de «VEL ALFA S.A HISTORICO») | 452, de los cuales 71 por su propio `origen_id` |

La importación leyó los **dos** archivos de clientes —está en `mig_lotes.archivos`— y el resumen de
ese lote dice `conCorreo: 2273`, el mismo número que hay hoy en la base.

**No se marcó ningún correo «por verificar» y no se borró ninguno.** Hacerlo habría apagado los
recordatorios de casi mil clientes por un error de medición.

**Para el 16 esto no cambia a nadie**: ningún dueño entra ni sale de la tanda de recordatorios por
esta parte, porque no se tocó ningún dato.

### Lo que no se pudo confirmar

Que el export original siga existiendo. Lo que sí está probado es que **existió** y que es de
Digital Vet: sus filas están guardadas con sus trece columnas y su hash. Si Miguel quiere la
trazabilidad completa, conviene **guardar el archivo exacto de cada importación** junto al lote; hoy
se guardan las filas, no el archivo.

---

## Los dos defectos reales que esto destapó, ya corregidos

### 1. La cola de teléfonos se llenaba de cosas que no son teléfonos

`normalizarTelefono` ahora distingue «no se entendió» de «no era un teléfono», y el resumen de la
importación los cuenta por separado. El corte está en **siete dígitos** y no es arbitrario: Costa
Rica pasó a ocho dígitos en 2008 y los fijos viejos de siete siguen apareciendo en fichas antiguas
—esos **sí** van a la cola, porque se corrigen llamando al cliente—.

Tres aserciones nuevas en `migracion-dv` (**63/63**), una por caso. La aserción vieja decía «cuatro
dígitos: NO se inventa el resto, se reporta» y ahora dice otra cosa a propósito.

### 2. La conciliación comparaba contra el archivo equivocado

Es el defecto que produjo los hallazgos 4 y 5. Dos cambios:

- **`conciliar_origen_digitalvet.ts`** cuenta «con teléfono» con la **misma función del
  importador** (`normalizarTelefono`), no con «la celda no está vacía», y reporta aparte cuántas
  celdas no eran un teléfono. Antes afirmaba 2 942 donde hay 1 273.
- **`conciliar_destino_medicavet.ts`** mide primero **lo que la importación leyó de verdad**
  (`mig_filas`) y los lotes con sus archivos y sus conteos. Así, cualquiera que vuelva a correr la
  conciliación con un export nuevo ve de inmediato si ese archivo es o no el que entró.

Las dos consultas nuevas se probaron contra producción: 2 942 filas de cliente, 2 276 con correo,
1 358 con teléfono —el mismo `conCelular` que registró el lote—.

> Una diferencia de tres correos entre la cuenta de SQL (2 276) y la de JavaScript (2 273) viene de
> que la expresión de Postgres acepta tres direcciones que la de JavaScript no. Se deja anotada en
> vez de ajustarla a mano: la que manda es la del importador, y son tres sobre dos mil.

---

## Lo que NO se hizo en esta entrega

- **No se recargó ningún teléfono** (no hay ninguno que recargar).
- **No se marcó ningún correo** «por verificar» (su origen está confirmado).
- **No se creó la cola de Calidad de datos** que el prompt preveía para esos correos: habría sido
  una cola vacía con un nombre que afirma un problema inexistente.

---

# C. La clave del documento y los descuentos

## El defecto, medido

La importación identificó cada documento de Digital Vet **por su número solo**. En Medicavet eso no
alcanza: la numeración de tiquetes y la de facturas **arrancan las dos en 1 cada año**.

| Medición | Resultado |
|---|---|
| Números que existen con más de un tipo o año (en los archivos) | **1 024** |
| Cuentas de producción con cargos de más de un día | **1 024** |
| — de ellas, con dos días | 344 |
| — con tres días | 680 |

Los dos números salen de fuentes independientes —los `.xls` por un lado, la base por el otro— y
coinciden exactamente. Eso es la prueba de que cada colisión del archivo produjo una cuenta
fusionada.

Ejemplos reales: el número **1** existe como tiquete de 2024 y como factura de 2025; el **3**, como
tiquete de 2024, tiquete de 2025 y factura de 2025.

## Los descuentos

El archivo consolidado trae **«Descuento unitario»** y **«Descuento línea»**, y la importación no
leyó ninguno: los **48 851** cargos de producción tienen `descuento` en **cero**.

- **3 642 líneas** traen descuento, por **₡6 613 138** en seis años.
- Se verificó en las **3 642** que el «Total con IVA» del origen cuadra con
  `unitario × cantidad − descuento de línea + IVA`. O sea: **el total del origen ya viene neto**, y
  el descuento de línea es el bueno (el unitario está sin multiplicar).
- Como Vetline guardaba `precio_unitario × cantidad` sin descuento, **la venta de Medicavet figura
  inflada en esos ₡6,6 millones**.

## Lo que se cambió en el código

- **`claveDelDocumento()`**, una sola función compartida: `tipo | año | número`. La usan la
  migración y la importación diaria —importada, no copiada, para que una venta de diciembre no
  pueda caer en una cuenta de 2025—. Sin número agrupa por día y cliente, como antes.
- `normalizarLinea` lee el tipo de documento y el descuento; **gana el de línea**, y si solo viene
  el unitario se multiplica por la cantidad.
- `vta_cargos.descuento` se escribe, y el total del mes del resumen se calcula **neto**.
- Lo mismo en `ventasDiarias.ts`, para que la importación del GEN-399 use la misma clave desde ya.

## El ensayo: el archivo reproduce producción exactamente

Antes de tocar nada se corrió el lector real sobre el consolidado:

| | Resultado |
|---|---|
| Filas del archivo | 49 005 |
| Líneas con fecha e ítem | 48 851 — **los mismos 48 851 cargos que hay en producción** |
| Cuentas con la clave **vieja** (solo el número) | **19 602** — **las mismas 19 602 que hay en producción** |
| Cuentas con la clave **nueva** (tipo + año + número) | **21 306** |
| Líneas con descuento | 3 610, por ₡6 601 501 |

Dos cosas quedan probadas con esto:

1. **El archivo de la carpeta es el que se importó.** Reproduce el conteo de producción al dígito,
   al revés de lo que pasó con el `Clientes.xlsx` de la parte A.
2. **La cuenta de las cuentas cierra.** 21 306 − 19 602 = **1 704**, y las fusionadas medidas en la
   base son 680 con tres documentos y 344 con dos: 680 × 2 + 344 = **1 704**. Exacto.

(Las 154 líneas de diferencia entre 49 005 y 48 851 son las que no traen fecha o ítem; por eso el
descuento acá es ₡6 601 501 y en los ocho archivos por año, ₡6 613 138.)

## Por qué la recarga borra y vuelve a cargar

Porque se midió que se puede. Se recorrieron **todas** las claves foráneas que apuntan a
`vta_cuentas` y a `vta_cargos`, contando filas: la única con filas es `vta_cargos.cuenta_id`. Ni un
cobro, ni un presupuesto, ni una interacción de CRM, ni una acción del expediente cuelga de las
cuentas importadas.

**No se tocan `cuidados_preventivos` ni `atenciones`.** Las vacunas y desparasitaciones salieron de
estas mismas líneas pero viven aparte, con su propio `origen_id`; el guion solo borra cuentas y
cargos, y cuenta los preventivos antes y después para probarlo.

Las 19 602 cuentas importadas son **todas de la migración**: la importación diaria del GEN-399
todavía no cargó ninguna, así que no hay nada suyo que recargar.

---

# D. La especie que se puede deducir

**782 de las 1 308 fichas** no tienen especie: el export de pacientes de Digital Vet no la trae.
De esas, **347 tienen algún preventivo** en su historia y todas tienen alguna atención.

## La regla: solo evidencia inequívoca

Se deduce **solo** cuando el producto existe para una única especie. Lo que **no** decide, con su
motivo:

| No decide | Mascotas que lo tienen | Por qué |
|---|---|---|
| «VACUNA RABIA» | 105 | se le pone a perros y a gatos |
| «VACUNA MULTIPLE» a secas | 83 | normalmente es la canina, pero «normalmente» no es evidencia |
| ENDOGARD / DRONTAL / OVISTOP | 82 / 37 / 47 | hay presentación para perro y para gato |
| «VACUNACIÓN» a secas | 61 | no dice nada |

Sí deciden: «canina», Canigen, bordetella o tos de perreras, moquillo, parvovirus, Simparica,
«puppy» → perro; «felina», Feligen, triple felina, leucemia felina, «gatos» → gato.

Si una mascota tiene evidencia de las dos especies, **no se deduce**: se reporta.

## Lo que queda en la ficha

Migración **258**: `especie_origen` («deducida» / «confirmada» / nulo), `especie_motivo`,
`especie_deducida_en`, `especie_confirmada_por` y `especie_confirmada_en`.

- La ficha muestra la insignia **«Especie deducida»** con el motivo completo al pasar el puntero:
  «Deducida de «VACUNA TRIPLE FELINA» del 2024-03-12: vacuna que dice «felina»».
- Al guardar la ficha, la marca se va: si la especie quedó igual, pasa a «confirmada»; si la
  corrigieron, la marca y el motivo se borran —el motivo ya no describe nada—.
- **El filtro «Ficha por completar» ahora ordena primero las mascotas cuyo dueño recibe un
  recordatorio en los próximos 30 días.** Completar la ficha de quien nadie va a contactar en meses
  puede esperar; la del aviso del martes, no.

Una especie deducida **no se escribe como una especie sabida**: si se viera igual, nadie la
revisaría nunca y una deducción equivocada quedaría como verdad para siempre.

---

# E. El criterio de las vacunas, para la clínica

Está en **`docs/ayuda/medicavet-criterio-de-vacunas-importadas.md`**, escrito para la dueña de
Medicavet y sin una línea de código: de dónde salió el historial (de las ventas, porque Digital Vet
no registra vacunas), qué se tomó como vacuna y como desparasitación, qué quedó afuera a propósito,
las dos consecuencias del método (lo que no se cobró no está; lo que se cobró y no se aplicó sí), y
las tres preguntas concretas que necesitamos que confirme.

---

# Lo que la base enseñó al aplicarlo

El primer intento de la recarga **falló en producción y revirtió entero**: la transacción borró las
19 602 cuentas, chocó con el CHECK `vta_cargos_descuento_con_naturaleza` y dejó todo como estaba
—se comprobó enseguida: 19 602 cuentas, 48 851 cargos, 3 184 preventivos, intactos—.

La base tiene razón: **un descuento sin motivo no se puede declarar en una factura electrónica**.
Y Digital Vet **no registra por qué** se descontó. El código honesto es entonces **«99 — otros»**
con la naturaleza diciendo de dónde salió: «Descuento traído de Digital Vet; el motivo no quedó
registrado en el origen». Inventarle «cliente frecuente» sería declararle a Hacienda un motivo que
nadie eligió.

# Verificación

| Qué | Resultado |
|---|---|
| `correcciones-conciliacion` (verificador nuevo) | **31/31** |
| `migracion-dv` (la cola de teléfonos) | **63/63** |
| `tsc` del backend y del frontend | limpios |

El verificador nuevo prueba, entre otras: que el mismo número con otro tipo o año son documentos
distintos; que el mismo tipo, año y número son el mismo aunque cambie el día; que gana el descuento
de línea; que la rabia, la «múltiple» a secas, Endogard y Drontal **no** deciden una especie; que la
evidencia contradictoria no se deduce; y que corregir la especie a mano borra la marca y el motivo.

---

# Cómo se aplica en producción

En este orden, y cada paso con su comprobación:

1. **Respaldo verificado**: `bash /home/ubuntu/respaldar-produccion.sh` por SSH, y se confirma el
   tamaño del archivo antes de seguir.
2. **Despliegue del código** (`bash despliegue/desplegar.sh <commit>`), que incluye las migraciones
   257 y 258.
3. **Parte C en simulación**: el guion sin `--aplicar` imprime cuántas cuentas hay hoy, cuántas
   habría y cuántos preventivos no se van a tocar.
4. **Parte C aplicada**: una sola transacción que borra las cuentas importadas y las vuelve a
   crear. Al final recalcula la serie y la estacionalidad, e imprime cuentas y venta neta por año.
5. **Parte D en simulación** y después aplicada.
6. **La conciliación del punto 28** vuelve a correr, con la tabla nueva.

El archivo de ventas **no se sube al servidor**: se copia al contenedor y se borra al terminar.
Ningún dato personal entra al repositorio.

**Ningún correo ni aviso sale por estas correcciones**: no se tocan `correos_enviados`,
`notificaciones` ni la configuración de envíos, y la ventana de arranque sigue siendo la del 16.

---

# Aplicado en producción — 6 de diciembre, 04:40 UTC

Respaldo `vetplatform-20261206-015138.dump`, **verificado restaurándolo en un Postgres limpio** por
el propio guion antes de tocar nada.

## Parte C

```
HOY:   19 602 cuentas · 48 851 cargos · ₡699 140 764 sin IVA · 0 cargos con descuento
       Preventivos importados (NO se tocan): 3 184
       Cuentas hechas en Vetline (NO se tocan): 0

Borradas 19 602 cuentas importadas (sus cargos, en cascada).
Creadas  21 306 cuentas.
```

| Año | Cuentas | Bruto | **Neto** |
|---|---:|---:|---:|
| 2020 | 1 357 | ₡29 815 977 | ₡29 587 923 |
| 2021 | 3 235 | ₡89 651 988 | ₡88 179 255 |
| 2022 | 3 674 | ₡112 078 165 | ₡109 765 382 |
| 2023 | 3 929 | ₡131 097 231 | ₡130 030 935 |
| 2024 | 3 622 | ₡120 602 568 | ₡119 856 360 |
| 2025 | 3 144 | ₡116 767 141 | ₡116 279 040 |
| 2026 | 2 345 | ₡99 127 694 | ₡98 840 367 |

Las dos comprobaciones que importan:

- **Preventivos: 3 184 antes → 3 184 después.** No se duplicó ni se perdió una sola vacuna.
- **Cuentas con cargos de más de un día: 0** (eran 1 024).

La serie y la estacionalidad se recalcularon en la misma corrida: 82 meses, 2 series, 2
pronósticos.

> 2024, 2025 y 2026 cambian también de bruto respecto de la medición anterior porque las cuentas
> ahora caen en el año del documento y no en el de la cuenta fusionada: los tiquetes de 2024 que
> estaban dentro de facturas de 2025 volvieron a su año.

## Parte D

```
Mascotas sin especie: 782
  se puede deducir:         229
  evidencia contradictoria:   3  (no se tocan)
  sin evidencia:            550
```

| Regla | Mascotas |
|---|---:|
| vacuna que dice «canina» | 111 |
| Simparica (solo perros) | 37 |
| vacuna que dice «felina» | 35 |
| bordetella o tos de perreras | 31 |
| Canigen | 11 |
| producto que dice «gatos» | 3 |
| producto de cachorro de perro | 1 |

**191 caninos y 38 felinos.** Quedan **553** mascotas sin especie y **229 con especie deducida por
revisar**, marcadas en la ficha con su motivo.

Las tres contradictorias se dejaron como estaban, y son instructivas: una tiene vacuna anual canina
**y** vacuna anual felina; dos tienen Bravecto para gato y vacuna múltiple canina. O son fichas de
dos animales mezcladas, o la venta se cargó a la mascota equivocada. Las decide la clínica.

**Dueños con un recordatorio en los próximos 30 días y una mascota sin especie: 2.** Eran pocos
desde antes; el ordenamiento de «Fichas por completar» los pone primero igual.

## La conciliación, otra vez

Corrida al terminar, con la sección nueva. Lo que mide ahora, antes de comparar contra ningún
archivo:

```
lo_que_se_importo: 2 942 filas de cliente · 2 276 con correo · 1 358 con teléfono
lotes_de_importacion: etapa1/etapa2, ensayo y aplicado, del 2026-12-03,
                      con sus seis archivos y conCorreo 2273 / conCelular 1358
arranque: 444 dueños · 12 sin correo útil · 70 sin teléfono ·
          96 con mascota sin especie · 2 con mascota no activa · 3 sin ninguna venta
```

Ningún correo ni aviso salió por estas correcciones.
