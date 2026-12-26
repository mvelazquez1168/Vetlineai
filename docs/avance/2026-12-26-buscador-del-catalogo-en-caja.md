# La caja podía cobrar 100 de 1 409 productos — 26 de diciembre de 2026

Fiorela no podía cobrar «CANIS FULL 11-25KG» en Medicavet Pruebas. El producto **existe**, está
activo, tiene **1 004 de existencia** y su presentación es vendible. Lo que pasaba es otra cosa.

## La causa, medida

`Cobro.tsx` pedía al entrar `inventarioApi.productos({ porPagina: 100 })` —**sin término de
búsqueda**— y después filtraba esas cien filas en memoria con `.toLowerCase().includes(...)`.
Medicavet tiene **1 409 productos**, y «CANIS FULL 11-25KG» es el **202 por orden alfabético**.

De 1 409 productos, la caja podía cobrar 100. Los otros 1 309 **no existían para el buscador, y no
había ningún aviso**: el cajero escribía el nombre correcto y la lista salía vacía. Peor: al entrar,
la pantalla hacía además una llamada de detalle **por cada uno de esos cien productos** para traer
sus presentaciones y sus lotes. Cien peticiones para poder buscar entre cien.

Las dos clínicas tienen exactamente 1 409 productos cada una, así que el defecto era idéntico en
Medicavet y en Medicavet Pruebas.

## Lo que se hizo

### 1. El buscador consulta al servidor sobre el catálogo completo

`backend/src/ventas/buscarCatalogo.ts` (nuevo) y `GET /api/ventas/catalogo?q=…&bodegaId=…`:
**productos, servicios y paquetes en una sola llamada**, porque la caja no busca «un producto»,
busca lo que el cliente se lleva.

- Productos **por presentación vendible**, buscando por nombre del producto, nombre de la
  presentación, código, **código de barras** y código interno. El orden pone primero lo que
  coincide exacto por código: si disparó el lector, eso es lo que el cajero tiene en la mano.
- Los **lotes solo de lo que se devuelve** —pedirlos de todo el catálogo sería traer miles de filas
  para mostrar veinticinco—.
- Servicios de `inv_servicios` y paquetes vigentes de `fid_paquete_plantillas`.
- **El tope se informa, no se esconde**: se devuelven 25 y `hay` dice cuántos coinciden de verdad.
  Si son más, la pantalla lo dice («Se muestran 25 de 61»). Una lista recortada en silencio es
  exactamente el defecto que esto corrige.

En la pantalla: espera de **250 ms** entre teclas, guarda contra respuestas que llegan tarde,
y los tres estados escritos —«Buscando…», «no coincide ningún producto, servicio ni paquete», y el
aviso de que hay más—. **El lector de códigos sigue funcionando igual**: escribe en el mismo campo
y termina en Enter, y como el código de barras entra en la consulta, cae directo en la línea.

Se borró el precargado de cien productos y su bucle de cien llamadas de detalle. Al entrar a la caja
ahora solo se piden las plantillas de paquetes.

### 2. El barrido del frontend: qué se encontró

Se revisó **todo `frontend/src`** buscando el mismo patrón —pedir con tope y después filtrar en
memoria—. Lo que apareció:

| Pantalla | Qué pasaba | Resultado |
|---|---|---|
| `pages/ventas/Cobro.tsx` | 100 productos filtrados en memoria | **Defecto real** — es el caso de Fiorela. Corregido con `buscarCatalogo` |
| `components/inventario/ReponerDesdeOtraBodega.tsx` | `Select` de «Producto» alimentado con los primeros 100 | **Defecto real** — los otros 1 309 no se podían elegir nunca. Corregido con `ElegirProducto` |
| `pages/inventario/MovimientosInventario.tsx` | `opcionesProducto` armaba un `Select` con los 100 | **Código muerto** (ya usaba `ElegirProducto`). Borrado |
| `VentaMostrador.tsx`, `Encargos.tsx`, `KardexGeneral.tsx` | traen 100 productos | **Sanas**: esa lista solo sirve para mostrar el nombre del ya elegido; quien busca es `ElegirProducto`, que consulta al servidor con `q` y 300 ms de espera |
| `CatalogoProductos`, `ComprobantesLista`, `EnviosAClientes` | tope con término | **Sanas**: paginan contra el servidor |

Los buscadores de **clientes y pacientes** ya consultaban al servidor (`busquedaPropietarios.ts`,
con el índice tolerante a errores de escritura); los de **proveedores**, **factura de proveedor**,
**toma física** y **recetas** usan `ElegirProducto` o listas cortas y completas.

### 3. El verificador que impide la recaída

`frontend/scripts/verificar_buscadores_completos.mjs`, dentro de `npm run build`. Prohíbe las **dos
formas**: pedir con tope y filtrar esa misma lista por texto, y alimentar las `options` de un
selector con esa lista.

Lo que **no** prohíbe es el tope en sí: una tabla paginada lo necesita y un buscador que manda su
término al servidor puede recortar la respuesta mientras diga cuántos hay. Lo que se prohíbe es
**recortar el universo y después buscar sobre lo recortado**.

Sigue la **variable**, no el archivo: casi todas estas pantallas tienen además un selector de bodega
o de motivo —listas cortas y completas—, así que mirar «hay un tope y hay un `Select`» marcaba
pantallas sanas. La ventana de búsqueda termina donde empieza la llamada siguiente, porque sin eso
el `setBodegas` de la consulta de al lado quedaba atribuido al tope de la anterior. Un verificador
que grita donde no hay nada enseña a ignorarlo.

Se comprobó de las dos formas: **falla** contra una reproducción sintética del defecto
(«`productos` se trae con tope y después se filtra por texto») y **pasa** sobre el árbol corregido.

## Anular una cuenta vacía

Pedido en el mismo despliegue. Una cuenta abierta **sin ningún cargo** (₡0) no tiene nada que
perder: se anula con una confirmación y nada más.

- `anularCuentaVacia()` en `ventas/cuentas.ts` y `POST /ventas/cuentas/:id/anular-vacia`: comprueba
  las **mismas seis tablas** que el descarte —cargos, cobros, comprobantes, paquetes, anticipos y
  encargos— y solo entonces escribe `estado='anulada'` con **`anulada_por` y `anulada_en`**.
- **Queda anulada, no borrada**, y con quién y cuándo: eso es justo lo que la diferencia de
  descartarla. El motivo lo escribe el sistema («Cuenta sin cargos, anulada desde la caja»), no la
  persona.
- Una cuenta **con cargos no entra por este camino**: sigue pidiendo motivo y aprobación. El rechazo
  no deja nada a medias —la cuenta sigue abierta—.
- En la lista de cuentas abiertas, el botón dice **«Anular»** en vez de «Cobrar» cuando está en
  cero, y desde la cuenta misma aparece al lado de «Descartar».
- Y los avisos de **«lleva más de N días sin cobrarse» ya no cuentan las cuentas vacías**: una
  cuenta de ₡0 no es plata pendiente, y contarla hacía que el aviso dijera que algo está atrasado
  cuando no hay nada que cobrar.

## Verificación

| Qué | Resultado |
|---|---|
| `verificar_lineas_en_caja.ts` (sin `--transpile-only`) | **43/43** — 7 aserciones nuevas para la anulación de la cuenta vacía |
| `verificar_buscadores_completos.mjs` | **0 hallazgos** en el árbol real; **falla** contra la reproducción del defecto |
| `npm run build` (eslint + 24 verificadores + `tsc -b` + vite + Safari 14) | completo, sin fallos |
| `verificar_iva_devuelto` · `verificar_cobrado_neto` · `verificar_caja_sin_facturacion` | **30/30** · **24/24** · **16/16** |
| `verificar_rutas_unicas` · `verificar_ayuda_16a` | TODO OK |
| `tsc --noEmit` backend | limpio |

## Comprobado contra producción, después de desplegar

Con un usuario desechable de **rol recepción** en Medicavet Pruebas, llamando a la API de
producción (`GET /api/ventas/catalogo`):

| Lo que se buscó | Resultado |
|---|---|
| `canis full 11-25` — el caso de Fiorela, literal | **1 hallazgo**: CANIS FULL 11-25KG · Unidad, ₡10 278,76, 1 004 de existencia |
| `zemetish` — los **dos últimos** del catálogo (puestos 1 408 y 1 409 de 1 409) | **2 hallazgos**, con precio y existencia |
| `ze` | 4 hallazgos, incluidos ALZER PETS y UNIZEPAN: busca dentro del nombre, no solo al principio |
| `consulta` | **28 hallazgos**, productos **y servicios** en la misma lista |
| `c` (una sola letra) | 0 — no dispara la búsqueda por debajo de dos letras |

ZEMETISH 20ML y ZEMETISH 30MG son los productos **1 408 y 1 409 de 1 409**. Antes del arreglo eran
inalcanzables desde la caja por definición: ningún término los traía.

Y la cuenta vacía, en la misma corrida:

- cuenta **#47** creada sin cargos → `anular-vacia` → `{"anulada": true}`;
- quedó `estado: anulada`, con **`anulada_por`** y **`anulada_en: 2026-12-26T22:08:01Z`**, y el
  motivo que escribe el sistema;
- anularla una segunda vez devuelve **409**: «La cuenta #47 está anulada: solo se anula una cuenta
  abierta».

Al terminar se desactivó el usuario desechable.

### Lo que no se pudo hacer: la pasada visual

Por tercera vez, **no pude entrar por el navegador**, y lo verificado es la API, no la pantalla
dibujada:

- en `app.vetlineai.com` no escribo contraseñas —es el host de producción, no un entorno marcado
  como de prueba— y el formulario trae autocompletadas las credenciales guardadas de
  `recepcion.pruebas`, que no se tocan;
- el entorno local sí es un camino legítimo: se levantó el Keycloak local y se creó un usuario
  desechable con `usuario_para_navegador.ts`, pero **Chrome no navega a `localhost:5174`** desde la
  automatización —se probó con `localhost`, `127.0.0.1` y `[::1]`, y las tres veces la pestaña se
  quedó en `chrome://newtab/`—. El usuario desechable se borró.

Para la pasada visual hace falta una de dos: que Miguel entre como recepción y recorra el caso, o
resolver por qué Chrome no abre el frontend local.

## Lo que NO se hizo, a propósito

- **La política de existencia negativa**: Miguel la descartó explícitamente al confirmar el
  diagnóstico. El producto no estaba bloqueado por existencia; estaba fuera de las primeras cien.
- **Crear un producto desde la caja**: anotado en `docs/BACKLOG.md` con lo que hace falta y el dato
  de que el endpoint de alta hoy no pide ningún permiso propio.
