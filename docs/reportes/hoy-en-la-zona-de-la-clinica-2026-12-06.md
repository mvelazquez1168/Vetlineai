# El «hoy» en la zona de la clínica, el marco para todos, y un respaldo que se puede restaurar

**6 de diciembre de 2026.** Rama `integracion/2026-11-28`. Migraciones **259** y **260**.

Tres defectos que encontraron otras dos sesiones: V-011 y V-010 (la del manual) y H1 (la de sedes).

---

# V-011 · El «hoy» de la base estaba en UTC

## El síntoma, que es lo que hay que poder contarle a la clínica

A las 20:42 del sábado 5 de diciembre, la misma pantalla decía dos cosas a la vez:

- el encabezado de Inicio: **«Sábado, 5 de diciembre»** — lo calcula TypeScript con la zona de la
  clínica, y estaba bien;
- la tarjeta **«CITAS DE HOY: 1»** — y la única cita era la del **domingo 6**.

Dos relojes en la misma pantalla. El servidor corre en `Etc/UTC`, así que después de las 18:00 de
Costa Rica `CURRENT_DATE` ya decía mañana.

## Qué cambió

La zona de la clínica se fija **en la transacción**, junto con `app.tenant_id`, en los dos únicos
lugares donde el alcance se abre:

| Dónde | Para qué | Qué se agregó |
|---|---|---|
| `middleware/auth.ts` → `withTenantClient` | cada solicitud HTTP | `set_config('TimeZone', req.auth.zonaHoraria, true)` |
| `alcanceTenant.ts` → `conAlcanceTenant` | trabajos programados, guiones, transacciones cortas | lo mismo, leyendo la zona con `zonaDeLaClinica()` |

**Tres propiedades, las tres comprobadas contra la base:**

- **No mueve nada de lo guardado.** Las 538 columnas de fecha y hora del esquema son `timestamptz`:
  guardan un instante absoluto y la zona de la sesión solo cambia cómo se leen. No hay ni una
  `timestamp without time zone`.
- **No se escapa al pool.** `set_config(..., true)` muere con la transacción. El verificador lo
  comprueba tomando una conexión del pool después y leyendo su `TimeZone`: `Etc/UTC`.
- **Cada clínica ve su día.** Hay dos zonas en los datos y no es hipotético: `America/Costa_Rica` y
  `America/Argentina/Buenos_Aires`.

No se tocó ninguna de las **147** consultas con `CURRENT_DATE`, ni las 42 con `date_trunc`, ni las
24 que ya escriben `AT TIME ZONE` explícito. Un arreglo que dependiera de que cada consulta se
acuerde de algo ya nacería roto; es el mismo argumento por el que `app.tenant_id` vive ahí.

## Lo que esto cambia y conviene saber

- **`date_trunc('month'|'week', …)` sobre `timestamptz`** ahora corre con la zona, que es lo
  correcto, pero **un cierre de mes calculado antes y después del arreglo puede no dar igual** para
  lo que pasó en las últimas seis horas de cada mes. Si algún número quedó guardado, hay que
  recalcularlo. En Medicavet la serie y la estacionalidad **se recalcularon** en la misma jornada
  (punto 29), así que están en la zona nueva.
- **Los trabajos programados** ya no evalúan «hoy» con el reloj del servidor para todas las clínicas
  a la vez: cada una se evalúa en su zona, porque el job abre el alcance de cada clínica.
- **Falta un caso en el frontend** que el arreglo del SQL no alcanza: la fecha por omisión de
  **Nueva Cita** sale de `new Date().toISOString().slice(0, 10)` en `NuevaCitaModal.tsx`, que es la
  fecha UTC del navegador. Lo señaló el relevamiento y **no se corrigió acá**: es otra pantalla y
  otro riesgo. Queda nombrado para no perderlo.

## Los dos verificadores

**`hora-de-la-clinica` — 20/20**, en la cadena antes de desplegar.

1. **Ningún literal de fecha y hora sin huso** se convierte a `timestamptz` en el backend. Es lo
   único que el cambio de zona haría significar otra cosa: `'2026-12-06 08:00'::timestamptz` es un
   instante distinto según la sesión. Hoy no hay ninguno; esto lo mantiene así. (`scripts` queda
   afuera a propósito: ahí se escriben literales para simular las 20:00.)
2. **Las 20:00 y las 23:30 de Costa Rica y de Buenos Aires**, contra los siete cortes que el encargo
   nombra: Inicio, la agenda del día, la caja y el arqueo, los recordatorios, los preventivos, los
   vencimientos del inventario y el corte de mes de los reportes. Cada uno se contrasta con **lo que
   le toca según el día de SU clínica**, no con una regla pareja: el de recordatorios mira **mañana**
   a propósito y el de reportes es el primero del mes.

La corrida de hoy lo muestra con los números:

```
America/Costa_Rica a las 20:00: el día de la clínica es 2026-12-04
  …y el servidor en UTC habría dicho 2026-12-05 — ESE era el defecto

(hoy: Costa Rica 2026-12-05 · Buenos Aires 2026-12-06 · servidor UTC 2026-12-06)
Inicio: las citas de hoy  { costaRica: '2026-12-05', buenosAires: '2026-12-06' }
```

## De paso: una sola zona por omisión

`"America/Costa_Rica"` estaba escrito **nueve veces** en `fecha.ts`. Ahora es
`ZONA_POR_OMISION`, declarada una vez. Una clínica sin zona es un caso real —el alta no la pide— y
el día que Vetline abra en otro país el valor tiene que cambiar en un solo lugar.

---

# V-010 · El nombre y el logo de la clínica, para todo el equipo

`GET /api/admin/apariencia` cuelga de `adminRouter`, y ese router tenía un guardián que cortaba
**antes** de llegar a la ruta. Así que la médica, la recepcionista y la cajera veían «Vetline» y el
ícono genérico en vez de su clínica.

**Lo que estaba mal era el guardián, no el comentario.** El propio endpoint ya decía «la LECTURA es
para cualquiera con sesión: el tema lo necesita toda pantalla para pintarse», y la escritura
(`PUT /apariencia`, `POST /apariencia/restablecer`) ya tiene su propio chequeo de administrador.

El guardián sigue cerrado por omisión —cualquier ruta nueva de `/admin` nace solo para quien
administra, que es lo que se espera— con **tres excepciones nombradas y argumentadas**:

| Ruta | Por qué |
|---|---|
| `GET /apariencia` | el nombre, el logo y el color los necesita toda pantalla |
| `GET /mi-correo` · `PUT /mi-correo` · `POST /mi-correo/reenviar-verificacion` | son de la **propia** persona: leen y escriben sobre `req.auth.userId`, nunca sobre un id recibido |

Las de `mi-correo` iban en el mismo lote por el motivo que anotó el relevamiento: son las que
alimentan la banda **«Verifique su correo»**, así que con el guardián **nadie fuera de la
administración veía ese aviso aunque su dirección estuviera sin confirmar**.

`GET /estado-suscripcion` **se queda cerrado a propósito**: el plan y lo que se paga son de quien
administra, no de quien atiende.

Del lado del frontend no hizo falta tocar nada: `useApariencia` no filtra por rol, se tragaba el 403
en silencio.

---

# H1 · Un respaldo que no se podía restaurar, y terminaba diciendo que sí

## Lo reportado, y lo que apareció debajo

El hallazgo decía que `roles_existen()` consultaba `roles` sin calificar el esquema, que
`pg_restore` corre con `search_path = ''` y que por eso el CHECK de `invitaciones_medico` reventaba
durante el COPY, la tabla quedaba vacía y la FK no se creaba — **con código de salida 0**.

La migración **259** le puso `SET search_path = public, pg_catalog` a la función. Al **probar la
restauración de verdad** apareció el segundo error, que es el de fondo:

```
COPY failed for table "invitaciones_medico":
  ERROR: new row violates check constraint "invitaciones_medico_roles_check"
```

Ahora la función encuentra la tabla `roles`… **y está vacía**. `pg_restore` carga los datos en orden
alfabético: `invitaciones_medico` entra **antes** que `roles`. Ese CHECK **no podía pasar nunca**,
con ningún `search_path`.

**Un CHECK no puede preguntarle a otra tabla.** Postgres lo dice en su manual: un CHECK tiene que
depender solo de la fila que se escribe. El que mira otra tabla funciona mientras nadie restaure… y
falla justo el día del respaldo.

## El arreglo

Migración **260**: el CHECK se reemplaza por un **trigger**. Da la misma garantía en el día a día
—no deja insertar ni actualizar una invitación con un rol inexistente— y no corre durante la carga
de una restauración, porque `pg_restore` crea los triggers **después** del COPY. La regla sigue
viviendo en `roles_existen()`: el trigger la llama, así que hay un solo lugar que dice qué es un rol
válido. Lo que sí queda como CHECK es lo que depende solo de la fila: que haya al menos un rol.

## Qué más tenía el mismo problema

Se midió contra la base: de las **136** funciones de `public`, **una sola** la usaban un CHECK o un
DEFAULT, y era esta. Hay otras **30** que nombran tablas sin calificar, pero todas son funciones de
**trigger**, y un `pg_restore` las crea después del COPY: no corren durante la carga. Quedan
anotadas acá y no se tocaron, para no cambiar 30 funciones por un riesgo que no se midió.

## La prueba

**`restauracion-limpia` — 5/5**, en la cadena antes de desplegar. Hace las dos cosas:

1. **La regla**: ninguna función usada por un CHECK o un DEFAULT puede quedarse sin `search_path`
   fijo. Y como hoy **no queda ninguna función así** —la 260 sacó la última—, «cero hallazgos» no
   probaría nada: el verificador **le pone delante una infracción de verdad** (una función y un
   CHECK de prueba, dentro de una transacción que revierte) y comprueba que la encuentra. Un
   guardián que nunca se vio fallar no es un guardián.
2. **El hecho**: `pg_dump` + `pg_restore` de la base de desarrollo a una base temporal.

```
pg_restore termina SIN un solo error
las 374 tablas tienen los mismos conteos antes y después
y la FK que se perdía (invitacion_enlace_copiado_invitacion_id_fkey) está
```

Y el trigger sigue haciendo su trabajo en la base restaurada:

```
UPDATE invitaciones_medico SET roles = ARRAY['rol_que_no_existe'] ...
ERROR: La invitación tiene un rol que no existe: {rol_que_no_existe}
```

La imagen de desarrollo ahora trae `postgresql17-client`, para que el verificador pueda hacer esa
prueba de verdad en vez de avisar que no la corrió.

---

# Lo que el arreglo destapó: dos clientes podían retener la misma hora

Al correr la cadena con el cambio de V-011, `app-cliente-fase3` se puso en rojo:

```
[FALLO] de dos pedidos simultáneos por la misma hora, gana EXACTAMENTE uno   200 / 200
[FALLO] y en la base queda UNA sola retención                                2
[FALLO] pasada la retención la hora vuelve a ofrecerse, sin esperar al trabajo diario
```

**No lo causó el cambio: lo destapó.** La reserva desde la app comprobaba que la hora siguiera
libre y después insertaba, y entre las dos cosas no había **nada** —ni candado ni índice único—.
La prueba de concurrencia existía y estaba en verde porque los dos pedidos del mismo `Promise.all`
se serializaban de hecho: el primero confirmaba antes de que el segundo comprobara. Una consulta
más al inicio de cada transacción —la zona de la clínica— corrió los tiempos lo justo para que los
dos comprobaran antes de que ninguno escribiera.

Dicho de otro modo: **el defecto estaba desde el primer día y la prueba lo tapaba**. Una exclusión
que depende de quién llegue primero no es una exclusión, y lo que estaba en juego es que la clínica
se encontrara con dos clientes citados a la misma hora con el mismo médico.

## El arreglo (migración 261)

- **Un índice único parcial** sobre las retenciones vivas: `(tenant_id, medico_id, fecha,
  hora_inicio) WHERE estado = 'retenida'`. Con él arbitra la base, pase lo que pase con los
  tiempos.
- **La caducidad se resuelve al escribir**, no esperando al trabajo diario. Hace falta porque un
  índice parcial no puede mirar `now()`, y además es lo que la pantalla ya prometía: una hora cuya
  retención venció vuelve a ofrecerse en el acto.
- **Perder la carrera deja de ser un error del sistema**: el 23505 se traduce a «Esa hora ya no está
  disponible. Elija otra, por favor.», que es lo que de verdad pasó.
- La migración deja **una sola retención viva por hora** antes de crear el índice, por si la base ya
  traía un par duplicado. Gana la más vieja, que es la que llegó primero.

`app-cliente-fase3`: **51/51**.

---

# La cadena

**62 pasos, cero fallos.** Incluye los dos verificadores nuevos (`hora-de-la-clinica` y
`restauracion-limpia`).

Un cambio de estado que conviene decir: **D-015 dejó de reproducir**. `comparte-y-gana` da 81/81
tres veces seguidas e `instagram-follow` también pasa, cuando esta misma madrugada fallaban de
forma reproducible —comprobado incluso con `git stash`, sobre el árbol limpio—. **No se encontró la
causa**, así que el defecto queda abierto con esa anotación: un verificador que pasa de rojo a
verde sin que nadie lo arregle es peor que uno que falla.
