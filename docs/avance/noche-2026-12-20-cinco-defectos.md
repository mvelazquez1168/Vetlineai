# Los cinco defectos del 20 de diciembre

**Desplegado:** `f49ae41`, el 20/12/2026 a las 22:26 de Costa Rica (04:26 UTC del 21).
**Respaldo previo verificado:** `vetplatform-20261221-041913.dump` — restaurado entero en un
Postgres limpio, con 4 clínicas, 14 personas, 4 014 pacientes y 6 298 propietarios.
**Migraciones aplicadas:** 325, 326 y 327, las tres sin error.
**GitHub al día:** rama `integracion/2026-11-28`, último commit `f49ae41`, 0 pendientes.
`datos-locales/` sigue ignorado (`.gitignore:96`).

---

## 1. Lote obligatorio en medicamentos controlados — D-042 CERRADO

El lote se exige **al agregar la línea**, en `agregarCargo`, que es el punto único por donde pasan
la caja, la atención y cualquier otro camino. No al cerrar la atención: ahí el paciente ya se fue y
por eso trababa. La pantalla del cobro abre «¿De qué lote sale?» con la existencia y el
vencimiento de cada lote, **sin FEFO** —de qué lote salió un controlado no lo decide un algoritmo—.
El cierre de la atención sigue sin trabarse.

- `verificar_lote_controlado.ts` **8/8**.
- Medido en producción el 20/12: **`ctl_libro` de Medicavet está vacío** (cero asientos, así que
  cero asientos sin lote).
- **Lo que NO se verificó:** la pasada visual de este modal. El guion de navegador no logró
  disparar el buscador del catálogo del cobro —se quedó sin opciones— y se dejó ahí en vez de
  seguir insistiendo. El modal está verificado por código y su backend por el verificador.

## 2. Condición corporal con escala configurable

Medicavet mide de 1 a 5 y el sistema validaba de 1 a 9 con enteros: la condición corporal **no se
estaba registrando** (42 rechazos de «3/5», 33 de «2.5/5», 10 de «4.5»).

- Migración 325: `condicion_corporal` pasa a `NUMERIC(2,1)` y nace `condicion_corporal_escala`, con
  un CHECK que prohíbe valor sin escala. **La escala se guarda por fila a propósito**: un 3 de 5 es
  un animal en su peso y un 3 de 9 es un animal delgado, así que cambiar la política no puede
  reinterpretar el histórico.
- La clínica elige 5 o 9 en *Administración → Clínica → Políticas → Expediente*. Por omisión 9, que
  es lo que se validaba hasta ayer. **Medicavet y Medicavet Pruebas quedaron en 5** (pedido de
  Miguel, aplicado en producción el 20/12 a las 22:4x).
- Los lectores dejan de tener el «/9» escrito a mano: el PDF del examen y la línea del dictado
  muestran la escala de cada fila, y la gráfica de evolución no mezcla escalas en la misma línea.
- Al modelo del dictado se le dice la escala de la clínica en vez de pedirle que convierta.
- `verificar_condicion_corporal.ts` **36/36**.
- **En el navegador** (local, Clínica All Pets, con la escala en 5): el campo dibuja
  «Condición corporal / 5»; «3/5» se teclea y no se marca; «3,5» entra; «3/9» se marca en rojo con
  *«esta clínica mide en escala de 5 y «3/9» viene en escala de 9»*.

## 3. Factura de proveedor digitada con líneas de detalle

Tres cosas estaban rotas, y las tres se midieron leyendo el código y la base:

- `lineasParaVincular` leía las líneas del XML y hacía `.toString()` sobre un `xml_recibido` nulo:
  una factura digitada **no se podía meter al inventario**, que es el motivo principal para
  registrarla —la existencia y el costo—;
- `fact_recibidos.emisor_id` era NOT NULL contra `fact_emisores`, y en producción **esa tabla está
  vacía**: Medicavet, con la facturación electrónica apagada, no podía digitar ni una;
- toda la familia de rutas vivía detrás de `requiereModulo("facturacion")` —apagado en Medicavet,
  con `inventario` habilitado, confirmado en producción—, así que respondía 403 y la entrada del
  menú ni aparecía.

Lo que hay ahora: migración 326 con `fact_recibidos_lineas` (tipo, descripción, cantidad, precio,
tarifa de IVA y el cruce con el catálogo); **el total y el IVA se calculan de las líneas** con la
misma `fact_cat_tarifa_iva` de las ventas; el «Tipo» ya no viene con «01» marcado; al conciliar,
**las líneas del XML mandan** y las digitadas quedan marcadas, no borradas —con ellas se movió el
inventario—; y la familia de rutas salió de la puerta del módulo, con permiso `inventario.comprar`.

- `verificar_factura_proveedor_lineas.ts` **26/26**, incluida la existencia subiendo a 40 unidades y
  el costo del lote desde una factura digitada sin XML.
- `verificar_comprobante_digitado.ts` **21/21**, `verificar_compras_completas.ts` **43/43**.
- **En el navegador**: el modal pide el detalle por líneas con su tipo, «Tipo de documento» abre sin
  marcar, y con 2 × ₡2 500 al 13 % muestra *Subtotal ₡5 000,00 · IVA ₡650,00 · Total ₡5 650,00*.

## 4. Gastos recurrentes

La lista editable, pausable y borrable y el generador re-apretable ya estaban del 18/12. Faltaba lo
que el prompt pide primero: **la opción al registrar el gasto**. Hasta hoy eran dos tareas en dos
lugares, y por eso en producción no hay ni un recurrente cargado.

- `registrarGasto` acepta `repetir: {frecuencia}`, crea el recurrente ANTES del gasto y los liga por
  `fin_gastos.recurrente_id`: así «Generar los recurrentes del mes» ve el mes cubierto y **no crea
  un segundo estimado de lo que ya se pagó**.
- El día y el mes ancla salen de la **fecha del gasto** —una póliza anual pagada en marzo se ancla
  en marzo— y eso lo resuelve el servidor: dos copias de una regla de calendario terminan diciendo
  meses distintos.
- `verificar_gastos_recurrentes.ts` **36/36** (eran 28).
- **En el navegador**: *Finanzas → Gastos → Registrar un gasto* trae «Repetir: este gasto vuelve
  todos los meses», con cada cuánto y el aviso de que no se va a duplicar.

## 5. Costo congelado en cada venta — D-045 CERRADO

El costo de una línea vendida no se guardaba: se **recalculaba** en cada reporte, y sin movimiento
de inventario salía de `inv_productos.costo_referencia`, que es el costo de hoy. Actualizar la lista
de costos —lo que va a pasar en enero con las compras— **cambiaba solo el margen de todas las ventas
pasadas**. Es también el motivo por el que nadie podía cargar costos de referencia en Medicavet.

- Migración 327: `vta_cargos.costo_congelado` (el costo directo total de la línea, sin comisión), su
  `origen` —movimiento, referencia o receta— y cuándo se congeló. Dos CHECK: el origen es uno de los
  tres, y un costo sin origen no se guarda, porque no se podría distinguir un costo real de una
  estimación.
- `agregarCargo` lo resuelve antes del INSERT con `costoParaCongelar`. Un movimiento sin costo no
  congela un cero: cae al siguiente respaldo.
- `COSTO_DIRECTO`, `COSTO_ES_ESTIMADO` y `SIN_COSTO` —las tres expresiones que usan rentabilidad,
  Pareto, matriz, erosión, CRM, fidelización y las exportaciones— leen el congelado. La serie de
  estacionalidad también.
- **Sin carga hacia atrás**: las líneas anteriores quedan «sin costo cargado», que es lo que son.
- `verificar_costo_congelado.ts` **14/14**, con la aserción que importa: se vende, se sube el costo
  de referencia de ₡1 000 a ₡4 500 y el costo de las ventas pasadas sigue en ₡4 400 —y la venta de
  hoy sí usa ₡4 500—.

**Dos cosas que casi se rompen, y las atraparon verificadores viejos:** una línea escrita a mano no
tiene nada que costar y no puede contar como «sin costo» (`verificar_ficha_cliente_23`), y la serie
de estacionalidad cuenta «sin costo» **solo** los cargos de inventario, no los servicios sin receta
(`verificar_estacionalidad_13b`). Las dos quedaron con el criterio que ya tenían.

---

## Lo que falla y es ANTERIOR a esta noche

Comprobado corriendo cada uno contra el commit anterior con el árbol limpio:

| Verificador | Antes | Ahora | Qué es |
|---|---|---|---|
| `verificar_complemento_08b_09b` | corta en B2 | igual | **D-048**, nuevo en la bitácora: `ON CONFLICT` que no encuentra su índice parcial, que sí existe |
| `verificar_crm_14` | 16 fallos | 16 fallos | sin tocar |
| `verificar_ficha_cliente_23` | 2 fallos + corte | 2 fallos + corte | el corte es `vta_cuentas_anulada_con_motivo` |
| `verificar_estacionalidad_13b` | 1 fallo | 1 fallo | «Ingresos del 12 da cero» |

## Decisiones que tomé sin preguntar, y por qué

1. **La familia de facturas de proveedor salió de la puerta del módulo de facturación** en vez de
   crear un router nuevo: es el mismo precedente que `GET /clientes?q=` en diciembre, y recibir del
   proveedor no es emitir comprobantes. Lo que sigue detrás de la puerta: subir el XML, el mensaje
   receptor y la conciliación.
2. **El costo congelado guarda el total de la línea, no el unitario**: el costo del movimiento viene
   en unidades base y el de referencia en unidades del cargo; convertir en cada lectura es la clase
   de cuenta repetida que termina dando dos números.
3. **La comisión no se congela**: se aprueba después de la venta, y congelarla sería congelar un
   dato que todavía no existe. Se sigue sumando aparte desde su liquidación aprobada.
4. **La pasada de navegador fue en local** (Clínica All Pets, usuario desechable creado y borrado
   por `usuario_para_navegador.ts`), no en producción. El código es el mismo que se desplegó. Para
   poder crear el médico desechable hubo que subir el cupo de la suscripción local a 12 y activarla:
   **es un dato de desarrollo**, producción no se tocó.

## Lo que queda para la próxima

- La pasada visual del modal del lote del controlado (punto 1).
- D-022, después `plantillas-por-tipo-de-atencion-2026-12-20.md`, después
  `rentabilidad-y-costos-de-servicios-2026-12-20.md`.
- D-048, con su criterio de cierre escrito.
