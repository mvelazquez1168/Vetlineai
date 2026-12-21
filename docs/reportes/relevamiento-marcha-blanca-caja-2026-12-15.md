# Relevamiento: marcha blanca de la caja en Medicavet

**Fecha:** 15 de diciembre de 2026
**Pedido:** `docs/prompts/marcha-blanca-caja-relevamiento-2026-12-15.md`
**Propuesta que se evalúa:** cobrar en la caja de Vetline del lunes 21 al domingo 27 de
diciembre, en paralelo con Digital Vet, que sigue siendo el sistema oficial y el único que
factura ante Hacienda.

**Nada se construyó.** No hay migraciones nuevas ni cambios en producción. Las lecturas de
producción fueron de solo conteo, dentro de una transacción `READ ONLY`. El recorrido del
flujo de caja (punto 3) se hizo **en local**, con una clínica armada a propósito igual a
Medicavet: sin emisor y con la emisión bloqueada
(`backend/src/scripts/sonda_marcha_blanca.ts`, corrida sin `--transpile-only`).

---

## 0. El titular: hoy no se puede cobrar en Medicavet

Antes de hablar de doble conteo o de inventario, el relevamiento encontró **dos frenos que
detienen la marcha blanca en el primer cliente**, los dos medidos, no deducidos.

**a) El cobro muere al emitir, aunque la facturación esté apagada.**

`registrarCobro` llama a `emitir()` siempre que la cuenta no haya sido facturada antes
(`backend/src/ventas/cobros.ts:274`, condición `hayQueFacturar`). Esa condición mira una sola
cosa: si ya existe un cobro con comprobante en esa cuenta. **No mira si el módulo de
facturación está habilitado ni si la emisión está bloqueada.** Y `emitir()` arranca con
`exigirEmisionHabilitada(tenantId)` (`backend/src/facturacion/emision.ts:529`), que lanza
porque Medicavet tiene fila en `fact_emision_bloqueada`.

Medido en local, con la clínica en el estado exacto de Medicavet:

```
[TRABA] cobrar EN EFECTIVO 47460
        La facturación electrónica está bloqueada para esta clínica y no se emitió nada:
        Marcha blanca: la clinica factura en Digital Vet.
[TRABA] cobrar con SINPE
        (el mismo mensaje)
         vta_cobros: {"n":0,"con_comprobante":0}
```

En producción, Medicavet tiene hoy **0 filas en `fact_emisores`**, el módulo `facturacion` en
estado `deshabilitado` y esta fila en `fact_emision_bloqueada`:

> «Arranque de diciembre de 2026: la clínica factura en Digital Vet. Ningún comprobante puede
> salir de Vetline hacia Hacienda hasta que se habilite a propósito.»

El bloqueo está haciendo exactamente lo que se le pidió. El defecto es que **el cobro no sabe
vivir sin comprobante**: no hay un camino «cobrar sin emitir».

**b) 194 de los 196 servicios activos no se pueden ni cargar a una cuenta.**

`agregarCargo` exige el CABYS antes de insertar el cargo, y lo exige **siempre**, sin mirar el
módulo ni el bloqueo (`backend/src/ventas/cuentas.ts:534-541`). El comentario del código
explica por qué está ahí —descubrirlo al cobrar deja al cliente esperando en el mostrador— y
el razonamiento es bueno para una clínica que factura. Para una que no factura, es un freno sin
contrapartida. Medido en local:

```
[TRABA] agregarCargo de un SERVICIO SIN CABYS
        "Consulta general" no tiene código CABYS, y Hacienda lo exige en cada línea del
        comprobante. Hay que cargárselo al producto o servicio en el catálogo.
```

Conteos de producción (solo lectura):

| Catálogo | Activos | Sin CABYS | Sin tarifa de IVA |
|---|---:|---:|---:|
| Servicios (`inv_servicios`) | 196 | **194** | 181 |
| Productos (`inv_productos`) | 1 409 | **600** | 518 |
| Presentaciones para venta | 1 409 | — | 14 sin precio de venta |

O sea: de lo que Medicavet vende, **la consulta, las vacunas y casi todo el laboratorio no
entran a una cuenta de Vetline**. Quedarían solo los 809 productos con CABYS.

Las dos cosas se arreglan, y se arreglan parecido: que el CABYS y la emisión se exijan
**cuando la clínica factura**, no siempre. Está en la lista del cierre.

---

## 1. Doble conteo de ingresos

### Lo que existe hoy para distinguir una venta

**No existe ninguna marca de «ensayo» ni de «prueba» en `vta_cuentas`.** Lo que existe es la
marca del lado contrario —la de lo importado—:

| Columna | Dónde se creó | Qué dice |
|---|---|---|
| `origen_sistema` | migración 231, línea 54 | `'digital_vet'` en lo importado; `NULL` en lo de la caja |
| `origen_id` | migración 231 | el número de documento de Digital Vet |
| `importado_en` | migración 231 | cuándo se cargó |
| `importacion_id` | migración 232, línea 82 | FK a `mig_importaciones_diarias`, la subida concreta |

Estado real en producción:

| Origen | Cuentas | Estado |
|---|---:|---|
| `digital_vet` | 21 408 | cobrada |
| `NULL` (caja de Vetline) | 4 | abierta |

Las 4 abiertas son las cuentas vacías que ya están anotadas en la cola (#58). **Cero ventas
cobradas en la caja de Vetline hasta hoy**, y por lo tanto cero sesiones de caja
(`vta_sesiones_caja` = 0) y cero cajas configuradas.

Esto importa para la decisión: hoy la frontera «importado / propio» es nítida porque un lado
está vacío. La marcha blanca es lo que la rompe.

### Qué tendría que excluir las ventas de ensayo

Conté los módulos del backend que leen `vta_cargos` o `vta_cuentas`: **66**. De esos, los que
mencionan `importacion_id` u `origen_sistema` son **10**, y 7 de los 10 son los propios módulos
de migración, que lo usan para importar, no para excluir. Los que de verdad filtran por origen
al calcular algo son **dos**: `metricas/diccionario.ts` y `expediente/resumenAtencion.ts`.

Es decir: **56 módulos contarían dos veces** la misma venta. Los que Miguel va a mirar:

| Pantalla / cálculo | Archivo | Qué pasaría |
|---|---|---|
| Resultados y rentabilidad | `finanzas/resultados.ts`, `rentabilidad.ts`, `costos.ts` | ingresos del 21 al 27 inflados al doble |
| Pareto y matriz volumen–margen | `finanzas/rentabilidad.ts` | cada servicio con el doble de volumen |
| Ingresos por línea de negocio | `finanzas/lineaDelCargo.ts` | el doble, repartido igual |
| Comisiones | `clinica/comisiones.ts` | **el médico cobraría comisión dos veces** |
| CRM: riesgo de abandono, última visita | `crm/indicadores.ts`, `segmentos.ts`, `valorOportunidad.ts` | la fecha no cambia, el monto sí: el valor del cliente se duplica |
| Fidelización | `fidelizacion/motor.ts`, `tablero.ts`, `consumoPaquetes.ts` | **se acreditarían beneficios dos veces** |
| Estacionalidad y proyección | `estacionalidad/serie.ts` | una semana con un pico falso que contamina la proyección de enero |
| Cierre diario y exportación contable | `finanzas/cierreDiario.ts`, `exportacionContable.ts` | el asiento del día duplicado |
| Salud del negocio, dashboards, asesor | `metricas/saludNegocio.ts`, `dashboards.ts`, `asesor/iniciativas.ts` | todo lo anterior, otra vez |
| Cuadre contra Digital Vet | `migracion/ventasDiarias.ts` | **este sí quedaría bien**: ya compara contra `importacion_id` |

Las dos consecuencias que no son solo cosméticas son **comisiones** y **fidelización**: no
muestran un número inflado, *escriben* uno. Un beneficio acreditado dos veces hay que quitarlo
a mano después.

### Las dos opciones

**Opción A — marcar el ensayo y excluirlo en los 56 lugares.**
Una columna `es_ensayo BOOLEAN` (o mejor, un `vta_cuentas.proposito` con `'real' | 'ensayo'`,
que admite un tercer valor el día que haga falta) y un filtro en cada consulta.

- Gana: Digital Vet sigue siendo la única fuente, el cuadre diario no cambia, y las ventas de
  ensayo quedan para mirarlas aparte.
- Pierde: son 56 módulos. Un filtro que falta en uno solo no rompe nada visible —da un número
  distinto, y nadie sabe cuál es el bueno—. Es el modo de fallar más caro que tiene este
  sistema, y ya pasó con los tamaños del logo y con las tres tablas MIME.
- Esfuerzo honesto: **no son 8 horas, son 20 a 25**, más un verificador que prohíba leer
  `vta_cargos` sin decidir qué hace con el ensayo (el mismo patrón que
  `verificar_linea_del_cargo.ts`, que ya existe y ya atrapó cuatro olvidos de `JOIN`).

**Opción B — no importar esos días; la caja de Vetline es la fuente.**
Fiorela no sube el archivo del 21 al 27. Las ventas de esos días existen una sola vez, en
Vetline.

- Gana: **cero cambios de código para el doble conteo.** Ningún filtro que se pueda olvidar.
  Y es la prueba de verdad: si Vetline es la fuente de los ingresos de esa semana, se ve en el
  acto si falta algo.
- Pierde: lo que no se cobre en Vetline, no existe. Si recepción se salta una venta, ese
  ingreso desaparece de los reportes hasta que alguien lo note. Mitigación: Fiorela igual
  **descarga** el archivo de Digital Vet todos los días y lo compara (punto 6), sin cargarlo;
  si al final de la semana algo no cuadra, se cargan los días que falten —la importación es
  idempotente por `tipo|año|número`, así que cargarlos después no duplica nada.
- Y pierde una segunda cosa, más seria: **mientras el CABYS y el bloqueo frenen el cobro, la
  opción B no tiene ventas que contar.** Depende del punto 0.

Recomendación al final del informe.

---

## 2. Inventario

**El inventario se descarga al agregar el cargo, no al cobrar.** `agregarCargo` llama a
`registrarMovimiento` en `backend/src/ventas/cuentas.ts:606`, con
`tipo: s.atencionId ? "atencion" : "venta"`, y guarda el movimiento en `vta_cargos.movimiento_id`
para que una devolución sepa qué revertir. `cobros.ts` no menciona inventario ni una vez.

Lo que eso significa para la marcha blanca, medido en local: la sonda agregó dos productos a
una cuenta, **los cuatro cobros fallaron**, y aun así:

```
inv_movimientos: [{"tipo":"inventario_inicial","n":1,"base":"500.0000"},
                  {"tipo":"venta","n":2,"base":"40.0000"}]
```

**Salieron 40 unidades de una venta que nunca se cobró.** En una semana de entrenamiento, donde
se espera que recepción arme cuentas y las deshaga, esto deja el stock mordido por cada
ensayo.

### ¿Medicavet tiene saldo inicial?

No. Producción, solo conteo:

- `inv_bodegas`: **1**, llamada **«Farmaciaa»** (el nombre tiene una errata), activa, y con
  `es_default = false`.
- No existe tabla de existencias: el saldo se deriva de `inv_movimientos`, y Medicavet tiene
  **0 movimientos de inventario**. O sea, **todo el catálogo está en cero**.

Con stock en cero, cada producto que recepción cargue va a dejar existencia negativa o a fallar,
según lo que `registrarMovimiento` permita. No lo probé con stock en cero —la sonda sembró 500
unidades—, y no lo voy a afirmar sin medirlo: **queda como pregunta abierta**, y es barata de
contestar (una corrida más de la sonda sin el `inventario_inicial`).

### ¿Se puede cobrar sin mover inventario?

Sí, y funciona: `agregarCargo` acepta `sinDescargo: true` y la sonda lo confirmó —el cargo se
creó con el mismo total y **sin** `movimientoId`—. Pero:

- es un parámetro de la función, no un ajuste de la clínica ni de la venta;
- **ninguna pantalla lo expone**;
- y no hay nada que lo ate al ensayo: si se usa, se usa a mano y cada vez.

Para la marcha blanca haría falta que `sinDescargo` salga de una decisión guardada —el mismo
`proposito` de la opción A, o un parámetro de la clínica— y no de quien llama.

### Una precisión sobre la bodega

`agregarCargo` resuelve la bodega en tres pasos: la del pedido, la de la caja de la sesión, y
como último recurso `SELECT id FROM inv_bodegas WHERE es_default AND activo` (`cuentas.ts:597`).
Medicavet no tiene ninguna bodega con `es_default`, así que parecía un tercer freno. **No lo es
para el cobro de mostrador**: `vta_cajas.bodega_id` es `NOT NULL`, así que toda caja trae su
bodega y el respaldo nunca se usa. Sí quedaría expuesto el cargo que nace **sin sesión de caja**
—el que viene de una atención—.

Intenté medirlo y **no lo logré**: `abrirCuenta` devolvió la cuenta abierta que el cliente ya
tenía (mismo id, mismo número 1) en vez de una nueva sin sesión, así que ese paso de la sonda
dice `[PASA]` pero **no probó lo que yo quería probar**. Lo dejo escrito como lo que es: una
lectura del código sin confirmar en ejecución.

---

## 3. Cobrar con la facturación bloqueada

El recorrido completo, en local, con la clínica igual a Medicavet. Resultado literal de
`sonda_marcha_blanca.ts`:

| Paso | Resultado | Detalle |
|---|---|---|
| Abrir caja con fondo | **pasa** | sesión creada, tipo de cambio registrado |
| Abrir cuenta | **pasa** | número 1 |
| Cargar servicio **sin** CABYS | **traba** | el caso de 194 de los 196 |
| Cargar servicio **con** CABYS | pasa | ₡15 000 |
| Cargar producto | pasa | y **descarga inventario** en el acto |
| Cargar producto con `sinDescargo` | pasa | sin movimiento de stock |
| Total de la cuenta | pasa | neto 42 000 · IVA 5 460 · total 47 460 |
| **Cobrar en efectivo** | **traba** | «La facturación electrónica está bloqueada…» |
| **Cobrar con SINPE** | **traba** | el mismo mensaje |
| **Cobrar con tarjeta** | **traba antes** | «Un cobro con tarjeta lleva el número de autorización del datáfono» |
| **Cobrar mixto (efectivo + tarjeta)** | **traba antes** | lo mismo que tarjeta |
| Documento que queda | **ninguno** | `vta_cobros`: 0 filas, 0 con comprobante; `datosDeTiquete` responde «No existe el cobro …» |
| Cerrar caja y arquear | **pasa** | arqueo con diferencia 0 (sobre cero ventas) |

Tres cosas que vale la pena separar:

1. **El freno de Hacienda llega en el cobro, no antes.** Recepción puede armar la cuenta
   entera, cobrar, y recién ahí enterarse. Es el peor momento posible: el cliente ya está en
   el mostrador con la plata en la mano.
2. **La tarjeta falla por otro motivo y falla primero.** Pide el número de autorización del
   datáfono, que es correcto para conciliar contra el BAC, pero significa que en la marcha
   blanca —donde el datáfono real lo cobra Digital Vet— recepción no tendría ese número, o
   tendría el del cobro verdadero, que es el que se usó en el otro sistema. Hay que decidirlo:
   o se pide igual (y se anota el real), o se afloja para el ensayo.
3. **Qué se imprime: nada.** Sin cobro no hay tiquete. `datosDeTiquete` arma el documento
   térmico **desde el cobro** (`cobros.ts:506-520`), así que mientras el cobro no exista no hay
   nada que imprimir ni que mandar. No hay hoy un «tiquete interno» ni un «comprobante sin
   clave»: hay comprobante electrónico o no hay papel.

Anulación, devolución y notas de crédito: ver el punto 8, que es donde pesan.

---

## 4. Crédito y abonos

**Confirmado: en la marcha blanca el crédito queda inutilizable**, y por dos razones
independientes.

1. La deuda se mide contra comprobantes emitidos por Vetline. Medicavet tiene **0 filas en
   `fact_comprobantes`**, así que `cuentaCorriente` siempre diría saldo cero, por más que el
   cliente deba.
2. Aunque eso no importara, el cobro a crédito también pasa por `emitir()` —es el mismo
   camino— y muere en el bloqueo.

Dato de producción: **0 clientes con crédito habilitado** (`vta_credito_cliente` con
`habilitado = true`). Hoy nadie lo usa, así que ocultarlo no le quita nada a nadie.

Nota al margen, de esta misma semana: las cinco validaciones de crédito
(`backend/src/ventas/credito.ts`) acaban de conectarse al cobro. Antes `puedeComprarACredito()`
existía, decía lo correcto, y **ningún cobro la llamaba**: pasarse del límite moría más adelante
con «La facturación electrónica está bloqueada» —el mensaje correcto del paso equivocado—. Eso
ya está corregido, y es la razón por la que el mensaje del punto 0 ahora se puede confiar: dice
lo que de verdad pasó.

**Recomendación:** ocultar crédito y abonos esa semana. No es una pérdida, y deja de ofrecer
un botón que no puede funcionar.

---

## 5. Usuarios y permisos de recepción

Medicavet tiene **5 personas**. Esto es lo que hay (producción, solo lectura):

| Persona | `es_medico` | `es_admin_clinica` | Roles |
|---|:--:|:--:|---|
| **Fiorela Mora Masis** | no | no | `caja`, `farmacia`, `recepcion` |
| Gabriela Ulloa Pérez | sí | no | `asistente`, `medico` |
| Melany Velásquez Chaves | sí | sí | `admin_clinica`, `medico` |
| Miguel Velásquez | sí | sí | `admin_clinica`, `medico` |
| «Pasada de navegador» | sí | sí | `admin_clinica`, `medico` |

Y los permisos de caja que trae cada rol (`rol_permisos`):

| Permiso | `caja` | `farmacia` | `recepcion` | `medico` | `admin_clinica` | `contador` |
|---|:--:|:--:|:--:|:--:|:--:|:--:|
| `caja.ver` | ● | ● | ● | ● | ● | ● |
| `caja.cobrar` | ● | ● | | ● | ● | |
| `caja.abrir_cerrar` | ● | | | | ● | |
| `caja.descuento` | | | | ● | ● | |
| `caja.anular` | | | | | ● | |
| `caja.precio_editar` | | | | | ● | |
| `caja.aprobar` | | | | | ● | |

Conclusiones:

- **Recepción ya puede cobrar.** Fiorela, por el rol `caja`, tiene `ver`, `cobrar` y
  `abrir_cerrar`. **No hace falta ningún rol nuevo.**
- El rol `recepcion` por sí solo **solo mira**: no cobra. Si entra alguien más a recepción
  esa semana, hay que darle `caja`, no `recepcion`.
- Fiorela **no puede anular** ni editar precios. Para una semana de entrenamiento, donde el
  error es el objetivo, eso significa que cada equivocación necesita a Melany o a Miguel. No
  es necesariamente malo —la anulación deja rastro y conviene que la autorice alguien—, pero
  hay que saberlo antes, no el miércoles a las once.
- **«Pasada de navegador» es un usuario de prueba con permisos de administrador de la
  clínica.** No es un hallazgo de este relevamiento —viene de las verificaciones por HTTP—
  pero en una semana con ventas reales no debería seguir ahí.

### ¿Se puede limitar a un cajero o a un turno?

A un cajero, sí: los permisos son por rol y los roles por persona, así que la caja queda
exactamente en quien tenga `caja`. **Por turno, no**: no hay nada que ate un permiso a una
franja horaria. Lo más cercano que existe es la sesión de caja —se abre, se cierra, y el cobro
queda atribuido a quien la tenía abierta—, que para una marcha blanca alcanza: no impide
cobrar fuera de turno, pero deja escrito quién cobró qué.

---

## 6. Cuadre diario automático

**La mitad ya está construida**, y es la mitad difícil.

`backend/src/migracion/ventasDiarias.ts` tiene hoy:

- `previsualizar()` y `aplicar()`: la importación idempotente por `tipo|año|número`;
- `diasSinImportar()` (línea 561): los días hábiles sin subida, desde la primera hasta ayer
  —el comentario del código explica por qué «hasta ayer» y no «hasta hoy», y tiene razón—;
- `historial()` (línea 633): qué se subió, cuándo y con qué resultado;
- `deshacer()` (línea 500): revertir una subida entera.
- Pantalla: `frontend/src/pages/ventas/ImportarVentasDigitalVet.tsx`, que Fiorela ya usa.

Y el cuadre del 15/12 (`docs/reportes/cuadre-ventas-digitalvet-2026-12-15.md`) ya dejó resuelto
lo que no es obvio: que `montototal` de Digital Vet es internamente inconsistente en 29 de 102
filas y que el control válido es `gravado + exento`; que los dos reportes de Digital Vet nombran
los tipos de documento distinto («Factura electrónica» contra «factura») y hay que normalizar la
familia antes de cruzar; y qué mide exactamente «Ingresos» en Vetline.

Lo que falta para que sea **diario y de Fiorela**, no un informe que escribo yo:

| Falta | Esfuerzo |
|---|---:|
| Una función `cuadreDelDia(fecha)` que compare caja de Vetline contra la importación: totales, cantidad de documentos y las diferencias por cliente | 4 h |
| Tarjeta en la pantalla que ya existe, con los tres números y la lista de diferencias | 3 h |
| Aviso cuando un día no cuadra (reusando el aviso que ya existe para `diasSinImportar`) | 1 h |
| Verificador con un día que cuadra y uno que no | 2 h |

**10 horas**, y sirve igual con la opción A y con la opción B —en la B compara contra el
archivo descargado y no cargado, que es el mismo dato—.

---

## 7. Datos que faltan antes de empezar

Conteos de producción, solo lectura (ya resumidos en el punto 0):

| Qué | Cuántos |
|---|---:|
| Servicios activos | 196 |
| · sin CABYS | **194** |
| · sin tarifa de IVA | 181 |
| · sin precio | 0 |
| Productos activos | 1 409 |
| · sin CABYS | **600** |
| · sin tarifa de IVA | 518 |
| Presentaciones para venta sin precio | 14 |
| Plantillas de paquete | 2 (el mismo paquete en dos versiones) |
| · con componentes sin ligar a servicio o producto | 0 |
| · paquetes vendidos | 0 |

Muestra de servicios sin CABYS —los primeros ocho por orden alfabético, con su precio—:

| Servicio | Precio |
|---|---:|
| 4 RX IMÁGENES DIAGNÓSTICAS | ₡75 000 |
| ACTH Endógeno CEVETT | ₡85 000 |
| Albeitar 4DX PLUS | ₡29 288 |
| ALBEITAR ÁCIDOS BILIARES | ₡40 000 |
| Albeitar Citología de Piel 1 Sitio | ₡24 602 |
| Albeitar Citología de Piel 2 Sitios | ₡28 500 |
| Albeitar Citología de Piel 3 Sitios | ₡31 500 |
| Albeitar Combo 1: Directo KOH y cultivo micológico… | ₡17 500 |

Los paquetes **no están incompletos**: hay un solo paquete, «Grooming razas Medianas», en dos
versiones (una ya no vigente), con un componente cada una, ligado, y cero vendidos. Lo que sí
hay que mirar es que su componente es un servicio, y por lo tanto probablemente uno de los 194
sin CABYS.

Asignar los 194 CABYS **no es trabajo de esta semana ni es mío**: ya está en la cola como
tarea propia («CABYS de los 197 servicios de Medicavet: propuesta por servicio para que Miguel
la revise, NO aplicar»), porque un código CABYS mal puesto es un problema con Hacienda, no un
problema de software. Para la marcha blanca **no hace falta ninguno**, si el CABYS deja de
exigirse cuando la clínica no factura.

### Anexo: el catálogo de Vetline contra el de Digital Vet

Esto no estaba en el prompt; lo pidió Miguel mientras el relevamiento corría.

**Con qué campo quedó guardado el código de Digital Vet:**

- **Productos → `inv_productos.codigo`.** Tiene dos formas: el código de barras de Digital Vet
  **sin los ceros de la izquierda** (`74198610693` donde Digital Vet trae `074198610693`), o,
  cuando Digital Vet no le dio código de barras, un código inventado `DV-<id_dv>`
  (`DV-71`). El código de barras original, cuando existe, también queda en
  `inv_presentaciones.codigo_barras`. **`inv_productos` no tiene `origen_sistema` ni
  `origen_id`**: la migración 228 se los dio a `propietarios`, `pacientes` e `inv_servicios`,
  no a los productos.
- **Servicios → `inv_servicios.origen_id` y `inv_servicios.codigo`.** Con una salvedad
  importante: **`origen_id` guarda el NOMBRE del servicio, no un código**. En 189 de los 197
  coincide carácter por carácter con `nombre`; los 8 restantes son los que se renombraron o se
  unificaron después, y ahí `origen_id` conserva el nombre viejo truncado a 60 caracteres (el
  ancho de la columna). La columna `codigo` sí tiene un código sintético, `DV-<nombre
  abreviado>-<id de Digital Vet>`, por ejemplo `DV-4RXIMAGENESD-4`.

**Productos: la coincidencia por código.**

| | |
|---|---:|
| Productos en la lista de Digital Vet | 891 |
| Productos en Vetline (`inv_productos`) | 1 409, todos activos |
| **Cruzan por código** | **891 de 891 (100 %)** |
| En Digital Vet y **no** en Vetline | **0** |
| Solo en Vetline | 518 (todos activos) |

Miguel tiene razón: **coinciden por código, no hace falta cruzar por nombre.** Mi primer
cruce dio «80 faltantes» porque no normalizó los ceros de la izquierda ni probó la forma
`DV-<id>`; corregido eso, no falta ninguno. Dejo anotado el error porque el número equivocado
estuvo a punto de entrar en este informe.

Los **518 que están solo en Vetline** no son productos que Digital Vet no tenga: todos tienen
código numérico de Digital Vet y salieron de las ventas importadas. Lo que pasa es que **el
archivo que tengo de Digital Vet es la lista de costos y existencias, no una exportación del
catálogo**: solo trae lo que Digital Vet mantiene con costo y stock. Los 518 son lo que
Digital Vet vendió sin tenerlo en esa lista. 516 de ellos no tienen CABYS ni IVA.

**Productos: precio.** Vetline guarda el precio **sin IVA**; la lista de Digital Vet trae
`precio_venta` (sin IVA) y `precio_venta_ivi` (con IVA incluido).

| | |
|---|---:|
| Coinciden con `precio_venta` (±₡1) | **875** |
| Difieren | **2** |
| Sin precio en Vetline | 14 |

Las dos diferencias, enteras:

| Código | Producto | Vetline | Digital Vet |
|---|---|---:|---:|
| 076158820302 | LIL SQUIRT PADS 30 UN | ₡7 256,64 | ₡530,97 |
| 052742818306 | SCIENCE DIET SMALL BITES ADULTO CH… | ₡13 570,80 | ₡13 535,40 |

La primera es una diferencia de 13 veces y vale la pena mirarla; la segunda son ₡35 y es
redondeo. (Igual que con los faltantes: mi primera corrida reportó «775 diferencias» porque
comparó contra el precio **con** IVA. El número real es 2.)

**Servicios: no se puede hacer el mismo cruce, y no por falta de ganas.** No hay ninguna
exportación del catálogo de servicios de Digital Vet en `datos-locales/digitalvet/` —los
archivos son clientes, mascotas, consultas, costos de productos, proveedores y los dos de
ventas—. Lo único que puedo decir de los servicios es lo que está de este lado: 197 en total
(196 activos, 1 inactivo), los 197 con `origen_sistema = 'digital_vet'`, y **los 197 con
`precio_por_revisar = true`**, que es la marca que la propia migración les puso porque su
precio salió de dividir el acumulado del período entre las unidades vendidas —un promedio que
puede incluir descuentos—. Para cruzar servicios por código haría falta que alguien exporte el
catálogo de servicios de Digital Vet. **Anotado y sigo**, como pidió Miguel.

**IVA: tampoco se puede comparar desde las ventas de diciembre.** Era el camino que Miguel
propuso, y no alcanza: las 258 líneas de cargo de las ventas importadas de diciembre tienen
**`codigo_tarifa_iva` en `NULL`, las 258**. El archivo de Digital Vet trae el total gravado y
el exento por documento, no la tarifa por línea, así que la importación no tuvo de dónde
sacarla. Lo que sí se puede medir con esas líneas es a qué ligó cada una, y el resultado es
bueno: de 258 líneas, 143 ligaron a producto, 114 a servicio y **1 quedó sin ligar** («1875
LUBRIDROP», ₡5 805,31).

---

## 8. Salida limpia

### Lo que ya existe

`deshacer()` (`migracion/ventasDiarias.ts:500`) es el molde correcto: toma todas las cuentas de
una `importacion_id`, suelta `atenciones.cuenta_id`, borra `vta_cargos` y `vta_cuentas`, y deja
la importación en estado `deshecha` con quién, cuándo y por qué. Es trazable y es completo.

Pero tiene una guarda que lo vuelve inútil para esto:

```
No se puede deshacer: alguna de esas ventas ya tiene un cobro registrado en Vetline.
Anúlelas una por una desde Caja.
```

### Y ahí se cierra el círculo

«Anúlelas una por una desde Caja» no se puede, tampoco:

- `anularCuenta` (`ventas/cuentas.ts:1036`) exige que la cuenta esté **`abierta` y con cero
  cobros** (`cuentas.ts:1001`). Una cuenta cobrada responde: «La cuenta #N ya tiene N cobro(s):
  no se anula, se hace una nota de crédito.»
- Una nota de crédito es un comprobante electrónico, y la emisión está bloqueada.

**Conclusión del punto 8: hoy una venta cobrada en la caja de Vetline no se puede deshacer en
Medicavet.** Ni con `deshacer()`, ni con `anularCuenta()`, ni con nota de crédito. Si la marcha
blanca arranca sin resolver esto, al terminar la semana lo cobrado queda.

Dos detalles más que hay que tener presentes:

- La anulación **no revierte el movimiento de inventario**. El propio código lo dice:
  `movimiento_id` queda ligado al cargo «para que una devolución sepa qué revertir», o sea que
  revertir es trabajo de la devolución, no de la anulación. Una semana de ensayos anulados
  dejaría el stock movido.
- Las cuentas no se borran nunca: `vta_cuentas.numero` es un consecutivo y un hueco en un
  consecutivo «es una pregunta sin respuesta para quien revisa» (comentario de `cuentas.ts`).
  Correcto, y por eso la salida limpia tiene que ser *marcar*, no borrar.

### Lo que haría falta

1. El mismo `proposito = 'ensayo'` del punto 1, que hace de ámbito: todo lo de la semana
   queda agrupado sin depender de fechas.
2. Un `deshacerEnsayo(desde, hasta)` con el molde de `deshacer()`: una transacción, una fila
   de auditoría con quién, cuándo, cuántas cuentas y cuánto dinero, y **reversa explícita de
   los movimientos de inventario** por `vta_cargos.movimiento_id`.
3. Respaldo de la base antes de correrlo —ya es regla de `CLAUDE.md`— y la corrida en seco
   primero, contando lo que tocaría, como se hizo con la purga.

**6 a 8 horas**, y conviene construirlo **antes** de la marcha blanca, no después: un botón de
salida que se escribe cuando ya hay que usarlo se escribe apurado.

---

## Recomendación

**Sobre el doble conteo: opción B.** No importar los días de la marcha blanca y dejar que la
caja de Vetline sea la fuente de los ingresos de esa semana. No porque sea más elegante, sino
porque la opción A pide meter un filtro en 56 módulos y **el modo en que eso falla es
invisible**: un olvido no rompe nada, solo da un número distinto, y en febrero nadie sabe cuál
de los dos era el bueno. La opción B no tiene ese modo de fallar. Y como la importación es
idempotente por número de documento, **la decisión es reversible**: si la semana sale mal, se
cargan esos días después y queda como si nunca se hubiera intentado.

Con una condición: que Fiorela **descargue igual** el archivo de Digital Vet cada día y lo
compare sin cargarlo. Eso es el punto 6, y es lo que convierte la semana en una medición en vez
de una apuesta.

### Lo que habría que construir

| # | Qué | Horas | ¿Imprescindible? |
|---|---|---:|---|
| 1 | Que el CABYS se exija **cuando la clínica factura**, no siempre (`cuentas.ts:534`) | 3 | **Sí.** Sin esto no entra ni la consulta |
| 2 | Que el cobro sepa cerrar una cuenta **sin emitir** cuando la facturación está apagada o bloqueada (`cobros.ts:274`), dejando un documento interno con su numeración propia | 8 | **Sí.** Es el punto 0 |
| 3 | Tiquete interno imprimible desde ese documento (hoy `datosDeTiquete` nace del comprobante) | 4 | **Sí.** Algo se le tiene que dar al cliente |
| 4 | Salida limpia: `proposito` + `deshacerEnsayo` + reversa de inventario + auditoría | 7 | **Sí.** Ver punto 8 |
| 5 | Ocultar crédito y abonos mientras no haya facturación | 2 | Sí, y es barato |
| 6 | Cuadre diario en la pantalla de Fiorela | 10 | No para arrancar; sí para que la semana sirva |
| 7 | Bodega por omisión y el nombre «Farmaciaa» corregido; decidir el saldo inicial | 2 | Sí |
| 8 | Decidir qué pasa con el número de autorización de la tarjeta | 1 | Sí |
| 9 | Sacar el usuario «Pasada de navegador» | 0,5 | Sí |
| | **Total imprescindible (1-5, 7-9)** | **27,5** | |
| | **Con el cuadre diario (6)** | **37,5** | |

### ¿Llega para el lunes 21?

**No, no sin frenar la cola.** Son 27,5 horas de trabajo imprescindible, y hoy es martes 15 por
la tarde: quedan cuatro ventanas de despliegue (16, 17, 18 y 19-20) que ya tienen la cola
encima. Para que la caja abra el 21 habría que parar la cola tres días enteros, y los puntos 1
a 4 tocan el corazón del cobro —el lugar donde un error se cobra en plata ajena—, así que
tampoco conviene hacerlos corriendo.

Dos salidas, y las dos son de Miguel:

- **Correr la marcha blanca una semana después**, del 28 de diciembre al 3 de enero. Da cuatro
  noches más de trabajo, cae en días de menos movimiento —lo cual es bueno para entrenar y malo
  para medir— y sigue llegando antes de enero.
- **Arrancar el 21 con un alcance recortado:** solo los puntos 1, 2, 3 y 7 (16 horas, hacen
  falta dos noches), **sin** salida limpia, y aceptando que lo cobrado esa semana se queda. Con
  la opción B eso es menos grave de lo que suena —las ventas serían las reales, no duplicados—,
  pero significa que si la semana sale mal no hay cómo retroceder.

Mi recomendación: **la primera**. El punto 4 es justamente el que permite equivocarse, y una
marcha blanca sin derecho a equivocarse no es una marcha blanca.

---

## Lo que no pude verificar

Lo digo acá y no escondido en el cuerpo:

- **El respaldo por `es_default` de la bodega** para el cargo que nace sin sesión de caja: la
  sonda no lo ejercitó (ver punto 2). Es lectura de código, no medición.
- **Qué hace `registrarMovimiento` con stock en cero**, que es el estado real de Medicavet. La
  sonda sembró 500 unidades.
- **Nada de esto se vio en el navegador.** Todo fue por módulo, por base y por la sonda. Las
  pantallas pueden estar frenando cosas antes —o dejando pasar otras— y eso no está medido.

## Cómo se midió

- Producción: cuatro lecturas en `READ ONLY`, solo conteos y catálogos, por el camino de
  siempre (`scp` → `docker cp` → `docker exec … node`). Ningún `INSERT`, `UPDATE` ni `DELETE`.
- Local: `backend/src/scripts/sonda_marcha_blanca.ts`, sin `--transpile-only`, contra una
  clínica desechable que se borra al terminar. La guarda `exigirEntornoDeDesarrollo` impide que
  corra fuera de local.
- Catálogos: cruce en local entre el volcado de producción y
  `datos-locales/digitalvet/medicavet-costos-digitalvet-2026-12-08.csv`.
