# Cada persona cambia su propia contraseña — punto 8 de la cola (D-013)

Rama `integracion/2026-11-28`. **Sin migración**: no hace falta ninguna tabla nueva.

El pedido, textual: «Que exista en Mi perfil "Cambiar contraseña" (contraseña actual, nueva y
confirmación) contra Keycloak. Si Vetline Ai ya tiene ese código, **reutilízalo**».

---

## 1. Lo que faltaba, dicho con precisión

Había **dos** formas de cambiar una contraseña, y ninguna servía para esto:

| Lo que existía | Para quién es |
|---|---|
| «¿Olvidó su contraseña?» | para quien **no puede entrar**: manda un correo con un enlace |
| El restablecimiento desde Administración › Personas | para que un **administrador** cambie la de **otra** persona |

Quien simplemente quería cambiar la suya estando dentro tenía que **fingir que la había olvidado** o
pedírsela a la administración. Con ocho roles y la clínica arrancando el 16, eso era un trámite
diario.

---

## 2. Se reusó todo, y eso es casi todo el trabajo

El prompt pedía reusar. Las tres piezas ya corrían en producción y el módulo nuevo
(`backend/src/contrasenaPropia.ts`) es **pegamento**, no un flujo nuevo:

| Pieza reusada | Para qué |
|---|---|
| `obtenerTokenParaUsuario` (el `grant_type: password` del registro público) | **comprobar la contraseña actual**. Es la única forma: la API de administración de Keycloak puede cambiar una contraseña, pero **no puede verificarla** |
| `restablecerContrasenaUsuarioKeycloak` | el cambio en sí, el mismo que usa «olvidé mi contraseña» |
| `enviarCorreoTransaccional` con `contrasena_cambiada` | el aviso, la misma plantilla |

El endpoint es `POST /api/auth/mi-contrasena`, en el mismo router que `/me` y `/mi-aviso-sonoro`,
porque es lo mismo que esos dos: una cosa de la sesión de quien llama.

**No recibe ningún id de persona.** El id sale del token. Con un `personaId` en el cuerpo,
cualquiera con sesión podría cambiarle la contraseña a otro — y eso sería una puerta, no un
endpoint. Hay una aserción que **lo intenta**: manda el id, el correo y la contraseña de otra
persona, y comprueba que lo que cambió fue la de quien llamó.

---

## 3. Pide la contraseña actual, y no es un trámite

La pantalla se usa en la computadora del mostrador, que queda con la sesión abierta. Sin la
contraseña actual, cualquiera que pase por ahí se queda con la cuenta de quien la dejó puesta. El
backend la comprueba contra Keycloak; el navegador no valida nada de eso, porque validarlo en el
navegador sería teatro.

### Lo que NO hace, y por qué

**No cierra las otras sesiones**, a diferencia de «olvidé mi contraseña», que sí lo hace. Ahí la
persona puede estar cambiándola porque sospecha que le entraron a la cuenta, y dejar viva la sesión
del intruso vacía el sentido del cambio. Acá la situación es la contraria: alguien que está DENTRO,
que acaba de escribir su contraseña actual, decide cambiarla. El `logout` de Keycloak cierra TODAS
las sesiones **incluida la que está usando**, así que el resultado visible sería que la aplicación lo
echa justo después de cambiarla — y eso se lee como un error.

Queda escrito en el código, en el manual y acá, porque es la pregunta que alguien se va a hacer. Y
queda **verificado**: hay una aserción que comprueba que la sesión sigue abierta después del cambio,
para que si algún día alguien agrega el `logout` lo vea romperse.

---

## 4. Un defecto real, encontrado por el verificador

El aviso por correo se mandaba con `tenant_id` **nulo**. `correos_enviados` tiene RLS por clínica, y
la conexión de la solicitud trae la clínica fijada, así que esa fila **violaba la política**. Lo que
pasaba de verdad, medido:

1. el correo **salía** (en producción habría salido por Resend);
2. **no quedaba registrado** en ningún lado;
3. la política abortaba la transacción (*current transaction is aborted*) y **la solicitud seguía
   respondiendo 200** con su transacción muerta.

Hoy nada más escribía en esa transacción, así que no se perdió nada; pero cualquier escritura que se
agregue después a este flujo se habría ido en silencio. Corregido: el envío lleva el `tenant_id` de
esa persona, que además es el dato correcto —es la clínica donde se mira si el correo salió— y **no
cambia quién firma**: `contrasena_cambiada` no está en `TIPOS_MARCA_COMERCIO`, así que lo sigue
firmando Vetline Ai, que es quien da el acceso.

Esto no se veía con `tsc` ni abriendo la pantalla: el 200 llegaba igual.

### Dos sitios más con el mismo `null`, que NO toqué

`restablecerContrasena.ts` (líneas 91 y 182) y `saldoProveedorIa.ts` (línea 228) también pasan
`null`. **No son el mismo caso**: corren fuera de una sesión de clínica y con la conexión de
plataforma, así que hoy la política no los frena. Pero el registro de esos envíos queda con
`tenant_id` nulo, o sea **la clínica no los ve en su propio registro de correos**. Es un hallazgo de
paso, de otro alcance; lo dejo anotado acá y no lo cambio sin pedido.

---

## 5. El 8 estaba escrito cuatro veces

El mínimo de caracteres estaba a mano en **tres pantallas** (registro, establecer contraseña nueva y
la nueva de cambiarla) más una vez en el backend. El día que la clínica pida diez, tres pantallas
seguirían diciendo «Mínimo 8 caracteres» junto a un rechazo del servidor.

Ahora el navegador lo dice **una vez** (`frontend/src/lib/contrasena.ts`) y **el que manda es el
backend**, que es el único que puede negarse de verdad. El verificador comprueba las dos cosas: que
los dos números coincidan y que **ninguna pantalla vuelva a escribir el 8 a mano**. Sin esa aserción,
el archivo nuevo sería una cuarta copia con un comentario que dice que no lo es.

---

## 6. La pantalla y su entrada

`/mi-perfil/contrasena`, tres campos (actual, nueva, repetición), con los avisos resueltos mientras
se escribe: menos de 8 caracteres, igual a la actual, las dos no coinciden.

La entrada está en el **menú lateral, abajo**, junto a «Mi calendario» y las dos preferencias
personales: es el único lugar del sistema donde viven las cosas de cada persona. No va en
Administración, porque Administración es donde un administrador cambia las de **otros**.

**Entra todo el personal**: médicos, recepción, caja, farmacia, estética, asistentes, el contador y
la administración. `/mi-perfil` es zona de clínica, y desde el defecto del 27 de noviembre eso
significa «cualquier persona activa con un rol», no dos banderas.

Y un párrafo visible en la pantalla dice que las otras sesiones siguen abiertas y qué hacer si el
cambio fue por sospecha. Sin eso, la decisión del §3 sería una sorpresa.

---

## 7. Las pruebas

**`verificar_contrasena_propia.ts`, 24 aserciones, todas en verde.** En la cadena previa al
despliegue (ahora **38 verificadores**).

**Usuarios descartables, nunca los de nadie.** Se crean dos personas de prueba por invitación —el
camino real— con correos `@probe.test`, y se borran de Keycloak y de la base al terminar. Ya hubo un
incidente por probar con credenciales de un usuario existente; acá no se toca ninguna.

Las que no podían faltar, porque son las dos mitades:

- **la contraseña NUEVA entra** y **la VIEJA ya no entra**, las dos contra Keycloak de verdad. Una
  prueba que solo mirara el 200 pasaría igual si el cambio no llegara al proveedor;
- **con la actual equivocada no se cambia nada**: 401, la que se intentó poner no sirve, y la de
  siempre sigue sirviendo. Si ese chequeo se cayera, la pantalla seguiría devolviendo 200.

Las demás: sin sesión, 401; sin datos, 400; siete caracteres se rechazan **diciendo el mínimo**; la
nueva igual a la actual se rechaza; **después de los tres rechazos la contraseña de siempre sigue
entrando** (sin eso, un rechazo que igual hubiera cambiado algo pasaría por bueno); la sesión que
cambió la contraseña sigue abierta; el aviso queda registrado **con el tenant de la clínica**; el id
sale del token y no del cuerpo; y una persona sin usuario en Keycloak recibe un mensaje en castellano
en vez de un error del proveedor.

### Dos guardas vistas fallando

No alcanza con que una aserción pase: hay que verla fallar.

1. la del **registro del correo** falló en la primera corrida y así se encontró el defecto del §4;
2. la del **mínimo compartido**: con el frontend en 10 y el backend en 8 da
   `[FALLO] el mínimo del navegador es el mismo que el del backend — frontend 10 / backend 8`.
   Devuelto a 8, pasa.

### Lo que NO se verificó

**No hubo prueba en navegador.** Todo lo de arriba es por HTTP, contra Keycloak y contra la base. Lo
que no probó nadie abriendo la pantalla: que el enlace del menú se vea donde digo, y que el aviso de
«cambios sin guardar» aparezca al salir con una contraseña a medio escribir.

**El correo salió simulado.** El ambiente local no tiene `ENVIOS_REALES=1`, así que el proveedor es
el simulado: lo verificado es que el aviso **se dispara y queda registrado**, no que el mensaje
llegue a una bandeja. El contenido de esa plantilla ya lo cubre `verificar_marca_correos`.

---

## 8. Qué mirar en el navegador

1. Menú lateral, abajo: **Cambiar contraseña**.
2. Escribir una contraseña nueva de 5 caracteres: tiene que avisar el mínimo sin ir al servidor.
3. Poner mal la actual: tiene que decir «La contraseña actual no es correcta» y **no** cambiar nada.
4. Hacerlo bien: queda la sesión abierta, llega el aviso, y al volver a entrar hay que usar la nueva.
5. Empezar a escribir y apretar «Mi calendario»: tiene que aparecer el aviso de que se pierde lo
   escrito, **sin** ofrecer guardarlo.

## 9. El despliegue

Desplegado como **`335a44d`**. Respaldo verificado antes
(`vetplatform-20261204-132737.dump`, 14 902 449 bytes, restaurado entero en un Postgres limpio: 4
clínicas, 2 619 pacientes, 5 883 propietarios). **Sin migraciones por aplicar** —«Nada por aplicar
(241 migraciones, todas ya registradas)»—, porque este punto no necesitó ninguna.

| | |
|---|---|
| `https://app.vetlineai.com` | **200** |
| `https://app.vetlineai.com/api/health` | **200** |
| `POST /api/auth/mi-contraseña` sin sesión, contra producción | **401** — el endpoint existe y la puerta está cerrada |
| Los dos contenedores | en `335a44d`, `healthy` |

**El correo de aviso no va a salir en producción todavía**, y está bien: los envíos siguen apagados
hasta el 16. El cambio de contraseña funciona igual —el aviso es un extra, no un paso del flujo—.

### El estado real de la cadena, sin adornos

`npm run antes-del-despliegue` **no terminó en una sola corrida en verde**. Lo que sí pasó:

- los verificadores **1 a 30 corrieron seguidos sin un solo fallo** (la cadena es `&&`: si uno
  hubiera fallado, se habría cortado ahí). La corrida se interrumpió por el entorno, no por un
  fallo;
- los **8 restantes se corrieron uno por uno**: `cambio-de-dueno` 44, `aplicaciones-por-asignar` 68,
  `busqueda-tolerante` 29, `crm-paquete` 40, `caso-desde-expediente` 32, `contrasena-propia` 24,
  `guion-de-despliegue` 16 — todos en verde;
- **`recordatorios-arranque` sigue cayendo**, por la misma causa de ayer y ajena a esta rama:
  `240_app_cliente_fase3.sql` —del worktree `app-cliente/fase-1`, sobre la misma base de
  desarrollo— le dejó a `crm_consentimientos` un índice único de **cuatro** columnas
  (`propietario_id, canal, finalidad, grupo`, `NULLS NOT DISTINCT`), y el `ON CONFLICT` de tres
  columnas no puede resolverlo (*infer_arbiter_indexes*). Lo comprobé otra vez: el índice volvió a
  aparecer, así que esa sesión sigue trabajando. **No lo volví a tocar**: borrar su índice le rompe
  el código a la otra rama mientras está en curso.
- **producción no lo tiene**, verificado hoy con la consulta de solo lectura:
  `crm_consentimientos_propietario_id_canal_finalidad_key` sobre
  `(propietario_id, canal, finalidad)`, tres columnas. Y la migración de esa otra rama no existe en
  esta, así que no pudo llegar.

`npm run build` del frontend: **en verde, 0 fallos**, con sus verificadores de pantalla incluidos.
