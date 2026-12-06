# V-011 — Relevamiento previo a elegir la solución

> **Qué es esto y qué no.** Es el relevamiento de solo lectura que pide el encargo antes de elegir
> la solución: las columnas `timestamp` y lo que escribe `now()` en ellas, el inventario real de
> cortes por día, y dónde podría ir el arreglo en un solo punto. **No cambia una línea de código de
> la aplicación**: lo escribió la sesión del manual (rama `manual/usuario`), cuya regla 1 es que no
> toca el código ni despliega. Está acá para que quien haga el arreglo no lo mida de nuevo.
>
> Medido el 2026-12-06 contra `vetplatform_manual` (copia del esquema de desarrollo del 2026-12-05)
> y contra el código de `integracion/2026-11-28`.

## Resumen en cuatro líneas

1. **Cambiar la zona horaria de la sesión no altera nada de lo que se guarda.** No hay ni una
   columna `timestamp without time zone` en el esquema: las 538 columnas de fecha y hora son
   `timestamptz`, que guarda un instante absoluto.
2. **El único caso que sí cambiaría de significado no existe en el código**: un literal de fecha y
   hora sin huso (`'2026-12-06 08:00'`) convertido a `timestamptz`. No hay ninguno en
   `backend/src` fuera de los guiones.
3. **El arreglo cabe en un solo punto, dos veces**: `withTenantClient` (las solicitudes) y
   `conAlcanceTenant` (los trabajos programados y los guiones), que son los dos lugares donde ya se
   fija `app.tenant_id` con alcance de transacción.
4. **La zona ya está a mano**: `req.auth.zonaHoraria` lo resuelve el middleware de autenticación
   desde `tenants.zona_horaria`. No hace falta una consulta más por solicitud.

## 1 · Las columnas de fecha y hora

| Tipo | Cuántas | Qué implica |
|---|---|---|
| `timestamp with time zone` | **538** | Guarda un instante absoluto. La zona de la sesión solo afecta cómo se **lee**, nunca lo que se **guarda** |
| `timestamp without time zone` | **0** | No hay riesgo de que el cambio corra un valor guardado |
| `date` | varias (`citas.fecha`, `cuidados_preventivos.fecha_proxima_recomendada`, `inv_lotes.vencimiento_efectivo`…) | Sin huso por definición. **Son las que se comparan contra `CURRENT_DATE`, y son las que el arreglo corrige** |
| `time without time zone` | 17 (`citas.hora_inicio`, `clinica_horario`, `personal_turnos`, franjas del CRM y de la app) | Sin huso por definición. No las toca el cambio |

### Lo que sí cambia y lo que no, comprobado

Corrido contra la base de esta sesión, dentro de una transacción:

```
literal sin huso, sesión UTC        -> 2026-12-06 08:00:00+00
literal sin huso, sesión Costa Rica -> 2026-12-06 08:00:00-06     <-- el ÚNICO caso peligroso
now() es absoluto, no depende del huso

con sesión UTC        -> current_date = 2026-12-06 , now()::date = 2026-12-06
con sesión Costa Rica -> current_date = 2026-12-05 , now()::date = 2026-12-05
AT TIME ZONE explícito no se mueve: 2026-12-05
```

O sea:

- **`now()` no cambia**: es un instante, y va a una columna `timestamptz`. Lo que se guarda es
  idéntico con cualquier zona de sesión.
- **`AT TIME ZONE 'America/Costa_Rica'` no cambia**: las 24 expresiones que ya lo escriben explícito
  siguen dando lo mismo. El arreglo no las rompe ni las duplica.
- **`CURRENT_DATE`, `now()::date`, `timestamptz::date` y `date_trunc` sí cambian** — que es
  exactamente lo que se quiere.
- **Un literal sin huso hacia `timestamptz` cambiaría de significado.** Es el caso a vigilar; hoy no
  hay ninguno en el backend. Conviene dejar un verificador que lo impida de vuelta, igual que el de
  `no-restricted-syntax` del frontend.

## 2 · Inventario de cortes por día en SQL

En `backend/src`, sin contar `scripts/`:

| Patrón | Usos |
|---|---|
| `CURRENT_DATE` | **147** |
| `date_trunc` | 42 |
| `AT TIME ZONE` (explícito, ya correcto) | 24 |
| `now()::date` | 1 |
| `CURRENT_TIMESTAMP`, `localtime`, `CURRENT_TIME` | 0 |

Los diez archivos con más usos, que son por donde conviene empezar a mirar y cubren casi todo lo
que el encargo nombra como sensible:

| Archivo | Usos | Qué toca de lo sensible |
|---|---|---|
| `crm/oportunidades.ts` | 9 | CRM y recordatorios |
| `routes/inicio.routes.ts` | 7 | **Inicio** — es donde se vio el síntoma |
| `metricas/dashboards.ts` | 6 | reportes por día |
| `jobs/notificaciones.job.ts` | 6 | **trabajos programados** y recordatorios |
| `fidelizacion/motor.ts` | 6 | paquetes y beneficios |
| `clinica/personal.ts` | 6 | turnos |
| `ventas/presupuestos.ts` | 5 | vigencia de presupuestos |
| `crm/segmentos.ts` | 5 | segmentos y campañas |
| `metricas/fichas.ts` · `metricas/diagnosticoLinea.ts` | 4 + 4 | reportes |
| `inventario/consultas.ts` · `controlados/alertas.ts` | 4 + 4 | **vencimientos** y controlados |

Las comparaciones más repetidas son contra columnas `date` puras —
`fecha = CURRENT_DATE`, `cp.fecha_proxima_recomendada < CURRENT_DATE`,
`l.vencimiento_efectivo <= CURRENT_DATE`, `p.vence_el < CURRENT_DATE`, `e.vence_en < CURRENT_DATE` —,
que es justo el caso que el arreglo endereza sin efectos de borde.

## 3 · El punto único, y por qué funciona

Hoy el alcance de la transacción se fija en dos lugares, los dos con `set_config(..., true)`, que es
**local a la transacción**:

| Dónde | Para qué | Qué pone hoy |
|---|---|---|
| `middleware/auth.ts` → `withTenantClient` | cada solicitud HTTP | `app.tenant_id`, `app.persona_id` |
| `alcanceTenant.ts` → `conAlcanceTenant` | trabajos programados, guiones, comandos | `app.tenant_id`, `app.persona_id` |

La zona se puede fijar ahí mismo, con el mismo mecanismo y la misma vida:

```sql
SELECT set_config('TimeZone', $1, true)   -- $1 = tenants.zona_horaria
```

Comprobado en la base de esta sesión:

```
dentro de la transacción -> America/Argentina/Buenos_Aires , current_date = 2026-12-06
después del COMMIT       -> Etc/UTC                        , current_date = 2026-12-06
```

Tres cosas que esto resuelve de entrada:

- **No se filtra al pool.** Con `true` el valor muere con la transacción, igual que `app.tenant_id`.
  Es la misma razón por la que aquella se escribió así, y vale igual para esta.
- **No se puede inyectar.** `SET TIME ZONE` no acepta parámetros, pero `set_config` sí: la zona
  entra como argumento, no concatenada.
- **No hace falta una consulta más.** `req.auth.zonaHoraria` ya existe: `auth.ts` lo trae en el
  mismo `SELECT` que resuelve la persona (`SELECT p.id, p.tenant_id, p.estado, t.zona_horaria…`), y
  `fecha.ts` ya lo usa del lado de TypeScript. En `conAlcanceTenant`, que recibe un `tenantId` y no
  una sesión, sí hay que leerla.

**Hay dos clínicas con zonas distintas en los datos**, así que el caso de varias zonas no es
hipotético: `America/Costa_Rica` (la de fábrica) y `America/Argentina/Buenos_Aires`.

### Lo que hay que mirar aunque no se rompa

- **`date_trunc('month'|'week', ts)` sobre `timestamptz`** (42 usos) va a correrse con la zona, que
  es lo correcto, pero **cambia números ya publicados**: un cierre de mes calculado antes y después
  del arreglo puede no dar igual para las operaciones de las últimas seis horas de cada mes. Vale la
  pena decirlo en el informe y, si algún número quedó guardado, recalcularlo.
- **Los trabajos programados** corren sin solicitud: hoy su «hoy» es el del servidor para todas las
  clínicas a la vez. Con el arreglo, cada clínica se evalúa en su zona, así que el job tiene que
  recorrer las clínicas y abrir el alcance de cada una (que es lo que `conAlcanceTenant` ya hace).
- **El frontend tiene al menos un caso equivalente** que el arreglo del SQL no alcanza: la fecha por
  omisión de **Nueva Cita** sale de `new Date().toISOString().slice(0, 10)` en `NuevaCitaModal.tsx`,
  que es la fecha UTC del navegador.

## 4 · El síntoma, para reproducirlo

A las 20:42 del sábado 5 de diciembre (02:42 UTC del 6), en la misma pantalla:

- el encabezado de **Inicio** decía **«Sábado, 5 de diciembre»** — lo calcula `fecha.ts` con la zona
  de la clínica, y está bien;
- la tarjeta **«CITAS DE HOY»** decía **1** — y la única cita de la base es la del **domingo 6 a las
  09:00**;
- **Agenda › Centro de comando** decía **0 citas hoy** al mismo tiempo.

`SHOW timezone` en la base devuelve `Etc/UTC`, y `SELECT current_date` devolvía `2026-12-06`.
