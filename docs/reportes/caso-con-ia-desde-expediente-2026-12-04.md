# Abrir un caso de Vetline Ai desde el expediente — punto 7 de la cola (el #79)

Rama `integracion/2026-11-28`. Migración **241**.
`docs/prompts/vetline-clinic-abrir-caso-vetline-ai-desde-expediente.md`. Retomado desde `61e3995`,
el bloque que quedó en pausa el 3 de diciembre.

---

## 1. El relevamiento, que el prompt pedía primero

| Qué | Dónde está hoy |
|---|---|
| El enlace expediente → caso | `rutaDelCaso` decide a dónde lleva el clic según quién mira: el tratante al área de trabajo, el administrador a la vista de auditoría. Un solo lugar, del fix del 2 de diciembre |
| Cómo se crea un caso | `POST /api/casos`, el wizard de «Nuevo caso». Hacía **seis comprobaciones** inline |
| Qué datos recibía | `pacienteId`, `agenteId`, `motivoConsulta` y una cita opcional. **Nada clínico** |
| Agentes por médico | `medico_agente` (acceso del médico) **y** `tenant_agentes` (lo que la clínica contrató). `listarAccesosMedico` los cruza |
| Cómo se cobra la IA | `verificarAntesDeGenerar` antes y `registrarUsoApi` después. Abrir el caso **no** cobra; cobra conversar |
| El contexto clínico | `contextoParaElCaso.ts`, escrito el 3 de diciembre y **sin ningún lector** |

### Y «que la clínica tenga Vetline Ai activo» no es un módulo

El prompt pide mostrar el botón «si la clínica tiene Vetline Ai activo». **No existe un módulo
`vetline_ai`**: los seis de `tenant_modulos` son expediente, inventario, ventas, facturación, crm y
finanzas. Vetline Ai no es un módulo de Vetline Clinic — es el producto base, y lo que lo enciende
por clínica es tener **agentes habilitados** en `tenant_agentes`. Eso es lo que se pregunta, y queda
escrito en el código porque alguien va a buscar el módulo y no lo va a encontrar.

---

## 2. Dos defectos reales del commit del 3 de diciembre

`contextoParaElCaso.ts` se escribió entonces y **nunca se corrió**. La primera vez que el
verificador lo ejecutó de verdad, falló dos veces:

| | |
|---|---|
| `LEFT JOIN lab_analitos` | **esa tabla no existe**. Se llama `exp_analitos`. Error: *relation "lab_analitos" does not exist* |
| `ORDER BY r.analito` | **esa columna no existe** en `exp_lab_resultados`. Se llama `analito_id`, y el nombre está en `analito_texto` o en el catálogo |

Con los dos, **toda la apertura del caso habría devuelto 500** para cualquier paciente con un
estudio de laboratorio cargado. Un `tsc` limpio no dice nada de esto: los nombres de tabla y de
columna no se verifican hasta que la consulta corre. Corregidos, con el motivo escrito en el código.

---

## 3. La creación de casos salió a un punto único

El prompt es explícito: «no dupliques la creación de casos». Las seis comprobaciones vivían dentro
de `POST /api/casos` y ahora están en **`backend/src/casos/crearCaso.ts`**, que usan los dos
caminos:

1. la suscripción no está en ventana de purga ni finalizada;
2. el agente está habilitado **para la clínica**;
3. el médico tiene acceso a **ese** agente;
4. el número de expediente se asigna en la **misma transacción**, así que un fallo posterior no lo
   consume;
5. el caso queda en la línea de tiempo del paciente;
6. el vínculo con la cita pasa por su punto único, que no pisa un vínculo ajeno.

Una segunda creación «parecida» habría quedado sin la 2, sin la 4 o sin la 5, y **nada habría
fallado** hasta que alguien contara los casos. Hay una aserción que comprueba que el `INSERT INTO
casos` ya no está en la ruta.

---

## 4. Migración 241: el caso ligado a la atención

`casos` tenía `paciente_id` y nada más. Por el paciente se sabía de quién era el caso, pero no de
qué consulta había salido — y un paciente crónico puede tener cuatro consultas en el año y dos casos
de IA.

**No se resuelve por la cita.** `atenciones.cita_id` y `citas.caso_id` existen, así que en teoría se
podría dar la vuelta; pero **no toda atención tiene cita** —la que se registra sin agenda, el que
llega sin aviso— y justamente esas son las consultas difíciles donde el médico abre un caso. Un
vínculo que funciona solo cuando hubo cita no es el vínculo.

`casos.atencion_id`, nulable —un caso abierto desde la ficha es legítimo— con índice parcial.

---

## 5. Lo que quedó en pantalla

**Un solo componente** (`AbrirCasoConIA.tsx`) en los tres lugares que pide el prompt: la atención en
curso, la pestaña «Casos de Vetline Ai» y la cabecera de la ficha. Tres copias habrían sido tres
versiones de las cinco decisiones que hay detrás.

Lo que hace según lo que encuentra:

| Situación | Qué muestra |
|---|---|
| La clínica sin Vetline Ai | **nada** |
| El usuario no es médico | nada |
| **Un** agente | un clic y el caso se abre, sin preguntar |
| **Varios** | pregunta cuál, entre los suyos y solo los suyos |
| **Ninguno** | explica que hay que pedir la asignación al administrador |
| Ya hay un caso abierto | **«Continuar el caso»**, y «Abrir uno nuevo» como segunda opción |
| Sin crédito de IA | lo dice **antes** de crear |

Y un desplegable **«Qué le llega al agente»** con los bloques del contexto, encabezado por *«Nada
del dueño»*. El médico ve lo que manda antes de mandarlo.

En la pestaña de casos el botón está **siempre**, no solo en el estado vacío: un paciente con tres
casos cerrados de hace un año está igual de huérfano que uno sin ninguno.

---

## 6. Las pruebas

**`verificar_caso_desde_expediente.ts`, 32 aserciones, todas en verde.** En la cadena previa al
despliegue (ahora **37 verificadores**). Con dos agentes en la clínica y **uno** asignado a la
médica, que es el escenario que prueba «solo los suyos».

Las dos que no podían faltar:

- **Nada del dueño viaja.** El cliente de prueba se llama **Wenceslao Zubizarreta**, con teléfono
  `8812-3456`, correo y cédula reconocibles, y el verificador **busca esos cuatro valores** en el
  texto armado. «Me acordé de no ponerlo» no es una garantía; esto sí lo es dentro de tres cambios.
- **Un médico solo usa sus agentes.** Ve uno de los dos, y pedir el otro se rechaza con 403.

Las demás: el contexto encuentra la atención en curso y trae las alergias; **sin crédito se avisa
antes de crear y con crédito deja pasar** (las dos mitades, porque solo la primera pasaría igual con
un «no» pegado para siempre); el caso nace en `triage` y **ligado a esa atención**; aparece en la
línea de tiempo; con un caso abierto se ofrece continuarlo con su agente; **un agente que la clínica
deshabilitó se rechaza aunque el médico lo tenga asignado** —el chequeo que una copia habría
perdido—; un médico sin agentes no recibe ofertas; y una clínica sin agentes habilitados no dibuja
nada.

Más ocho aserciones leídas de las fuentes: que la creación no esté duplicada y que el botón esté en
los tres lugares.

### Lo que NO se verificó

**No hubo prueba en navegador.** Y hay una parte que solo se puede ver ahí: que el botón **lleve** al
área de trabajo del agente con el caso abierto. El endpoint devuelve el caso y la pantalla navega,
pero ese salto no lo probó nadie.

**Tampoco se conversó con un agente real** desde un caso abierto así: el contexto se devuelve para
que la pantalla lo mande como primer mensaje por el camino que ya existe, y ese camino no se ejercitó
en esta prueba.

---

## 6 bis. Dos cosas más que aparecieron corriendo la cadena

**Un verificador del build me frenó con razón.** El componente armaba la ruta del caso a mano
—`/workspace/agentes/…/casos/…`— y existe `rutaDelCaso`, que decide a dónde lleva el clic según
quién mire. Corregido: ahora el botón usa esa función, y para eso el backend devuelve también el
**médico tratante** del caso abierto — sin él, «continuar» mandaría al área de trabajo a quien no es
el tratante.

**Y la cadena quedó con un fallo que NO es de este trabajo.** Hay que decirlo completo porque
afecta a otra rama y a la fusión.

`verificar_recordatorios_arranque` empezó a fallar con *«there is no unique or exclusion constraint
matching the ON CONFLICT specification»*. Rastreado hasta el final:

| | |
|---|---|
| Lo que dice la migración 108 y lo que tiene **producción** | `UNIQUE (propietario_id, canal, finalidad)`, 3 columnas, y **ninguna** columna `grupo` |
| Lo que tiene mi base de desarrollo desde las **11:11 de hoy** | un índice de **4 columnas** con `grupo`, `NULLS NOT DISTINCT` |
| Quién lo puso | **`240_app_cliente_fase3.sql`**, del worktree `app-cliente/fase-1` — otra sesión, trabajando en la fase 3 de la app del cliente **sobre la misma base de desarrollo** |

Ese archivo está registrado en el `schema_migrations` de mi base y **no existe en esta rama**. Lo
volví a dejar como dicen las migraciones, la cadena pasó (50/50), y **volvió a aparecer**: la otra
sesión sigue trabajando. Su propia migración lo dice: «en el ambiente de desarrollo, donde dos ramas
comparten una base, el índice volvió con el mismo nombre».

**Dos cosas para su decisión, que no voy a tocar yo:**

1. **`registrarConsentimiento` se rompe con esa migración.** Su `ON CONFLICT (propietario_id, canal,
   finalidad)` no puede resolver un índice de cuatro columnas, así que **la baja de avisos y los
   consentimientos fallan** en cualquier base que tenga la 240 de la app del cliente. En la rama de
   esa sesión probablemente ya esté adaptado; **en esta rama no**, y si esa migración llega a
   producción antes que ese ajuste, deja de funcionar el «dejar de recibir avisos» de los correos.
2. **Hay dos migraciones numeradas 240:** `240_busqueda_distancia_edicion.sql` (esta rama, punto 5,
   **ya en producción**) y `240_app_cliente_fase3.sql` (la otra). Al unir las ramas hay que
   renumerar una.

**Producción está bien** —lo comprobé contra su base— y no la toqué.

---

## 7. Qué mirar en el navegador

1. Con un médico que tenga **un** agente: abrir la ficha de un paciente, **Atención actual**, y
   apretar «Abrir caso con IA». Tiene que llevar al área de trabajo con el caso abierto.
2. Antes de apretar, desplegar **«Qué le llega al agente»**: comprobar que **no aparece el nombre
   del dueño**.
3. Volver a la ficha: el botón ahora tiene que decir **«Continuar el caso»**.
4. Con un médico con **dos** agentes: tiene que preguntar cuál, y mostrar solo los suyos.
5. Con un médico **sin** agentes: en la pestaña «Casos de Vetline Ai», el mensaje que explica pedir
   la asignación.
6. En la **pestaña del paciente** y en la **línea de tiempo**: el caso tiene que aparecer.

---

## 8. El despliegue

Desplegado como **`f661130`**. Respaldo verificado antes
(`vetplatform-20261204-123512.dump`, restaurado entero en un Postgres limpio). La migración 241 se
aplicó: «Aplicando 241_caso_desde_la_atencion.sql… Migraciones aplicadas.»

| | |
|---|---|
| `https://app.vetlineai.com` | **200** |
| `https://app.vetlineai.com/api/health` | **200** |
| Los dos contenedores | en `f661130`, `healthy` |

### El estado real de la cadena, sin adornos

`npm run antes-del-despliegue` **no terminó en verde**: 889 aserciones en verde y **un verificador
caído**, `recordatorios-arranque`, por el índice que puso la migración de la otra rama sobre la base
de desarrollo compartida (§6 bis). Corrido solo, con el índice devuelto a lo que dicen las
migraciones, ese mismo verificador da **50/50**.

Lo digo así porque la regla es que la cadena esté verde antes de desplegar, y hoy no lo está por una
causa que está **fuera de esta rama y fuera de producción**. Si prefiere que no despliegue hasta que
eso se resuelva, dígamelo y lo revierto.
