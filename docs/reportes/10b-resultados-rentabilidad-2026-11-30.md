# 10b — Resultados, rentabilidad y simulador

Rama `integracion/2026-11-28`. Migración **189**. Verificador
`backend/src/scripts/verificar_resultados_10b.ts`: **103/103**, sin `--transpile-only`.

---

## 0. Relevamiento: lo que ya existía y se reusó

| Lo que el prompt necesita | Dónde estaba | Qué se hizo |
|---|---|---|
| Diccionario de métricas | `metricas/diccionario.ts` (12) | **Se corrigió el costo del margen** y se usa como única fuente de ingresos y margen por línea |
| Costo de los productos | `inv_movimientos.costo_unitario` vía `vta_cargos.movimiento_id` (06) | Reusado |
| Receta de insumos de los servicios | `inv_servicio_insumos` (06) | **Se empezó a usar para el costo**: antes solo descargaba stock |
| Gastos con línea, recurrentes, por pagar y por cobrar | `fin_gastos`, `fin_gastos_recurrentes`, `fin_cuentas_pagar`, `cobranza.ts` (10a) | Reusado |
| Comisiones liquidadas | `com_liquidaciones` / `com_liquidacion_lineas` (11) | **Se empezaron a contar como costo directo** |
| Horarios y salas | `clinica_horario`, `salas` (04) | Reusados para la capacidad y el reparto por horas |
| Descuentos con motivo y autorización | `vta_cargos.descuento*`, `vta_motivos_descuento` (08b) | Reusado |
| Campañas con venta atribuida | `crm_campanas`, `crm_campana_destinatarios` (14) | Reusado |
| Comprobantes emitidos y recibidos con su IVA | `fact_comprobantes`, `fact_linea_impuestos`, `fact_recibidos` (09a/09b) | Reusado |
| Arrastre medido entre líneas | `analisis_arrastre` (13) | Reusado por el simulador, como supuesto apagable |
| Política de margen mínimo | `politicas.margen.minimo` (04) | Reusada por la alerta de erosión |
| Tipo de cambio | `vta_tipos_cambio` + `tipoCambioDelDia()` (08/10a) | Reusado |

**Lo que NO existía y hubo que crear** (migración 189): el criterio de reparto, el costo por minuto
de rol y sala, el presupuesto anual con versiones, los escenarios guardados y la marca de «erosión
ya revisada». Nada más: ninguna tabla de ingresos, de costos ni de márgenes —finanzas consolida, no
recaptura (guía §8.2)—.

---

## 1. Tres defectos reales, y el primero no era del 10b

### D1 · El margen del diccionario del 12 contaba solo el producto

`porLineaDeNegocio` y `topDeItems` calculaban el costo como
`sum(m.cantidad_base * m.costo_unitario)` sobre el movimiento ligado al cargo. Eso deja afuera dos
costos que **sí existen en la base**:

- **los insumos de un servicio**, que se descargan como movimientos de la atención
  (`inv_movimientos.tipo = 'atencion'`) y **no quedan ligados al cargo del servicio**;
- **la comisión** del médico, que vive en `com_liquidacion_lineas`.

Consecuencia medida: una castración de ₡60 000 cuya receta consume ₡4 000 de insumos aparecía con
**100 % de margen** —exactamente lo que la guía §8.3 prohíbe—, y el dashboard del 12 la mostraba
como el ítem más rentable de la clínica.

Corregido en `finanzas/costos.ts`, con **una sola definición** de costo directo en tres componentes,
que ahora usan el diccionario, el estado de resultados, la rentabilidad y el simulador. El
diccionario declara el cambio en su `formula`, su `fuente` y su `imputacion`.

**El verificador falla contra el defecto**: revertida la definición a «solo producto», 7 de las 103
aserciones fallan, entre ellas «la cirugía tiene costo ₡8 000» y «la lista de sin costo tiene los dos
casos».

### D2 · La tarjeta del margen declaraba un drill-down que no existía

`METRICAS.margen.drillDown` decía «los cargos con su ingreso, su costo y su margen» y en `LISTAS` no
había ninguna entrada `margen`. La tarjeta no llevaba a ninguna parte y el aviso «hay N ítems sin
costo» no tenía dónde terminar. Construida, con el mismo `FROM`/`WHERE` del total: el verificador
comprueba que **la suma de la lista sea el número de la tarjeta**.

### D3 · Los gastos en dólares se sumaban como colones

`fin_gastos` guarda `moneda` y el 10a sumaba `monto` sin mirarla: un gasto de US$ 300 entraba como
₡300. Corregido con `tipoCambioDelDia()` en el estado de resultados, el punto de equilibrio, el
presupuesto y el simulador. Si no hay tipo de cambio cargado la conversión es 1 y **la salvedad lo
dice**, en vez de disimularlo.

### Un cuarto, mío, encontrado corriendo

`puntoDeEquilibrio` usaba `$4` para el tipo de cambio y pasaba tres parámetros: 500 de `bind
message supplies 3 parameters, but prepared statement requires 4`. Lo encontró el verificador en la
§8, no la lectura del código.

---

## 2. Lo que se agregó al diccionario del 12

| Clave | Qué cambió |
|---|---|
| `margen` | Fórmula, fuente e imputación: el costo directo son **tres** componentes, y el insumo de una receta se valora al **último costo conocido** (costo de reposición) porque la receta no dice de qué lote salió |
| `margen` (función) | `margen(db, tenant, periodo)` devuelve `{ total, sinCosto }`: el total de la tarjeta y cuántos ítems quedaron sin costo |
| `margen` (lista) | `listaDeMargen` + entrada en `LISTAS`, detrás de `catalogo.ver_costos` |

Nada más se agregó: las cifras del 10b —resultado operativo, punto de equilibrio, erosión— **no son
métricas del tablero**, son vistas de un período con su propio permiso, y meterlas al diccionario
habría obligado a que cada dashboard supiera mostrarlas.

---

## 3. Pantallas nuevas, con su camino de clics

Una sola ruta, `/finanzas/gestion`, con seis pestañas en la URL. Entrada de menú propia:
**Comercial › Resultados y rentabilidad**.

| Pestaña | Camino | Permiso |
|---|---|---|
| Resultados | Finanzas › Resultados y rentabilidad › Resultados | `finanzas.resultados.ver` |
| Rentabilidad | …› Rentabilidad (5 secciones) | `finanzas.rentabilidad.ver` + `catalogo.ver_costos` |
| Flujo de caja | …› Flujo de caja | `finanzas.resultados.ver` |
| Presupuesto | …› Presupuesto | ver: `finanzas.resultados.ver`; cargar: `finanzas.presupuesto.editar` |
| IVA del período | …› IVA del período | `finanzas.resultados.ver` |
| Simulador | …› Simulador | `finanzas.simulador.usar` |

Dos modales: **Criterio del reparto** (pide además `clinica.configurar`) y **Cargar un presupuesto**.
El drill-down del estado abre un tercer modal con la lista de cargos o de gastos.

**Entrada propia y no una séptima pestaña de Finanzas**: son otras preguntas y otro permiso, y el
10a entero está detrás de `finanzas.ver`. Por lo mismo el router del backend es
`/api/resultados` y no `/api/finanzas/...`: montarlo adentro habría obligado a tener los dos
permisos para ver un margen.

---

## 4. Decisiones que vale la pena poder discutir

1. **El reparto de gastos generales no toca ningún margen.** Se calcula aparte, con el criterio
   escrito y el peso de cada línea a la vista. El verificador corre los tres criterios y comprueba
   las dos caras: ningún margen se mueve, y el resultado después del reparto **sí** cambia.
2. **Si el criterio elegido no se puede aplicar, se reparte por ingresos y la pantalla lo dice.**
   Dejar el reparto en cero mostraría cada línea con su resultado completo, como si el alquiler no
   existiera.
3. **El tiempo de personal y de sala NO entra en el margen de contribución.** Es un supuesto que la
   clínica configura (`fin_costo_minuto`), no un desembolso asentado. Entra aparte, en el «costo
   real del servicio». Mezclarlos haría que el margen de la clínica cambiara cada vez que alguien
   edita un supuesto.
4. **El costo de sala que se aplica es el promedio de las salas con costo.** El servicio no dice en
   qué sala se hace, y elegir la más cara o la más barata sería inventar el dato.
5. **El costo por minuto tiene vigencia.** Cuando sube un salario, los meses anteriores siguen
   calculándose con el costo que regía: si no, el margen histórico de una cirugía cambiaría con cada
   aumento y la tendencia dejaría de significar nada.
6. **Los cortes de la matriz son medianas, no promedios**, y **un ítem sin costo no se clasifica**.
7. **Las liquidaciones de comisión en borrador no son costo.** Todavía nadie se comprometió a
   pagarlas; contarlas haría que el margen de un mes cambiara cuando alguien abre un borrador y lo
   descarta.
8. **El simulador es una función pura**, con el orden de las palancas **fijado en el contrato**:
   mezcla, volumen, precio, costo variable, fijos, arrastre. «+10 % de volumen» y «mover el 20 % de
   A a B» no conmutan.
9. **El precio no mueve el volumen.** La elasticidad no está medida y suponerla sería inventar el
   número más importante del escenario; si la clínica espera vender menos, lo pone con otra palanca
   y el supuesto queda escrito y visible.
10. **Un escenario guarda la pregunta, no la respuesta.** `base` y `palancas` se guardan y el
    resultado se recalcula al abrirlo.
11. **El presupuesto de gestión se llama `fin_presupuestos`** porque `vta_presupuestos` ya existe y
    es la **cotización al cliente** del 08. Dos cosas distintas con la misma palabra en español.
12. **El CSV del presupuesto es todo o nada.** Importar «las que se pudieron» deja un presupuesto a
    medias que parece completo.
13. **No se agregó una biblioteca de Excel al backend.** El presupuesto se pega como CSV —lo que sale
    de «Guardar como» del propio Excel—, y se aceptan la coma y el punto y coma y el formato
    «₡20.000». Traer un lector de `.xlsx` binario para cuatro columnas sería cargar un formato entero
    con sus macros y sus hojas.

---

## 5. El dato que falta: el sistema no guarda el saldo del banco

La §3 del prompt dice «Saldo inicial: el efectivo y los bancos que registre el cierre diario del
10a». **El cierre diario no registra un saldo de bancos**: registra el efectivo del día, los
depósitos y las conciliaciones, y `fin_cuentas_banco` tiene el nombre y la terminación de cada
cuenta y **ninguna columna de saldo**. No hay libro de tesorería en el sistema.

No se inventó la columna. Lo que hace la proyección:

1. **deriva** la posición acumulada de los flujos registrados (cobros − pagos − gastos de contado),
   correcta como variación y arrancando en cero el día que la clínica empezó a usar el sistema;
2. **deja escribir el saldo real** en la pantalla, que la dueña mira en la app del banco en diez
   segundos;
3. **dice cuál de los dos usó**, en la respuesta y en la pantalla.

Un saldo inicial equivocado no corre la curva: **la corre entera**, y con ella la semana de la
alerta, que es lo único que esa pantalla existe para decir. Por eso se declara y no se esconde.

**Si el requisito está mal** —y puede estarlo—, la alternativa es un libro de tesorería de verdad:
una tabla de movimientos de caja y banco con su saldo, alimentada por los cobros, los pagos, los
depósitos y los ajustes. Es un módulo, no un campo, y no estaba en el alcance del 10b.

---

## 6. El IVA: qué se confirmó en la fuente oficial y qué no

Consultado en **hacienda.go.cr** el 30 de noviembre de 2026:

| Confirmado | Fuente |
|---|---|
| El IVA del régimen general se declara con el **formulario 150 (IVA01)**, **mensual** | «Nueva codificación de declaraciones en TRIBU-CR» (PJ, PF y consolidado) |
| El régimen agropecuario usa el **151 (IVA02)**, cuatrimestral | la misma |
| Con TRIBU-CR (6 de octubre de 2025, en reemplazo de ATV) **el D-104 dejó de ser el formulario vigente** | la misma |
| Al formulario 150 se le agregaron secciones para **liquidar créditos fiscales con la regla de proporcionalidad**, y una sección V con los datos del profesional que elabora la declaración | resolución MH-DGT-RES-0033-2025, «Actualización de anexos del IVA» |

**No se pudo confirmar la numeración exacta de las casillas**: los PDF oficiales que la traen no son
extraíbles como texto desde este entorno, y TRIBU-CR exige sesión de contribuyente.

Por eso el resumen **no dice «casilla 23»**: usa los nombres de lo que suma —IVA de ventas por
tarifa, IVA acreditable de compras, diferencia estimada— y el traslado lo hace el contador. Inventar
números de casilla sería peor que no tenerlos: el contador confiaría en un mapeo que nadie verificó
y el error aparecería en una declaración presentada.

La pantalla nombra el **formulario 150** en sus advertencias, para que nadie siga buscando el D-104.

---

## 7. Migraciones

**189_resultados_rentabilidad_simulador.sql.** Seis tablas, todas de tenant, todas con
`ENABLE` + `FORCE ROW LEVEL SECURITY`, su política por `app.tenant_id` y `ON DELETE CASCADE`
`DEFERRABLE INITIALLY DEFERRED` (D-006):

| Tabla | Qué guarda |
|---|---|
| `fin_reparto` | El criterio de reparto y si está activo. Una fila por clínica |
| `fin_reparto_metros` | Los metros de cada línea, para el criterio por metros |
| `fin_costo_minuto` | El costo por minuto de un rol o una sala, con vigencia |
| `fin_presupuestos` | Las versiones del presupuesto anual; índice parcial único por `(tenant, año) WHERE vigente` |
| `fin_presupuesto_lineas` | Mes × línea × tipo; **índice parcial** adicional para que la fila «toda la clínica» (`linea_negocio IS NULL`) no se pueda duplicar, porque en Postgres dos NULL no son iguales y el UNIQUE no alcanza |
| `fin_escenarios` | Los escenarios guardados del simulador |
| `fin_erosion_atendida` | Que alguien ya miró una alerta, **con el costo que vio** |

Más cuatro permisos (`finanzas.resultados.ver`, `.rentabilidad.ver`, `.presupuesto.editar`,
`.simulador.usar`) y tres políticas (`flujo.saldo_minimo`, `flujo.semanas`,
`flujo.semanas_promedio`).

---

## 8. Verificación

### `verificar_resultados_10b.ts` — 103/103

Fixture con números redondos calculables a mano: alimento 1 000→1 500, vacuna 2 000→5 000, un
producto importado **con costo cero**, una castración con receta de insumos, una consulta **sin
receta**, una segunda compra más cara sin ajuste de precio, gastos directos y generales, una factura
y una nota de crédito, una cuenta por pagar y un gasto recurrente.

Las ocho aserciones que el prompt pide, todas verdes:

| Aserción del prompt | Resultado |
|---|---|
| La suma de los márgenes por línea = el margen del diccionario del 12 | ₡238 400 = ₡238 400 |
| Un producto con costo 0 aparece «sin costo» y no con 100 % de margen | marcado, y contado aparte (2 ítems) |
| Cambiar el criterio de reparto no cambia ningún margen de contribución | los 3 criterios, ningún margen se movió; el resultado sí |
| Una compra más cara sin ajuste de precio dispara la erosión | «el costo subió 30 %» |
| El simulador sin palancas devuelve exactamente la base | idéntico en ingresos, margen y resultado |
| «Castraciones −10 %» baja el resultado exactamente el 10 % de su margen | −₡11 200 |
| El punto de equilibrio puesto como volumen da resultado cero | ₡208 sobre ₡134 094 (±0,5 %, por el redondeo del volumen a dos decimales) |
| El IVA de ventas = comprobantes − notas de crédito | ₡13 000 − ₡1 300 = ₡11 700 |

Y las que aparecieron construyendo: la lista del margen suma la tarjeta; el reparto distribuye los
₡100 000 completos sin perder ni inventar; el costo real de la castración es ₡4 000 + 60 × ₡100 +
60 × ₡50 = ₡13 000; un rol inventado se rechaza con su motivo; un servicio que cuesta más de lo que
cobra sale con margen **negativo**; la planilla del día 15 cae en la semana del 9 porque **el 15 de
junio de 2025 fue domingo**; el tornado es determinista y ordenado; la pregunta inversa redondea
hacia arriba y devuelve `null` cuando el ítem no deja margen; el precio que calcula la pregunta
inversa, puesto como palanca, llega al resultado pedido; y el aislamiento entre clínicas.

### El verificador falla contra el defecto que dice detectar

Revertido `COSTO_DIRECTO` a «solo el producto», **7 aserciones fallan**, empezando por el costo de
la cirugía y el conteo de ítems sin costo. Medido, no afirmado.

### Lo demás

- `npm run antes-del-despliegue`: **Todo OK**, con los cuatro permisos nuevos agregados a la matriz
  de `verificar_acceso_por_rol.ts` — que corre por HTTP con usuarios reales de Keycloak: el contador
  entra al estado de resultados y al IVA (200) y **no** al simulador (403).
- Frontend `npm run build`: ESLint sin errores, los seis verificadores de pantalla en verde
  (incluidos «toda KpiCard declara su color» y «nunca se pierden datos al salir») y `vite build`
  completo.
- Manual cargado: **45 páginas, 352 secciones**.

---

## 9. Páginas de manual

| Página | De qué trata |
|---|---|
| `resultados-y-rentabilidad.md` | Costo directo y margen explicados desde cero, el reparto, los cuadrantes, la erosión; el ejemplo numérico es el del verificador |
| `flujo-presupuesto-y-iva.md` | La semana de la alerta, por qué hay que escribir el saldo, el CSV del presupuesto, el semáforo y qué **no** hace el resumen de IVA |
| `simulador-de-escenarios.md` | Las seis palancas, el orden fijo, lo que el simulador no hace y la pregunta inversa del médico nuevo |

---

## 10. Documentado y no construido

1. **El libro de tesorería** (§5 de este informe). Es lo que haría del saldo inicial un dato y no
   una entrada manual.
2. **El cruce de la §8c del 15a** —quejas de espera contra ocupación real de la agenda, y precio
   contra ticket— sigue pendiente; ahora tiene de dónde sacar el ticket por segmento, y se cierra
   cuando el 16b consuma los dos.
3. **El costo de los beneficios de fidelización** sigue sin medirse: la caja no los marca al cobrar.
   Viaja como `null` y la pantalla del 15a dice «no se mide todavía».
4. **La proporcionalidad del IVA** no se calcula, y es deliberado: es una sección propia del
   formulario 150 con reglas anuales.
5. **El margen de una campaña es estimado**: la venta atribuida del 14 es un monto por cliente, no
   la lista de cargos, así que su costo exacto no es reconstruible. Se aplica el margen porcentual
   de la clínica en el período y la salvedad lo declara.
6. **`sobreTopePct` por persona** queda en `null`: los topes de descuento por rol existen
   (`vta_topes_descuento`) y cruzarlos con lo aplicado es otra pregunta —auditoría de descuentos—,
   del 11.

---

## 11. Pendientes de Miguel

- **Toda la pasada visual.** No hay navegador en este entorno: lo de arriba son verificadores, el
  `build` real, llamadas al backend levantado y consultas a la base. Falta ver con los ojos el
  estado de resultados con el reparto encendido y apagado, entrar a un cuadrante, correr el
  escenario del alimento y las vacunas, y cargar un presupuesto desde un Excel de verdad.
- **Cargar el costo por minuto** de la clínica real: sin él, el «costo real del servicio» solo tiene
  los insumos y la pantalla lo dice.
- **Decidir si el libro de tesorería entra en el alcance**, o si el saldo escrito a mano alcanza.
