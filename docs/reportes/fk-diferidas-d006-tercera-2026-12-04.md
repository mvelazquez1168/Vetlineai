# Las 34 claves foráneas sin diferir, y el verificador que impide la cuarta vez — punto 17

**Fecha:** 2026-12-04 · **Rama:** `integracion/2026-11-28`

---

## Qué pasaba

`DELETE FROM tenants` **no es una sentencia**. Cada rama de la cascada la ejecuta un trigger interno
de integridad referencial como su propia sentencia, y una clave foránea `NO ACTION` **no diferida**
se verifica al final de **esa** sentencia — cuando la otra rama todavía no borró sus filas. Por eso
el orden entre ramas decide si la purga de una clínica pasa, y por eso falla de forma intermitente.

Es el defecto **D-006**, y es la **tercera** vez que vuelve:

| Migración | Cuántas difirió | Cuándo |
|---|---|---|
| 092 | 42 | 2026-11-25 (el defecto original) |
| 177 | 10 «que habían vuelto» | — |
| **246 (esta)** | **34** | 2026-12-04 |

Las 34 están todas en tablas creadas después: `ctl_*` (controlados, 14), `mig_*` (migración, 6),
más `fid_paquetes`, `vta_cuentas`, `cal_simulado_eventos`, `fact_emision_bloqueada`,
`receta_items`, `inv_servicios` (una clave a sí misma),
`cuidados_preventivos.confirmada_por` y `tenants.envios_liberados_por`.

`verificar_purga_pendiente_produccion.ts` las informaba desde que existen. **Nadie las difirió
porque ninguna migración nueva sabía que tenía que hacerlo**: era una regla del esquema que vivía en
la cabeza de quien escribió la 092.

## Qué quedó

### Migración 246

Las 34 claves con `ALTER CONSTRAINT … DEFERRABLE INITIALLY DEFERRED`, **escritas una por una** —como
las 42 de la 092 y por lo mismo: una migración tiene que hacer siempre lo mismo, y una que recorra
el esquema haría cosas distintas según cuándo se aplique—. En dev, después de aplicarla: **cero
claves sin diferir**.

**La regla no se afloja, solo se mueve cuándo se verifica.** Borrar a una médica que atendió una
cita sigue fallando; el error aparece al confirmar la transacción en vez de en la sentencia, la
transacción se aborta igual y el mensaje es el mismo.

### El verificador — `fk-diferidas` en `antes-del-despliegue`

`backend/src/scripts/verificar_fk_diferidas.ts`, **sin `--transpile-only`**. **7 de 7 aserciones.**

1. **Cero claves sin diferir** en la familia de tablas que la purga borra —familia **calculada del
   esquema**, no de una lista: una lista paralela es exactamente lo que se desactualiza con la tabla
   número 35—. Si falla, imprime tabla por tabla y el `ALTER` que hace falta.
2. **Una clínica con actividad se purga de verdad.** No «las claves están diferidas», sino
   `DELETE FROM tenants` pasa: se siembra una clínica con un preventivo confirmado por una persona,
   un lote y un pendiente de migración, un servicio que reemplaza a otro y
   `tenants.envios_liberados_por` apuntando a su médica — cinco de las 34 — y se borra.
3. **La regla sigue mordiendo**: borrar a la médica dejando su cita pasa en la sentencia y **falla
   en el COMMIT** (`citas_medico_id_fkey`), la médica no se borra, y la clínica entera sí se puede
   borrar con la cita adentro.

## Un hallazgo del camino, que cambió la prueba

La primera versión de la aserción 3 usaba `mig_lotes.corrido_por` y **no pasaba**: el COMMIT no
fallaba. Medido entonces sobre el esquema real:

| Acción al borrar el padre | Cuántas claves de esta familia |
|---|---|
| `ON DELETE SET NULL` | **320** |
| `NO ACTION` | 69 |
| `RESTRICT` | 33 |

**La gran mayoría son `SET NULL`** —columnas de auditoría: «quién lo confirmó», «quién lo corrió»— y
para esas borrar al padre no falla nunca: la referencia se pone en nulo. Las que de verdad protegen
algo son las 69 `NO ACTION`. La aserción estaba mal escrita, no el esquema; se reescribió contra
`citas.medico_id`, que es `NO ACTION`.

Queda anotado porque es justo el error que una prueba verde habría escondido: una aserción que
«comprueba» que la regla muerde usando una clave que nunca muerde no comprueba nada.

## Verificación

- `fk-diferidas`: **7/7**, y la guarda **se vio fallar** antes de corregir la aserción.
- `purga-pendiente` (el verificador que informa el estado del esquema) y la cadena completa
  `antes-del-despliegue` con el paso nuevo.
- `tsc` del backend sin errores.

**Lo que NO se verificó:** nada por navegador —esto no tiene pantalla— y **la purga real en
producción no se corrió**: borrar una clínica de producción no es una prueba, es una pérdida. Lo que
sí se comprobó en producción es el estado del esquema después de la migración.
