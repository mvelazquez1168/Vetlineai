# D-018: los diecisiete verificadores que preguntaban por el día en UTC

**Fecha:** 7 de diciembre de 2026
**Rama:** `integracion/2026-11-28`
**Alcance:** el punto 4 del plan de la noche. D-018 queda **cerrado**: los diecisiete revisados,
la lista de excepciones borrada y `dia-de-la-clinica` sin ningún nombre declarado.

---

## 1. Por qué existía

El 6 y el 7 de diciembre el mismo defecto apareció tres veces, y las tres **en un verificador, no
en el producto**:

- `comparte-y-gana` e `instagram-follow` creaban el reto con la fecha UTC mientras el producto lo
  buscaba con la de la clínica. Costó dos días de buscar una causa que no estaba en el producto
  (D-015).
- `whatsapp-asistido` pedía las métricas del día de UTC mientras `metricasDeEnvios` contaba con el
  de la clínica: a las 18:50 de Costa Rica daban todas cero.

La sección 3 de `verificar_dia_de_la_clinica` no los veía porque salta `src/scripts` a propósito.
Se agregó una sección 4 con un **trinquete** de diecisiete nombres —garantizaba que no entrara uno
nuevo, no que los viejos estuvieran bien— y se anotó el repaso como D-018. Esto es ese repaso.

---

## 2. El resultado: dieciséis de diecisiete tenían el defecto

No era una lista de falsos positivos. **Dieciséis preguntaban por un día para compararlo contra
datos que el producto fecha en la zona de la clínica**, que es exactamente la forma que ya había
costado dos días.

| Archivo | Qué comparaba contra el día de UTC |
|---|---|
| `demo_fidelizacion` (×3) | el vencimiento de tareas de CRM que después se leen como «vence hoy» |
| `verificar_aprobacion_campanas` | el `desde` de la campaña — la forma exacta de D-015 |
| `verificar_asesor_16b` | el horizonte de la iniciativa |
| `verificar_crm` (×3) | la fecha de tres citas |
| `verificar_dashboards_12` | el `hasta` del período de cargos fugados |
| `verificar_fsm_y_origen_receta` (×2) | la fecha de dos citas |
| `verificar_inventario_compras` | el tope del rango de consumo de un producto |
| `verificar_migracion_dv` | el `creado_en::date` del cliente sin fecha de ingreso |
| `verificar_migracion_dv_etapa2` | `fecha_proxima_recomendada >= hoy` |
| `verificar_referidos_y_reservas` | `costoDeBeneficios({desde: hoy, hasta: hoy})` |
| `verificar_ventas_caja` | el rango de los cinco reportes |
| `verificar_ventas_diarias` | «hoy no cuenta» contra los días que devuelve el producto |
| `verificar_vincular_atencion_anterior` | la fecha de la cita |
| `verificar_vinculo_caso_cita` | la fecha de las citas del escenario |

Los dieciséis pasaron a `hoyEnLaClinica(pool, tenantId)`, que lee la zona de la clínica de la base
—la misma que usa el producto— en vez de calcular en JavaScript.

**El que no:** `verificar_revision_2026_11_27` tiene `const diaUtc = () => …` y su trabajo es
justamente demostrar que el producto **no** usa el día de UTC. Cambiarlo por `hoyEnLaClinica`
haría que la prueba comparara el día de la clínica contra sí mismo y pasara siempre. Se quedó, con
la marca que lo declara.

### El hermano que el patrón no veía

Tres de esos archivos tenían además `new Date(Date.now() - N * 86400000).toISOString()`, que es
«N días antes de hoy **en UTC**». Mezclado con un extremo que sí salía de la clínica, el rango no
era de ninguna de las dos zonas. Ahora sale de **`diasDesde(dia, n)`** (`fecha.ts`), que corre un
día ya resuelto en vez de un instante, y usa el mediodía para que un cambio de horario de verano
no lo tire al día de al lado.

---

## 3. Tres cambios en el detector

### 3.1 Se borró la lista; la excepción es local

`YA_ESTABAN` tenía diecisiete nombres y ya no existe. Quien necesite el día de UTC a propósito lo
escribe al lado del código:

```ts
// dia-utc-a-proposito: es el valor INCORRECTO, a contrastar contra el de la clínica.
const diaUtc = () => new Date().toISOString().slice(0, 10);
```

Una lista central envejece sin que nadie la mire —esta llegó a diecisiete—; un comentario al lado
lo lee el que está cambiando esa línea.

### 3.2 Se mira el código, no la prosa

Los comentarios se quitan antes de buscar. Sin eso, los dos archivos que **ya se habían
arreglado** seguían saliendo marcados, porque explican en un comentario cuál era la forma mala: la
única manera de ponerlos en verde habría sido **dejar de explicarla**. Un detector que castiga la
documentación termina borrándola.

Por lo mismo, el detector ya no se excluye a sí mismo: nombra el patrón en su documentación y eso
ahora no cuenta. El `//` de `http://` queda a salvo, para no borrar lo que venga después en esa
línea.

### 3.3 El detector se prueba a sí mismo

Una aserción le pone un caso delante y comprueba que lo encuentra. **Un detector que dejó de
detectar se ve exactamente igual que un repositorio limpio**, y esa es la falla que nadie nota.

---

## 4. Qué se comprobó, y cómo se evitó atribuirse fallas ajenas

Cada verificador tocado se corrió **dos veces**: con el cambio y con su versión de `HEAD`. Sin
eso, cualquier rojo preexistente habría parecido obra de esta tanda.

**En verde después del cambio:** `verificar_migracion_dv` (63/63),
`verificar_migracion_dv_etapa2` (62/62), `verificar_ventas_diarias` (30/30),
`verificar_aprobacion_campanas` (13), `verificar_dashboards_12`, `verificar_inventario_compras`,
`verificar_vincular_atencion_anterior` (13/13), `verificar_vinculo_caso_cita`,
`verificar_revision_2026_11_27`, y `dia-de-la-clinica` (9/9).

**En rojo igual antes y después** —medido, no supuesto—: `verificar_crm`,
`verificar_referidos_y_reservas`, `verificar_asesor_16b`, `verificar_ventas_caja` y
`verificar_fsm_y_origen_receta`. Los cinco fallan idéntico con la versión de `HEAD`, así que no
son de acá. Lo que tienen en común es que **ninguno está en `antes-del-despliegue`**: un
verificador que nadie corre no protege nada y mientras tanto se pudre. Queda anotado como
**D-020** con su criterio de cierre.

**Lo que no se corrió:** `demo_fidelizacion` no es un verificador sino un sembrador de datos de
demostración; correrlo habría escrito en la clínica de demostración sin que nadie lo pidiera. Su
cambio está cubierto por `tsc` y es de la misma forma que los otros quince.

---

## 5. Lo que queda, y no se amplió en silencio

El patrón de D-018 es `new Date().toISOString().slice(0, 10)` — «hoy en UTC». Hay **una familia
más grande** en `src/scripts`: unos treinta sitios con `new Date(<algo>).toISOString().slice(0,
10)` (fechas relativas, fechas de una fila, fechas fabricadas para una prueba). Algunas son
correctas —cuando el instante ya viene con su zona— y otras probablemente no.

**No se tocaron**, porque el criterio de cierre de D-018 era otro y ampliar el alcance sin decirlo
habría dejado un trabajo a medias disfrazado de completo. Queda señalado acá para que se decida si
merece su propio repaso.

---

Ningún correo ni aviso sale por estos cambios.
