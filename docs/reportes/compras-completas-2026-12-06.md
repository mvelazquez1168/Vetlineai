# Compras completas — punto 26

**6 de diciembre de 2026.** Rama `integracion/2026-11-28`. Migración **262**.

> **El defecto de fondo: una misma compra podía entrar dos veces al inventario.** No era una
> hipótesis. Está medido, está cerrado y está probado con el caso completo.

---

## El relevamiento, que es lo que el prompt pedía primero

En `docs/bitacora/2026-12-06-compras-relevamiento.md`. La pregunta era si una compra puede entrar
dos veces, y la respuesta leyendo el código fue **sí**:

1. llega la mercadería con la orden, alguien la **recibe** → entra al stock;
2. llega el XML de esa misma mercadería, alguien lo **registra** → `registrarCompraDesdeXml`
   **creaba otra orden** ya recibida, con otros movimientos → entra **de nuevo**.

La única guarda que existía impedía registrar **el mismo XML** dos veces:

```ts
if (r.rows[0].compra_id) {
  throw new Error("Ese comprobante ya se registró en inventario: una compra no entra dos veces.");
}
```

El mensaje prometía justo lo que el código no cumplía.

---

## 1 · Que se encuentre

«Facturas de proveedores» tiene ahora entrada propia **en Inventario** y **en el menú de
Facturación electrónica**. Antes la pantalla existía pero solo se abría desde un botón dentro de la
lista de comprobantes emitidos —la pantalla de quien factura, no la de quien compra—, y por eso no
se encontraba.

El backend la nombra igual que el menú (`/facturacion/recibidos` → «Facturas de proveedores»), que
es lo que el asesor usa para hablar de ella.

## 2 · La factura sin XML, y la compra de urgencia

`inventario/compraDirecta.ts`, y en pantalla **«Registrar una compra ya hecha»**.

Un solo paso: proveedor, bodega, número del documento, fecha y líneas con lote, vencimiento y
costo. Por dentro crea su orden ya recibida —es como el sistema modela una compra, igual que el
camino del XML—, pero la persona no arma una orden para después recibirla.

**No es un ajuste positivo**, y eso importa: un ajuste dice «había más de lo que yo creía» y no
tiene proveedor, ni costo de compra, ni cuenta por pagar. Registrar una compra como ajuste pierde
las tres cosas.

Y **el mismo documento del mismo proveedor no entra dos veces**: es el error de dedo más común
—cargarlo, dudar, cargarlo otra vez— y sería mercadería inventada.

## 3 · La orden y la factura, ligadas

- `ordenesParaFactura()` ofrece las órdenes de ese proveedor que **todavía no tienen factura**: las
  abiertas y las recibidas sin comprobante. Al registrar un XML, la pantalla las muestra con cuánto
  se recibió de cada una.
- Al elegir una, **la factura se liga** en vez de crear otra orden. Lo ya recibido **no vuelve a
  entrar**; si la factura trae más, entra solo la diferencia.
- Las diferencias de cantidad y de costo **quedan a la vista** y el costo de la línea se actualiza
  al de la factura. El sistema no decide quién tiene razón: lo muestra.
- **Lo arbitra la base**, no una comprobación olvidable: `idx_inv_ordenes_un_recibido` impide que un
  XML se ligue a dos órdenes o que una orden tenga dos facturas.

**No se agregó un estado «recibida sin factura».** Eso es `estado = 'recibida'` sin comprobante ni
número, y derivarlo evita tener el mismo hecho escrito en dos lugares.

## 4 · Las cuentas por pagar, solas

Toda factura registrada crea su cuenta en **Por pagar** sin que nadie la cargue: lo que se compró ya
se debe. La de la compra de urgencia nace marcada **«sin comprobante»**, para que cuando llegue el
electrónico se concilie contra ella y no se deba dos veces.

Si la cuenta falla, **la compra no se deshace**: la mercadería entró de verdad y revertirla por un
problema de la cuenta sería peor. Se avisa y queda para cargarla a mano.

## 5 · La orden la arma y la edita la clínica

`inventario/ordenesEdicion.ts`. La sugerencia es una ayuda, no la única forma de pedir.

| Qué | Cómo quedó |
|---|---|
| Editar cantidades, quitar líneas, agregar productos no sugeridos | sí, con buscador de catálogo |
| Ver lo que el sistema sugería al lado de lo editado | sí: `cantidad_sugerida` se guarda la primera vez que alguien toca la línea |
| Pasar una línea a otro proveedor | sí; si ese proveedor ya tiene orden abierta, se suma ahí |
| Modificar una orden **enviada** | solo con motivo, queda el «antes» y **vuelve a aprobación** |
| Editar una **recibida** | no: eso se arregla en la recepción |
| Duplicar | sí, copiando lo pedido y no la factura |
| Cancelar | solo con motivo, y no se borra |
| Historial | quién, cuándo, por qué y cómo estaba antes |

El nombre de quien hizo cada cosa **se guarda junto a la fila**: si esa persona deja la clínica, el
historial tiene que seguir diciendo quién fue.

## 6 · Los controlados

**No hizo falta código nuevo, y eso es la respuesta.** Todo el stock entra por
`registrarMovimiento`, que ya escribe el asiento del libro cuando el producto tiene sustancia
controlada. La compra directa y la del XML pasan las dos por ahí.

Lo que faltaba era afirmarlo, y ahora está afirmado: comprar un controlado escribe su asiento como
**entrada**.

## 7 · Listo para las sedes, sin construir sedes

El relevamiento de sucursales (S7.1) dice que la numeración de las órdenes pasa a ser **por sede**.
Hoy el consecutivo estaba **escrito dos veces** —el mismo lock y el mismo «máximo más uno» en
`crearOrden` y en `registrarCompraDesdeXml`—. Ahora vive en `numeroDeOrden.ts`, con el **alcance
como parámetro**: cuando las sedes existan, el cambio es ahí y en el índice único, no en los tres
que crean órdenes.

---

## Lo que la pasada visual encontró, y el verificador no podía ver

**Cinco defectos reales**, todos míos o del módulo que este punto toca, encontrados **después** de
dar el verificador por verde: cuatro abriendo la pantalla en el navegador, y uno la cadena
completa. El verificador decía 34/34 y las tres pantallas nuevas no servían.

### 1 · El buscador de productos estaba siempre vacío

«Registrar una compra ya hecha» abría bien, pedía todo bien… y al escribir el nombre de un
producto contestaba **«Ningún producto con ese nombre»**, con novecientas presentaciones de compra
en el catálogo de esa clínica.

La consulta nombraba `inv_productos.codigo_interno` y `inv_productos.codigo_barras`. Esas columnas
**no existen en el producto**: son de la **presentación** —se compra la caja, y es la caja la que
trae el código de barras—. Postgres respondía `42703` en cada tecla, y el navegador se lo tragaba
a propósito: «un buscador que no encuentra no rompe el formulario». El error estaba escrito en el
código, callado por diseño.

**Sin el navegador no se veía**: el verificador no podía importar nada, porque la consulta vivía
dentro de la ruta. Ahora vive en `inventario/buscarParaComprar.ts`, la ruta la llama y **el
verificador también**. Si alguien vuelve a nombrar una columna que no existe, la cadena lo dice
antes de desplegar.

### 2 · El inventario valía diez veces la factura de la misma compra

Al escribir la aserción del «último costo» salió el número equivocado, y tirando del hilo apareció
algo más grande, **anterior a este punto**:

> `inv_lotes.costo_unitario` es, por definición de la propia base, *«el costo de UNA unidad base:
> el costo de la caja dividido entre 20»*. **Nadie dividía.** El costo que la persona escribe es el
> de la caja, y entraba tal cual.

Medido con el caso del verificador: 2 cajas de 10 unidades a ₡5 000 la caja.

| | Antes | Ahora |
|---|---|---|
| Cuenta por pagar | ₡10 000 | ₡10 000 |
| Costo del lote | ₡5 000 **por unidad** | ₡500 por unidad |
| Valor del inventario que entró | **₡100 000** | ₡10 000 |

Diez veces. Y no es solo el inventario: `inv_movimientos.costo_unitario` lo copia, y de ahí sale el
costo de ventas de comisiones, rentabilidad, estacionalidad, paquetes y el asesor —todos multiplican
`cantidad_base × costo_unitario`—. Con factor 20, el margen de vender por tableta salía al revés.

Afecta a **los tres caminos**, no solo al nuevo: la recepción de una orden hacía lo mismo desde
antes del punto 26.

**Corregido en la raíz**, en `inventario/movimientos.ts`: `resolverCantidad` ya conocía el factor y
ahora lo devuelve, y `loteParaEntrada` divide el costo de la compra por él. Una sola conversión, en
el único lugar donde se crea un lote.

La aserción que lo deja clavado no compara contra un número escrito a mano, sino **dos cifras del
sistema contra sí mismas**: lo que entró al inventario tiene que valer exactamente lo que dice la
cuenta por pagar de esa misma compra.

**Lo que NO se hizo, a propósito: no se migraron los lotes ya escritos.** El cálculo quedó bien de
acá en adelante, pero las filas viejas no se tocan, porque no se puede distinguir cuáles traen el
costo de la caja —escritas por la aplicación— de cuáles traen el de la unidad —escritas por la
semilla, que siempre fue correcta—. Dividir todas corrompería las segundas. En la base de
desarrollo hay **6 presentaciones de compra con factor mayor que 1** en total; **Medicavet no tiene
ningún producto todavía**, así que no hay nada suyo que corregir. Queda anotado en
`DEFECTOS_ABIERTOS.md` con su criterio de cierre.

### 3 · El último costo venía de una columna que casi nunca se llena

De paso: el buscador ofrecía el último costo desde `inv_proveedor_productos.ultimo_costo`, que
**solo se escribe cuando llega una factura electrónica con código de proveedor**. Una clínica que
compra con tiquete no la llena nunca. Ahora el costo sale del **lote**, que lo escribe toda entrada
—orden, factura o compra de urgencia—, convertido a la presentación que se está comprando.

### 4 · La pantalla mostraba un proveedor que el formulario no tenía

La lista decía **«AGE AGRO»** —el primero del catálogo— y al registrar contestaba *«Hay que decir a
quién se le compró»*. No era un error del mensaje: la lista **no tenía una opción vacía**, así que
el navegador muestra el primer proveedor aunque nadie lo haya elegido, mientras el formulario sigue
sin ninguno. Lo que se ve y lo que se va a enviar eran dos cosas distintas.

Se arregla con la opción **«Elija un proveedor»** al principio, que es lo que la misma pantalla ya
hacía en la orden sugerida. La aserción del navegador comprueba que **arranca sin elegir**.

### 5 · La compra de la noche quedaba fechada mañana

Esto no lo vio el navegador sino la cadena: `POST /compras-directas` fechaba con
`new Date().toISOString()` cuando el formulario no mandaba fecha. Después de las seis de la tarde
en Costa Rica eso ya es el día siguiente. El verificador `dia-de-la-clinica` —el del V-011, de
ayer— lo señaló con nombre y línea. Ahora usa `fechaHoyEnZona(req.auth!.zonaHoraria)`.

---

## Verificación

**`compras-completas` — 43/43**, en la cadena antes de desplegar. Lo que prueba, con los números:

```
1. LA COMPRA DE URGENCIA, EN UN SOLO PASO
[OK] la compra con tiquete de papel entra en un solo paso          1
[OK] y crea su cuenta por pagar sin que nadie la cargue
[OK] el stock sube por la presentación de compra (2 cajas × 10)    20
[OK] la cuenta queda marcada «sin comprobante»
[OK] el mismo documento del mismo proveedor NO entra dos veces

2. UNA COMPRA DE CONTROLADOS ESCRIBE EN EL LIBRO
[OK] comprar un controlado escribe su asiento, sin código aparte
[OK] y lo escribe como ENTRADA                                     entrada

3. RECIBIR LA ORDEN Y DESPUÉS REGISTRAR EL XML
[OK] recibir la orden suma 3 cajas (20 + 30)                       50
[OK] una orden recibida SIN factura se ofrece para ligarle el comprobante
[OK] la factura se LIGA a la orden, no crea otra
[OK] y NO entra nada: esas 3 cajas ya habían entrado               0
[OK] EL STOCK NO SE DUPLICA: sigue en 50, no 80                    50
[OK] y hay UNA orden, no dos                                       1
[OK] y una orden que ya tiene factura no admite una segunda

4. LA FACTURA QUE TRAE MÁS QUE LA ORDEN
[OK] si la factura trae 3 y se habían recibido 2, entra SOLO 1 caja
[OK] y la diferencia queda a la vista, también la de costo
```

Más las secciones 5 y 6: editar, mover de proveedor, modificar una enviada con motivo, bloquear la
recibida, el historial con nombres, cancelar con motivo y duplicar.

La **cadena completa** antes de desplegar, en verde. `tsc` del backend y del frontend limpios, y
`npm run build` del frontend también.

**La pasada visual**, con capturas, 21/21: la compra de urgencia de principio a fin —buscar el
producto, registrarla, ver la orden recibida con el número del tiquete, y que el mismo tiquete no
entre dos veces—, editar una orden, modificarla ya enviada con su motivo, el historial con los
nombres, y «Facturas de proveedores» abriendo desde el menú de Inventario.

## Lo que no se hizo

- **No se construyeron sedes**, como pedía el punto: solo quedó la costura por donde entran.
- **Los lotes ya escritos no se migraron** (ver arriba): el costo queda bien de acá en adelante.
  Anotado como **D-016** en `DEFECTOS_ABIERTOS.md`, con su criterio de cierre y su alcance medido.
- ~~El selector de orden dentro del XML no se vio en el navegador~~ — **cerrado el 2026-12-07**.
  Faltaba el par comprobante-más-orden, que en desarrollo no existía; se armó con
  `sembrar_factura_con_orden.ts` y se vio funcionando: la pantalla ofrece **«Orden n.º 11 ·
  Farmacia · 100% ya recibido»** y explica al lado que elegirla liga la factura a esa compra para
  que el inventario no la cuente dos veces.

  De paso quedó claro, viéndolo fallar primero, que **el proveedor del XML se empareja por cédula
  y no por nombre**: con una cédula que no está en el catálogo la pantalla se niega y lo dice
  —«cree el proveedor con esa identificación»— en vez de adivinar. Es lo correcto, y la primera
  semilla estaba mal, no la pantalla.
