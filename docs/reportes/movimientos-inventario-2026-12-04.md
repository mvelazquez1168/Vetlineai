# Rediseño de Inventario › Movimientos — punto 10 de la cola

Rama `integracion/2026-11-28`. **Sin migración.**
`docs/prompts/vetline-clinic-rediseno-movimientos-inventario.md`.

---

## 1. Antes y después, en texto

El prompt pide capturas. No hubo prueba en navegador (ver §6), así que acá va la estructura de la
pantalla, que es lo que cambió:

**Antes** — tres tarjetas en fila, cada una con su formulario, y los siete movimientos repartidos
entre ellas y dos desplegables:

```
┌─ Salida manual ────────┐ ┌─ Traslado ─────────────┐ ┌─ Ajuste ───────────────┐
│ Tipo ▾  (merma,        │ │ Producto ▾             │ │ Dirección ▾ (positivo, │
│  consumo interno,      │ │ Desde ▾   Hacia ▾      │ │   negativo)            │
│  vencimiento,          │ │ Cantidad               │ │ Producto ▾  Bodega ▾   │
│  devolución proveedor) │ │ [ Trasladar ]          │ │ Cantidad               │
│ Producto ▾  Bodega ▾   │ └────────────────────────┘ │ Motivo ▾               │
│ Cantidad   Motivo ▾    │                            │ [ Pedir ajuste ]       │
│ [ Registrar ]          │                            └────────────────────────┘
└────────────────────────┘
┌─ Ajustes (tabla) ──────────────────────────────────────────────────────────────┐
```

Para registrar una baja por vencimiento había que saber que estaba dentro del desplegable «Tipo» de
la primera tarjeta. Y el producto elegido en una tarjeta no existía para las otras dos.

**Ahora** — una pregunta, los siete a la vista, un formulario y el impacto al lado:

```
1. ¿Qué necesita registrar?
┌────────────────┐┌────────────────┐┌────────────────┐┌────────────────┐
│+ Ajuste posit. ││− Ajuste negat. ││⚠ Merma         ││⚕ Consumo int.  │
│ hay más de lo…  ││ hay menos de…  ││ rotura, derr…  ││ lo que usa la… │
└────────────────┘└────────────────┘└────────────────┘└────────────────┘
┌────────────────┐┌────────────────┐┌────────────────┐
│▣ Traslado      ││◷ Vencimiento   ││⇄ Devol. prov.  │
└────────────────┘└────────────────┘└────────────────┘

┌─ 2. Merma ─────────────────────┐  ┌─ Qué va a pasar ──────────────────┐
│ Producto ▾                     │  │ Principal      14 → 8 tabletas    │
│ Bodega ▾                       │  │ Se reparte entre 2 lotes          │
│ Cantidad                       │  │   LOTE-PROXIMO  4 · vence 2027-01 │
│ Motivo ▾   [Indique cuál]      │  │   LOTE-LEJANO   2 · vence 2027-12 │
│ [ Registrar merma ]            │  │ Valor del movimiento    ₡600,00   │
└────────────────────────────────┘  └───────────────────────────────────┘

[ Recientes ] [ Pendientes de aprobación (1) ]
```

En pantalla angosta las siete tarjetas se reemplazan por un desplegable: siete tarjetas apiladas
empujan el formulario fuera de la pantalla del teléfono.

---

## 2. Lo que cambió de fondo, y no es el orden de las cajas

**Un estado, no tres.** Producto, bodega y cantidad eran tres pares de variables distintas, una por
tarjeta. Cambiar de idea —«esto no es una merma, es un ajuste»— obligaba a buscar el producto otra
vez en un selector de cien. Ahora son **un** estado para los siete, como pide el prompt.

**El botón dice lo que hace**: «Registrar merma», «Trasladar», «Pedir ajuste», «Registrar la baja».
Antes decía «Registrar» en una tarjeta que podía estar haciendo cuatro cosas distintas.

**La lista de los siete es una sola** y el backend la conoce
(`MOVIMIENTOS_MANUALES` en `inventario/impactoMovimiento.ts`): el endpoint del impacto rechaza
cualquier cosa que no esté ahí, y el verificador comprueba que la pantalla ofrezca exactamente esos
siete. Sin eso, agregar un octavo movimiento al backend dejaría la pantalla sin él —o al revés—.

**El voseo.** La etiqueta decía «Decí cuál»; ahora dice **«Indique cuál»**, con su aserción para que
no vuelva.

---

## 3. El panel de impacto: lo que antes se sabía después del clic

| Lo que dice | De dónde sale |
|---|---|
| existencia **antes y después** de la bodega (las dos, en el traslado) | `inv_lotes`, igual que el kardex |
| **de qué lote o lotes** sale, con su vencimiento | **`ORDEN_FEFO`**, la misma expresión que usa la salida real |
| el **valor** del movimiento | **`valorDe`**, la función del ajuste |
| si el ajuste **va a quedar esperando aprobación** | **`umbralDe`** + la misma comparación estricta |
| si queda **en negativo**, y si el producto lo permite | `inv_productos.permite_stock_negativo` |

**Nada de eso lo calcula la pantalla, y nada de eso se escribió dos veces.** Para que fuera posible,
tres cosas salieron a la luz en su módulo: el orden FEFO era una expresión suelta dentro de
`lotesParaSalida`, y `umbralDe`/`valorDe` eran funciones privadas de `ajustes.ts`. Ahora las tres
están exportadas y las usan los dos caminos —la previsualización y el registro—.

Si el panel tuviera su propia aritmética, anunciaría un lote o un umbral y el servidor haría otra
cosa; y la pantalla, que es la que la persona cree, sería la que miente. Por eso la aserción central
del verificador no es «el panel dice algo razonable» sino **«lo que el servidor usó es exactamente
lo que el panel anunció»**.

**Lo que el panel NO hace: bloquear lotes.** La salida real usa `FOR UPDATE` para que dos salidas
simultáneas de la última unidad se serialicen; la previsualización no, porque dejaría lotes trabados
mientras alguien mira la pantalla sin decidir. Lo que muestra es **una intención**: entre el panel y
el clic, otra venta puede consumir ese lote, y el que manda es el registro. Queda escrito en el
módulo.

---

## 4. La actividad, en dos pestañas

- **Recientes**: los últimos 25 movimientos **de cualquier tipo**, incluidos los de ventas y
  compras. Es el kardex de la clínica recortado; la pantalla no tiene su propia consulta
  (`kardexGeneral`, el mismo endpoint del kardex completo).
- **Pendientes de aprobación (n)**: la tabla de ajustes con aprobar y rechazar para la
  administración, igual que antes.

La pestaña vive en el parámetro `ver` de la URL, que es **el mismo que usaba el enlace
`?ver=aprobaciones`**: por eso ese enlace sigue funcionando sin un caso especial.

---

## 5. Los enlaces que ya existían

Todos siguen, con su aserción:

| Enlace | Qué hace |
|---|---|
| `?producto=<id>` | precarga el producto |
| `?tipo=merma\|consumo_interno\|vencimiento\|devolucion_proveedor` | preselecciona ese movimiento |
| `?accion=traslado` | preselecciona el traslado |
| `?accion=ajuste` | preselecciona el ajuste **negativo** (el caso frecuente: el conteo dio menos) |
| `?accion=movimiento` | preselecciona la merma |
| `?ver=aprobaciones` | abre la pestaña de pendientes |

Lo que ya **no** hay es el `scrollIntoView` con `setTimeout` que buscaba la tarjeta: con un solo
formulario no hay a dónde desplazarse.

---

## 6. Las pruebas

**`verificar_movimientos_inventario.ts`, 23 aserciones.** En la cadena previa al despliegue. Por
HTTP con un usuario descartable de Keycloak, sobre una clínica de prueba con dos bodegas, un
producto y **dos lotes con vencimientos distintos** —y el que vence antes creado **después**, para
que un orden por fecha de creación dé un resultado distinto y la prueba lo vea—.

Las que no podían faltar:

- **lo que el servidor usó es exactamente lo que el panel anunció**: `LOTE-PROXIMO:4 +
  LOTE-LEJANO:2`, comparado contra lo que devolvió el registro real;
- el ajuste **exactamente igual al umbral** no requiere aprobación, y uno por encima **sí**, avisado
  antes; y al enviarlo, el servidor decide con **el mismo valor y el mismo umbral**;
- el ajuste pendiente **no movió stock**;
- el traslado deja los **dos movimientos ligados** entre sí, como antes del rediseño;
- avisar que queda en negativo **y** que el servidor lo rechace: el aviso no sirve si el registro
  pasa igual.

Y las de lectura de la pantalla: los siete movimientos, los cinco parámetros de los enlaces viejos,
un solo selector de producto, las dos formas del selector (tarjetas y desplegable), que la pantalla
no compare valor con umbral por su cuenta, y que el voseo no esté.

**Una guarda vista fallando:** con `ORDEN_FEFO` cambiado a `creado_en ASC`, la aserción del FEFO
falla —el panel anuncia el lote lejano y el servidor saca de él, los dos equivocados, y la prueba lo
dice en la aserción de orden—. Devuelto, pasa.

### Lo que NO se verificó

**No hubo prueba en navegador.** Todo lo de arriba es por HTTP y contra la base. Lo que solo se ve
ahí: cómo se ven las siete tarjetas en pantalla ancha, el paso a desplegable en el teléfono, y que
el panel se actualice mientras se escribe la cantidad. El prompt pedía capturas antes y después; en
su lugar va el esquema del §1, y queda dicho.

---

## 7. Qué mirar en el navegador

1. **Inventario › Movimientos**: las siete opciones a la vista, con la elegida rellena y su ✓.
2. Elegir **Merma**, un producto con dos lotes y una cantidad que no alcance con uno: el panel tiene
   que mostrar los **dos lotes** con sus vencimientos.
3. Cambiar a **Ajuste negativo** sin tocar nada más: el producto, la bodega y la cantidad **se
   conservan**, y el panel pasa a hablar del umbral.
4. Subir la cantidad hasta pasar el umbral de la clínica: el aviso de que **va a quedar esperando
   aprobación**, antes de enviar.
5. **Traslado**: el panel con las dos bodegas, una bajando y la otra subiendo.
6. Angostar la ventana: las tarjetas se reemplazan por un desplegable.
7. Desde el catálogo, el menú de acciones de un producto → «Registrar merma»: tiene que llegar con
   el producto y el movimiento ya elegidos.

## 8. El despliegue

Desplegado como **`8895ad8`**. Respaldo verificado antes
(`vetplatform-20261204-161550.dump`, restaurado entero en un Postgres limpio). **Sin migraciones**
por aplicar.

| | |
|---|---|
| `https://app.vetlineai.com` | **200** |
| `https://app.vetlineai.com/api/health` | **200** |
| `GET /api/inventario/impacto` sin sesión | **401** — la ruta existe y la puerta está cerrada |
| Los dos contenedores | en `8895ad8`, `healthy` |

El inventario de Medicavet sigue en Digital Vet hasta enero, así que esto no cambia nada de lo que
la clínica usa hoy —es la condición que el prompt ponía para poder desplegarlo—.

### La cadena, sin adornos

Corrida verificador por verificador (la corrida completa se interrumpe por el entorno):
**38 de 39 pasos en verde**. El que falla sigue siendo **`recordatorios-arranque`**, por la misma
causa ajena a esta rama de los puntos 8 y 9: el índice único de cuatro columnas que
`240_app_cliente_fase3.sql` —del worktree `app-cliente/fase-1`, sobre la misma base de
desarrollo— le dejó a `crm_consentimientos`. Producción tiene el de tres columnas.

`npm run build` del frontend: **en verde** (0 errores).

---

## 9. Dos cosas que aparecieron corriendo la cadena

### Una la corregí: la cadena era intermitente

**`verificar_plan_interno` imprimía «TODO BIEN (23/23)» y salía con código 1.** El cobro simulado
entrega su resultado por callback en segundo plano —así funciona la pasarela real, y por eso está
bien—, pero el script cerraba el pool y se iba, y el callback aterrizaba contra un pool cerrado:
*Cannot use a pool after calling end on the pool*. En una máquina cargada pasa siempre; en una
libre, a veces no — que es lo peor de los dos mundos.

Corregido con `esperarEntregasSimuladas()`, que el verificador llama antes de cerrar el pool. **El
comportamiento del cobro no cambia**: las entregas siguen yéndose en segundo plano, solo se las
puede esperar. Lo arreglé porque era lo único entre el trabajo y una cadena verde.

### La otra NO la toqué: 34 claves foráneas que la purga va a volver a chocar

`purga-pendiente` —que es un informe, no un verificador— dice:

> La migración 092 NO está aplicada todavía: **34 FK sin diferir** entre tablas que la purga borra.

Leído con cuidado: la 092 **sí** está aplicada; lo que pasa es que **las tablas creadas después**
(`ctl_*` de controlados, `mig_*` de la migración, `fid_paquetes`, `vta_cuentas`,
`inv_servicio_unificaciones`, `cal_simulado_eventos`…) nacieron con sus FK **sin** `DEFERRABLE`. O
sea: **D-006 se cerró para las tablas de entonces y las nuevas lo reintrodujeron.** La purga de una
clínica se va a trabar otra vez.

No lo corrijo porque es otro alcance y porque lo que hace falta no es una migración más: es que la
auditoría que ya existe **falle** cuando una tabla nueva nace sin diferir, igual que
`auditoriaRls.job` hace con RLS. Queda para su decisión.
