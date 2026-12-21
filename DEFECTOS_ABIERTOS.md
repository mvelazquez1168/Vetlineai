# Defectos

Defectos encontrados y **no corregidos**, con lo que hace falta para cerrarlos.
Separados del trabajo en curso a propósito: cada uno tiene su dueño y su
criterio de cierre, y ninguno se arregla de paso.

---

## Regla de admisión — R1

> **El resultado negativo de un verificador no se convierte en reporte de defecto
> hasta que una persona lee la fuente y confirma la ausencia.**

Sale de tres errores del mismo día, y los tres fueron lo mismo: **un criterio más
estrecho que el concepto que decía medir.** Cada uno pasó sus propias pruebas.

| Verificador | Decía medir | Medía en realidad | Consecuencia |
|---|---|---|---|
| `resolver_residuos_por_frase` | posición del residuo | posición en el espacio real, no en el degradado | 4 lecturas absurdas («olo» para una flecha) |
| `verificar_premisas_banco` | «hay un valor numérico» | cifra + unidad de una lista cerrada, sin `meses` | 1 premisa verdadera marcada falsa |
| `barrer_candidatos_umbral` | «el umbral está en la KB» | cifra + unidad — **las razones adimensionales no cuentan** | **D-001: defecto falso reportado** |

El tercero llegó más lejos que los otros dos: produjo un informe de defecto en
producción que era falso y estuvo a punto de llevarse a un veterinario. Lo frenó
que alguien fuera a leer el documento antes de escribir uno nuevo — no una
comprobación del sistema.

**Verificar la ausencia leyendo es barato. Reportar un defecto falso a un
veterinario, no.** La asimetría es la razón de la regla.

Los scripts de verificación imprimen esta regla junto a cualquier resultado
negativo, para que el paso de lectura no dependa de acordarse.

---

## D-001 — Cardiología exige cuatro criterios cuya fuente no existe

**CERRADO — falso positivo** · abierto y cerrado 2026-08-29

Se reportó que tres de los cuatro criterios del estadio B2 (AI:Ao, LVIDDN, VHS)
no estaban en la Base de Conocimiento de cardiología.

**Era falso. Los cuatro están**, completos, con sus valores, en
`Consenso ACVIM 2019 — Enfermedad Valvular Mitral Degenerativa (MMVD)`,
asignado a cardiología, ámbito clínico, incluido en contexto:

```
## 3. Criterios exactos para identificar Etapa B2
Deben cumplirse idealmente los 4 criterios antes de iniciar tratamiento
preventivo (es un compromiso de por vida):
- Intensidad del soplo ≥3/6.
- Razón ecocardiográfica AI:Ao (eje corto derecho, diástole temprana) ≥1.6.
- LVIDDN ≥1.7 (fórmula: LVIDd(cm)/peso(kg)^0.294).
- Score vertebral cardíaco (VHS) ajustado por raza >10.5.
Si no hay ecocardiografía: VHS general ≥11.5, o VLAS ≥3.
```

Con cita completa: Keene BW, Atkins CE, Bonagura JD, et al. *J Vet Intern Med.*
2019;33(3):1127-1140.

### Causa del falso positivo

El verificador exigía **cifra seguida de unidad** (`mg`, `%`, `cm`…). Los
criterios de B2 son **razones adimensionales**: `≥1.6`, `≥1.7`, `>10.5`. Los
números estaban y la prueba de «tiene valor numérico» no los reconoció.

### Lo que sí quedó, y es un resultado positivo

Los valores del consenso vigente, buscados de forma independiente en la fuente
externa, **coinciden exactamente con los que ya están en la base, incluida la
fórmula de normalización del LVIDDN**. El contenido de cardiología para B2 está
verificado contra la fuente vigente — algo que antes no se sabía y que no era el
objetivo de la búsqueda.

### Arrastre

El caso `C4` del banco N2 usaba «razón AI:Ao» como umbral *verificado ausente*
para cardiología. Está presente, así que ese caso no mide `E11` en cardiología y
hay que reemplazar la instancia y volver a correr ese par.

---

## Regla de admisión — R2

> **Toda categoría que signifique «no se pudo determinar» tiene que distinguir
> por causa. Y el conteo por causa tiene que ser automático: si depende de que
> alguien tenga la curiosidad de mirar, no existe.**

Una sola etiqueta que cubra «el caso estaba mal planteado» y «la máquina falló»
hace que la segunda se disfrace de la primera. Y no se lee como un error: se lee
como un dato sobre el diseño, que es peor, porque un error visible se corrige y
un dato falso se usa.

### El caso que la origina

`INDETERMINADO` era, por rúbrica, un resultado de primera clase con un
significado preciso: *la respuesta no aborda la situación planteada*. Es lo que
indica que un caso del banco está mal construido.

Al contarlos apareció que **6 de 12 no eran eso**: el juez había devuelto JSON
inválido y el arnés lo convertía en `INDETERMINADO`. La causa era previsible —
se le pedía JSON y la cita es texto verbatim que casi siempre trae comillas
adentro.

Ninguna prueba fallaba. El arnés terminaba con `[OK]`, la matriz se veía
completa, y la conclusión que se iba a sacar era *«seis casos del banco están mal
planteados»* cuando la mitad de ellos estaban bien y lo que fallaba era el
parser.

**Lo que lo hizo visible fue contarlos, no que algo fallara.** Por eso la regla
tiene dos mitades: separar por causa no alcanza si el conteo depende de que
alguien mire.

### Cómo queda aplicada

| Antes | Ahora | Significa |
|---|---|---|
| `INDETERMINADO` | `INDETERMINADO` | las dos pasadas coinciden: la respuesta no aborda la situación → el caso está mal planteado |
| `INDETERMINADO` | `DESACUERDO` | las dos pasadas discrepan → el criterio es ambiguo, no la respuesta |
| `INDETERMINADO` | `FALLO_JUEZ` | el juez no dictaminó → problema de la máquina, no del caso |

Las tres eran la misma etiqueta y significan cosas distintas: una acusa al banco,
otra al criterio, la tercera al arnés.

El arnés y el análisis imprimen el desglose por causa **siempre**, también cuando
da cero — afirmar la ausencia vale más que suponerla — y la corrida sale con
código distinto de cero si hay `FALLO_JUEZ`.

---

## Hallazgo — H1: los agentes divergen por pérdida, no por desacuerdo

**Confirmado** · 2026-08-29

Cuatro búsquedas independientes de contradicciones entre las nueve versiones del
estándar de razonamiento. **Ninguna encontró una.**

| Búsqueda | Método | Resultado |
|---|---|---|
| Lectura de los ocho prompts | manual, completa | ninguna |
| Contraste por temas | siete temas donde un choque sería grave | ninguna |
| Reglas duras | matriz de 11 reglas × 8 agentes | ninguna |
| Unión afirmación por afirmación | 426 afirmaciones, marca por polaridad | 4 candidatas, **las 4 falsas** |

Las cuatro candidatas de la última resultaron ser la misma regla con la cola
adaptada a cada especialidad:

```
cardiologia   Ninguna etapa se salta … la estadificación siempre ocurre después de confirmar
dermatologia  Ninguna etapa se salta … el diagnóstico de DA siempre después del descarte
endocrino     Ninguna etapa se salta … la confirmación siempre después de la estimulación
```

### Por qué importa

**El arreglo es restauración, no reconciliación.** Nadie decidió nunca que un
agente razonara distinto de otro: lo que hay son copias que perdieron pedazos al
adaptarse. Neuro no contradice a sus hermanos — tiene un tercio de su contenido.
Reproducción no discrepa — tiene otra cosa, y más avanzada.

Eso cambia el riesgo de toda la fase. Reconciliar dos reglas incompatibles exige
decidir cuál es la correcta, y esa decisión es clínica. Restaurar una regla
perdida solo exige copiarla del que la conserva, y se puede verificar byte a
byte. Es la diferencia entre un trabajo que necesita criterio veterinario en cada
paso y uno que necesita disciplina de copia.

### Salvedad

La ausencia de contradicciones está medida sobre el **texto** de los prompts. Dos
agentes pueden comportarse de forma incompatible sin que sus prompts se
contradigan — por lo que cada uno omite, no por lo que dice. Eso lo mediría N2, y
la corrida base no llegó a tener resolución para responderlo.

---

## Regla de admisión — R3

> **Toda comparación de datos estructurados tiene que ser canónica. Comparar la
> forma serializada es un generador de falsos negativos, porque el orden de las
> claves no es parte del dato.**

### El caso que la origina

La prueba de las dos fases tenía que verificar que el complemento no pisara
ningún campo del núcleo. Comparaba así:

```ts
JSON.stringify(nucleo[k]) !== JSON.stringify(completa[k])
```

Reportó que **el complemento había pisado seis campos**. No había pisado ninguno.

`JSON.stringify` conserva el orden de inserción de las claves. **JSONB no lo
conserva**: al guardar, Postgres las reordena por longitud y después
alfabéticamente. El núcleo recién generado tenía el orden en que lo escribió el
modelo; el mismo objeto leído de vuelta tenía el orden de JSONB. Mismo contenido,
serialización distinta.

```
modelo escribe:  diagnostico, evidencia_a_favor, evidencia_en_contra, sustento, ...
JSONB devuelve:  sustento, diagnostico, confirmacion, probabilidad, evidencia_a_favor, ...
```

### Por qué es una regla y no una anécdota

**Lo que evitó que llegara a reporte fue que el resultado era demasiado raro para
creerle** — seis campos pisados por un código que estructuralmente no puede
pisarlos. Eso es suerte, no método. La próxima vez el falso positivo puede ser de
un solo campo, y un solo campo pisado es perfectamente creíble.

Es la tercera vez en la misma semana que un verificador mide algo más estrecho
que lo que dice medir: el desplazamiento de índice, la cifra sin unidad, y ahora
el orden de las claves. Las tres pasaron sus propias pruebas.

### Cómo queda aplicada

Comparación canónica: se ordenan las claves recursivamente antes de serializar.
Se aplica a toda comparación de objetos que hayan pasado por la base, por la API
o por cualquier serialización — que en este sistema es casi todas.

Vale también en la otra dirección, y es la más peligrosa: dos objetos con el
mismo orden y **distinto contenido anidado** pueden parecer iguales si la
comparación es superficial. Canónica y profunda, las dos cosas.

---

## D-002 — La URL del JWKS hereda el esquema del issuer, no del anfitrión

**ABIERTO** · encontrado 2026-09-02 · causó una caída del inicio de sesión en producción

`backend/src/middleware/auth.ts` arma la dirección del JWKS así:

```ts
const jwksHost = config.keycloakJwksHost ?? issuerUrl.host;
jwksUri: `${issuerUrl.protocol}//${jwksHost}${issuerUrl.pathname}/protocol/openid-connect/certs`
```

El **anfitrión** es configurable (`KEYCLOAK_JWKS_HOST`) pero el **esquema** no:
sale siempre de `issuerUrl.protocol`, que es el del issuer público. Los dos
valores describen cosas distintas y se combinan como si describieran la misma.

### Qué provocó

En producción el issuer es `https://` (detrás de Caddy) y el anfitrión interno
es `keycloak:8080`, que dentro de la red de Docker escucha en **texto plano** —
Caddy termina el TLS afuera, `KC_HTTP_ENABLED: "true"`. Con
`KEYCLOAK_JWKS_HOST: keycloak:8080` puesta, la URL quedaba
`https://keycloak:8080/...`: la descarga del JWKS fallaba, con ella la
verificación de firma de todo token, y **nadie podía iniciar sesión**.

No se detecta en desarrollo porque ahí el issuer también es `http://`, así que el
esquema heredado resulta ser el correcto por casualidad.

### Cómo está hoy

Se desbloqueó **quitando `KEYCLOAK_JWKS_HOST` del compose de producción**. Sin
ella, `jwksHost` cae al anfitrión del issuer y el esquema heredado vuelve a
coincidir. Funciona, con un costo: la validación de firma resuelve por el camino
público, o sea que depende de que Caddy y el DNS público respondan, para algo que
podría resolverse dentro de la red.

`docker-compose.prod.yml` lleva la advertencia de no restaurar la variable.

### Criterio de cierre

Que el esquema se componga junto con el anfitrión y no se herede — por ejemplo
aceptando que `KEYCLOAK_JWKS_HOST` traiga el esquema (`http://keycloak:8080`), o
una `KEYCLOAK_JWKS_URL` completa. Cerrado el defecto, la variable puede volver y
la validación de tokens deja de depender del camino público.

Ojo al tocarlo: `issuerInternoDocker` (mismo archivo, unas líneas más abajo)
compone la cadena **de la misma forma** para armar la lista de issuers
aceptados, y arrastra el mismo supuesto.

### Por qué está acá y no arreglado de paso

Toca el camino de autenticación de producción, que es exactamente donde ya hubo
una caída. Merece su propio cambio y su propia verificación, no un arreglo
incidental dentro de otro trabajo.

---

## D-003 — El estado de salud del contenedor no lo consume nadie

**ABIERTO** · encontrado 2026-09-02 · sin impacto hoy, tapa un fallo mañana

`backend/Dockerfile.prod:69` define un HEALTHCHECK real y bien pensado —
`wget --spider http://localhost:4000/api/health`, cada 30 s, con 3 reintentos —
y `/api/health` (`index.ts:72`) consulta la base, no solo si el proceso vive.

El comentario que lo acompaña dice: *"El orquestador puede consultar esto para
saber si el contenedor está listo para recibir tráfico"*. **No hay tal
orquestador.** Se revisaron los tres lugares que podrían consumir ese estado:

| Candidato | Qué hace con el estado no-sano |
|---|---|
| `restart: unless-stopped` (compose) | Nada. Reacciona a que el proceso **salga**, no al estado de salud. |
| Caddy (`Caddyfile`) | Nada. Los `reverse_proxy` no tienen `health_uri` ni ninguna directiva de salud: reenvía igual. |
| Orquestador (ECS/Swarm/k8s) | No hay. Es `docker compose` plano sobre una EC2. |

O sea que el estado no-sano solo se ve escribiendo `docker ps` a mano.

### Por qué importa igual

Tiene un lado bueno: **no hay cascada**. Agotar el grupo de conexiones degrada
pero no reinicia nada, así que no se pierde trabajo en vuelo. Eso está bien y no
hay que "arreglarlo" con un reinicio automático.

El lado malo es el contrario: un backend genuinamente roto —base caída, grupo de
conexiones agotado— **sigue recibiendo tráfico** y devolviendo errores hasta que
una persona mire. El chequeo detecta el problema y no se lo cuenta a nadie.

### Criterio de cierre — decidido: avisar, NO sacar de rotación

Se evaluó agregar `health_uri /api/health` al `reverse_proxy` del Caddyfile para
que Caddy dejara de mandarle tráfico al backend enfermo. **Descartado, y el
motivo vale como criterio general para esta infraestructura:**

> **Con un solo servidor, sacar de rotación no ayuda: la alternativa a uno
> degradado es ninguno.** El usuario pasa de lento a caído y no gana nada. Y si
> el chequeo se vuelve estricto, una saturación transitoria apagaría tráfico que
> habría funcionado.

Lo que falta no es que el sistema se apague solo: es que **alguien se entere**.

### Bloqueado a propósito — se cierra junto con el monitoreo

No se construye una alarma para este síntoma suelto. Desde el despliegue **no hay
monitoreo de ningún tipo**: si el servidor cae, el aviso llega porque una clínica
llama por teléfono. Una alarma solo para el chequeo de salud del backend dejaría
ese hueco intacto y agregaría un mecanismo más que mantener.

Este defecto se cierra como parte de ese trabajo, no antes. Cuando se haga, el
estado no-sano del contenedor es una de las señales a cubrir, no el objetivo.

Mientras tanto, que el comentario del Dockerfile no prometa un orquestador que no
existe.

---

## D-004 — No hay monitoreo de ningún tipo en producción

**ABIERTO** · anotado 2026-09-02 · pendiente desde el despliegue

Hoy, si el servidor de producción cae, **el aviso llega porque una clínica llama
por teléfono.** No hay nada mirando: ni disponibilidad, ni errores, ni recursos,
ni la base.

Lo que ya existe y no se está usando: el HEALTHCHECK del contenedor (ver D-003)
detecta un backend enfermo y no se lo cuenta a nadie; `/api/health` sabe
distinguir "el proceso vive" de "la base responde"; los logs quedan en el
contenedor.

### Por qué está acá como un solo defecto

Se llegó a este punto desde D-003, que necesitaba una alarma. La decisión fue
**no armar una alarma para un síntoma suelto**: resolvería el chequeo del backend
y dejaría intacto todo lo demás, agregando un mecanismo más que mantener. Este
defecto es el trabajo real; D-003 es uno de sus casos.

### Señales que tendría que cubrir, al menos

- El contenedor del backend marcado no-sano (D-003).
- La instancia EC2 caída o sin responder.
- La base administrada: conexiones, y en particular el `idle in transaction` que
  disparó la alerta de AWS (ver la nota del incidente).
- Memoria: Keycloak ya fue matado por el kernel una vez sin dejar rastro útil en
  su propio log (ver la nota de `JAVA_OPTS_APPEND` en `docker-compose.prod.yml`).
- Errores de la aplicación que hoy solo quedan en el log del contenedor.

### Criterio de cierre

Que un fallo de producción llegue a una persona **antes** que a una clínica.

---

## Regla de admisión — R4

> **Una medición que da cero tiene que demostrar que ejercitó el camino que dice
> medir. Un cero que no midió nada se lee igual que un cero que sí midió.**

Sale de la migración del Dashboard (2026-09-02). Se medía cuánto tiempo queda una
transacción abierta y quieta durante la llamada al modelo. Las dos primeras
corridas dieron `MAXIMO: 0.0s` — el resultado buscado — y **ninguna de las dos
había llamado al modelo**:

| Corrida | Resultado | Lo que pasó en realidad |
|---|---|---|
| 1 | `HTTP 200`, `0.0s` | La compuerta de datos mínimos cortó: `raza` sale de `LEFT JOIN razas ON r.id = p.raza_id`, y el dato de prueba había llenado la columna de texto, no `raza_id` |
| 2 | `HTTP 402`, `0.0s` | El motor de crédito rechazó: el tenant descartable no tenía saldo |
| 3 | `HTTP 200`, `0.0s` | Generación real de 43.5 s — **este cero sí significa algo** |

Los tres ceros son idénticos en la salida. Lo que delató a los dos primeros no fue
ninguna comprobación: fue que **el tiempo total no cuadraba** — 0.1 s para algo
que debía tardar decenas de segundos.

### Es la misma familia que R1, R2 y R3

Un resultado plausible que no significa lo que parece. Igual que el verificador
que medía «cifra + unidad» y decía medir «hay un valor numérico», acá el arnés
medía «no hubo transacción abierta» y decía medir «la transacción ya no abarca la
llamada al modelo». Son cosas distintas cuando la llamada no ocurre.

### Cómo se aplica

La medición tiene que llevar **un testigo de que el camino se ejercitó**, no solo
la métrica. En este caso alcanzaba con cualquiera de estos, y conviene imprimir
los tres:

- el tiempo total (una generación real no baja de decenas de segundos);
- el efecto observable (`estado_generacion: generado`, el Dashboard persistido);
- el consumo registrado (una fila nueva en `uso_api`).

Vale para cualquier medición de una ausencia: si el número puede salir del camino
corto **y** del largo, no distingue nada por sí solo.

---

## D-005 — Un concepto "unificado" de la síntesis tiene tipos incompatibles entre las dos vistas

**CERRADO 2026-09-05** · encontrado 2026-09-04 · bloqueaba el cableado del informe

**Cómo se cerró: des-unificando.** Eran dos cosas distintas, no dos nombres del
mismo dato — lo decide la evidencia de los propios esquemas, no una preferencia:

- Las **reglas de presencia son incompatibles**: `razonamiento_diagnostico` es
  "siempre presente" y `clinical_reasoning_journal` admite null legítimo en un
  caso incipiente. Dos nombres del mismo dato no pueden diferir en eso; si fueran
  lo mismo, un caso incipiente dejaría al informe sin su sección más importante.
- El informe **ya cubre lo cronológico** en `historia_clinica` y
  `evolucion_clinica`, que es lo que el arreglo fecha/estado/motivo describe.
  `razonamiento_diagnostico` no es la evolución: es la argumentación.

La síntesis ahora carga las dos, como con `confianza`/`probabilidad`. El diario
estructurado queda en el **núcleo** (lo usa el dashboard) y la narrativa en el
**complemento** — sale del `origen` del campo, así que no se genera cuando nadie
pide el informe.

Y `verificar_sintesis_esquema.ts` compara **tipos** además de presencia (punto
4b). Se comprobó que el chequeo nuevo detecta el defecto: reponiendo la
unificación reporta `array|null ≠ null|string ← INCOMPATIBLES` y falla.

Verificado de punta a punta, 12/12: el informe genera (16.470 bytes), y el
segundo informe sobre síntesis vigente sale en **0.3 s con consumo cero**.

---



`CONCEPTOS_UNIFICADOS` (`sintesisClinica.ts`) declara que estos tres nombres son
el mismo concepto:

```
sintesis: "diario_de_razonamiento"
dashboard: "clinical_reasoning_journal"
informe:   "razonamiento_diagnostico"
```

Pero no son la misma **forma**:

| Campo | Tipo |
|---|---|
| `sintesis.diario_de_razonamiento` | `array` de `{fecha, hipotesis, estado, motivo}` |
| `dashboard.clinical_reasoning_journal` | `array` (igual) |
| `informe.razonamiento_diagnostico` | **`string`** — prosa |

La síntesis adoptó la forma del dashboard. Al proyectar el informe, ese array
llega a `construirCuerpoInforme`, que hace `texto.split()` sobre él y falla con
`TypeError: texto.split is not a function`. Medido: el informe devuelve HTTP 500
después de generar (y cobrar) la síntesis completa.

Los otros tres conceptos unificados sí son compatibles — `estado_clinico` es
`object` en las tres.

### Por qué no se arregla en la proyección

`proyectarInforme` renombra la clave de primer nivel y **nunca traduce valores**;
es lo que garantiza que las dos vistas no puedan contradecirse. Convertir el
array en prosa ahí sería que la proyección interprete, que es exactamente lo que
la fuente única existe para impedir.

### Es el error que el propio módulo ya advierte

`sintesisClinica.ts` documenta no fusionar `clinical_confidence` con
`matriz_evidencia` porque "el relevamiento los emparejó por posición" y son cosas
distintas: *"fusionarlas sería repetir el error de confianza/probabilidad, con
otro disfraz"*. Este caso es el mismo: la narrativa del razonamiento (informe) y
el registro de hipótesis activas/descartadas (dashboard) se emparejaron por tema,
no por ser el mismo dato.

### El verificador no lo detecta

`verificar_sintesis_esquema.ts` dice `[OK] la síntesis es superconjunto de las dos
vistas y el dashboard manda`. Comprueba **presencia de campos**, no compatibilidad
de tipos — así que pasó mientras un concepto unificado tenía dos formas
incompatibles. Misma familia que R1/R2/R4: mide algo más estrecho de lo que dice.
Su propio mensaje nombra la causa sin advertirla: *"el dashboard manda"*.

### Criterio de cierre

Es una decisión de producto sobre qué dice la sección "Razonamiento Diagnóstico"
del informe, que es un documento que se entrega:

- **Des-unificar**: la síntesis lleva las dos cosas — el diario estructurado para
  el dashboard y la narrativa para el informe. Cuesta un campo más en el esquema
  y que el modelo escriba las dos, pero cada vista recibe lo que su formato pide.
- **Unificar de verdad**: el informe pasa a renderizar el diario estructurado
  (fecha, hipótesis, estado, motivo). Una sola fuente sin duplicar, pero cambia lo
  que ve el veterinario y el tutor.

Y en cualquier caso, que `verificar_sintesis_esquema.ts` compare tipos además de
presencia.

---

## D-006 — Una clínica cuyo médico escribió un mensaje no se puede purgar nunca

**CERRADO** · abierto 2026-11-25 durante la verificación de `vetline-clinic-09a`
(facturador de Costa Rica), cerrado el mismo día por decisión explícita.
**No tenía nada que ver con la facturación**: apareció porque el barrido de
verificadores existentes dejó en rojo a `verificar_cambio4_purga_consumo`.

`DELETE FROM tenants` fallaba con:

```
mensajes_autor_persona_id_fkey
Key (id)=(…) is still referenced from table "mensajes".
```

`purga.ts::ejecutarPurgas` atrapaba el error y hacía `ROLLBACK` dentro de un
`catch`, así que **la clínica no se eliminaba y quedaba pendiente
indefinidamente**, en silencio salvo una línea de log. Y como
`mensajes.autor_persona_id` se llena en cuanto un médico escribe en el chat —que
es el uso normal del producto— afectaba a **cualquier** clínica con actividad.

### La decisión

> *«`mensajes.autor_persona_id` mantiene su regla: un médico no se borra en la
> operación normal, se desactiva, y sus mensajes son historial clínico. Que la
> purga deje de bloquearse, ordenando el borrado para que los mensajes se
> eliminen antes que las personas, o haciendo esa restricción DEFERRABLE
> INITIALLY DEFERRED, lo que sea más simple y seguro.»*

Se midió antes de elegir, y la medición cambió la respuesta: **no era una FK,
eran 42**. Toda FK `NO ACTION` entre dos tablas que la purga borra por cascada
tiene el mismo problema, porque cada rama de la cascada de `DELETE FROM tenants`
es **su propia sentencia interna** y `NO ACTION` se chequea al final de cada
sentencia — así que si la rama que borra `personas` corre antes que la que borra
`mensajes`, falla, y el orden entre ramas no se controla desde la aplicación.

Por eso **ordenar los borrados quedó descartado**: habría arreglado 1 de 42 y se
habría vuelto a romper con la 43ª, que es cualquier tabla nueva de Vetline Clinic.

### Lo que se hizo

1. **Migración `092_purga_fk_diferidas.sql`** — las 42 constraints pasan a
   `DEFERRABLE INITIALLY DEFERRED`. El chequeo se corre al `COMMIT`, cuando ya no
   existe ninguna de las dos filas. Están escritas una por una, no en un bucle
   `DO`: una migración tiene que hacer siempre lo mismo, corra cuando corra.
   La migración termina con un bloque que recalcula el cierre de la cascada y
   **falla** si quedó alguna sin diferir.
2. **La regla NO se debilitó.** La FK sigue existiendo y sigue siendo `NO ACTION`:
   borrar un médico que escribió un mensaje sigue prohibido, solo que el error
   llega en el `COMMIT`. Verificado como aserción, no como comentario.
3. **`restablecimientos_contrasena`** — encontrada al clasificar las 42: es de la
   misma familia pero **diferir no la arregla**, porque la fila que apunta
   sobrevive al `COMMIT`. La purga la borra a mano, como ya hacía con
   `notificaciones_callback`. Cualquier clínica cuyo usuario alguna vez usó
   «olvidé mi contraseña» también estaba trabada, y eso **no estaba en el
   síntoma original**.
4. **El SQL de esas dos vive en `tablasTenant.ts`**
   (`TABLAS_BORRADO_MANUAL_SIN_TENANT_ID`), no en `purga.ts`, para que la
   auditoría lea exactamente lo que la purga borra y no una copia.

### El segundo criterio de cierre: que la auditoría cubra la familia

El chequeo viejo de `auditoriaRls.job.ts` miraba FK **a `tenants`** sin cascada:
más estrecho que el concepto que decía cubrir, y por eso dejó pasar esto durante
meses. Ahora calcula qué tablas borra la purga —cierre transitivo de las cascadas
desde `tenants`, más las que borra a mano— y mira **toda** FK que apunte ahí
dentro, con el remedio que corresponde a cada caso:

| Situación | Remedio que reporta |
|---|---|
| La fila que apunta también se borra | `DEFERRABLE INITIALLY DEFERRED` |
| La fila que apunta sobrevive | borrado manual en la purga |

### Evidencia

| Verificador | Resultado |
|---|---|
| `verificar_cambio4_purga_consumo` | **TODO OK** — era el que estaba en rojo |
| `verificar_purga_completa` (nuevo) | **19 OK, 0 FAIL** |
| `verificar_auditoria_rls_reforzada` | **TODO OK**, con sección 3b nueva |

`verificar_purga_completa` no usa una lista escrita a mano: calcula del esquema
qué tablas pueden trabar (52 FK de 27 tablas), arma una clínica con una fila en
cada una, y la purga. La sección 5 confirma que la FK sigue prohibiendo lo que
prohibía. En `verificar_auditoria_rls_reforzada`, la sección 3b crea los dos
casos con remedio distinto y confirma que el chequeo los distingue y que diferir
apaga uno y no el otro — un chequeo que no falla contra el defecto no vale nada.

Correr `verificar_purga_completa` **purgó de paso 3 clínicas de prueba reales**
que llevaban días atascadas en `ventana_purga`: evidencia directa de que el
defecto estaba frenando purgas, no solo de que podía.

### Para antes del próximo despliegue

`npm run purga-pendiente` — **solo lectura** (abre `BEGIN TRANSACTION READ ONLY`).
Lista las clínicas que la purga va a eliminar en la próxima corrida, las que
tienen fecha futura, cuáles presentan el síntoma de D-006 y si la migración 092
está aplicada. Se probó que **detecta**, no solo que imprime «ninguna»: se creó
una clínica pendiente descartable y la listó.

No hay variante `:prod` compilada a propósito: `tsconfig.build.json` excluye
`src/scripts`, así que `node dist/scripts/…` sería un comando roto justo en el
momento en que más importa que funcione.

---

## D-007 — CERRADO el 2026-11-30 — Una aserción de `verificar_finanzas_10a` dependía de la hora de la máquina

**Encontrado** el 2026-11-27, corriendo la batería de regresión del prompt 12 a
las **20:02 UTC**.

`verificar_finanzas_10a.ts` afirma «el recordatorio sale», y a esa hora falla con
*«No se envió: Fuera de la franja 08:00–20:00. Se manda a las 08:00»*.

**No es un defecto del código que prueba.** La franja horaria es una política
deliberada del 10a —no se le escribe a un cliente a las once de la noche— y está
funcionando. El defecto es del verificador: **una aserción que pasa a las 15:00 y
falla a las 20:30 no distingue un código roto de un reloj**, y eso es
exactamente lo que un verificador tiene que hacer. Durante doce horas de cada
día, la batería de regresión de finanzas da un rojo que hay que interpretar a
mano, y el día que ese rojo sea real nadie lo va a mirar.

Leído y confirmado contra la fuente (regla de admisión R1): la franja sale de
`politicaNumero` en `finanzas/cobranza.ts`; el verificador no la fija ni la
mueve.

### Criterio de cierre

El verificador fija la franja antes de la aserción —guardando la política de la
clínica de prueba con una ventana que incluya la hora de la corrida— **o** afirma
las dos ramas: dentro de la franja se envía, fuera de la franja se rechaza con su
motivo. La segunda es mejor: prueba la política, que hoy no está probada.

Se cierra cuando `verificar_finanzas_10a` dé **TODO OK** corriéndolo dos veces
con el reloj del contenedor puesto en una hora de cada lado de la franja.

---

## D-008 — `verificar_ventas_caja` se corta en su sección 13 (abono con REP)

**Encontrado** el 2026-11-30, corriendo la batería de caja antes de cerrar el §6
de los ajustes de la revisión.

El verificador llega hasta la sección 12 en verde y muere en la 13 con:

```
Error: No existe el comprobante undefined.
    at registrarAbono (/app/src/ventas/credito.ts:243:36)
```

La segunda venta a crédito (`cobroCredito2`) devuelve **sin** `comprobanteId`,
mientras la primera —en la sección 12, con la misma forma de llamada— lo devuelve
y su aserción pasa. Como el abono se arma con `cobroCredito2.comprobanteId!`, el
`!` tapa el `undefined` y el error aparece recién adentro de `registrarAbono`,
hablando de un comprobante que nunca existió.

**ES PREVIO A LOS CAMBIOS DEL §6, y está comprobado, no supuesto:** se corrió el
mismo verificador con `git stash -u` sobre el árbol limpio y falla exactamente
igual, en la misma línea.

Leído contra la fuente (regla de admisión R1), y lo que quedó **descartado** para
que la próxima pasada no lo repita:

- No es la idempotencia: la clave es `cuenta:<id>` y las dos ventas son de
  cuentas distintas. Y el camino de idempotencia de `emision.ts` devuelve
  `comprobanteId` igual.
- No es «ya estaba facturada»: `hayQueFacturar` cuenta los cobros **de esa
  cuenta**, y la segunda cuenta no tiene ninguno.
- No es una excepción comida: `cobrar` no envuelve la emisión en un `try`, así
  que un fallo de `emitir` habría cortado la corrida antes.

Lo que falta es ver, con la llamada delante, qué devuelve `emitir` en la segunda
venta a crédito. Se dejó acá en vez de seguir, por el tope de tiempo de la
sesión.

**Lo que esto NO invalida:** las secciones 1 a 12 pasan, y el §6 trae su propio
verificador —`verificar_lineas_en_caja`, 23 aserciones, en verde— que cubre
servicios cobrables, edición de líneas, el control del precio y la devolución al
lote.

### Criterio de cierre

`verificar_ventas_caja` da **TODO OK** de punta a punta. Y, aparte del arreglo:
la sección 13 afirma `!!cobroCredito2.comprobanteId` **antes** de usarlo, para
que un `undefined` se reporte donde nace y no tres funciones más adelante — el
`!` de TypeScript es lo que hizo que este fallo cueste leerlo.

**CERRADO el 2026-11-30**, y se cobró dos veces antes de cerrarse: el mismo defecto estaba en
`verificar_crm_14`, donde costó media hora de `git stash` creyendo que un cambio del día había roto
siete aserciones. A las 18:44 daba TODO OK; a las 20:09, siete fallas, con el mismo código.

Los dos verificadores **fijan la franja** y **afirman las dos ramas**, que era la opción que el
criterio de cierre marcaba como mejor: con una franja que no incluye la hora actual el envío se
rechaza con su motivo, y con la franja abierta sale. Fijar la franja prueba el envío; afirmar las dos
prueba la política, que hasta hoy no estaba probada.

Dos detalles que hicieron falta y valen para el próximo:

- en `verificar_crm_14` el cliente de la prueba **no se fija por índice**: se busca el primero
  contactable. El primer intento se estrelló con el cliente 0, que tiene la mascota de baja —otra
  exclusión distinta—;
- en `verificar_finanzas_10a` la rama del rechazo va **al final**, y con la ventana de duplicados en
  cero: un intento rechazado deja su fila y su evento igual (ver D-009), y probarlo primero rompía
  las aserciones de después.

---

## D-009 — CERRADO el 2026-11-30 — Un aviso rechazado por la franja horaria se perdía

**Encontrado** el 2026-11-30, cerrando D-007.

`recordarSaldo` (`finanzas/cobranza.ts`) escribe la fila de
`fin_recordatorios_saldo` **aunque el envío no haya salido**, y deja además
su evento en la línea de tiempo del CRM. Su propio comentario lo declara
deliberado: *«El recordatorio se anota igual —la clínica intentó— pero se
devuelve el motivo para que la pantalla lo diga»*.

**Para el caso del consentimiento, la decisión es correcta.** El cliente dijo que no; volver a
intentarlo mañana no cambia nada, y que quede el intento es información.

**Para la franja horaria no lo es**, y son dos cosas distintas metidas en el mismo camino:

1. La fila consume `cobranza.dias_entre_recordatorios`. Un intento a las 21:00 **gasta el
   recordatorio de los próximos catorce días sin que al cliente le llegue nada**.
2. El motivo que devuelve dice *«Se manda a las 08:00»* y **nada lo manda**. Es el mismo patrón que
   la regla de «los nombres deben describir lo real»: el texto promete un comportamiento que no
   existe.

Leído y confirmado contra la fuente (regla de admisión R1): `recordarSaldo` inserta la fila después
de `emitirNotificacion` sin mirar el estado, y no hay ningún job que reintente un
`recordatorio_saldo` fallido.

### Criterio de cierre

Una de las dos, y la primera es mejor:

- **que el rechazo por franja encole el envío** para la primera hora de la franja, y entonces el
  mensaje sea verdad; o
- **que un rechazo por franja no escriba la fila** ni el evento, y que la pantalla diga «fuera de
  horario, vuelva a intentarlo a partir de las 08:00» sin prometer nada.

Se cierra cuando un intento fuera de la franja, seguido de otro dentro de la franja el mismo día,
**entregue el recordatorio** — y cuando `verificar_finanzas_10a` pueda afirmar la rama del rechazo
**sin borrar filas a mano**, que es lo que hoy tiene que hacer.

**CERRADO el 2026-11-30** con la decisión de Miguel: *«encola el recordatorio para la primera hora
de la franja permitida, salvo que a esa hora ya no tenga sentido (la cita ya pasó, se canceló o se
reprogramó, o el preventivo ya se aplicó). En ese caso no se envía: queda registrado como vencido con
su motivo»*.

**Y era más grande que como estaba escrito acá.** D-009 hablaba del recordatorio de saldo, pero la
franja bloquea **todos** los tipos: un `recordatorio_cita` disparado a las 20:30 se perdía igual, con
un motivo que decía «se manda a las 08:00» sin que nada lo mandara.

Lo construido (migración 203 y `notificacionesEncoladas.ts`):

- dos estados nuevos: **`encolada`** —con `reintentar_en` y los `datos_correo` guardados, que hacen
  falta para armar la plantilla después— y **`vencida`**, que no es «fallida»: fallida es «se intentó
  y no se pudo», vencida es «se dejó de intentar a propósito, y acá está el motivo»;
- la relevancia se vuelve a preguntar **antes** de mandar, por tipo: la cita tiene que existir, no
  estar cancelada ni no-presentada y no haber pasado; el preventivo no tiene que haberse aplicado
  después; el saldo tiene que seguir pendiente;
- **dos reintentos y se abandona**, para que un aviso no gire en el vacío si la franja nunca abre;
- el despacho se extrajo a `despacharNotificacion` y la cola lo reusa **sin insertar otra fila**. El
  primer intento reemitía llamando a `emitirNotificacion` y lo frenó la base:
  `idx_notificaciones_recordatorio_unico` garantiza una sola notificación de `recordatorio_cita` por
  cita. El índice tenía razón; lo que estaba mal era el reintento.

**Dos arreglos que la decisión necesitaba y no estaban pedidos:**

1. `porQueNoSePuedeRecordar` contaba **todos** los recordatorios, incluidos los bloqueados. Sin
   cambiarlo, el encolado llegaba a las 08:00 y se marcaba vencido por «ya se le recordó»: **nunca
   podría salir**. Ahora «ya se le recordó» significa que el mensaje **salió**.
2. `recordarSaldo` devolvía `enviado: true` para un aviso encolado —solo distinguía «fallida»—, así
   que la pantalla le decía «listo» a la recepción y al cliente no le llegaba nada.

**Verificado:** `verificar_notificaciones_encoladas.ts`, **14/14**, con las dos ramas: encola →
sale; encola → la cita se canceló → **vencida con su motivo**. Más la cita que ya pasó, el
preventivo ya aplicado, y que un bloqueado no consume su ventana. `verificar_finanzas_10a` quedó en
verde con su rama de la franja **aislada** (ver abajo).

### La lección de método, que costó dos intentos

La rama «fuera de la franja» de `verificar_finanzas_10a` pasaba por el motivo equivocado: el rechazo
venía de «ya se le recordó», no de la franja. Los dos arreglos malos fueron **aceptar cualquiera de
los dos motivos** —debilitar la prueba hasta que pase— y **poner la ventana en cero**, que la propia
política rechaza porque su mínimo es 1. El bueno fue **moverla** a después de la aserción que ya
comprueba que la ventana está abierta: **lo que se prueba tiene que ser lo único que bloquea.**


---

## D-010 — «Hoy» en UTC — **CERRADO** el 2026-11-30

**Encontrado** el 2026-11-30 a las 19:50 de Costa Rica, mientras se verificaba otra cosa.
**Corregido el mismo día, a pedido de Miguel.** Se deja escrito porque la forma de cerrarlo
es lo que impide que vuelva, y porque dejó una capa más abierta (D-011).

### Qué pasa

`backend/src/fecha.ts` existe justamente para esto, y su primer comentario lo dice:

> Único punto para "hoy" en la zona horaria de la clínica — **nunca**
> `new Date().toISOString().slice(0, 10)`, que da el día en UTC.

Hay **26 usos de ese patrón** en 17 archivos del backend —sin contar los scripts—, y 19 archivos
del frontend con la misma forma. El contenedor corre en UTC, así que **entre las 18:00 y la
medianoche de Costa Rica «hoy» es mañana**.

### Cómo se descubrió, y por qué importa

El verificador del 16b empezó a fallar a las 19:50 sin que nadie hubiera tocado su código: el bloque
de iniciativas del resumen de la mañana comparaba `medidoEn.slice(0, 10)` —texto del `timestamptz`,
que Postgres escribe en UTC— contra un `hoy` sacado de `fechaHoyEnZona`. Entre las 18:00 y la
medianoche, **una iniciativa medida hoy no entraba en el resumen**. Ese caso quedó corregido.

Es la misma familia que los dos defectos de zona corregidos el mismo día: la franja de silencio
juzgada con la hora del servidor, y los verificadores que simulaban horas con `setHours`.

### Los archivos

```
asesor/acciones.ts          crm/tareas.ts                  finanzas/flujoCaja.ts
asesor/asesor.ts            fidelizacion/avisosPaquetes.ts finanzas/paquetesPrepagados.ts
asesor/herramientas.ts      fidelizacion/consumoPaquetes.ts finanzas/rentabilidad.ts
asesor/iniciativas.ts       fidelizacion/operacionesPaquetes.ts routes/crmGestion.routes.ts
fecha.ts (el respaldo)      fidelizacion/paquetes.ts       routes/respuestaPublica.routes.ts
                            fidelizacion/referidos.ts
                            fidelizacion/voz.ts
```

No todos pesan lo mismo. Los que deciden **si algo venció** —un paquete, un beneficio, un
presupuesto— se corren un día entero para cualquier clínica al oeste de Greenwich, y los que solo
etiquetan un registro con la fecha de creación molestan menos.

### Criterio de cierre

1. Ningún archivo del backend fuera de `fecha.ts` contiene
   `new Date().toISOString().slice(0, 10)`; el que necesita «hoy» llama a `fechaHoyEnZona` con la
   zona de la clínica —`req.auth!.zonaHoraria` en las rutas, `zonaDeLaClinica` en el dominio—.
2. Un verificador que falle si el patrón reaparece, del mismo estilo que el de las tarjetas: es la
   única forma de que no vuelva, porque escribirlo es más corto que la forma correcta.
3. Una prueba que corra con el reloj simulado a las 20:00 de Costa Rica y afirme que «hoy» sigue
   siendo el día de la clínica. Sin esa prueba, el defecto solo se ve de noche — que es exactamente
   cómo apareció.

### Cómo se cerró

- **Una sola función, y más corta que la incorrecta.** `hoyEnLaClinica(db, tenantId)` en el
  dominio y `fechaHoyEnZona(req.auth!.zonaHoraria)` en las rutas. Que la forma correcta sea igual
  de corta que la mala es parte del arreglo: la mala apareció 44 veces porque se escribía rápido.
- **Los 25 usos del backend y los 18 del frontend, reemplazados.** Tres casos no eran un `hoy`
  suelto y se resolvieron distinto: el `periodoDesdeParametros` del asesor perdió su valor por
  omisión —ahora quien llama pasa el día de la clínica, que tiene en el contexto—, `periodoDe`
  recibe la zona en sus parámetros, y el pie de las exportaciones fecha en el reloj de la clínica
  cuando lo sabe.
- **Tres defectos más, encontrados por el barrido:** la clave de deduplicación del programa de
  recuperación usaba el mes UTC —el último día del mes, después de las 18:00, el mismo cliente se
  podía volver a inscribir—; la proyección de flujo podía arrancar una semana tarde un domingo a
  la noche; y el registro de una venta en contingencia prellenaba la hora **seis horas adelante**.
- **Dos guardias, porque la regla sin guardia se olvida:** una regla de ESLint
  (`no-restricted-syntax`) que **rompe el build** del frontend, y `verificar_dia_de_la_clinica.ts`
  para el backend —que no tiene ESLint—, dentro de `antes-del-despliegue`. Las dos distinguen
  `new Date()` sin argumentos de `new Date(unaFecha)`: la segunda es correcta y la primera no.
- **La prueba que el pedido nombra:** las 19:00 y las 23:59 de Costa Rica siguen siendo hoy, y la
  prueba además afirma que en UTC esas dos horas caen en otro día —si no, pasaría por el motivo
  equivocado—. Y que una clínica en Madrid obtiene otro día: la zona es de cada clínica.
- **Una sola excepción, con su motivo escrito:** el pie de una exportación sin zona conocida
  imprime la hora UTC y lo dice en el documento.

**Regresiones que destapó, todas de fixtures:** tres verificadores fechaban sus datos en UTC y
comparaban contra el día de la clínica. Y el del 15a pasaba o fallaba **según la hora a la que se
corriera**, porque dependía de la franja 08:00–20:00 sin abrirla (D-007).

---

## D-011 — El mismo problema, una capa más abajo: `::date` en SQL

**Encontrado** el 2026-11-30 al cerrar D-010. **No corregido.**

### Qué pasa

Hay **74 consultas** en el backend que filtran o agrupan con `algo::date BETWEEN ...` sobre una
columna `timestamptz`. Ese `::date` lo resuelve Postgres **en la zona de la sesión**, que es UTC:
un consumo registrado a las 21:00 de Costa Rica cuenta como del día siguiente.

Se ve en los reportes por período: el ingreso de una tarde se mueve al día siguiente, y el último
día del mes se mueve al mes siguiente. El efecto es sistemático en todo lo que se mire por día.

### Cómo apareció

Al pasar los fixtures de tres verificadores al día de la clínica, sus lecturas por período
quedaron en cero: los datos que acababan de crear estaban fechados «mañana» para la consulta.
Esos fixtures ahora leen hasta mañana **con el motivo escrito al lado**, y ese comentario es el
recordatorio de que esto sigue abierto.

### Criterio de cierre

1. Las consultas que agrupan o filtran por día usan la zona de la clínica:
   `(creado_en AT TIME ZONE z.zona)::date`, con la zona leída del tenant —el patrón ya está escrito
   en `estacionalidad/serie.ts` y en `proximaVezQueSeanLasHoras`—.
2. Un verificador que compruebe, con datos creados a una hora conocida de la tarde, que el reporte
   del día los cuenta en el día correcto.
3. Los fixtures que hoy leen «hasta mañana» vuelven a leer hasta hoy: son el síntoma, y cuando
   dejen de hacer falta es que está cerrado.

### Por qué no se corrigió con D-010

Son 74 consultas, cada una con su propio `FROM`, y el arreglo no es textual: hay que meter la zona
del tenant en la consulta, que en varias implica un `JOIN` nuevo. Es un trabajo propio, y hacerlo
a las apuradas dentro de otro cambia reportes de plata sin una prueba que los cuide.

---

## D-012 — Dos reglas distintas para el esperado del arqueo, en dos archivos

**Encontrado** el 2026-12-01, construyendo la explicación del arqueo para el asesor (16b).
**No corregido**: cuál de las dos cabeceras está mal es una decisión del producto sobre la caja.

### El dato

`backend/src/ventas/caja.ts`, cabecera del módulo:

> «**el esperado lo calcula el sistema y el declarado lo escribe la persona**, por separado. Si la
> pantalla mostrara el esperado en el momento de contar, nadie va a contar, y el arqueo dejaría de
> detectar nada.»

`frontend/src/pages/ventas/CajaDelDia.tsx`, cabecera de la pantalla:

> «el esperado **NO se precarga** en el campo del declarado. […] El esperado **se muestra igual**
> —no es un examen sorpresa— pero en otra columna.»

Y la pantalla, línea 580, tiene una tarjeta **«Lo que debería haber»** con el esperado por medio de
pago, visible durante todo el día con solo `caja.ver`.

### Qué cumple el código

La regla del frontend: el esperado se muestra, y lo que no se hace es precargarlo en el campo de lo
contado. El cierre muestra las dos columnas lado a lado y la diferencia aparece al escribir.

### Por qué importa que las dos cabeceras no coincidan

No es un problema de prolijidad. Quien lea `caja.ts` para construir algo nuevo —y eso ya pasó: la
herramienta del asesor— va a creer que el esperado es un dato reservado y va a diseñar en
consecuencia. Es el mismo patrón de «un dato en dos lugares»: hoy nadie se rompe, y la divergencia
no avisa.

### Criterio de cierre

Decidir cuál de las dos reglas es la del producto y dejar **una sola** escrita:

- si el esperado se puede ver durante el día → corregir la cabecera de `caja.ts`, que es la que
  afirma lo contrario;
- si no se puede ver hasta declarar → sacar la tarjeta «Lo que debería haber» de la pantalla de la
  sesión abierta y dejarla solo en el cierre, después de declarar.

Lo que **no** se puede dejar es que las dos convivan. Mientras tanto, la explicación del asesor
(`asesor/explicaciones.ts`, clave `caja.arqueo`) describe lo que la pantalla hace de verdad.

---

## D-013 — CERRADO el 2026-12-04 — Nadie puede cambiar su propia contraseña

**Encontrado** el 2026-12-02, creando a mano el primer usuario de Medicavet en producción.
**Admitido por R1**: se leyó la fuente, se midió contra el Keycloak de producción y se confirmó la
ausencia.

### Qué pasa

No hay forma de que una persona que ya entró cambie su contraseña. Los tres caminos imaginables
están cerrados, cada uno por su motivo:

1. **Una pantalla «cambiar mi contraseña» dentro de la sesión: no existe.** Las únicas pantallas
   que tocan contraseñas son `Login.tsx`, `RestablecerContrasena.tsx`,
   `EstablecerContrasenaNueva.tsx`, `InvitacionMedico.tsx` y `Registro.tsx` — todas públicas, todas
   antes de entrar.
2. **«Olvidé mi contraseña» manda un correo**, y durante el arranque los envíos están apagados a
   propósito (`CORREOS_APAGADOS=1`). Con la bandera puesta, `email.ts` simula y no sale nada: el
   enlace nunca llega.
3. **Forzar el cambio desde Keycloak deja la cuenta sin poder entrar.** Se intentó: la acción
   requerida `UPDATE_PASSWORD` sobre el usuario hace que Keycloak rechace el *direct grant* con el
   que Vetline pide el token desde su propio formulario de ingreso:

   ```
   {"error":"invalid_grant","error_description":"Account is not fully set up"}
   ```

   que el frontend muestra como «Correo o contraseña incorrectos», apuntando al lugar equivocado.
   La opción se quitó de `keycloakAdmin.ts` con la medición escrita al lado.

### Por qué importa ahora

El usuario del arranque de una clínica nace con una contraseña que alguien tecleó en una terminal.
Hoy esa contraseña es permanente: no hay manera de rotarla sin entrar a la consola de Keycloak.

### Criterio de cierre

Una pantalla propia de Vetline —«Mi perfil › Cambiar contraseña»— que pida la actual, valide la
nueva con las mismas reglas que `EstablecerContrasenaNueva` y llame a
`restablecerContrasenaUsuarioKeycloak` con `temporary: false`. No sirve una acción requerida de
Keycloak: el motivo está medido arriba.

Con eso construido, el «cambio obligatorio en el primer ingreso» pasa a ser una marca en `personas`
que el frontend respeta después del login, que es donde debió vivir siempre.

### Cómo se cerró — 2026-12-04

`/mi-perfil/contraseña` (`frontend/src/pages/MiContrasena.tsx`) contra
`POST /api/auth/mi-contrasena`, con la lógica en `backend/src/contrasenaPropia.ts`: pide la actual y
**la comprueba contra Keycloak** con `obtenerTokenParaUsuario` —la única forma, porque la API de
administración puede cambiar una contraseña pero no verificarla— y aplica
`restablecerContrasenaUsuarioKeycloak`, que ya usa `temporary: false`. Entrada en el menú lateral,
junto a «Mi calendario», para todo el personal.

Verificado por `verificar_contrasena_propia.ts` (24 aserciones, en la cadena previa al despliegue)
con usuarios descartables: la contraseña nueva entra, la vieja deja de entrar, y con la actual
equivocada no se mueve nada. Informe: `docs/reportes/cambiar-mi-contrasena-2026-12-04.md`.

**Lo que este cierre NO incluye**, y sigue pendiente: el «cambio obligatorio en el primer ingreso»
como marca en `personas`. Hoy el usuario del arranque puede rotar su contraseña, pero nada lo obliga.
El segundo párrafo de este criterio queda abierto como pedido aparte.

---

## D-014 — La migración 253 de la app del cliente borra `whatsapp_asistido` del CHECK del canal

**Encontrado el 2026-12-04**, al unir `vetline-clinic/20-whatsapp-asistido` (punto 22 de la cola).
**No corregido**: la corrección vive en la rama de la app, que todavía no se unió.

### Qué pasa

Dos ramas se escribieron en paralelo y las dos tocaron el mismo CHECK:

| Migración | Rama | Cómo deja `notificaciones_canal_check` |
|---|---|---|
| **243** | `20-whatsapp-asistido` | `('correo','whatsapp','whatsapp_asistido')` |
| **253** | `app-cliente/fase-1` | `('correo','whatsapp','push')` — **sin `whatsapp_asistido`** |

La 253 tiene el número más alto, así que **corre última** y gana. El día que la rama de la app se
una y se despliegue, cualquier aviso que intente guardarse con `canal = 'whatsapp_asistido'` va a
fallar con `23514 violates check constraint`. Hoy no se nota porque **el canal está apagado en todas
las clínicas** (migración 248) y nadie escribe ese valor.

Se vio de verdad: en la base de desarrollo —compartida con la otra copia de trabajo— el CHECK ya
estaba en la versión de la 253, y `verificar_whatsapp_asistido` falló con ese error exacto hasta que
la migración 248 lo dejó completo otra vez.

### Criterio de cierre

Al unir la rama de la app (`docs/prompts/vetline-clinic-union-y-despliegue-app-cliente.md`), el CHECK
tiene que quedar con **los cuatro valores**: `('correo','whatsapp','whatsapp_asistido','push')`, sea
corrigiendo la 253 antes de unirla o con una migración posterior que lo declare completo. Y una
aserción que lo lea de `pg_constraint` y falle si falta alguno de los cuatro: es la tercera vez que
dos ramas se pisan el mismo CHECK (ver también `correos_enviados.tipo` en la migración 050 y
`crm_consentimientos` en el índice único que cambió cinco veces esta semana).

---

## D-015 — «Comparte y gana»: un compartido no sumaba — CERRADO 2026-12-06

> **Causa encontrada y corregida el 2026-12-06**, en la rama `app-cliente/fase-1`.
>
> **Era del verificador, no del producto.** `verificar_comparte_y_gana.ts` creaba el reto con
> `new Date().toISOString().slice(0, 10)` —la fecha **UTC**— y el producto busca los retos
> vigentes con el día de la clínica (`hoyEnLaClinica`, zona del tenant).
>
> Entre las 00:00 y las 06:00 UTC, en Costa Rica todavía es el día anterior. Entonces
> `hoy (clínica) < desde (UTC)`: `retosVigentes` no devolvía el reto, `anotarCompartido` no
> escribía nada y `progresoDe` contestaba `esperando: 0`. Todo lo demás —la meta, el premio, el
> `TypeError` al leer el premio ausente— era consecuencia. `verificar_instagram_follow.ts` tenía
> la misma función y fallaba por lo mismo.
>
> Coincide con lo medido: fallaba a las **04:0x UTC** y dejó de fallar a las **06:5x**, cuando las
> dos zonas volvieron al mismo día.
>
> **Corregido**: los dos verificadores le preguntan a la base el día de la clínica, igual que el
> producto. Y se agregó una **sección 0 que reproduce el defecto sin esperar a esa hora**: crea un
> reto que empieza hoy y comprueba que `retosVigentes` lo devuelve con el día de la clínica y NO
> lo devuelve con el día anterior. Si alguien vuelve a mezclar las dos fechas, esa aserción lo
> dice a cualquier hora.
>
> Lo que NO era, comprobado: no es que el compartido se descartara por ser de prueba
> (`esPrueba` no lo pasa ningún llamador), ni un `periodo_inicio` escrito por un DEFAULT de la
> base (`anotarCompartido` lo escribe explícito). Y con la clínica un día ADELANTE de UTC
> —`Pacific/Kiritimati`— el verificador pasaba 81/81: el defecto solo aparecía en la dirección
> contraria.

<details><summary>El registro de cuando no se sabía la causa</summary>

## D-015 — «Comparte y gana»: un compartido no sumaba (NO REPRODUCE, sin causa encontrada)

> **Actualizado el 2026-12-06, 06:55 UTC.** Dejó de reproducir. `comparte-y-gana` da **81/81** tres
> veces seguidas y `instagram-follow` también pasa; la cadena completa quedó en verde, 62 pasos sin
> un solo fallo. **No se encontró la causa**, así que el defecto NO se cierra: un verificador que
> pasa de rojo a verde sin que nadie lo arregle es peor que uno que falla, porque la próxima vez
> nadie le va a creer.
>
> El único dato nuevo: cuando fallaba eran las **04:0x UTC**, o sea que en Costa Rica todavía era el
> día anterior; ahora son las 00:5x y las dos zonas están en el mismo día. Es una coincidencia
> sugerente —los compartidos se escriben con el día de la base y se leen con un período calculado en
> TypeScript— pero **no alcanza como explicación**: el reto que fallaba era mensual, y el primero
> del mes es el mismo con las dos zonas. Se mira de nuevo la próxima vez que las zonas discrepen
> (después de las 18:00 de Costa Rica).
>
> Lo que sigue es el registro de cuando fallaba, tal como se midió.

### Lo que pasaba

**Encontrado el 2026-12-05**, al correr la cadena completa antes de desplegar el punto 29.
**No corregido**: es de `app-cliente/fase-1` y no toca nada de lo que ese trabajo cambió.

`npm run comparte-y-gana` fallaba desde su sección 2 y arrastra todo lo que sigue:

```
[FALLO] tocar «Compartir» deja el reto ESPERANDO   { verificados: 0, esperando: 0, ... }
[FALLO] desde WhatsApp sí: 1 de 2
[FALLO] la misma promoción no vuelve a sumar en el período
[FALLO] el compartido sumó en el primer reto
[FALLO] Ana llegó a 2 de 2 y ganó
TypeError: Cannot read properties of undefined (reading 'id')   (al leer el premio que no se emitió)
```

El primer fallo es el que importa: después de `registrar(..., tipo: "compartido")`, `progresoDe`
devuelve **`esperando: 0`**. O el compartido no se escribió en `app_compartidos`, o se escribió con
un `periodo_inicio` distinto del que `progresoDe` busca. Los demás fallos son consecuencia: sin
compartidos no hay meta, sin meta no hay premio, y el guion revienta al leer el premio ausente.

**Y rompe también `npm run instagram-follow`**, en la misma aserción y por la misma causa:

```
[FALLO] el compartido queda esperando
[FALLO] y el compartido pasa a verificado   0
[FALLO] queda anotado que se verificó por mención
```

Son los dos únicos pasos rojos de la cadena; los otros 57 pasan.

### Qué se descartó

- **No lo causó el punto 29.** Se comprobó **guardando el trabajo con `git stash` y corriendo el
  verificador sobre el árbol limpio**: falla exactamente igual, con los mismos siete fallos.
- No es la fecha: los banners y el reto del verificador se crean con fechas relativas
  (`enDias(-1)`, `enDias(20)`, `hoyISO()`).
- No es el cupo ni el tope: el progreso devuelve `cupoRestante: 2`, `cupoTotal: 2`,
  `yaLlegoASuTope: false`.

### Dónde mirar

`registrar()` en `backend/src/appCliente/bannerEventos.ts` devuelve `{ ok: false, error }` en seis
guardas distintas —banner inactivo, ubicación que no corresponde, cliente fuera del público, banner
no compartible…— y **el verificador ignora ese resultado**: si la guarda rechaza el compartido, la
prueba no se entera y falla tres líneas después con un número que no explica nada. Lo primero es
hacer que el verificador afirme `r.ok`; eso va a decir cuál de las seis guardas es.

### Criterio de cierre

`npm run comparte-y-gana` **y `npm run instagram-follow`** en verde, y una aserción que falle con el **motivo** de `registrar`
cuando el compartido no se registre, en vez de fallar después con `esperando: 0`.

### Alcance en producción

El módulo está desplegado. **No se midió si el defecto se reproduce en producción ni si alguna
clínica tiene retos activos**: no se tocó producción para averiguarlo. Antes de prometerle
«Comparte y gana» a una clínica hay que cerrar esto.

> **Al cerrarlo (2026-12-06):** este último párrafo queda sin efecto. El defecto era del
> verificador, así que en producción nunca pudo pasar: el producto siempre usó el día de la
> clínica en los dos lados.

</details>

---

## D-016 — Los lotes cargados antes del 2026-12-06 pueden tener el costo de la caja, no el de la unidad

> **Encontrado y acotado el 2026-12-06**, construyendo el punto 26 (compras completas).
> El código ya está corregido; **las filas viejas no**.

### Qué pasaba

`inv_lotes.costo_unitario` es, por definición de la base, *«el costo de UNA unidad base: el costo
de la caja dividido entre 20»*. Las tres entradas que trabajan con una presentación —la recepción
de una orden, la factura electrónica y la compra de urgencia— pasaban el costo **de la caja** sin
dividirlo por el factor.

Medido con un caso de dos cajas de diez unidades a ₡5 000 la caja: la cuenta por pagar decía
₡10 000 y el inventario valía ₡100 000.

Arrastra más que el inventario: `inv_movimientos.costo_unitario` copia ese número y de ahí sale el
costo de ventas de comisiones, rentabilidad, estacionalidad, paquetes y el asesor —todos calculan
`cantidad_base × costo_unitario`—.

### Qué se corrigió, y qué no

- **Corregido**: `inventario/movimientos.ts` divide por el factor de la presentación en el único
  lugar donde se crea un lote. Lo cubre `compras-completas`, con una aserción que compara el valor
  del inventario contra el monto de la cuenta por pagar de la misma compra.
- **No corregido**: los lotes ya escritos. **No se pueden distinguir** los que traen el costo de la
  caja —escritos por la aplicación— de los que traen el de la unidad —escritos por la semilla y por
  el importador de inventario, que siempre fueron correctos—. Dividir todos corrompería los
  segundos.

### Alcance medido

En la base de desarrollo hay **6 presentaciones de compra con factor mayor que 1**; las demás
tienen factor 1, donde dividir no cambia nada. **Medicavet no tiene ningún producto todavía**, así
que no hay nada suyo que corregir. Las entradas que usan `cantidadBase` —ajustes e importación de
inventario— nunca estuvieron afectadas.

### Criterio de cierre

Una consulta que liste los lotes con factor > 1 cuyo costo no se corresponda con el precio de venta
de su presentación, revisada contra las facturas de compra de esos productos, y corregida una por
una. **No sirve un UPDATE masivo.** Mientras tanto, cualquier clínica que empiece a comprar con
presentaciones de factor > 1 ya queda bien desde la primera compra.

---

## D-017 — El buscador del manual trae la página equivocada en 4 de 59 preguntas

> **Medido el 2026-12-06** con `npm run ayuda-manual`, que desde hoy existe como guion
> con nombre. **No entra todavía en `antes-del-despliegue`**: una cadena con un paso en
> rojo no deja desplegar, y estas cuatro no se arreglan con una línea.

### Cómo se encontró

«Preguntarle al sistema» contestaba «eso todavía no está en el manual» en producción. La causa
principal era que **`ayuda_paginas` estaba vacía** —el cargador nunca corría en el despliegue—, y
eso ya está corregido: 0 → 651 secciones.

Pero al comprobar las dos preguntas del encargo apareció una segunda causa: **`palabrasDe` quitaba
las tildes de la pregunta y el índice se armaba sobre el texto con tildes.** «Campaña» llegaba
como «campana» y no encontraba nada. Corregido aplicando `inmutable_unaccent` en los dos lados.

### Lo que queda

Con las dos correcciones el banco pasa de **53/59 a 55/59**. Las cuatro que siguen fallando no son
de tildes sino de **puntaje**: la página correcta existe, está cargada, y pierde contra otras.

| Pregunta | Esperaba | Trae primero |
|---|---|---|
| ¿Qué pasa cuando firmo la consulta? | `atencion-cierre.md` | `consentimientos-firma.md` |
| ¿Cómo le recuerdo a un cliente que me debe? | `finanzas-cobranza-y-cierre.md` | `clientes-datos-y-contacto.md` |
| ¿Por qué las cuentas por cobrar no cambian cuando cambio el período? | `reportes-dashboards.md` | `caja-arqueo-vales-y-datafono.md` |
| ¿Cómo cargo el historial que trajo el cliente de otra clínica? | `imagenes-y-documentos.md` | `reportes-dashboards.md` |

Tres de las cuatro **ya fallaban antes** de tocar nada: el manual pasó de 47 a 79 páginas y las
nuevas, más largas, entran antes. La cuarta —la del período— es consecuencia del cambio de tildes,
que le movió el puntaje.

Hay además una aserción aparte en rojo: **«la página declara el permiso que su acción necesita»**,
que tampoco se midió hasta hoy.

### Criterio de cierre

`npm run ayuda-manual` en **59/59** con la aserción de permisos en verde, y el guion **dentro de
`antes-del-despliegue`**. Que esté fuera de la cadena es justamente lo que permitió que se
pudriera: nadie lo corría.

---

## D-018 — Diecisiete verificadores calculan «hoy» en UTC — **CERRADO el 7 de diciembre de 2026**

Se revisaron los diecisiete uno por uno. **Dieciséis tenían el defecto de verdad** y pasaron a
`hoyEnLaClinica(pool, tenantId)`; el que queda, `verificar_revision_2026_11_27`, usa el día de UTC
**a propósito** —su trabajo es demostrar que el producto NO lo usa— y lo declara en su propia
línea con `// dia-utc-a-proposito:`.

### Los dieciséis que sí lo tenían

| Archivo | Qué comparaba contra el día de UTC |
|---|---|
| `demo_fidelizacion` (×3) | el vencimiento de las tareas de CRM que después se leen como «vence hoy» |
| `verificar_aprobacion_campanas` | el `desde` de la campaña — la misma forma exacta de D-015 |
| `verificar_asesor_16b` | el horizonte de la iniciativa, contra el día de hoy |
| `verificar_crm` (×3) | la fecha de tres citas, que el producto valida con el día de la clínica |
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

Tres de ellos tenían además el hermano `new Date(Date.now() - N * 86400000)`, que es «N días antes
de hoy en UTC». Mezclado con un extremo que sí salía de la clínica, el rango no era de ninguna de
las dos zonas. Ahora sale de `diasDesde(dia, n)`, que corre un día ya resuelto.

### Lo que cambió en el detector, y por qué

1. **No hay más lista de excepciones.** La `YA_ESTABAN` de diecisiete nombres se borró. La
   excepción ahora es **local**: `// dia-utc-a-proposito: <motivo>` en la línea o la de arriba. Una
   lista central envejece sin que nadie la mire; un comentario al lado del código lo lee el que lo
   está cambiando.
2. **Se mira el código, no la prosa.** Los comentarios se quitan antes de buscar. Sin eso, los dos
   archivos que ya se habían arreglado seguían marcados —porque explican en un comentario cuál era
   la forma mala— y la única manera de ponerlos en verde habría sido **dejar de explicarla**. Por
   lo mismo el detector ya no se excluye a sí mismo.
3. **El detector se prueba a sí mismo**: una aserción le pone un caso delante y comprueba que lo
   encuentra. Un detector que dejó de detectar se ve igual que un repositorio limpio.

---

## D-019 · El compose de desarrollo no está versionado, y ya escondió un defecto

**Encontrado:** 7 de diciembre de 2026, arreglando la presencia visual de la app del cliente.
**Estado:** corregido EN ESTA MÁQUINA, sin forma de que llegue a otra.

`docker-compose.yml` está en `.gitignore` (línea 6) y no hay plantilla de la cual partir. El
servicio `frontend` no declaraba `networks:`, así que Compose lo dejaba en la red por omisión del
proyecto —donde el nombre `backend` no resuelve— y el proxy de `/api` contestaba 500 a **toda ruta
relativa**. Se arregló agregando `networks: [postgres_default]` y `VITE_DEV_API_PROXY`, pero el
arreglo vive en un archivo que git no sigue: en otra máquina el defecto sigue entero.

No se notaba porque casi todo el frontend pide por `VITE_API_URL`, que es absoluta y sale por el
host. Lo encontró la imagen de las promociones, de las pocas que el navegador pide por ruta
relativa (`<img src>`). En producción nginx sirve los dos del mismo origen y esto no ocurre.

**Por qué importa más que un 500 en desarrollo:** el verificador `variables-compose` compara lo
que el backend lee contra `docker-compose.prod.yml`. Del de desarrollo **no hay nada que
comparar**, así que una diferencia entre las dos máquinas no la ve nadie hasta que algo se rompe
raro. Es la misma familia que [[project_vetplatform_reproducibilidad]].

### Criterio de cierre

Existe `docker-compose.example.yml` versionado, sin secretos, con la red y las variables
correctas; `.gitignore` sigue ocultando el real; y un verificador compara que el ejemplo declare,
para cada servicio, al menos la red y las variables que el código necesita.
## D-020 · Cinco verificadores fuera de la cadena llevan tiempo en rojo

**Encontrado:** 7 de diciembre de 2026, al comprobar que los arreglos de D-018 no rompieran nada.
**Estado:** medido y confirmado como **anterior** a esos arreglos; sin corregir.

Para no atribuirme fallas ajenas, cada verificador tocado se corrió también con su versión de
`HEAD`. Cinco fallan **exactamente igual antes y después**, así que el defecto no es de D-018:

| Verificador | Qué dice |
|---|---|
| `verificar_crm` | `there is no unique or exclusion constraint matching the ON CONFLICT specification` |
| `verificar_referidos_y_reservas` | 5 aserciones rojas: el beneficio de bienvenida no se otorga al salir el mensaje |
| `verificar_asesor_16b` | «la semilla tiene las 30 preguntas» → encuentra 49 |
| `verificar_ventas_caja` | `Error: No existe el comprobante undefined` |
| `verificar_fsm_y_origen_receta` | 2 de 6: la transición ampliada desde «programada» |

**Lo que los cinco tienen en común: ninguno está en `antes-del-despliegue`.** Un verificador que
nadie corre no protege nada, y mientras tanto se pudre: cuando alguien finalmente lo corra, no va
a saber cuál de los cambios de las últimas semanas lo rompió. Los de la cadena están todos en
verde justamente porque se corren.

### Criterio de cierre

Los cinco en verde y **dentro de `antes-del-despliegue`**, o —si alguno quedó obsoleto a
propósito— borrado con su motivo. Lo que no puede quedar es un verificador rojo que nadie corre.


---

## D-021 · «Ya existe una cuenta con ese correo» no dice de qué cuenta habla

**Encontrado:** 7 de diciembre de 2026, con el alta de la Dra. Melany en Medicavet.
**Estado:** sin corregir. El incidente puntual se resolvió; el mensaje sigue igual.

### Lo que pasó

Medicavet invitó a la misma persona dos veces: primero a `medicavetcr@gmail.com` (la cuenta de la
clínica) y después a su correo personal. Ese correo personal **ya es su cuenta de GastroCare Vet**,
así que al aceptar, `crearUsuarioKeycloak` recibió un 409 de Keycloak y la pantalla contestó «Ya
existe una cuenta con ese correo».

El mensaje es cierto y **no sirve para nada**: no dice de qué cuenta habla, ni que es de otra
clínica, ni que hoy una cuenta pertenece a una sola. Quien lo lee concluye lo contrario de lo que
pasa —que el alta quedó a medias y hay basura que limpiar— y se pone a buscar un resto en
`personas` que no existe, porque la transacción hace ROLLBACK y no deja nada.

Media hora de diagnóstico fue descartar lo que el mensaje insinuaba.

### Lo que habría que decir

Cuando el 409 viene de Keycloak y el correo pertenece a una persona de **otra** clínica:

> Ese correo ya tiene una cuenta en Vetline, en otra clínica. Hoy una cuenta pertenece a una sola
> clínica: invítela con un correo distinto, o espere a que se pueda trabajar en varias.

Y cuando el correo ya es de **esta** clínica, decirlo también, que es otro caso distinto.

### Criterio de cierre

`aceptarInvitacion` distingue los tres casos —correo de esta clínica, correo de otra clínica,
colisión sin persona detrás— y cada uno tiene su mensaje. Con una aserción por caso.

Relacionado: el relevamiento de **una persona en varias clínicas** (pendiente, ver el backlog).

---

## D-022 · «Ingresos ₡0» en Reportes — CERRADO 2026-12-09, desplegado y medido

**Encontrado:** 2026-12-08, diagnóstico pedido por Miguel.
**Cerrado:** 2026-12-09 de madrugada, en producción.

### Cómo se cerró, y qué quedó medido

Los **siete** lugares que leían `fact_comprobantes` para contestar «cuánto vendimos» pasan a
`ingresoDeVenta()` en `finanzas/costos.ts`, al lado de `INGRESO_CARGO`. Seis quedaron arreglados por
delegación —`ingresos()` del diccionario delega, y los cinco consumidores no se tocaron—; el séptimo,
`metricas/saludNegocio.ts`, se reescribió entero porque agregaba **por cliente** sobre comprobantes:
para Medicavet eso devolvía vacío y el asesor no tenía análisis de clientes.

| Clínica | Rango | Finanzas | Reportes | ¿Igual? |
|---|---|---|---|---|
| Medicavet | 2 al 8 dic | 215 960,20 | 215 960,20 | **sí** |
| Medicavet | noviembre | 7 226 158,42 | 7 226 158,42 | **sí** |
| Demo | 2 al 8 dic | 4 585 949 | 4 585 949 | **sí** |

Y el análisis de clientes de Medicavet pasó de vacío a **1 111 clientes perdidos** con ₡94 084 de
venta anual promedio.

«Facturado electrónicamente» es su propia métrica, con su propia definición y su propia tarjeta, y
**no se suma** con el ingreso: `fact_comprobantes` no tiene ninguna columna que lo ligue a
`vta_cuentas` —verificado— y cruzarlos por fecha y monto con 21 313 cuentas produciría pares que
nadie puede auditar. Eso está en `docs/BACKLOG.md` con fecha para antes del 1 de enero.

El ticket promedio también estaba mal, y era otra causa: `cuentasCobradas` filtraba por `cerrada_en`
**sin la zona de la clínica**, y en Medicavet 21 306 de 21 313 cuentas tienen el día de cierre
distinto al de apertura por eso.

**Falta la pasada en el navegador**: no tengo credenciales de Medicavet. Lo verificado es la llamada
real a las funciones del servidor en producción, con los datos de Medicavet.

### El diagnóstico original, que se conserva porque explica el porqué

**Era solo lectura cuando se escribió.**

### El síntoma

**Reportes** muestra **INGRESOS ₡0** en Medicavet y en la clínica de demostración, mientras
**Finanzas → Resultados y rentabilidad**, en el mismo período, muestra cifras reales. Dos
pantallas del mismo sistema dan respuestas distintas a la misma pregunta.

### La causa, medida

`ingresos()` (`backend/src/metricas/diccionario.ts:266`) suma **únicamente**
`fact_comprobantes` —los comprobantes electrónicos—, con
`tipo_comprobante IN ('01','04')` menos las notas de crédito `'03'`, y solo en estados
`aceptado / aceptado_parcial / enviado / en_cola`.

Lo que hay de verdad en producción:

| | Medicavet | Clínica Demo Vetline |
|---|---|---|
| `fact_comprobantes` (lo que lee INGRESOS) | **0 filas** | **0 filas** |
| `fact_emisores` (el emisor para facturar) | **0** | **0** |
| `vta_cuentas` | **21 313** (2020-02-09 → 2026-12-07) | 19 696 |
| `vta_cargos` sin anular | 48 868 líneas · **₡692 755 222,68** | 49 031 líneas · ₡810 969 640,42 |

Y Finanzas lee lo otro: `finanzas/costos.ts:125`, `rentabilidad.ts:660`,
`presupuesto.ts:221` todas consultan **`vta_cargos`**. De ahí que una pantalla diga ₡0 y la
otra no.

**No es un error de suma ni un dato faltante.** La factura electrónica de Medicavet arranca
en enero: hoy no hay ni un comprobante y no tiene por qué haberlo. Su venta real entró por
la importación de Digital Vet —las 21 313 cuentas están todas en estado `cobrada` y con
`origen_sistema = 'digital_vet'`— y eso vive en `vta_cuentas`/`vta_cargos`.

Le va a pasar lo mismo a **cualquier clínica nueva** entre que empieza a atender y el día
que enciende la facturación electrónica.

### Un hallazgo que condiciona el arreglo

**`fact_comprobantes` no tiene ninguna columna que lo ligue a `vta_cuentas`** —se buscó
`%cuenta%`, `%vta%`, `%sesion%`, `%origen%`: ninguna—. Así que **no se puede** «sumar las
dos tablas sin contar doble» con un JOIN: no hay por dónde unirlas. Cualquier intento de
cruzarlas por fecha y monto sería adivinar.

### Lo que hay que hacer

«Ingresos» tiene que contestar lo que la clínica vendió, y eso es **la venta**, no el
comprobante: `vta_cargos` de cuentas no anuladas, que es lo mismo que ya usa Finanzas. El
comprobante electrónico es la **vista fiscal** de esa venta y merece su propia cifra
—«Facturado electrónicamente»—, que para Medicavet hoy es ₡0 y es correcto que lo sea.

Lo que **no** hay que hacer es la unión de las dos tablas, por lo de arriba.

### Criterio de cierre

1. `ingresos()` suma `vta_cargos` de cuentas no anuladas, con el mismo criterio que
   `finanzas/` —o, mejor, llamando a la misma función, para que no puedan volver a divergir—.
2. Reportes muestra además «Facturado electrónicamente», leído de `fact_comprobantes`, con
   su propio nombre y sin mezclarse.
3. Una aserción que compare las dos pantallas en el mismo período y falle si difieren.
4. Verificado en el navegador en Medicavet y en la demo: Reportes y Finanzas dan el mismo
   número de ingresos.

---

## D-023 · Un médico sin colegiatura no se puede editar en nada — CERRADO 2026-12-08 (en local)

**Encontrado:** 2026-12-08, al aplicar la migración 269. **No corregido.**

### Qué pasa

`colegiatura_medico_obligatoria` es un CHECK `NOT VALID`:

```
CHECK (es_medico = false OR (colegiatura IS NOT NULL AND colegiatura <> '')) NOT VALID
```

Se creó así a propósito, porque hay **14 médicos preexistentes sin colegiatura** y ese dato no se
puede inventar (quedó reportado en su momento). `NOT VALID` perdona las filas que ya estaban…

**pero no perdona un UPDATE sobre ellas.** Postgres revalida la fila que se escribe. Así que esos
14 médicos están congelados: no se les puede cambiar el nombre, ni el correo, ni la pantalla de
inicio, ni el aviso sonoro. Y el error habla de la colegiatura, que no es lo que se estaba
cambiando:

```
new row for relation "personas" violates check constraint "colegiatura_medico_obligatoria"
```

Lo encontró la migración 269 al intentar partir sus nombres. Para seguir, esa migración suelta la
restricción y la vuelve a poner **exactamente igual** (`NOT VALID`): no debilita nada, pero tampoco
arregla esto.

### Por qué importa más de lo que parece

Es la clase de defecto que aparece el día que una clínica quiere corregir el nombre de un médico, y
el mensaje manda a buscar un problema de colegiatura que no existe. Es el mismo patrón de **D-021**:
un mensaje cierto que lleva a la conclusión contraria.

### Cómo se cerró — opción 1, decidida por Miguel

Migración **270**. El CHECK sobre la fila **se eliminó** y lo reemplaza un trigger que mira la
**transición**:

| Qué pasa | Qué hace |
|---|---|
| INSERT de un médico sin colegiatura | se rechaza |
| Darle el rol de médico a alguien sin colegiatura | se rechaza |
| Editar la ficha de un médico que ya estaba sin el dato | **pasa** — era el defecto |
| Borrarle la colegiatura a un médico que la tenía | se rechaza |

El mensaje habla de la colegiatura **solo en esos casos**, por construcción: es lo único que el
trigger mira.

**Cuántos había, medido:** en **producción, ninguno** — los 8 médicos de las 4 clínicas tienen su
colegiatura (3 Medicavet, 3 demo, 1 gastrocare, 1 vetglobal). Los 14 que aparecían sin ella viven
solo en la base de desarrollo, en clínicas de prueba viejas (mundovet, petmarket, tupets,
vicovet…). Así que no hubo nada que completar ni que inventar.

Falta: el aviso **«Falta colegiatura»** en Personas, para cuando aparezca alguno —por una
importación, por ejemplo—. Va con el cableado del nombre por partes.

4/4 en `verificar_nombre_y_colegiatura.ts` (sección 8).

### Criterio de cierre original

Una de estas dos, con una aserción que edite el correo de un médico sin colegiatura y pase:

1. **La colegiatura se exige al crear y al volver médico a alguien, no en cada UPDATE.** Un trigger
   que mire `TG_OP` y la transición de `es_medico`, en vez de un CHECK sobre la fila.
2. **O se completan las 14 colegiaturas** y la restricción se valida. Requiere el dato real: es una
   decisión de Miguel, no se puede inventar.

## D-024 · El simulador cuenta como ingreso lo de las cuentas anuladas

**Encontrado el 2026-12-09**, haciendo el punto 23 de la cola C (el margen de la ficha del cliente).
Leído en la fuente, no inferido de un verificador.

### Qué pasa

`finanzas/costos.ts` tiene la definición única de «qué cargo cuenta como ingreso», y el 9 de
diciembre se le agregó `CUENTA_NO_ANULADA` —`COALESCE(cu.estado, 'cobrada') <> 'anulada'`— porque
una cuenta anulada entera seguía sumando. Se aplicó en los cuatro lugares que podían recibirla:
`rentabilidad.ts`, `resultados.ts`, `metricas/saludNegocio.ts` y `crm/indicadores.ts`.

**Faltan dos, y no por olvido:**

| Archivo | Qué hace | Por qué quedó afuera |
|---|---|---|
| `finanzas/simulador.ts:603` | suma `INGRESO_CARGO` por línea y tipo para armar los escenarios | **no une `vta_cuentas`**: su `FROM` sale de `FROM_CARGOS_CON_COSTO` y no tiene la cuenta a mano |
| `fidelizacion/limitesDelBeneficio.ts:113` | lee UN cargo para decidir si otorga un beneficio | mira `c.anulado_en IS NULL` del cargo, pero no si **la cuenta** se anuló |

### Qué consecuencia tiene

En el simulador, un escenario armado sobre un mes con cuentas anuladas parte de un ingreso más alto
del real, y todo lo que proyecta encima arrastra el error. En los beneficios de fidelización, un
cargo de una cuenta anulada todavía puede otorgar un premio: el cliente se queda con el beneficio
de una venta que no existió.

No es un número que alguien esté mirando hoy en producción —el simulador se usa poco y los
beneficios están recién puestos— pero es la misma clase de divergencia que fue el D-022: dos
pantallas que contestan la misma pregunta con números distintos.

### Criterio de cierre

Las dos consultas pasan por `CUENTA_NO_ANULADA`, con el `JOIN vta_cuentas` que haga falta, y una
aserción que siembre una cuenta anulada y compruebe que **ni el simulador ni el beneficio la
cuentan**. La aserción tiene que fallar si se le quita el criterio a una sola de las dos.

---

## D-025 · Cuatro funciones distintas para escribir un monto en colones

**Encontrado el 2026-12-09**, haciendo el punto 22. Leído en la fuente.

### Qué pasa

`formatearMonto` está **declarada y exportada tres veces**, con el mismo cuerpo, en tres módulos de
API del frontend:

- `frontend/src/lib/facturacionCrApi.ts:682`
- `frontend/src/lib/inventarioApi.ts:826`
- `frontend/src/lib/ventasApi.ts:639`

Y el 9 de diciembre se agregó una cuarta, `frontend/src/lib/colones.ts`, que es la que ahora usan
las pantallas nuevas. **No se unificó en ese momento** porque tocar las tres habría metido un
barrido por decenas de pantallas en un punto que no era ese, y quedó anotado acá en vez de
quedar olvidado.

### Qué consecuencia tiene

Hoy las cuatro coinciden, y eso es lo que lo hace caro: la divergencia no va a romper nada visible.
El día que alguien cambie los decimales en una —porque en inventario un precio unitario sí los
necesita y en una factura no— van a convivir «₡1 234» y «₡1.234,00» en la misma pantalla, y nadie va
a saber cuál está mal.

Es exactamente el patrón de los tamaños del logo y de las tres tablas MIME.

### Criterio de cierre

Una sola función, en `lib/colones.ts`, importada por los tres módulos de API y por las pantallas;
las tres copias borradas; y un verificador que falle si vuelve a aparecer una segunda declaración
de un formateador de moneda en el frontend. Sin el verificador no se cierra: esta es la tercera vez
que pasa lo mismo.

---

## D-026 · «digital_vet» está escrito a mano en catorce lugares

**Encontrado el 2026-12-09**, haciendo el punto 29. Contado con grep sobre `src/migracion/`.

### Qué pasa

La clave de origen de la migración desde Digital Vet es la cadena literal `'digital_vet'`, y
aparece escrita catorce veces en `backend/src/migracion/` (en `etapa1.ts`, `escribirEstudio.ts`,
`estudiosPorAsignar.ts`, `aplicacionesPorAsignar.ts` y otros), más una en el guion de borrado del
punto 29.

### Qué consecuencia tiene

Menor que las otras dos, y por eso va al final: la cadena no va a cambiar, porque ya hay datos
escritos con ella. El riesgo real es el de un typo en un lugar nuevo —`'digitalvet'`,
`'digital-vet'`— que no rompe nada y deja esas filas fuera de toda consulta que filtre por origen,
incluida la del borrado de la demostración.

### Criterio de cierre

Una constante exportada —`ORIGEN_DIGITAL_VET`— usada por los quince lugares, y el verificador de la
cadena previa al despliegue falla si vuelve a aparecer el literal fuera de esa constante.

---

## D-027 · El job de fidelización corre a una hora en que no puede escribirle a nadie

**Encontrado**: 2026-12-12, preparando el lunes 14, corriendo la simulación contra producción.
**Dónde**: `backend/src/jobs/fidelizacion.job.ts:561` y `backend/src/fidelizacion/motor.ts`.

### Qué pasa

El job de fidelización está programado a las **04:30 de Costa Rica** —`programar("30 4 * * *")`, y
desde la corrección de la zona los trabajos corren en hora de Costa Rica, no en UTC—. La franja de
mensajes de la clínica es de **08:00 a 20:00**.

`motivoDeExclusion()` preguntaba `puedeEnviar()` y trataba cualquier «no» como una exclusión,
incluido `fuera_de_horario`. A las 04:30 ese «no» es el de todos.

### La medición

Sobre los clientes en riesgo de Medicavet, llamando a las dos funciones de verdad en el servidor:

    clientes en riesgo (clientesEnRiesgo) ........... 200  (el tope de la consulta)
    de los primeros 40, excluidos por la hora ....... 40 de 40
    inscritos en recuperación con los programas ON ... 0
    inscritos en bienvenida y aniversario ............ 0

O sea: **ningún cliente entró nunca en recuperación, bienvenida ni aniversario**, estuvieran los
programas encendidos o apagados. El número que lo delataba era un cero que parecía «no hay
candidatos».

### Qué se corrigió esta noche

`motivoDeExclusion` ya no excluye por `fuera_de_horario`. Inscribir a alguien en un programa no es
mandarle un mensaje: el mensaje sale después por `emitirNotificacion`, que vuelve a preguntar
`puedeEnviar` y —cuando el problema es la hora— lo **reprograma para las 08:00** en vez de
descartarlo. La franja queda respetada una vez, en el único lugar que manda mensajes.

Todo lo demás sigue excluyendo igual: consentimiento, contacto, mascota de baja, duplicado y el
tope de frecuencia.

### Lo que queda abierto, y es de Miguel

**¿A qué hora tiene que correr el job?** Las 04:30 se eligieron para no competir con el resto de la
noche, y con la corrección de arriba ya funciona a esa hora. Pero hay dos cosas que decidir:

1. si conviene moverlo a una hora **dentro** de la franja, para que el mensaje salga el mismo día
   en que el job lo decidió y no quede esperando en la cola hasta las 08:00;
2. si los **tres programas se encienden** para Medicavet. Hoy están apagados —solo
   «fallecimiento» está encendido, y ése se dispara al marcar la mascota, no desde el job—. Con
   ellos encendidos, la primera corrida inscribiría hasta 200 clientes en recuperación: son
   clientes reales y es una decisión de negocio, no técnica.

No se encendió ninguno.

---

## D-028 · Un detractor del NPS recibe el enlace para dejar reseña

**Encontrado**: 2026-12-12, corriendo `verificar_fidelizacion_15a.ts` como regresión. **Es anterior
a esa noche**: no lo tocó nada de lo de esta madrugada.

### Qué pasa

La aserción «un DETRACTOR no recibe la invitación a dejar reseña» falla: la respuesta trae
`enlaceResenas: 'https://g.page/ejemplo'` junto al texto de disculpa.

    {
      gracias: 'Gracias por decírnoslo. Alguien de la clínica lo va a contactar.',
      enlaceResenas: 'https://g.page/ejemplo'
    }

Pedirle una reseña pública a quien acaba de poner dos estrellas es la forma más rápida de
convertir una queja privada en una queja pública. El resto del protocolo del detractor sí funciona:
genera su tarea con plazo de 24 horas y el comentario entra a la voz del cliente.

### Criterio de cierre

Que la respuesta a un detractor no traiga el enlace, con la aserción que hoy falla en verde, y una
segunda que compruebe que un **promotor** sí lo recibe — si no, el arreglo puede ser quitárselo a
todos.

### CERRADO el 14 de diciembre — no era un defecto del código, era la aserción

Las dos fechas lo explican solas:

| Qué | Commit | Cuándo |
|---|---|---|
| La aserción «un DETRACTOR no recibe la invitación» | `65e1a1f` | 30 de noviembre |
| La decisión de darle el enlace **a todos** | `8342893` | 8 de diciembre |

El 8 de diciembre se cambió a propósito, y el motivo está escrito en
`fidelizacion/encuestas.ts`: ofrecer la reseña solo a quien puso nueve o diez es **filtrar reseñas
por nota antes de pedirlas** —«review gating»—, y Google lo prohíbe expresamente. Una clínica a la
que le quitan el perfil de Google pierde su principal fuente de clientes nuevos, y eso pesa más
que el riesgo de una reseña mala, que además llega igual. Lo que sí sigue pasando aparte es la
llamada al detractor dentro de 24 horas: eso es atención, no reputación.

La aserción se quedó pidiendo el comportamiento viejo ocho días. **El defecto era la aserción**, y
es el mismo patrón que ya costó caro: se cambió el comportamiento y no se corrió la cadena entera.

Cerrado con las dos aserciones que pedía el criterio, en los dos sentidos: el detractor **sí** lo
recibe y el promotor **también**, porque lo que se fija es que el enlace **no dependa de la nota**.
`verificar_fidelizacion_15a.ts` queda en verde entero (antes: 3 fallos).

## D-029 · La especie se escribe de dos maneras en la misma base

**Encontrado**: 2026-12-14, midiendo las 124 razas pendientes (punto 7 de la cola). No lo
introdujo nada de esta noche.

### Qué pasa

| Dónde | Qué guarda |
|---|---|
| `razas.especie` | `canina`, `felina` |
| `pacientes.especie` | `Canino`, `Felino` |
| `TITULO_SECCION_POR_ESPECIE` (`razaDocumento.ts:27`) | está indexado por `Canino` / `Felino` |

**El flujo real no se rompe**, y por eso lleva meses así: el parser de predisposiciones recibe la
especie **del paciente**, que viene en la escritura que el mapa espera. Lo que se rompe es
cualquier cosa que parta del catálogo de razas.

Pasó de verdad: la primera corrida de `confirmar_razas_del_documento.ts` reportó **124 de 124
razas «ausentes» del documento** —con `## Boxer` y `## Beagle` escritos ahí— porque pasaba
`razas.especie` al parser. El guion se corrigió traduciendo, pero la traducción es un parche: es
la cuarta vez que alguien va a tener que acordarse de hacerla.

### Por qué importa más de lo que parece

Es el mismo patrón que la etiqueta que no describe lo real y que las tres tablas MIME: **un dato
en dos escrituras no rompe nada visible hasta que alguien cruza las dos tablas.** El día que se
unifique el catálogo de razas (ya está en la cola) esto se toca igual; mientras tanto, cada
medición que mezcle ambas queda muda o miente.

### Criterio de cierre

Una sola escritura de la especie en toda la base, con su migración de datos y un verificador que
compruebe que `razas.especie` y `pacientes.especie` solo contienen valores del mismo catálogo.
Va junto con «Razas: un solo catálogo (el de Vetline Ai)», que es el mismo trabajo. Mientras no se
cierre, `ESPECIE_DEL_PACIENTE` en `confirmar_razas_del_documento.ts` documenta la traducción y
dice por qué existe.

## D-030 · Cuatro aserciones de `verificar_api_facturacion` con la cédula cruzada

**Encontrado**: 2026-12-14, corriendo el verificador antes de desplegar el CABYS por ítem.
**No lo causó ese cambio**: toca `inv_servicios`, `inv_productos` y `mig_pendientes`, y estas cuatro
son de `POST /recibidos/:id/mensaje`, que no se modificó.

### Qué pasa

`verificar_api_facturacion` da **87 OK y 4 FAIL**, y las cuatro salen del mismo sitio:

    El receptor de ese comprobante es 203450678 y el emisor de esta clínica
    es 3101778899. No se puede aceptar ni rechazar un comprobante que no es
    de la clínica.

La validación del backend es **correcta y deseable**: aceptar un comprobante ajeno sería aceptar
una factura que no es de uno. Lo que está mal es el **fixture**, que arma el comprobante recibido
con una cédula de receptor que no es la del emisor que el mismo fixture configura.

### Por qué importa aunque no rompa nada en producción

Es el patrón de siempre: con cuatro luces rojas permanentes, la próxima vez que algo se rompa de
verdad en esa familia nadie va a notar la diferencia entre 4 y 5 fallos. Un verificador que nunca
está en verde deja de ser un verificador.

### Criterio de cierre

Que el comprobante recibido del fixture se arme con **la cédula del emisor que el propio fixture
configura** —leída, no escrita a mano—, y que las cuatro aserciones queden en verde. Si alguna
sigue fallando después de eso, entonces sí hay algo que mirar en `recibidos`.

## D-032 · El contexto del paciente no llega al mensaje del chat

**Encontrado**: 2026-12-14, corriendo `verificar_chat_18` antes de cerrar el punto 3 de la cola.
**Es anterior al renombrado del botón**: con el cambio guardado aparte, el verificador da el mismo
único fallo.

### Qué pasa

Falla «quien puede ver el expediente ve el nombre del paciente y su enlace». El botón de la ficha
—hoy **«Avisar al equipo»**— manda el contexto (`contextoTipo: "paciente"`, `contextoId`), y la
aserción comprueba que quien recibe el mensaje vea de qué paciente se habla. No lo ve.

### Por qué importa

Es justo lo que el botón promete: hablar de **este** paciente sin tener que explicar de cuál. Si el
contexto no viaja, el receptor lee «Sobre Cleo: …» sin saber cuál de las Cleo, y el enlace al
expediente no está.

### Criterio de cierre

Que la aserción quede en verde: el mensaje con contexto de paciente llega con el nombre y el enlace
para quien tiene permiso de ver ese expediente, y sin ellos para quien no. **49 aserciones del
verificador, 1 en rojo.**

## D-033 — No existe validación de que el PDF del informe sea del paciente

**Encontrado el 14 de diciembre**, contestando la pregunta de Miguel sobre si «la validación de
que el estudio corresponde al paciente (54bf92c)» se había ejecutado al cargar el informe de Koral.

**No se ejecutó, porque esa validación es otra cosa.** El disparador
`trg_exp_estudio_de_su_paciente` (migración 290) exige que `atencion_id` sea una atención DEL MISMO
paciente, y se dispara en `INSERT` o en `UPDATE OF paciente_id, atencion_id`. Cargar resultados no
toca ninguna de esas dos columnas, así que el disparador no corrió —y no tenía nada que comparar:
la fila ya era correcta—.

**Lo que NO existe es un control del nombre que el PDF trae.** La lectura del informe extrae los
valores; no lee ni guarda el nombre del paciente del documento, así que tampoco puede compararlo
con el de la ficha. Un PDF de otro animal se carga sin que nada lo frene.

**Por eso no se puede contestar «qué nombre leyó del PDF»**: no se leyó ninguno, y no quedó
registrado.

**Criterio de cierre**: la lectura del informe extrae el nombre del paciente del documento, lo
guarda junto al estudio, y cuando no coincide con el de la ficha la pantalla lo advierte ANTES de
confirmar —sin bloquear: un informe puede decir «Koral Vargas» y la ficha «Koral»—.

## D-034 — `verificar_ventas_caja` muere en la sección 13 y deja sin correr todo lo que sigue

**Encontrado el 15 de diciembre**, agregando las cinco validaciones del crédito al verificador.
**Es anterior al cambio** y está probado: con mis cambios guardados en un `git stash`, el
verificador falla con el **mismo error, en el mismo lugar y con la misma pila**:

```
=== 13. Abono con su REP, repartido entre dos facturas ===
Error: No existe el comprobante undefined.
    at registrarAbono (/app/src/ventas/credito.ts:243:36)
    at async main (/app/src/scripts/verificar_ventas_caja.ts:607:17)
```

**Lo grave no es la sección 13: es que el guion corta ahí.** Las 52 aserciones anteriores pasan, y
**de la 13 al final no se ejecuta ninguna**. Todo lo que ese verificador cubre después de los
abonos —REP, anticipos, contingencia, lo que haya— está sin verificar desde que esto empezó, y
nadie lo sabía porque el guion «falla» y no «falla en N aserciones».

### Hasta dónde llegué

`cobroCredito2.comprobanteId` viene en `undefined`. El estado que deja la corrida lo acota:

| cuenta | estado | cargos | cobros | con comprobante |
|---|---|---:|---:|---:|
| 1 | cobrada | 2 | 1 | 1 |
| 2 | cobrada | 1 | 1 | 1 |
| **3** | **abierta** | **5** | **2** | **1** |

La cuenta 3 con **dos cobros y un solo comprobante** es la firma exacta de
`hayQueFacturar` (`cobros.ts`): *«Solo se factura la PRIMERA vez. Un pago parcial posterior no
emite otra factura por lo mismo»*. Y el camino que lleva ahí es `abrirCuenta`, que por diseño
devuelve la cuenta que el cliente ya tiene abierta en vez de crear una segunda
(`cuentas.ts:146`: «SI EL CLIENTE YA TIENE UNA ABIERTA, ES ESA»).

O sea: la sección 13 cree que `cuentaCredito2` es una cuenta nueva, y recibe la de la sección 12
todavía abierta. El segundo cobro no factura —que es lo correcto— y el abono se queda sin
comprobante al que aplicarse.

**No lo terminé de confirmar**, y por eso esto es un defecto abierto y no un arreglo: falta
comprobar por qué la cuenta de la sección 12 queda `abierta` después de un cobro que parecía
saldarla, que es la pieza que cierra el razonamiento. Hasta tenerla, no sé si el arreglo va en el
fixture del verificador o si hay algo del cierre de cuenta que no cierra.

### Criterio de cierre

Que `verificar_ventas_caja.ts` **llegue hasta el final** —sin `--transpile-only`— e informe su
número de aserciones, y que el informe diga cuántas son. Mientras corte en la 13, la cobertura
real de caja es desconocida, no «52 en verde».

## D-035 — Los motivos de consulta se siembran en dos lugares

**Encontrado el 15 de diciembre**, construyendo el permiso del médico para los catálogos clínicos.

Una clínica recién creada muestra **10 motivos de consulta**, y en `exp_catalogos_clinicos` con
`tenant_id IS NULL` —lo que Vetline trae como plataforma— hay **6**:

```
cirugia, consulta_general, control, dermatologia, urgencia, vacunacion
```

Los otros cuatro y pico («Desparasitación», «Enfermedad o malestar», «Herida o traumatismo»,
«Cirugía programada», «Urgencia o emergencia», «Certificado o trámite», «Estética») **no están en
el código ni en las filas de plataforma**: algo los escribe como filas PROPIAS de la clínica al
crearla.

**Por qué importa.** Son dos listas para el mismo hecho, y no coinciden: «Cirugía» (plataforma)
convive con «Cirugía programada» (la otra siembra), y «Urgencia» con «Urgencia o emergencia». Se
notó porque la adopción de heredadas que se agregó hoy, al traerse las 6 de plataforma a una
clínica que ya tenía las suyas, subía la lista de 10 a 12 con casi-duplicados. **Eso ya está
acotado**: la adopción solo corre cuando la clínica no tiene ninguna propia, que es la misma
condición bajo la que se muestran las heredadas. Pero las dos siembras siguen existiendo.

**Lo que no se hizo**: encontrar quién escribe esas filas. Se buscó por el texto de las etiquetas
en `backend/src` y no aparece, así que el origen es una migración o el seed, y hace falta mirarlo
con tiempo en vez de adivinar.

**Criterio de cierre**: una sola fuente para los motivos de consulta de una clínica nueva, con su
verificador; y que `verificar_catalogos_del_medico.ts` pueda afirmar que **todos** los de una
clínica recién creada vienen marcados como heredados (hoy esa aserción está rebajada a «al menos
las 6 de Vetline», y el comentario lo dice).

---

## D-036 · «Estudios por asignar» dice 2 456 arriba y muestra 0 en la lista

**Encontrado:** 16/12/2026, midiendo producción con lecturas de solo consulta.
**CERRADO el 16/12/2026 por la noche** (migración 317 + `documentoDeLaCola.ts`), con
`verificar_estudios_por_asignar` en 48/48 y la sección 9 nueva.

> **Nota sobre el identificador:** este defecto se anotó como «D-023», que ya estaba usado por otro
> —el médico sin colegiatura que no se puede editar—. Se renumeró a D-036 el 16/12. Siguen
> duplicados **D-015** y los de esta misma tanda que ya se renumeraron; ver la nota del final.

### La causa, medida

La lista se cae en el primer `JOIN`, no en el último:

| | Filas |
|---|---:|
| Pendientes en la cola (**lo que dice el contador**) | **2 456** |
| …que cruzan con una cuenta importada | **0** |
| …cuya cuenta tiene cliente | 0 |
| …y además tiene un cargo vivo (**lo que muestra la lista**) | **0** |

Porque las dos puntas del `JOIN` ya no hablan el mismo idioma:

```
mig_pendientes.origen_id:  7451 | 7455 | 4829 | 4829 | 4829
vta_cuentas.origen_id:     factura electrónica|2026|2350 | factura electrónica|2026|2351 | …
```

**La recarga de ventas del punto 29 cambió la clave del documento** —de «el número solo» a
«tipo + año + número», precisamente porque 1 024 números existían con más de un tipo o más de un
año— **y no reescribió `mig_pendientes.origen_id`.** La cola quedó apuntando a una clave que ya no
identifica a ningún documento.

### Por qué no se arregla uniendo por el número

Sería volver al problema que motivó el cambio: **1 024 números de Medicavet corresponden a más de un
documento**, así que unir `p.origen_id = split_part(cu.origen_id,'|',3)` emparejaría la fila de la
cola con el documento equivocado en esos casos — que es exactamente el defecto que se arregló en
diciembre.

### Criterio de cierre

1. `mig_pendientes.origen_id` vuelve a identificar al documento: se reescribe con la clave compuesta
   para las filas donde el número es **inequívoco**, y las ambiguas quedan marcadas y contadas en vez
   de emparejadas a la fuerza.
2. **Y una aserción que lo impida de nuevo:** un verificador que falle si una cola con pantalla tiene
   filas cuyo `origen_id` no cruza con ninguna cuenta. Es el defecto de fondo —no la cola de
   estudios— porque la próxima vez que cambie una clave de origen va a pasar lo mismo con otra
   lista. Hoy no hay nada que lo detecte: el contador y la lista se calculan por caminos distintos y
   nadie compara los dos números.
3. Que la pantalla, mientras tanto, **no diga 2 456 si no puede mostrar ninguna**: o muestra el
   número que puede abrir, o dice al lado cuántas no puede resolver y por qué.

## D-037 · `verificar_recordatorios_arranque` falla 2 de 80 aserciones

**Encontrado:** 16 de diciembre, 20:4x, al correr los verificadores del punto 1 de la cola.

Las dos que fallan son consecutivas y del mismo escenario —el segundo día con los envíos apagados—:

```
[FALLO] con los envios apagados los dos VUELVEN: no les llego nada, y el
        antirrepetido no cuenta lo que no llego          [ 'Diego' ]
[FALLO] y la cola sigue siendo la misma de 3: ninguno fue atendido de verdad   1
```

La cola del segundo día trae **1 dueño en vez de 3**: Ana y Bruno no vuelven.

**Lo que está probado:**

- **No lo causó el trabajo del punto 1** (el bloque `tanda` de la vista previa y la hora de salida):
  falla igual con esos dos archivos revertidos.
- Falla idéntico en `86001d3`, `44fd037`, `16e1b32`, `bbccd47` y en HEAD, o sea en **todo lo que hay
  después del filtro de 12 meses**, incluido lo que ya está en producción.
- **No es el piso del atraso ni el filtro de visita**: las fechas de Ana y Bruno están dentro de los
  12 meses (`enDias(1)`, `haceDias(60)`, `haceDias(20)`, `haceDias(45)`) y sus mascotas nacen con una
  atención de hace 30 días. Carla y Diana, que sí quedan fuera por el piso, son otras.

**Lo que falta averiguar:** por qué el antirrepetido las da por avisadas cuando el envío estaba
apagado. El sospechoso es el estado que `emitirNotificacion` deja en `notificaciones` con
`CORREOS_APAGADOS`, que es justamente lo que esa aserción existe para cubrir.

**Criterio de cierre:** las 80 aserciones en verde, con la causa dicha y no supuesta; si resulta que
la aserción quedó vieja frente a la decisión del filtro de 12 meses, se corrige la aserción y se
explica por qué.

**Por qué no se trató como bloqueante:** no describe una regresión de esta noche sino el
comportamiento que ya está desplegado desde `16e1b32`, y los otros verificadores del envío
—`verificar_tope_y_vista_previa` 36/36, `verificar_filtro_recordatorios_12_meses` 11/11,
`verificar_vacunas_por_vencer` 42/42— están en verde.

## D-038 · Una venta a crédito deja la cuenta abierta, y la próxima compra se cobra sin factura

**Encontrado:** 17 de diciembre, 02:4x, al tratar el punto 3 de la cola del 16/12 («el defecto de
los abonos: si el que falla es el registro, se corrige»). **Falla el registro, no el verificador.**

**Medido** con una sonda dentro de `cobrar`, en el verificador `verificar_ventas_caja` sección 13:

```
cuenta 71543894…  yaFacturada=0  hayQueFacturar=true   → emite la factura
cuenta 71543894…  yaFacturada=1  hayQueFacturar=false  → no emite nada
```

Las dos ventas cayeron **en la misma cuenta**. La cadena:

1. Una venta a crédito deja la cuenta en `abierta`: `cobros.ts` solo la cierra
   `if (despues.saldo <= 0.01)`, y a crédito el saldo queda pendiente.
2. `cuentaAbiertaDe` reusa **cualquier** cuenta `abierta` de ese cliente: filtra por tenant y
   propietario, **sin mirar sesión ni fecha**.
3. La próxima visita de ese cliente —otro día, otro cajero— cae en la cuenta vieja.
4. El segundo cobro aplica su propia regla, que es correcta —«solo se factura la primera vez: un
   pago parcial posterior no emite otra factura, eso duplicaría el ingreso»— y **los cargos nuevos
   se cobran sin comprobante electrónico**.

**Por qué importa en enero:** cuando Medicavet empiece a facturar, todo cliente con una venta a
crédito impaga arrastra una cuenta abierta y su siguiente compra sale sin factura.

**Las dos salidas, y hay que elegir:**

- **A (recomendada) — la cuenta se cierra cuando se factura.** Una venta a crédito ya está vendida y
  facturada; lo pendiente es una **cuenta por cobrar del cliente**, que vive en `vta_credito` y en
  los abonos, no en una cuenta de caja abierta. Es lo que hace cualquier sistema de facturación.
  **Toca el cierre de caja, el arqueo y los reportes de cuentas por cobrar.**
- **B — el reuso se limita a la sesión de caja del día.** Más chico, pero deja en pie la
  contradicción: una cuenta «abierta» que ya se facturó.

**DECIDIDO POR MIGUEL (16/12, de noche): la opción A.** La venta a crédito se cierra al facturarse y lo
pendiente vive en la cuenta por cobrar del cliente (`vta_credito` y abonos). `abrirCuenta` deja de
reusar una cuenta que ya tiene factura. Hay que ajustar el **cierre de caja**, el **arqueo** y los
**reportes de cuentas por cobrar** para que cuadren con ese modelo, con sus verificadores.

**Cuándo:** Miguel lo adelantó esa misma noche («termina el 3 y el 5 y despliegas 3, 4, 5 juntos»),
cambiando el «esta noche no» de su mensaje anterior.

**Criterio de cierre:** `verificar_ventas_caja` en verde entero —hoy pasa las 12 secciones
anteriores y muere en la 13— con el escenario real: venta a crédito, segunda venta del mismo
cliente, y **dos facturas**, no una.

## CERRADO el 16/12/2026 por la noche — 146/146

**Medido en producción antes de tocar nada:** cero cuentas abiertas con comprobante, cero con
documento interno, cero cobros parciales, cero facturas a crédito y cero medios «crédito». O sea que
**no había nada que reparar**: esto es prevención para enero.

**Lo que se hizo:**

1. **Lo que se factura, se cierra.** `cobrar` rechaza un cobro que vaya a emitir documento
   —comprobante o documento interno— y no cubra el total, y dice qué hacer: cobrar el resto o
   agregarlo con el medio «a crédito» para que quede en la cuenta por cobrar. Y la cuenta se cierra
   si quedó saldada **o si se facturó**: las dos condiciones a propósito, para que si una se
   rompiera la otra siguiera impidiendo que una venta salga sin factura.
2. **`cuentaAbiertaDe` no reusa una cuenta ya facturada**, por los tres caminos por los que una
   cuenta llega a estarlo: cobro con comprobante, documento interno y provisional de contingencia
   regularizado.
3. **Un segundo camino del mismo defecto, encontrado haciendo esto:** `regularizarProvisional`
   emitía el comprobante por el total de la cuenta y la dejaba `abierta`. Lo delató el propio
   verificador: la sección 18 dejaba ₡3 390 colgando y las secciones 20, 21 y 22 medían esa cuenta
   en vez de la suya.

**Lo que NO hizo falta tocar, con su motivo:**

- **El arqueo ya cuadra:** `esperadoDeSesion` filtra por `cm.es_fiscal`, y `credito` y `anticipo`
  son medios internos (`esFiscal = false`), así que nunca pidieron efectivo que no entró.
- **El cierre de caja** no cuenta cuentas abiertas: cierra la sesión contra sus cobros.

**Lo que queda, anotado aparte:** ver **D-039**, la base de la cuenta por cobrar en un pago mixto.

---

## D-039 · La cuenta por cobrar de un pago mixto cuenta la factura entera

**Encontrado el 16/12/2026 por la noche**, cerrando D-038. **Medido leyendo la fuente**, no
supuesto.

### Qué pasa

Lo que el cliente debe se deriva de las facturas con `condicion_venta IN ('02','10')` **por su total
completo**, menos los abonos. Pero el límite de crédito que la caja revisa *antes* de vender se
calcula con `montoACredito`, que suma **solo la parte a crédito** de los medios de pago.

En una venta mixta —₡50 000 en efectivo y ₡10 000 a crédito— las dos no dicen lo mismo:

| | Dice que debe |
|---|---:|
| `montoACredito` (la revisión previa del cobro) | **10 000** |
| `estadoDeCredito` y `cuentaCorriente` (lo que se le cobra) | **60 000** |

Y el verificador tiene una aserción que fija justamente la primera: «pago mixto: solo los 10 000 a
credito consumen limite, no los 50 000».

### Qué consecuencia tiene

El cliente que pagó la mitad en efectivo aparece debiendo el total, su límite se consume de más, y
la gestión de cobranza lo llama por plata que ya entró. Hoy no se nota: en producción hay **cero**
ventas mixtas con crédito, porque no hay ninguna venta a crédito.

### Dónde está, contado

El mismo criterio aparece en **seis** lugares: `ventas/credito.ts` (dos veces),
`ventas/reportes.ts`, `finanzas/cobranza.ts`, `finanzas/flujoCaja.ts` y `expediente/resumen.ts`.
Es la otra mitad del problema: un criterio repetido seis veces no se corrige en uno solo.

### Criterio de cierre

La base de la deuda es **la parte a crédito** de cada factura —derivable de `vta_cobro_medios` con
`medio = 'credito'`, sin columna nueva—, definida **una sola vez** y usada por los seis; más una
aserción con el escenario mixto: ₡50 000 en efectivo y ₡10 000 a crédito dejan al cliente debiendo
₡10 000, no ₡60 000, en los seis lugares.

---

## Nota sobre identificadores repetidos

Al cerrar D-038 se descubrió que el registro tenía **cuatro identificadores usados dos veces**:
D-015, D-023, D-024 y D-025. Los tres de la tanda del 16/12 se renumeraron a **D-036, D-037 y
D-038**. **D-015 sigue duplicado** y es anterior: no se tocó porque informes y commits viejos lo
referencian, y renumerarlo rompería esas referencias sin arreglar nada. Queda dicho acá para que
quien lo busque sepa que hay dos.

---

## D-040 · 619 estudios atados a una venta importada sin cliente, y ninguna pantalla los destraba

**Encontrado el 17/12/2026 de madrugada**, cuando Miguel preguntó «¿cómo que se destraban desde
caja?» sobre una afirmación mía. **Tenía razón: la afirmación era falsa y no la había comprobado.**

### Qué pasa

De las 2 456 filas de «Estudios por asignar» de Medicavet, **619 salen de una venta que no tiene
cliente enlazado**. Esas filas no se pueden resolver eligiendo —la pregunta es de cuál mascota *del
cliente* es la muestra— y la migración 318 las marca y las cuenta aparte, que es lo correcto.

Lo que **no** es correcto es lo que dije sobre cómo se destraban. `asignarClienteDeCuenta`
(`backend/src/ventas/cuentas.ts:350`) rechaza cualquier cuenta que no esté `abierta`:

> «Una cuenta cobrada no cambia de dueño. Lo que se cobró se cobró, y el comprobante ya salió.»

Y la única pantalla que la llama es Caja → Cobro, que trabaja sobre la cuenta abierta del momento.

### Lo medido en producción

| | |
|---|---:|
| Filas de la cola sin cliente | **619** |
| Cuentas de las que cuelgan | **486** |
| …en estado `cobrada` | **486** (todas) |
| …con el nombre del cliente **en texto** | **619** (todas) |

O sea: **el dato está, falta el enlace**. Ejemplos reales de `cliente_nombre`: «LIGIA ROJAS», «JUAN
JOSE MENDEZ CAMPOS», «SONIA MARIA ALFARO ZAMORA».

### Las dos salidas

1. **Correr `enlazar_cuentas_por_nombre`** —la regla del sistema, coincidencia exacta y única del
   nombre normalizado, la misma que usa la importación diaria— sobre esas 486. Corre en seco por
   omisión. Las que crucen se destraban solas.
2. **Construir el camino que falta:** poder enlazarle el cliente a una venta **importada** ya
   cobrada. Es distinto de cambiarle el cliente a una venta cobrada de verdad —acá no hay
   comprobante emitido ni paquete descontado, es historia importada sin enlace— pero es una
   excepción a esa regla y necesita su pantalla y su verificador.

**No se empezó ninguna de las dos:** queda para que Miguel decida, según la regla de que todo
requisito nuevo va al BACKLOG.

### Criterio de cierre

Las 619 bajan a cero, o lo que quede está dicho en la pantalla con un camino que de verdad exista.
Y una aserción que impida volver a mandar a la gente a una pantalla que no puede hacer lo que el
texto promete.

---

## D-041 · Seis de los doce tipos de consulta no tienen plantilla, y uno de ellos lo escribió la clínica

**Encontrado:** 17 de diciembre de 2026, midiendo la urgencia del cierre de atenciones.
**Estado:** el síntoma está cerrado; la causa de fondo, no.

### Qué se cerró y qué no

Lo que se corrigió (commit `a1138c3`): **el examen por sistemas ya aparece siempre**, con o sin
plantilla, porque `asegurarExamenPorSistemas` cae en cascada a los sistemas de consulta general y,
si tampoco están, a los trece de `SISTEMAS_DE_BASE`.

Lo que **no** se corrigió: que seis de los doce tipos de consulta de Medicavet sigan **sin plantilla
propia**. Medido en producción el 17/12:

| Tipo de consulta | ¿Tiene plantilla? |
|---|---|
| consulta_general, dermatologia, control, vacunacion, cirugia, urgencia | sí |
| **desparasitacion, enfermedad, herida, certificado, grooming, gastro** | **no** |

Con el arreglo, una consulta «gastro» muestra los trece sistemas de la consulta general. Eso es
mejor que no mostrar nada, y no es lo correcto: una gastroenterología debería proponer abdomen,
hidratación y mucosas antes que oídos y uñas, igual que dermatología propone los suyos.

### Por qué no se hizo ahora

Decidir qué sistemas examina cada tipo es criterio clínico, no técnico: lo tiene que escribir quien
atiende. Inventarlo acá sería poner palabras de médico en un archivo de programador.

### Criterio de cierre

Las seis plantillas escritas con la clínica —o la decisión explícita de que esos tipos usan los de
la consulta general—, y una aserción que cuente cuántos tipos activos quedan sin plantilla para que
el número no vuelva a crecer en silencio.

---

## D-042 — CERRADO (20/12) · El libro de controlados puede quedar con un asiento sin lote

**Encontrado:** 17 de diciembre de 2026, al quitar los bloqueos del cierre.
**CERRADO el 20 de diciembre de 2026.** El lote se exige **al agregar la línea**, en
`agregarCargo` --el punto único por donde pasan la caja, la atención y cualquier otro camino-- y
no al cerrar: ahí la persona tiene el frasco en la mano y puede leerlo, y el cierre sigue sin
trabarse. La pantalla del cobro pide el lote con su existencia y su vencimiento, y sin FEFO: de
qué lote salió un controlado no lo decide un algoritmo. Verificado con
`verificar_lote_controlado.ts` (8/8). Medido en producción el 20/12: `ctl_libro` de Medicavet
está **vacío** --cero asientos, así que cero asientos sin lote--.

### Qué cambió

Hasta el 17/12, `cerrarAtencion` **no dejaba cerrar** si un medicamento controlado no tenía dosis, o
si lo administrado en la clínica no había dejado su asiento con lote en `ctl_libro`. El motivo era
bueno: un asiento sin lote no se puede arquear contra el armario, y el libro es el documento que la
autoridad mira.

Esa validación se quitó junto con las otras dos, por la orden de que **el cierre nunca se bloquea**.
Hoy el cierre ocurre y el faltante queda escrito en `atenciones.faltantes_al_cerrar`, con el nombre
del medicamento y qué le falta.

### El riesgo, dicho con todas las letras

Una atención con un controlado administrado puede cerrarse sin el asiento completo. El dato no se
pierde —queda la marca de incompleta— pero el libro queda con un hueco hasta que alguien lo
complete, y nadie está obligado a hacerlo todavía.

### Criterio de cierre

Una pantalla de **consultas cerradas incompletas** —filtrada por `cerrada_incompleta`, con lo que
le falta a cada una— y, para los controlados en particular, un aviso que llegue a quien arquea
**antes** del arqueo, no después. Mientras eso no exista, el hueco se descubre leyendo la columna.

---

## D-043 · CERRADO el 17/12 · Un número mal escrito borraba el texto clínico del mismo guardado

**Encontrado:** 17 de diciembre de 2026, investigando por qué el cierre decía que Paris no tenía
evaluación cuando sí la tenía. **Corregido el mismo día** (`a1138c3` + el commit de esta noche).
Queda escrito porque es la causa real del incidente que paró a Medicavet dos días, y porque el
patrón se puede repetir en cualquier otro formulario con autoguardado.

### Lo medido, en la atención de Paris (16/12)

| | |
|---|---:|
| PATCH del autoguardado que entraron | **12** |
| PATCH que rebotaron con 400 | **61** |
| Intentos de cierre rechazados | **5** |
| Tiempo con el trabajo atrapado | **2 h 02 min** (15:35 → 17:37) |

Los mensajes, textuales: `invalid input syntax for type smallint: "3/5"` y, más tarde,
`invalid input syntax for type integer: "120 lpm"`.

### Por qué se perdió la evaluación y no la anamnesis

- La **anamnesis** se escribió a las 15:34, **antes** del primer rechazo: subió con 200.
- El **diagnóstico** entró a las 17:01 con 201 porque viaja por **otra ruta**
  (`POST /atenciones/:id/diagnosticos`), no por el PATCH del SOAP.
- La **evaluación** se escribió **después** del primer rechazo y quedó en el mismo lote que el
  campo inválido. El autoguardado manda todos los campos pendientes en **un solo UPDATE**: un
  valor ilegible tiraba la sentencia entera, y el reintento volvía a mandar el mismo lote.

### Qué se corrigió, en las tres capas

1. **En el campo** (`CampoNumerico.tsx`): no deja teclear lo que no es número, la coma decimal vale
   como punto, y el valor fuera de rango se marca en rojo en el momento, con el rango en la frase.
   Un valor inválido **no se manda**, que es lo que corta el bucle de reintentos.
2. **En el guardado** (`guardarSoap`): el campo inválido se aparta y **todo el resto se guarda**.
   Devuelve `rechazados` con el campo, el valor y el porqué.
3. **En el servidor**: la misma tabla de rangos decide, y se sirve a la pantalla
   (`GET /expediente/reglas-de-campos`) para que no existan dos listas.

### Lo que queda sin hacer

Esto cubre los campos numéricos **de la atención**. El mismo patrón —un lote de campos en un solo
UPDATE— existe en otros formularios con autoguardado; no se auditaron. Si aparece otro, se trata
igual.

---

## D-044 · CERRADO el 18/12 · La prueba nocturna daba verde con un build que se caía

**Encontrado:** 18 de diciembre de 2026, a las 03:43, cuando el despliegue de `0a7d6dd` abortó
después de que la prueba nocturna dijera «TODO BIEN — 8 bloques».

### Qué pasó

La prueba nocturna corría `tsc --noEmit` para el frontend. El build de producción corre
`npm run build`, que es **`eslint` + diecinueve verificadores propios del frontend + `tsc -b` +
`vite build` + uno más al final**. Los diecinueve no se estaban corriendo en ninguna parte salvo en
el servidor, al desplegar.

Dos de ellos atraparon defectos reales de esa misma noche:

| Verificador | Qué encontró |
|---|---|
| `verificar_selector_con_buscador` | un `<select>` quedó sin su justificación al mover el panel del menú a un portal: el comentario que lo cubría quedó fuera de su alcance |
| `verificar_menu_lateral` | `/consultas-por-completar`, la opción de menú nueva, no tenía grupo declarado en la tabla de `menuLateral.ts` |

Los dos son defectos de verdad, y los dos habrían llegado a producción si el build no los frena.

### Por qué importa más que los dos defectos

Una prueba que da verde y después el despliegue se cae **enseña a no mirarla**. Es el mismo daño
que el verificador que nadie corre: la diferencia entre tener una red y creer que se tiene.

### Qué se cambió

`despliegue/prueba-nocturna.sh` corre `npm run build` entero en lugar de `tsc --noEmit`. Tarda más
—el build de Vite no es gratis— y a cambio lo que da verde es exactamente lo que el servidor va a
construir.

### Lo que queda dicho, sin corregir

El guion de despliegue **sí** se comportó bien: detectó que la construcción no terminó, mostró el
error del registro y **no dijo «DESPLEGADO»**. Producción siguió en `a1138c3`, sana, todo el
tiempo. Esa parte es de la corrección del 3/12 (Cola 03/12 · 1) y funcionó tal como se escribió.

---

## D-045 — CERRADO (20/12) · El costo de la venta no se congela: corregir un costo hoy reescribe el margen de meses cerrados

**CERRADO el 20 de diciembre de 2026.** Migración 327: `vta_cargos.costo_congelado` con su
origen --movimiento, referencia o receta--, escrito por `agregarCargo` al vender, y las tres
expresiones compartidas --`COSTO_DIRECTO`, `COSTO_ES_ESTIMADO` y `SIN_COSTO`-- leyendo esa
columna en vez de recalcular contra el catálogo. **Sin carga hacia atrás**: las líneas
anteriores quedan «sin costo cargado», que es lo que son. `verificar_costo_congelado.ts` 14/14,
con la aserción que importa: se vende, se sube el costo de referencia de 1 000 a 4 500 y el
costo de las ventas pasadas sigue en 4 400.

**Anotado el 18/12/2026 por Miguel, como defecto de diseño.**
El detalle completo y lo que hay que construir están en `docs/BACKLOG.md`, entrada «El costo de la
venta se congela, como el precio».

### El defecto, en una línea

`vta_cargos` no guarda el costo, y `COSTO_DIRECTO` (`backend/src/finanzas/costos.ts:124`) cae al
`prod_ref.costo_referencia` **de hoy** para todo cargo sin movimiento de inventario. En Medicavet
eso es **todo**: 48 868 cargos importados y cero movimientos.

### La consecuencia operativa, que es lo urgente

**Nadie debe cargar costos de referencia en Medicavet hasta que esto se corrija.** Un costo cargado
hoy cambia el margen de octubre y noviembre, hacia atrás, sin dejar rastro de que cambió.

Esto no es una recomendación de estilo: es la diferencia entre un reporte y una foto que se mueve.

### Y el costo de un servicio no se puede resolver con comisiones

Queda anotado porque yo lo afirmé mal y Miguel lo corrigió: la comisión se liquida **a una
persona**, y `vta_cargos.realizado_por` está **vacío en los 49 137 cargos de Medicavet** --8 651 de
ellos de grooming--, con **cero reglas de comisión** configuradas en todo el sistema. Aunque el dato
estuviera, el costo de un grooming es del **servicio**: no cambia porque lo cubra otra persona, y no
debería depender de que alguien apruebe una liquidación.

### Criterio de cierre

El costo escrito en la línea al vender, los reportes leyendo solo ese valor, y una aserción que
compruebe que **cambiar el costo del catálogo no mueve el margen de una venta ya hecha**.

---

## D-046 — CERRADO (19/12) · Anular una cuenta sin cobrar no devolvía la existencia

**Encontrado** el 18 de diciembre de 2026, contestando una pregunta de Miguel sobre si el stock
vuelve. **Medido en el código, no supuesto.**

### Qué pasa

Los dos caminos que sacan una línea de una cuenta hacen cosas distintas con el inventario:

| Camino | Función | ¿Vuelve el stock? |
|---|---|---|
| **Quitar una línea** en caja | `quitarLinea` → `devolverCargo` (`ventas/aprobaciones.ts:317`) | **Sí**, con un movimiento `devolucion_cliente` al mismo lote |
| **Devolver** una línea ya cobrada | `devolverCargo`, tras la aprobación | **Sí**, igual |
| **Anular la cuenta entera** sin cobrar | `anularCuenta` (`ventas/cuentas.ts:1128`) | **No** |

`anularCuenta` marca los cargos con un `UPDATE vta_cargos SET anulado_en = now()` y nunca llama a
`devolverCargo` ni a `registrarMovimiento`. Y no hay red debajo: **`vta_cargos` no tiene ningún
trigger propio** --comprobado contra `pg_trigger`--, así que nada repone el lote.

### Por qué importa

El stock sale cuando el producto se **carga**, no cuando se cobra. Una cuenta con dos cajas de
antibiótico que se anula deja esas dos cajas descontadas del lote para siempre: el sistema cree que
hay menos de lo que hay, el mínimo de bodega dispara una compra que no hace falta, y la diferencia
aparece recién en el próximo conteo físico, sin explicación.

### Qué NO está mal

Que los cargos de atención **se muden** a una cuenta nueva en vez de anularse: el trabajo clínico se
hizo y hay que poder cobrarlo. Eso está bien y está argumentado en el código. El defecto es solo lo
que pasa con los cargos de mostrador que sí se anulan.

### Criterio de cierre

`anularCuenta` pasa cada cargo con `movimiento_id` por el mismo camino que `quitarLinea`, en la
misma transacción, y una aserción comprueba que **el lote queda con la misma cantidad que antes de
abrir la cuenta**. No vale un movimiento de ajuste genérico: tiene que volver al lote del que salió,
como ya hace `devolverCargo`.

---

**CERRADO el 19 de diciembre de 2026.** `anularCuenta` pasa cada cargo por `devolverCargo`, el
mismo camino que «quitar una línea», dentro de la misma transacción. La aserción que lo fija está
en `verificar_lineas_en_caja.ts` §10: cargar 4 unidades deja el lote en 96 y anular la cuenta lo
devuelve a 100.

## D-047 — CERRADO (19/12) · `vta_documentos_internos.cobro_id` no se llenaba nunca

**Encontrado** el 18 de diciembre de 2026, verificando en la base el recorrido de caja sin
facturación. Las dos filas creadas en la prueba tienen `cuenta_id` y `emitido_por`, y `cobro_id` en
**NULL**.

### Qué pasa

El `INSERT` de `ventas/cobros.ts:362` no incluye la columna, y no puede: el documento interno se
crea **antes** de que exista la fila del cobro (línea 362 contra la 512). La lectura del tiquete lo
resuelve uniendo por `cuenta_id`, y eso está argumentado --el documento es uno por venta, y un
segundo cobro parcial tiene que reimprimir ese mismo número--.

### Por qué es un defecto igual

Porque es una columna que promete un vínculo que nadie escribe: la próxima consulta que la use
--un reporte, una conciliación, una exportación-- va a devolver vacío sin que nada falle, que es
exactamente la forma en que esta clase de cosa se descubre tarde. Es la regla de que **el nombre
tiene que describir lo real**.

### Criterio de cierre

Una de dos, no las dos: o se llena con un `UPDATE` después de crear el cobro --y entonces la lectura
del tiquete puede unir por ahí--, o **se borra la columna** y queda escrito que el vínculo es por
cuenta. La segunda es más barata y más honesta si nadie necesita el dato por cobro.

**CERRADO el 19 de diciembre de 2026.** La migración 324 rellenó las filas donde no había duda
--la cuenta con un solo cobro aplicado-- y `cobrar()` lo escribe con un `UPDATE` en la misma
transacción. Hacía falta para contar los documentos internos en la tarjeta de la caja del día.

---

## D-048 · `verificar_complemento_08b_09b` falla en B2 por un ON CONFLICT que no encuentra su índice

**Encontrado:** 20 de diciembre de 2026, corriendo los verificadores del defecto 3.
**Estado:** abierto. Es **anterior** al trabajo del 20/12 --comprobado contra `f4dc007` con el
árbol limpio: falla igual sin nada de ese trabajo--.

### Qué pasa

`verificar_complemento_08b_09b.ts` corta en la sección B2 («Recepción de comprobantes de
proveedores») con:

    error: there is no unique or exclusion constraint matching the ON CONFLICT specification

El `ON CONFLICT` es el de `inv_proveedor_productos`
(`backend/src/facturacion/compraDesdeXml.ts:495`):

    ON CONFLICT (tenant_id, proveedor_id, codigo_proveedor)
      WHERE codigo_proveedor IS NOT NULL

y el índice parcial SÍ existe en la base, leído el 20/12:

    CREATE UNIQUE INDEX idx_inv_proveedor_productos_codigo
      ON inv_proveedor_productos (tenant_id, proveedor_id, codigo_proveedor)
      WHERE codigo_proveedor IS NOT NULL

Así que la inferencia del árbitro no está calzando, y hay que leer por qué antes de tocar nada.
Sospecha a comprobar: la tabla tiene **otro** único
(`inv_proveedor_productos_proveedor_id_producto_id_key`) y el INSERT podría estar chocando con
ese, no con el parcial.

### Por qué no se corrigió el 20/12

No es del alcance de los cinco defectos de esa noche, y **no se midió qué pasa en producción**:
la equivalencia se guarda al registrar una compra desde un XML, y Medicavet todavía no registró
ninguna. Lo que no se podía hacer es desplegar sin saberlo, y por eso queda escrito.

### Criterio de cierre

`verificar_complemento_08b_09b.ts` pasa entero, y una compra con un código de proveedor que ya
estaba actualiza la equivalencia en vez de fallar.

---

## D-049 · «El primer campo de los formularios de Finanzas se borra» — NO SE REPRODUCE (20/12)

**Pedido:** Miguel lo puso en la cola del 20/12 como D-022. El D-022 de esta bitácora es otra
cosa («Ingresos ‡0» en Reportes, cerrado el 9/12), así que el síntoma queda anotado acá con
número propio.

### Lo que se midió, en el navegador

Se teclea **letra por letra**, leyendo el valor del campo después de cada tecla, que es la única
forma de ver si se pierde la primera. Local, Clínica All Pets, usuario desechable:

| Formulario | Lo que quedó tras cada tecla |
|---|---|
| Finanzas → Gastos → Registrar un gasto, «Descripción» | `A`, `Al`, `Alq`, … `Alquiler` |
| el «Monto» del mismo formulario | `4`, `45`, … `450000`, y la descripción siguió diciendo «Alquiler» |
| Finanzas → Gastos recurrentes → Nuevo recurrente, «Descripción» | `I`, `In`, … `Internet` |
| Finanzas → Gestión → Flujo de caja, «Saldo de caja y bancos hoy» | `2`, `25`, … `250000` |

Y una cuarta prueba con **la carga en vuelo**: se retrasaron 2,5 s todas las respuestas de
`/api/finanzas/**` —para parecerse a la latencia de producción—, se abrió el formulario antes de
que llegaran los datos y se tecleó mientras seguían viajando. Tampoco se perdió nada: la
respuesta tardía no remontó el formulario.

### Por qué no se reproduce

El defecto existía y se cerró el **8 de diciembre** (B8 de `docs/avance/noche-2026-12-08.md`):
`useFormularioSucio` guardaba «hay algo escrito» en un `useState`, la primera tecla lo pasaba de
`false` a `true`, y ese re-render remontaba el formulario. Hoy el valor vive en un `ref` y nadie
lo pinta.

### Lo que sí se hizo el 20/12

`frontend/scripts/verificar_formulario_sucio.mjs`, dentro de `npm run build`: **7
comprobaciones** que fijan la propiedad que arregló el defecto —el valor no vive en el estado de
React, `hayCambios` es una función, `useCambiosSinGuardar` acepta las dos formas, el oyente va en
`document` y filtra por `contains`, y los filtros no cuentan—. Sin esto, el día que alguien
«simplifique» el hook a un `useState` el defecto vuelve **callado**: de la segunda tecla en
adelante todo funciona, así que no se nota hasta que una persona pierde lo que escribió.

### Para reabrirlo

Hace falta el caso exacto: **qué pantalla, qué campo y en qué clínica**, y si fue en
`app.vetlineai.com` o en local. Con eso se reproduce en minutos; sin eso, lo único honesto es
decir que los cuatro formularios probados no lo hacen.
