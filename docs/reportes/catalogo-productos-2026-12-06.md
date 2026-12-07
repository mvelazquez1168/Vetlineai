# El catálogo de productos de Medicavet — punto 27

**6 de diciembre de 2026.** Rama `integracion/2026-11-28`. Sin migración: no hizo falta tabla
nueva.

> **Medicavet tenía 0 productos y 30 588 líneas de venta sin nada detrás.** Sin catálogo no hay
> receta de insumos, no hay kardex y no hay costo de ventas. Lo que sigue es de dónde sale el
> catálogo, qué se puede deducir y qué no.

---

## El hallazgo que cambió el plan

El punto pedía armar el catálogo **desde las ventas importadas** y, en paralelo, relevar qué
reporte de Digital Vet trae el catálogo completo.

Relevando apareció que **ese reporte ya se había exportado**: el 26 de noviembre alguien sacó
`Inventario2.csv` —**891 productos, Bodega 1**— y lo dejó procesado en
`importar_inventario_digitalvet.sql`, dentro de `C:\AI-VET\importaciones\`. El CSV original se
borró después de usarlo, como manda el procedimiento, pero **las 891 filas están dentro del
guion**. Se rescataron a `inventario-medicavet-digitalvet.csv`, en la misma carpeta y **fuera del
repo**.

Eso cambia el orden de las fuentes: el reporte manda, y las ventas solo aportan lo que el reporte
ya no tiene.

| | |
|---|---|
| Productos en el reporte | **891** (474 farmacia, 417 pet shop) |
| Con CABYS | 809 · **sin CABYS: 82** |
| Códigos distintos vendidos sin ligar | 1 296 → 30 588 líneas |
| **Que el reporte liga** | **759 códigos (58,6 %) → 22 468 líneas (73,5 %)** |

El detalle del relevamiento, con el cruce completo, está en
`docs/bitacora/2026-12-06-catalogo-relevamiento.md`.

### Qué pedirle a la clínica, y qué no se puede afirmar

**Con evidencia:** las columnas de ese archivo son las del mantenimiento de **Inventarios ›
Insumos** de Digital Vet —código, los dos códigos de barras, descripción, familia, proveedor,
existencia y mínimo, costo, precio y CABYS—, exportadas con el botón de Excel de la grilla. No son
las de un reporte del módulo de Reportes, que agrupa y totaliza.

**Lo que hay que confirmar mirando el menú:** el rótulo exacto del botón de exportación, y si la
grilla pide elegir bodega antes —el archivo dice «Bodega 1», así que probablemente sí—. Y si
Medicavet quiere además **existencia por bodega y vencimiento de lote**, eso está en **Reportes ›
clasificación «inventario»**: hace falta el nombre exacto de la lista de ese menú, porque Digital
Vet tiene más de 200 reportes y adivinar cuál sería inventarlo.

---

## 1 · El catálogo entra sin una sola unidad

**Es la decisión más importante del punto, y es a propósito.** La existencia que Digital Vet tenía
el día del corte ya no es cierta: entre ese día y el arranque la clínica siguió vendiendo y
siguió recibiendo. Cargarla sería escribir un número que en febrero nadie va a poder explicar.

La existencia la fija la **toma física**. El verificador lo deja clavado con dos aserciones: cero
en `inv_lotes` y cero movimientos de inventario después de aplicar.

## 2 · Lo que se vendió y ya no está

Seis años de ventas traen productos descontinuados. Se crean igual —si no, su historial no se
puede leer— con lo único que la venta sabe: el nombre y el último precio. Y quedan **por revisar**
en Calidad de datos, con el motivo escrito: les falta la presentación real, la unidad base y el
CABYS, *y sin CABYS no se puede facturar*.

**Un servicio no se convierte en producto.** «GROOMING YORKIE», «Vetlab Urianálisis» o
«ULTRASONIDO TIROIDES» aparecen en las ventas como una línea más, pero son servicios: se ligan al
servicio que ya existe, no se crea un producto homónimo. El verificador lo comprueba contando que
no quede ningún producto con «GROOMING» en el nombre.

## 3 · El selector de insumos era una lista de cien

`Inventario › Servicios › Receta` traía `productos({ porPagina: 100 })` y lo pintaba como lista
desplegable. **Con los 891 productos de una clínica real, el 791 que faltaba no se podía elegir**:
no había cómo llegar a él.

Ahora es el **mismo buscador de la atención** (`BuscadorProducto`), que busca por nombre, código,
principio activo y código de barras —el del lector—. Se le agregó `uso="consumo"`, porque la
receta de insumos **consume** y ahí entra también la presentación marcada solo para consumo: la
atención vende, y ofrecer una presentación que no se vende habría estado mal al revés.

No se duplicó nada: el buscador es el mismo componente, y `productosParaAtencion` ganó un
parámetro en vez de una copia.

## 4 · El guion

`backend/src/migracion/catalogoProductos.ts` tiene la lógica;
`backend/src/scripts/catalogo_productos.ts` es la línea de comandos.

```
npm run catalogo-productos -- --clinica "Medicavet" --csv /tmp/inventario.csv
npm run catalogo-productos -- --clinica "Medicavet" --csv /tmp/inventario.csv --aplicar
```

**Sin `--aplicar` no escribe nada**: cuenta, explica y deshace. Es el modo por omisión porque esto
corre sobre los datos reales de una clínica.

**La lógica no vive en `src/scripts`** y eso no es cosmética: `tsconfig.build.json` excluye esa
carpeta, así que la imagen de producción no la trae —es exactamente lo que dejó el manual vacío
durante semanas—. En `src/migracion/` se compila a `dist/` y se puede correr donde hace falta.

---

## El ensayo en vacío mentía, y lo dijo la primera corrida contra producción

El primer ensayo sobre Medicavet devolvió **«1 483 productos creados desde las ventas»** y
**«0 líneas ligadas a un producto»**, con 891 productos del reporte recién contados. Los dos
números eran imposibles a la vez.

La causa estaba en el propio guion: en modo ensayo el `continue` que evitaba escribir **también
saltaba el indexado**, así que la etapa de las ventas creía que ninguno de los 891 existía y
proponía crearlos de nuevo con el nombre de la venta. Al aplicar habrían sido 537, no 1 483.

**Un ensayo que no predice lo que va a pasar es peor que no tenerlo**: da confianza falsa justo
antes de tocar datos reales. Ahora el ensayo indexa con un identificador de mentira —que nunca se
escribe— y cuenta exactamente lo mismo que aplicar.

La aserción que lo deja clavado no compara contra un número escrito a mano: **corre el ensayo,
aplica, y exige que los dos resúmenes sean idénticos campo por campo.**

```
[OK] EL ENSAYO PREDICE EXACTAMENTE LO QUE PASA AL APLICAR
     ensayo   {"productosCreados":3,…,"lineasLigadasAProducto":8,…}
     aplicado {"productosCreados":3,…,"lineasLigadasAProducto":8,…}
```

## Verificación

**`catalogo-27` — 27/27**, en la cadena antes de desplegar:

```
1. LA LECTURA DEL REPORTE            el CSV, el código de la descripción, la normalización
2. EL ENSAYO EN VACÍO NO ESCRIBE     cuenta 3 productos y 7 líneas de servicio… y deja 0 escritos
3. APLICAR                           3 del reporte + 2 proveedores + 1 descontinuado
                                     stock 0, movimientos 0
                                     CABYS y precio salen del reporte
                                     12 líneas al producto, 7 al SERVICIO, 0 sueltas
                                     el descontinuado queda por revisar, y dice qué le falta
                                     el ENSAYO predice lo aplicado, campo por campo
4. CORRERLO DOS VECES NO DUPLICA     segunda corrida: 0 creados, siguen siendo 4
```

**Pasada visual en el navegador, 9/9**, con capturas: la receta de insumos ya no tiene la lista
desplegable, el buscador encuentra «vacuna» entre los 891, al elegir dice cuál quedó elegido y el
botón de agregar queda habilitado.

Cadena completa, `tsc` del backend y del frontend, y `npm run build` del frontend en verde.

## Aplicado en Medicavet — 7 de diciembre, 01:30 UTC

Con respaldo verificado inmediatamente antes (`vetplatform-20261207-012129.dump`) y **ensayo en
vacío primero**. El ensayo predijo **exactamente** lo aplicado, campo por campo.

| | |
|---|---|
| Productos del reporte | **891** |
| Productos creados desde las ventas (descontinuados) | **518** |
| **Total en el catálogo** | **1 409** |
| Proveedores creados | 34 |
| Líneas de venta ligadas a un producto | **24 612** |
| Líneas ligadas a un servicio | 113 |
| Líneas de los productos nuevos | 5 863 |
| **Líneas que siguen sin catálogo** | **0** |
| Existencia cargada | **0** |
| Movimientos de inventario escritos | **0** |

**24 612 + 113 + 5 863 = 30 588.** Cierra con el total que había, sin una línea suelta.

Comprobado después, consultando la base de producción:

- **809 productos con CABYS y 600 sin él** — los 82 del propio reporte más los 518 que salieron de
  las ventas. Los 600 están en Calidad de datos, y **sin CABYS esos productos no se pueden
  facturar**: es lo primero que la clínica tiene que completar.
- **0 lotes**: el inventario arrancó en cero, como tenía que ser.
- **1 280 presentaciones distintas** aparecen ya en alguna línea de venta: el historial de seis
  años quedó legible por producto.
- Una muestra leída a mano: `ENDOGARD 10 kg`, código `7502010421125`, farmacia, CABYS
  `3564008000000`, precio ₡1 212,39 — los cuatro datos salen del reporte, no de una suposición.

El CSV y el guion se borraron del servidor al terminar, como manda el procedimiento de migración.

## Lo que falta
- **Las 82 filas sin CABYS** del propio reporte: salen por la cola de Calidad de datos, y hay que
  completarlas antes de facturar esos productos.
- **Las presentaciones reales.** Todo entra como «Unidad ×1». Si la caja trae 20 tabletas, hay que
  decirlo o el costo por tableta sale veinte veces más alto. Es la misma aritmética que D-016.
