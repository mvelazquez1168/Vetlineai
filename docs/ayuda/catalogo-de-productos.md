# El catálogo de productos

## Para qué sirve

Para que el sistema sepa qué vende y qué consume la clínica. Sin catálogo no hay receta de
insumos, no hay kardex, no hay costo de ventas y la caja solo puede cobrar texto libre.

## Cuándo se usa

Una vez, al arrancar, para traer lo que ya existía en el sistema anterior. Después, cada vez que
entra un producto nuevo, se agrega uno a uno desde **Inventario › Catálogo › Productos**.

## Quién puede usarlo

La carga inicial la hace quien instala el sistema. El catálogo del día a día lo mantiene el
administrador de la clínica.

---

## Dónde está

**Inventario › Catálogo › Productos.** Lo que se cargó queda ahí, y lo que quedó incompleto aparece en
**Administración › Calidad de datos**, en la cola «Líneas de venta sin catálogo».

## De dónde sale el catálogo cuando se viene de Digital Vet

De dos lugares, y en este orden.

### 1. El reporte de inventario

Es la fuente buena: trae lo que la clínica maneja **hoy**, incluso lo que nunca se vendió, con su
código, su código de barras, su familia, su CABYS, su tarifa de IVA, su costo, su precio y su
proveedor.

Se exporta desde **Inventarios › Insumos** de Digital Vet, con el botón de Excel de la lista.
Guárdelo como CSV y entrégueselo a quien hace la carga.

### 2. Lo que se vendió y ya no está

Seis años de ventas traen productos que la clínica dejó de pedir. Esos no están en el reporte de
hoy, pero sus ventas sí están en el historial, y si no existen como producto ese historial no se
puede leer. Se crean con lo único que la venta sabe —el nombre y el último precio— y **quedan por
revisar**.

> **Un servicio no se convierte en producto.** «Grooming», «ultrasonido» o «urianálisis» aparecen
> en las ventas como una línea más, pero son servicios: se ligan al servicio que ya existe en el
> catálogo, no se crea un producto con ese nombre.

## El inventario arranca en CERO

**No se carga ninguna existencia.** Es a propósito, y es lo más importante de esta página.

La existencia que tenía el sistema anterior el día del corte ya no es cierta: entre ese día y el
arranque la clínica siguió vendiendo y siguió recibiendo mercadería. Cargarla sería escribir un
número que en febrero nadie va a poder explicar.

**La existencia la fija la toma física**: se cuenta lo que hay, se registra en
**Inventario › Toma física**, y desde ese momento el kardex es confiable porque arranca de algo
que alguien contó.

## Lo que queda por revisar, y por qué

| Qué falta | Por qué importa |
|---|---|
| **El código CABYS** | Sin CABYS, ese producto **no se puede facturar** electrónicamente. |
| **La presentación real** | El sistema lo cargó como «Unidad». Si la caja trae 20 tabletas y se vende por tableta, hay que decirlo, o el costo por tableta sale 20 veces más alto. |
| **La unidad base** | Qué es «una» de ese producto: una tableta, un mililitro, un kilo. |
| **Si se fracciona** | Si se abre el frasco para sacar dosis, o solo se vende entero. |

Todo eso aparece en **Administración › Calidad de datos**, con el nombre del producto y de dónde
salió, y se corrige en bloque.

## Lo que el sistema no deja hacer, y por qué

- **Cargar dos veces el mismo código.** La segunda corrida no duplica nada: un producto cuyo
  código ya existe se salta completo. Así se puede volver a correr la carga sin miedo cuando
  aparece un reporte más nuevo.
- **Cargar existencias desde el reporte.** Ver arriba.
- **Pisar un producto que la clínica ya editó.** Si alguien ya corrigió el nombre o el CABYS de un
  producto, una carga posterior no lo toca.

## Si algo sale mal

- **«El CSV no trae la columna …»**: el archivo no es el reporte de insumos, o se abrió y se
  guardó con Excel y cambió el formato. Pida el original.
- **Un producto quedó con el nombre raro o con un código que no reconoce**: es uno de los que
  salieron de las ventas. Está en Calidad de datos; corríjalo ahí o desactívelo.
- **Falta un producto que la clínica sí maneja**: no estaba en el reporte ni se vendió nunca. Se
  crea a mano desde Inventario › Catálogo › Productos.
