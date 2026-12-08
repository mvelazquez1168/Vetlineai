# Importar las ventas del día desde Digital Vet

## Para qué sirve

Mientras la caja y la facturación sigan en Digital Vet, las ventas de cada día entran a Vetline sin
volver a digitar nada. Así el historial de cada cliente, los reportes y el CRM están completos
desde el primer día.

## Cuándo se usa

**Una vez al día**, al cerrar. Si un día se olvida, el sistema lo recuerda: aparece un aviso con
los días que faltan.

## Quién puede usarla

Recepción y administración (permiso **Ver caja**). Para **aplicar** hace falta el permiso de
cobrar; para **deshacer** una importación, el de configurar la clínica.

## Paso a paso

### 1. Sacar el archivo de Digital Vet

1. En Digital Vet, **Reportes › Reportes Generales** (no «Reportes Dinámicos»).
2. En **Filtro reportes** escriba `precio costo` y **Enter**: queda a la vista
   **«Reporte de Ventas Detallado con Precio Costo»**. Conviene **marcarlo como favorito** la
   primera vez, y de ahí en adelante se abre sin buscarlo.
3. Elija el día (o el rango).
4. **Apriete «Generar»** y espere a que la tabla se actualice.
5. Recién entonces, exportar.

> **Cómo saber que es el reporte correcto, sin exportar nada.** La tabla muestra **una fila por
> cada ítem de la factura**, no una por factura, y entre sus columnas están **`preciocosto`**,
> **`descuentolinea`** y **`montocobrado`**. Si no ve el costo, no es ese reporte.

> **El orden importa.** Digital Vet exporta **el resultado del último «Generar»**, no lo que está
> escrito en pantalla. Si cambia las fechas y exporta sin volver a generar, se lleva el rango
> anterior. Por eso Vetline le muestra el rango real del archivo antes de aplicar.

> **El archivo sale con extensión `.xls` pero no es un Excel**: por dentro es una tabla HTML.
> **No lo abra ni lo guarde con Excel antes de subirlo** — súbalo tal como lo bajó el navegador.
> Si quiere mirarlo, ábralo y ciérrelo **sin guardar**. Vetline acepta `.xls`, `.xlsx`, `.htm` y
> `.html`.

### 2. Subirlo

1. **Administración › Importar ventas de Digital Vet**.
2. Elija el archivo. Vetline lo lee y muestra lo que trae, **sin guardar nada todavía**.

### 3. Mirar antes de aplicar

| Qué dice | Qué mirar |
|---|---|
| **Del … al …** | Que sea el día que usted quería. Si no, vuelva al paso 1. |
| **Documentos nuevos** | Los que van a entrar. |
| **Ya estaban** | Los que se saltean. Es normal cuando el rango se solapa. |
| **Con cliente / sin cliente** | Los «sin cliente» entran igual, pero no suman al historial de nadie. |
| **Total del archivo** | Compárelo con el total que da Digital Vet para ese día. |

### 4. Aplicar

**Importar N documento(s)**. Listo.

## Qué NO hace

- **No mueve el inventario.** Las existencias siguen saliendo de Digital Vet durante diciembre.
- **No pasa por caja.** Estas ventas no entran al arqueo del día de Vetline: ya se cobraron en el
  otro sistema.
- **No emite comprobantes** ni manda nada a Hacienda.
- **No duplica.** Subir el mismo día dos veces, o un rango que pisa al anterior, no crea ni una
  venta de más. La clave es el número de documento.

## Lo que conviene saber

**Los clientes que no se pudieron ligar.** La venta se importa con el nombre tal como viene, pero
no queda en el historial de ningún cliente. Pasa en dos casos: el nombre no está en Vetline, o hay
dos clientes con el mismo nombre. Para arreglarlo: cree o corrija el cliente, y vuelva a subir el
mismo archivo — los documentos que ya entraron no se duplican y los que faltaban se ligan.

**Las notas de crédito anulan.** Si Digital Vet emitió una nota de crédito sobre una factura que ya
se importó, la venta queda **anulada**, no borrada: el historial conserva que existió.

**Si el cliente tuvo una consulta en Vetline ese mismo día**, la venta se liga a esa atención y el
médico ve que ya se cobró.

## Si algo sale mal

**Subí el archivo equivocado.**
En el historial, **Deshacer**. Borra exactamente lo que esa subida creó —ni una venta cargada a
mano, ni una traída en otra subida— y pide que escriba por qué, que queda registrado.

**No puedo deshacer: dice que hay un cobro registrado.**
Alguna de esas ventas ya se usó en Vetline. Eso ya no es un error de carga: anúlelas una por una
desde Caja.

**El total importado no coincide con el del archivo.**
El historial lo muestra en naranja cuando pasa. Lo más común es que el archivo traiga notas de
crédito, que restan. Si la diferencia no se explica así, avise.

**Dice que faltan días que yo sí importé.**
El aviso cuenta los días hábiles entre la primera importación y ayer. Si importó un rango completo,
todos sus días quedan cubiertos. Si aun así aparece uno, es que ese día no estaba en ningún archivo
subido.

**El archivo no trae ninguna línea.**
Casi seguro no es el reporte correcto, o se exportó sin haber apretado «Generar». Ver el paso 1.
