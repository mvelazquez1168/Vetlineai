# Plan de unión con la rama de la app del cliente — punto 19 (SOLO ANÁLISIS)

**Fecha:** 2026-12-05 · **Ramas:** `integracion/2026-11-28` (`811ac82`) y `app-cliente/fase-1`
(`2733911`) · **Nada se unió ni se desplegó.**

> La unión y el despliegue se hacen **cuando Miguel lo indique**, en un solo despliegue con la app
> completa, siguiendo `docs/prompts/vetline-clinic-union-y-despliegue-app-cliente.md`. Este informe
> es el análisis previo, medido sobre el estado de hoy de las dos ramas. La fase 4 todavía se está
> cerrando: lo de acá hay que volver a correrlo —son cinco comandos— antes de unir de verdad.

---

## 0. El resumen, en cuatro números

| | |
|---|---|
| Commits de la rama por delante de integración | **59** |
| Base común | **`300bb0c`** — mi punto 17. La rama ya se unió con integración después de eso |
| Conflictos de texto, medidos con `git merge-tree` | **cero** |
| Archivos que tocan las dos ramas desde la base | **dos**: `backend/src/correos.ts` y `backend/src/notificaciones.ts` |

La unión es limpia **de texto**. Lo que hay que mirar es lo otro: lo que compila y no funciona.

---

## 1. Los conflictos, archivo por archivo

### 1.1 Lo que `git merge-tree` dice

```
git merge-tree --write-tree integracion/2026-11-28 app-cliente/fase-1
→ 60703ce56e7e9bd58393a7896664f37defe51a74   (un árbol, sin lista de conflictos)
```

Sin conflictos. **Y eso no alcanza**: los dos archivos compartidos se mezclaron línea por línea, y
había que comprobar que la mezcla conserva las dos intenciones. Se leyó el resultado desde el árbol
de la unión, sin tocar ninguna rama:

| Archivo | Lo mío | Lo suyo | Cómo quedó en el árbol de la unión |
|---|---|---|---|
| `backend/src/notificaciones.ts` | el estado `simulada` para los envíos simulados (punto 18) | dos `::varchar` en el mismo `UPDATE` — defecto real `42P08`, por el que **ninguna notificación quedaba registrada como enviada desde el 27/11** | **las dos cosas juntas**: `estadoNotificacion` de tres valores en la línea 89 y los casts en la 107-108. Verificado leyendo el archivo del árbol resultante |
| `backend/src/correos.ts` | `CORREOS_AL_PERSONAL`, `esCorreoAlPersonal`, el estado `simulado` | 11 tipos de correo nuevos y el bloqueo de las clínicas de demostración | **las dos**: la lista en la línea 165 y `codigo_acceso_app` en la 107 conviven |

### 1.2 Los «ALTO riesgo» que sus informes anotaron, revisados hoy

Sus informes marcan tres archivos como riesgo alto porque «la otra sesión trabaja ahí». Medido
contra el estado real: **ninguno de los tres lo tocó yo después de la base común**, así que entran
tal como ellos los dejaron.

| Archivo | Lo que ellos cambian | Estado hoy |
|---|---|---|
| `backend/src/agenda/disponibilidad.ts` | `NivelQueFreno` acepta `"solicitud"`; `ocupacionDelDia` cuenta las horas retenidas por la app | **sin conflicto.** Entra entero. Sin ese bloque, dos clientes toman la misma hora |
| `backend/src/agenda/citas.ts` | `moverCita(…, quien: string \| null)` — el dueño que mueve su cita no es una `persona` | **sin conflicto.** Es una ampliación: todo llamador que pasaba `string` sigue compilando |
| `backend/src/crm/consentimientos.ts` | la dimensión `grupo` y el `ON CONFLICT` de cuatro columnas | **sin conflicto** (ver §2) |
| `backend/package.json` | +9 scripts y 7 eslabones nuevos en `antes-del-despliegue` | **sin conflicto**: su cadena ya incluye mis tres pasos nuevos, porque partieron de `300bb0c`. Después de la unión hay que comprobar que estén **los 48 eslabones**, los suyos y los míos |

### 1.3 Lo que hay que volver a medir antes de unir

La fase 4 sigue abierta. Antes de la unión real, repetir:

```
git fetch
git merge-tree --write-tree integracion/2026-11-28 app-cliente/fase-1
git diff --name-only <base>..app-cliente/fase-1 > /tmp/ellos.txt
git diff --name-only <base>..integracion/2026-11-28 > /tmp/yo.txt
comm -12 <(sort /tmp/ellos.txt) <(sort /tmp/yo.txt)
```

Lo último es la lista de archivos que tocan los dos: es la única que hay que leer a mano.

---

## 2. El índice único de `crm_consentimientos`: **gana el de cuatro columnas**

### Qué pasa

La rama (migración `250_app_cliente_fase3.sql`) reemplaza
`(propietario_id, canal, finalidad)` por
`(propietario_id, canal, finalidad, grupo) NULLS NOT DISTINCT`, porque los banners necesitan
consentimientos por **grupo** («dosis», «preventivos», «citas», «promociones») dentro de una misma
finalidad.

### La decisión, y por qué no es discutible

**Queda el de cuatro columnas, y no hay que adaptar nada de mi lado.** Tres razones medidas:

1. **Su código ya está adaptado**: en la rama, `registrarConsentimiento` inserta `grupo` y su
   `ON CONFLICT` lleva las cuatro columnas. Mi versión de tres columnas **no sobrevive a la unión**:
   el archivo lo cambian solo ellos, así que el merge toma el suyo entero.
2. **`NULLS NOT DISTINCT` conserva la regla vieja**: sigue habiendo **una sola** fila sin grupo por
   (propietario, canal, finalidad). Lo que antes era único lo sigue siendo.
3. **El de tres columnas no puede expresar lo que el producto pide.** Volver atrás sería quitarle a
   los banners el único interruptor fino que tienen.

### Lo que sí hay que vigilar

- **Cualquier `ON CONFLICT` sobre esa tabla** tiene que llevar las cuatro columnas. Hoy hay dos en
  la rama y los dos están al día; después de unir, buscar `crm_consentimientos` + `ON CONFLICT` en
  todo el repositorio y confirmar que no quedó ninguno de tres.
- **El síntoma, si se escapa uno**, es `42P10 there is no unique or exclusion constraint matching
  the ON CONFLICT specification`, y aparece lejos del cambio. Es el error que rompió mi cadena de
  verificación **cuatro veces** mientras las dos ramas compartían la base de desarrollo.
- **La base de desarrollo ya tiene aplicadas las 248–253** (y también la 243 del WhatsApp): es la
  unión de tres ramas. Ese es el motivo del baile del índice, y se termina solo con la unión.

---

## 3. Las migraciones y su orden

### Numeración: sin colisiones

| | |
|---|---|
| Mías, hasta hoy | …, 244, 245, 246, **247** |
| Suyas, ya renumeradas en la rama | **248** fase 1 · **249** fase 2 · **250** fase 3 · **251** banners · **252** comparte y gana · **253** fase 4 |
| En producción, última aplicada | **`247_correo_simulado.sql`** |

La rama ya hizo la renumeración (commit `e73a44e`), así que el riesgo que su informe del 17b
anticipaba está cerrado. **Verificarlo igual** antes de unir: la fase 4 podría agregar una 254.

### El orden en producción

Se aplican solas, en orden de nombre, con el ejecutor de siempre: producción está en 247, así que
tras el despliegue corren **248 → 253** en una sola pasada. Ninguna de ellas toca datos de
Medicavet salvo el catálogo de módulos y el de tipos de evento.

### El hueco del 243

`243_whatsapp_asistido.sql` vive en la rama del punto 12, que **no entra** en esta unión. El
ejecutor lleva registro por nombre de archivo, no por número: cuando esa rama se una, su 243 va a
figurar como pendiente y se va a aplicar **después** de la 253. Comprobado leyendo `migrate.ts`
(`pendientes = archivos.filter(f => !aplicadas.has(f))`). No se saltea en silencio; lo único que
hay que revisar entonces es que su contenido siga siendo válido con las 248–253 ya aplicadas.

---

## 4. «Cambios en código compartido», uno por uno

De los cinco informes de la rama (fases 1-3, banners, comparte y gana):

| Archivo | Qué entra | Veredicto |
|---|---|---|
| `notificaciones.ts` | los `::varchar` | **Entra, y es una corrección que me sirve.** Convive con mi estado `simulada` |
| `crm/consentimientos.ts` | `grupo`, `GRUPO_DEL_AVISO`, `ON CONFLICT` de 4 | Entra entero (§2) |
| `agenda/disponibilidad.ts` | las solicitudes ocupan hora | Entra entero. **Verificar en el navegador**: que la agenda de Medicavet siga mostrando lo mismo |
| `agenda/citas.ts` | `quien: string \| null` | Entra. Ampliación de firma |
| `expediente/atencion.ts` | +52 líneas al final de `cerrarAtencion`, en un `try` y detrás del módulo `app_cliente` | Entra. **Con el módulo apagado en Medicavet no corre nada de eso** |
| `correos.ts` | 11 tipos + el bloqueo de clínicas de demostración | Entra (§5.3) |
| `marcaCorreo.ts` | +8 entradas al catálogo de correos al consumidor | Entra |
| `crm/interacciones.ts` | `seguimiento_respondido`, `banner_tocado` | Entra. Recordar: la unión de TypeScript y `crm_tipos_evento` son el mismo dato en dos lugares; sus migraciones insertan las filas |
| `crm/segmentos.ts` | condición `reto` | Entra |
| `inventario/movimientos.ts` | tipo de movimiento `premio` | Entra |
| `asesor/herramientas.ts` | bloque `DEL_17B` | Entra |
| `tenantModulos.ts`, `pantallas.ts`, `guardaDeRutas.ts` | el módulo `app_cliente` y su pantalla | Entra. **Afecta al punto 20** (Vetline Ai sin Clinic): el módulo nuevo tiene que estar apagado por omisión |
| `expediente/labModelo.ts`, `expediente/receta.ts` | el renombre y el cambio de firma **están revertidos** | Comprobar que siguen revertidos: su informe del 17b todavía los lista como vigentes, y el de la fase 2 dice que no |
| `frontend/src/components/ui/charts/*` | `EjeY` con `enteros?` | Entra, aditivo |
| `package.json` | 9 scripts, 7 eslabones | Entra; contar los eslabones después |

**Una contradicción entre sus propios informes**, anotada para resolver al unir: el informe del 17b
lista el renombre de `labModelo.ts` y el cambio de firma de `firmarRecetaDeAtencion` como «vigentes»,
y el de la fase 2 dice que los dos **se revirtieron**. Medido hoy: en la rama el archivo se llama
`labModelo.ts`. Gana lo medido; conviene que ellos corrijan el informe.

---

## 5. El plan de despliegue

### 5.1 Antes

1. **Que la fase 4 esté cerrada** y su informe escrito.
2. Repetir las mediciones de §1.3 sobre el estado real de ese momento.
3. Unir **en una rama de integración**, nunca en `main`, y correr **la cadena completa**
   (`antes-del-despliegue`, que después de unir tiene ~48 eslabones) **sin `--transpile-only`**.
4. `tsc` del backend y del frontend, y lint de los dos.
5. **Respaldo con prueba de restauración** (`respaldar-produccion.sh`) — el de siempre.

### 5.2 El despliegue

`bash despliegue/desplegar.sh <commit>`: sube la fuente, construye las dos imágenes en el servidor,
sube el compose, levanta, **aplica 248–253** y comprueba que la aplicación responde. No hacen falta
variables nuevas en el compose: las claves VAPID del push **se generan y se guardan en la base**
(`clavesVapid()`), no en el entorno. Verificado leyendo `appCliente/push.ts`.

### 5.3 Los tres interruptores, y el que hoy está mal

**a) La app apagada en Medicavet.** La migración 248 la enciende con
`INSERT … SELECT id FROM tenants WHERE es_demostracion`. Medicavet no es de demostración, así que
queda apagada **sola**. Correcto.

**b) La app encendida en Clinica Demo Vetline — ESTO HOY NO PASA.** Medido en producción:

| Clínica | `es_demostracion` |
|---|---|
| Clinica Demo Vetline | **false** |
| Medicavet | false |
| GastroCare Vet | false |
| VetGlobal | false |

**Ninguna clínica de producción tiene la marca**, así que la 248 no va a encender la app en
ninguna parte y la pantalla de la demo va a aparecer vacía sin que nada falle. Dos caminos:

- **el recomendado**: poner `es_demostracion = true` en Clinica Demo Vetline **antes** de aplicar
  las migraciones. Es lo que esa clínica es —está cargada con los datos anonimizados de Medicavet—
  y además activa el bloqueo de correos de `clinicaDemostracion.ts`, que es justo lo que uno quiere
  en una clínica con direcciones que podrían no estar anonimizadas del todo;
- el otro: insertar la fila de `tenant_modulos` a mano después del despliegue. Deja la marca mal y
  el bloqueo de correos sin activar.

En los dos casos, **comprobar después** que `tenant_modulos` tiene `app_cliente` habilitado solo
para la demo.

**c) El código de acceso de la app, con los avisos al cliente apagados — FALTA UNA LÍNEA.**

La rama ya construyó la lista `app_cli_correos_prueba` y la excepción
`TIPOS_QUE_LA_LISTA_DE_PRUEBA_DESBLOQUEA = {codigo_acceso_app}`. Pero esa excepción vive en el
portón de **la clínica de demostración**, no en el del **ambiente**. Hoy en producción:

```
CORREOS_APAGADOS=1  → seSimulaElEnvio(alPersonal=false) === true
```

y `codigo_acceso_app` **no** está en `CORREOS_AL_PERSONAL` —y no debe estarlo: va al cliente, no al
personal—. Resultado: el código se simula y **nadie puede entrar a la app en producción**.

La corrección, para hacer **en la unión** (una línea de decisión, en el punto único de envío):

```ts
// en enviarCorreoTransaccional, al armar las opciones del envío:
alPersonal: esCorreoAlPersonal(tipo)
  || (TIPOS_QUE_LA_LISTA_DE_PRUEBA_DESBLOQUEA.has(tipo)
      && await esDireccionDePrueba(db, destinatario)),
```

Es decir: el código de acceso ignora el apagado **solo si el destinatario está en la lista de
prueba**. Un cliente real de Medicavet sigue sin recibir nada mientras los envíos estén apagados, y
la app se puede probar de punta a punta. Conviene además renombrar la opción `alPersonal` a algo
como `ignorarApagado`, porque desde ese momento ya no describe solo al personal — es la regla de
[[los nombres describen lo real]] que este repositorio ya aprendió tres veces.

**Y una aserción que tiene que acompañarla**: con `CORREOS_APAGADOS=1`, el código a una dirección
de la lista **sale**, y a una que no está en la lista **no sale**.

### 5.4 Qué verificar en producción, después

1. `https://app.vetlineai.com` y `/api/health` en 200, los dos contenedores sanos.
2. `schema_migrations` llega a **253** y ninguna quedó a medias.
3. `tenant_modulos`: `app_cliente` **solo** en la demo.
4. **Medicavet sin cambios visibles**: Inicio, Agenda, la atención y la caja se ven igual.
   Es la prueba de que el módulo apagado no se filtró a ninguna pantalla.
5. La app: pedir el código con una dirección de la lista de prueba, entrar, y que **no** llegue
   nada a una dirección que no esté en la lista.
6. El push: suscribir un teléfono desde la demo y recibir un aviso. Si falla, no tumba nada —el
   correo ya salió— pero hay que saberlo.
7. Correr `verificar_purga_pendiente_produccion.ts`: las tablas `app_*` son nuevas y traen sus
   propias claves foráneas. **Si aparece alguna sin diferir, es el D-006 por cuarta vez** y ahora
   el verificador `fk-diferidas` lo va a decir antes, en la cadena.

### 5.5 Si algo sale mal

Volver a desplegar el commit anterior (`811ac82`) y restaurar el respaldo **solo si** una migración
dejó la base a medias. Las 248–253 son casi todas `CREATE TABLE` nuevas: lo que de verdad toca algo
existente es el índice de `crm_consentimientos` (§2) y el `CHECK` de `tenant_modulos`.

---

## 6. Lo que **no** entra en esta unión

- **La rama del WhatsApp asistido** (`vetline-clinic/20-whatsapp-asistido`, punto 12): espera al
  arranque del 16. Su migración 243 se aplicará cuando se una (§3).
- **El producto gratis aportado por un patrocinador** del punto 15: lo dejé afuera a propósito
  porque el modelo de patrocinadores lo define el 17b. Ya existe en la rama (`app_patrocinios`),
  así que **después de esta unión se puede completar**: `fid_beneficios.aportado_por` ya distingue
  `clinica` de `patrocinador` y el tablero ya los separa. Es trabajo nuevo, no parte de la unión.

---

## 7. Lo que este análisis NO hizo

- **No unió, no tocó la rama y no desplegó nada.**
- **No corrió los verificadores de la rama** (`app-cliente-fase1/2/3`, `banners`,
  `comparte-y-gana`, `instagram-follow`, `permisos-declarados`): son de ella y la fase 4 sigue
  abierta; correrlos ahora mediría un estado que va a cambiar.
- **No hubo pasada por navegador** de las pantallas de la app.
- Todo lo de acá es del estado de hoy: `811ac82` contra `2733911`.

---

## 8. Agregado el 2026-12-04, al unir el WhatsApp asistido: una colisión que esta unión tiene que resolver

Al unir `vetline-clinic/20-whatsapp-asistido` (punto 22) apareció algo que este plan no había
visto, porque no está en el texto de los archivos sino en **el orden en que corren**:

**`253_app_cliente_fase4.sql` rehace `notificaciones_canal_check` y lo deja en
`('correo','whatsapp','push')`, sin `whatsapp_asistido`** —que la migración 243 había agregado—.
La 253 tiene el número más alto, así que corre última y gana.

Mientras el canal de WhatsApp esté apagado (lo está, en todas las clínicas) no se nota: nadie
escribe ese valor. El día que se encienda **después** de esta unión, guardar el aviso falla con
`23514`.

**Qué hacer en la unión:** dejar el CHECK con **los cuatro valores**
`('correo','whatsapp','whatsapp_asistido','push')` —corrigiendo la 253 antes de unirla, o con una
migración posterior que lo declare completo— y agregar la aserción que lo lea de `pg_constraint` y
falle si falta alguno. Queda abierto como **D-014**.

Vale revisar lo mismo en los otros dos CHECK que toca la 253, `crm_consentimientos_canal_check` y
`crm_consentimiento_historial_canal_check`: ahí `whatsapp_asistido` **no** hace falta —el
consentimiento es del canal «whatsapp», no de quién lo despacha—, así que esos dos quedan bien como
están. Lo digo porque la simetría invita a «arreglarlos» y no hay nada que arreglar.
