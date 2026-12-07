# De dónde sale el catálogo de productos de Medicavet

**6 de diciembre de 2026.** Relevamiento previo al punto 27 de la cola. Nada de esto se construyó
todavía: es lo que se midió antes de decidir cómo.

---

## 1 · Lo que Medicavet tiene hoy en Vetline, medido en producción

| | |
|---|---|
| Productos (`inv_productos`) | **0** |
| Servicios (`inv_servicios`) | 197 |
| Líneas de venta (`vta_cargos`) | 48 851 |
| …sin producto **ni** servicio | **30 588** |
| Descripciones distintas en esas líneas | **1 296** |

La descripción importada **trae el código de Digital Vet adelante**:

```
216 MELOXIVET INYECTABLE 20 ML
7502010421125  ENDOGARD 10 kg
1035 VACUNA MULTIPLE
```

Eso es lo que permite ligar una línea de venta con su producto sin adivinar por el nombre.

## 2 · El catálogo completo ya se exportó una vez, y no se perdió

El punto pedía relevar **qué reporte de Digital Vet trae el catálogo completo**. La respuesta
apareció en `C:\AI-VET\importaciones\`: el 26 de noviembre alguien ya lo exportó.

- El archivo original se llamaba **`Inventario2.csv`** — **891 productos, Bodega 1** — y se borró
  después de procesarlo, como manda el procedimiento.
- Quedó `importar_inventario_digitalvet.sql`, que **lleva las 891 filas adentro**. De ahí se
  rescataron a `inventario-medicavet-digitalvet.csv`, en la misma carpeta, **fuera del repo**.

Columnas que trae, que es lo que importa para saber qué reporte fue:

| Columna | Ejemplo |
|---|---|
| Id de Digital Vet | `230` |
| Código | `7502010421125` |
| Código de barras | `7502010421125` |
| Descripción | `ENDOGARD 10 kg` |
| Familia → línea de negocio | `farmacia` / `pet_shop` |
| CABYS | `3564008000000` |
| Tarifa de IVA | `08` |
| Existencia / mínimo | `44` / `0` |
| Costo / precio | `896.32` / `1212.39` |
| Proveedor | `OSMOVET SA` |

Contenido: **891 productos, 891 códigos distintos**, 474 de farmacia y 417 de pet shop,
**82 sin CABYS** y 314 con existencia mayor que cero.

### Qué decirle a la clínica para volver a exportarlo

**Lo que se puede afirmar con evidencia**: esas columnas son exactamente las del mantenimiento de
**Inventarios › Insumos** —código, los dos códigos de barras, descripción, familia, proveedor,
existencia y mínimo, costo, precio y CABYS—, exportado con el botón de Excel de la grilla. No son
las de un reporte tabular del módulo de Reportes, que agrupa y totaliza.

**Lo que hay que confirmar mirando el menú**, y no se puede afirmar desde acá: el rótulo exacto del
botón de exportación y si la grilla pide elegir bodega antes (el archivo dice «Bodega 1», así que
probablemente sí). Si Medicavet además quiere **existencia por bodega y vencimiento de lote**, eso
sí está en **Reportes › clasificación «inventario»**, y hace falta el nombre exacto del reporte de
la lista de ese menú: Digital Vet tiene más de 200 y no se puede adivinar cuál.

## 3 · Cuánto cubre ese catálogo de lo que se vendió

Cruce de los 891 códigos contra las 1 296 descripciones distintas sin ligar:

| Cómo liga | Códigos | Líneas |
|---|---|---|
| Por el código del catálogo | 699 | 19 445 |
| Por el Id de Digital Vet | 6 | 982 |
| Por el nombre exacto | 54 | 2 041 |
| **Total que liga** | **759 (58,6 %)** | **22 468 (73,5 %)** |
| No liga | 537 | 8 120 |

**Tres de cada cuatro líneas de venta** quedan ligadas solo con el reporte de inventario. Lo que no
liga son, en su mayoría, dos cosas distintas:

- **Servicios escritos como línea de venta**: `Vetlab Urianalisis + Urocultivo`, `GROOMING YORKIE`,
  `TEST PARVO + GIARDIA`, `ULTRASONIDO TIROIDES`. Esos no son productos y no hay que crearlos como
  tales: van contra los 197 servicios que ya existen.
- **Productos descontinuados**: `7503019166604 CERENIA 1 ML`, `794 AMOXI-TABS TAB 250MG`,
  `7798176420434 OTIFLEX LIMPIADOR 25 ML`. Se vendieron y ya no están en el inventario de hoy. De
  esos solo se sabe el nombre y el último precio.

## 4 · Lo que queda decidido antes de construir

1. **El catálogo entra sin existencias.** La toma física de enero las fija. Cargar la existencia
   que tenía Digital Vet el día del corte sería un número que nadie va a poder explicar en febrero.
2. **El reporte manda sobre las ventas.** Un producto que está en los dos lados se crea con los
   datos del reporte, que trae CABYS, tarifa y proveedor; las ventas solo aportan los que ya no
   están.
3. **Lo creado desde una venta nace «por revisar»**: le falta la presentación real, la unidad base
   y el CABYS —y sin CABYS no se puede facturar—.
