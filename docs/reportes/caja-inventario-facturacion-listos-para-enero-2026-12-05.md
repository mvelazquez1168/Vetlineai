# Caja, inventario y facturación listos para enero

**Punto 24 de la cola del 3 de diciembre.** Rama `integracion/2026-11-28`.
Prompt: `docs/prompts/vetline-clinic-caja-inventario-facturacion-listos-para-enero.md`.

## En una frase

Lo que en enero tiene que ser **encender y contar** ya está construido: el arqueo a ciegas (apagado,
por decisión de la clínica), la toma inicial de inventario con su planilla de Excel que se baja y se
vuelve a cargar, y una lista que contesta «¿puede esta clínica facturar hoy?» con cada punto y cómo
se resuelve.

## La premisa del prompt que hay que corregir

El prompt dice «despliega con los módulos apagados en Medicavet». **Medido en producción el 4 de
diciembre: Medicavet tiene `ventas` e `inventario` HABILITADOS**; el único apagado es
`facturacion`. Lo mismo que ya quedó anotado en el informe del punto 23.

Eso cambia una decisión de diseño, y por eso se escribe primero:

- **El arqueo ciego es una política apagada por omisión**, no el nuevo comportamiento de todos. Si
  hubiera sido lo segundo, el próximo cierre de caja de una clínica que opera hoy se haría distinto
  sin que nadie lo hubiera decidido.
- La toma inicial y la planilla **no cambian nada de lo que ya existe**: son un tipo de conteo nuevo
  y dos botones nuevos.
- La lista de facturación **solo lee**. No toca Hacienda ni emite nada.

**Nada de este despliegue cambia el comportamiento actual de Medicavet.** Lo que agrega está
apagado o es nuevo.

## El relevamiento: qué ya estaba

Antes de construir, qué existía (leído del código y de la base, no supuesto):

| Qué | Estado antes del punto 24 |
|---|---|
| Sesiones de caja, apertura con fondo, movimientos de efectivo | **listo** (prompt 08) |
| Arqueo por denominación, vales con quién recibió, lote del datáfono, comisiones | **listo** (prompt 08b) |
| Umbral de diferencia y aprobación del cierre por un administrador | **listo** |
| Comprobante del cierre en PDF, firmable | **listo** |
| Contar sin ver el esperado | **no existía** → §1 |
| Conteo físico: congela la existencia lote por lote, cierra pidiendo un ajuste que pasa por aprobación | **listo** (prompt 06) |
| Conteo por grupo (línea de negocio, categoría, controlados) | **listo** |
| Distinguir la primera toma de las periódicas | **no existía** → §2 |
| Contar con una planilla y volver a cargarla | **no existía** → §2 |
| Modelo de facturación electrónica de CR: emisor, credenciales, consecutivos, CABYS (20 506 códigos), XSD | **listo** (migración 091 y el facturador) |
| Cola de servicios sin CABYS, buscador de CABYS en el catálogo | **listo** (puntos 9 y 24 de colas anteriores) |
| Una respuesta a «¿puede esta clínica emitir hoy?» | **no existía** → §3 |
| Tarifas de IVA incoherentes con su CABYS | **no se miraba** → §3 |
| Precios por revisar | existía la cola de la migración, **sin pantalla propia ni corrección en bloque** → §3 |
| Conteo cíclico ABC | **sigue deshabilitado a propósito**: necesita la clasificación ABC, que se calcula con la rotación |

## Lo que se construyó

### 1. El arqueo ciego — contar sin ver el esperado

Quien cuenta la caja **no ve cuánto debería haber** hasta que confirma su conteo. Recién entonces
aparecen el esperado, la diferencia y los campos del motivo.

- Política `arqueo.ciego` (**apagada**), en Administración › Clínica › Políticas.
- **El esperado se quita en el servidor, no en la pantalla.** `GET /ventas/sesiones/:id` devuelve
  `esperado: null` mientras el conteo está a ciegas y sin confirmar. Una pantalla que recibe el
  número y lo esconde lo sigue teniendo en la respuesta, y basta abrir las herramientas del
  navegador para verlo: el arqueo ciego que se puede espiar no es un arqueo ciego.
- **Lo declarado queda sellado con su hora** al confirmar (`vta_arqueo_lineas.declarado_en`,
  `vta_sesiones_caja.conteo_confirmado_en/por`), y **el cierre se niega** si llega un declarado
  distinto. Esa negativa es la razón de ser de todo esto: sin ella, alguien podría contar, ver el
  esperado y «corregir» su conteo para que cuadre.
- **Contar otra vez**: un administrador con `caja.aprobar` reabre el conteo; se borra el sello y el
  esperado vuelve a esconderse.
- La diferencia sobre el umbral sigue dejando el cierre **pendiente de aprobación**, igual que
  antes.
- **El comprobante del cierre lo dice**: «Conteo a ciegas: lo contado quedó sellado el … por …,
  antes de ver el esperado». No es lo mismo un arqueo donde la persona vio el esperado mientras
  contaba que uno donde lo contado quedó sellado antes, y quien firma ese papel tiene derecho a
  saber cuál de los dos está leyendo.

Camino de clics: **Caja** › *Cerrar con arqueo* → se escribe lo contado (sin columna «Esperado») →
**Confirmar el conteo** → aparecen el esperado y la diferencia → motivos → **Cerrar la caja**.

### 2. La toma inicial del inventario y su planilla

- Tipo de conteo nuevo `inicial`, con **motivo obligatorio** y **uno solo por bodega** (índice
  parcial `idx_inv_conteos_una_inicial_por_bodega`, comprobado también salteando la aplicación).
- Su ajuste cierra con el motivo **`toma_inicial`** y no con `diferencia_conteo`. Sin esto, la
  primera toma de Medicavet —cientos de líneas, varias arrancando de existencias negativas porque
  las ventas importadas vinieron sin su inventario— **habría aparecido en el reporte de mermas como
  la peor merma del año**.
- **Planilla de Excel**: se baja con una fila por producto y lote (`GET
  /inventario/conteos/:id/planilla.xlsx`), se llena la columna CONTADO y se vuelve a cargar (`POST
  /inventario/conteos/:id/planilla`, hasta 5 MB).
  - La primera columna es **el ID de la línea**, no el código del producto: un producto con tres
    lotes son tres líneas y el código no las distingue.
  - **Nada se adivina.** Una fila con «como cuatro» en CONTADO se rechaza **con su número de fila y
    su motivo**; las demás se anotan. Las filas en blanco no son cero: quedan sin contar.
  - Se escribe con `exportacion/tabla.ts` —el mismo que el kardex y los reportes de caja— y se lee
    con `fflate`, que ya estaba. **Ninguna dependencia nueva.**

Camino de clics: **Inventario** › **Toma física** → *Toma inicial de la bodega* (motivo) → *Abrir la
toma inicial* → *Descargar la planilla* / *Cargar la planilla llena* → *Cerrar y pedir el ajuste*.

### 3. Facturación: ¿se puede emitir ya?

- **Lista de verificación** en Facturación › Emisor y credenciales (`GET
  /facturacion/lista-para-emitir`): 10 puntos —emisor, actividad económica, actividad
  predeterminada, llave criptográfica (con aviso si vence en menos de 60 días), usuario ATV,
  consecutivos, ambiente, CABYS, tarifa de IVA, tarifas coherentes y precios por revisar—, cada uno
  con **cómo se resuelve** y un enlace a dónde.
- **Tres estados y no dos.** `listo`, `falta` (se configura acá) y `depende_de_la_clinica` (la llave,
  el usuario del ATV, la actividad inscrita: trámites de la clínica ante Hacienda). Decirle «falta»
  a eso, al lado de un «falta» que se arregla con un clic, hace que la lista se lea como un reproche
  y no como un plan.
- **Cola «Tarifas y precios»** en Administración › Calidad de datos: los servicios y productos cuya
  tarifa de IVA no es la que sugiere su CABYS —un comprobante que Hacienda puede rechazar días
  después—, con **aceptación en bloque** de la sugerida. No se corrige solo: hay excepciones
  legítimas y la tarifa es una decisión fiscal de la clínica.
- En la misma pantalla, los **precios por revisar** (los que la importación calculó promediando).
  Confirmarlos no cambia ningún precio.

## Un defecto real que apareció construyendo esto

**Un hecho escrito en dos lugares que se movían por separado.** «Este precio ya se revisó» vivía en
`inv_servicios.precio_por_revisar` **y** en la cola `precio_por_revisar` de `mig_pendientes`.
Resolver la fila de la cola **no quitaba la marca**, y resolver la marca no cerraba la fila: la
lista de verificación de facturación iba a contar precios por revisar para siempre, con la cola
vacía.

Corregido: `confirmarPreciosRevisados()` mueve las dos, y resolver la fila a mano desde «De la
migración» quita la marca por el mismo camino (`quitarMarcaDePrecio`). Con su aserción de
regresión.

## D-012 sigue abierto, y ahora tiene un camino

**No se tocó**, como estaba indicado. Pero conviene anotar lo que este punto cambia: D-012 es que
`caja.ts` y `CajaDelDia.tsx` afirman reglas distintas sobre si el esperado se puede ver mientras se
cuenta, y su criterio de cierre pedía **decidir cuál de las dos es la del producto**.

Con `arqueo.ciego`, las dos son del producto: **las elige la clínica**. Cuando alguien retome D-012,
el cierre ya no es elegir una cabecera y borrar la otra, sino escribir **una sola** que diga que el
comportamiento depende de la política.

Lo que sí se cerró acá, porque habría dejado el control abierto por la puerta de al lado: la
tarjeta **«Lo que debería haber»** de la sesión abierta —visible todo el día con solo `caja.ver`—
**tampoco muestra el esperado** cuando la clínica cuenta a ciegas. No porque la pantalla lo esconda:
el servidor no lo manda. Esconderlo solo en el cierre y dejarlo ahí habría bastado para espiar el
número antes de contar.

## Dos defectos ajenos que la cadena de verificación encontró

Los dos son del punto 28, que se entregó sin volver a correr la cadena completa:

1. **`conciliar_destino_medicavet.ts` calculaba «vencido» por su cuenta** —`fecha_proxima_recomendada
   <= CURRENT_DATE + 30` sobre `cuidados_preventivos`—, que es exactamente el defecto que la vista
   `preventivos_vigentes` vino a cerrar (la ficha de Maylo con 49 avisos de vencido). Ahora lee la
   vista. Lo encontró `preventivos-vencidos`.
2. **`CLINICA` y `ORIGEN`**, las dos variables de los guiones de conciliación, no estaban declaradas
   como ausentes a propósito. Declaradas con su motivo: son guiones que se corren a mano y la imagen
   de producción no lleva `src/scripts`. Lo encontró `variables-compose`.

## Qué se verificó

`npm run punto24` — **49 aserciones, todas en verde**, nuevo paso de la cadena
`antes-del-despliegue`. Las que importan:

| Qué | Cómo se vio |
|---|---|
| Apagado por omisión | con la política en su valor de fábrica, el esperado se sigue viendo |
| El esperado no viaja | `queContar` devuelve los medios **sin monto**; el GET devuelve `esperado: null` |
| El sello | `declarado_en` escrito **antes** de devolver la comparación |
| La negativa | cerrar con 10 000 cuando se confirmó 9 000 **falla**, con su mensaje |
| El umbral | diferencia de ₡1 000 con umbral de ₡100 → la caja **no cierra**, queda pendiente |
| Reabrir | el sello se borra, el esperado se esconde otra vez, no quedan líneas viejas |
| Toma inicial | sin motivo **no se abre**; dos por bodega **se niegan** —por la aplicación y por el índice— |
| No es una merma | el ajuste de la inicial sale con `toma_inicial`; el periódico sigue con `diferencia_conteo` |
| La planilla | 1 anotada, 1 en blanco, **2 rechazadas con su número de fila** |
| La lista | 10 puntos, 3 «dependen de la clínica», todos los pendientes con su «cómo se resuelve» |
| Las tarifas | un CABYS de tarifa reducida con 13 % cargado entra en la cola y la corrección en bloque lo saca |
| Un hecho, un estado | confirmar el precio **cierra también la fila de la cola** |
| Aislamiento | la clínica vecina no ve ni un conteo, ni una línea de arqueo, ni una tarifa torcida |

Además: `tsc` del backend y del frontend limpios, `npm run build` del frontend completo (los 11
guardas + eslint + vite) y la cadena `antes-del-despliegue` entera.

**Lo que NO se verificó:** no hubo pasada en el navegador. Las tres pantallas se probaron por API y
por base, y compilan; nadie las vio dibujadas. Queda para la primera sesión con el navegador abierto.

## El despliegue

Commit `bc2c853`, desplegado el 2026-12-05 con respaldo verificado previo
(`vetplatform-20261205-120123.dump`, restaurado entero en un Postgres limpio antes de migrar). La
migración 255 fue la única pendiente y aplicó limpia; `app.vetlineai.com` y `/api/health`
responden 200.

Comprobado en la base de producción después de desplegar:

| Qué | Lo que devolvió |
|---|---|
| `arqueo.ciego` | existe, `booleano`, por omisión `false` |
| Clínicas que la encendieron | **0** |
| `inv_conteos_tipo_check` | admite `total, ciclico, grupo, inicial` |
| `idx_inv_conteos_una_inicial_por_bodega` | creado, parcial sobre `tipo='inicial' AND estado<>'cancelado'` |
| Motivo `toma_inicial` | activo |
| `vta_sesiones_caja_conteo_confirmado_por_fkey` | `DEFERRABLE INITIALLY DEFERRED` |
| Sesiones con conteo sellado | **0** |
| Conteos iniciales | **0** |
| Módulos | Medicavet: `ventas` y `inventario` **habilitados**, `facturacion` deshabilitado. La de demostración los tiene los tres apagados. |

Las dos últimas filas son la prueba de que **el despliegue no cambió ningún dato de ninguna
clínica**, y la última confirma por tercera vez la corrección de la premisa.

## Hacienda

**No se emitió nada en producción y no se habló con Hacienda.** La lista de verificación solo lee la
configuración. El paso del *sandbox* queda escrito en el prompt y sin ejecutar: no hay credenciales
de prueba cargadas, y conseguirlas es un trámite de la clínica.

## Lo que depende de Medicavet

| Qué | Quién lo hace | Cuándo |
|---|---|---|
| Encender `arqueo.ciego` | la clínica, en Políticas | cuando decida contar a ciegas |
| La toma inicial de cada bodega | la clínica, con la planilla | enero, antes de operar con inventario |
| El catálogo de productos | pendiente: es el **punto 27** de la cola | antes de la toma inicial |
| Llave criptográfica del ATV, usuario de Hacienda, actividad inscrita | la clínica ante Hacienda | antes de facturar |
| Revisar las tarifas que no cuadran y los precios promediados | la clínica, en Calidad de datos | antes de facturar |
| **El umbral de diferencia de caja** (hoy ₡2 000 por omisión): hasta cuánto cierra sin aprobación | la clínica, en Políticas | antes del arranque |
| **Quién aprueba** una diferencia y quién puede reabrir un conteo (permiso `caja.aprobar`) | la clínica, en Personal y roles | antes del arranque |
| **La fecha de la toma física** y quién la hace | la clínica | enero |
| **Las bodegas reales**: cuántas son y cómo se llaman (hoy hay una, «Bodega principal») | la clínica, en Inventario › Bodegas | antes de la toma inicial |
| **Qué caja o cajas físicas hay** y en qué bodega está cada una | la clínica, en Caja › Configuración | antes del arranque |

El orden importa: **sin catálogo no hay qué contar**, así que el punto 27 va antes de la toma inicial
de enero.

## Archivos

**Nuevos**

- `backend/src/migrations/255_arqueo_ciego_y_toma_inicial.sql` (incluye diferir la FK nueva
  `conteo_confirmado_por`: la encontró `fk-diferidas`, es el defecto D-006 de siempre)
- `backend/src/ventas/arqueoCiego.ts`
- `backend/src/inventario/planillaDeConteo.ts`
- `backend/src/facturacion/listaParaEmitir.ts`
- `backend/src/scripts/verificar_punto24.ts`
- `docs/ayuda/inventario-toma-inicial-y-planilla.md`
- `docs/reportes/caja-inventario-facturacion-listos-para-enero-2026-12-05.md` (este informe)

**Modificados** — `backend/src/ventas/caja.ts`, `ventas/cierrePdf.ts`, `inventario/conteos.ts`,
`migracion/aplicacionesPorAsignar.ts`, `routes/ventas.routes.ts`, `routes/inventario.routes.ts`,
`routes/migracion.routes.ts`, `routes/facturacionCr.routes.ts`,
`scripts/conciliar_destino_medicavet.ts`, `scripts/verificar_variables_del_compose.ts`,
`package.json`; `frontend/src/pages/ventas/CajaDelDia.tsx`,
`pages/inventario/ConteoFisico.tsx`, `pages/admin/CalidadDeDatos.tsx`,
`pages/facturacion/ConfiguracionEmisor.tsx`, `lib/ventasApi.ts`, `lib/inventarioApi.ts`,
`lib/migracionApi.ts`, `lib/facturacionCrApi.ts`; `docs/ayuda/caja-arqueo-vales-y-datafono.md`,
`docs/ayuda/comprobantes-electronicos.md`, `docs/ayuda/README.md`.
