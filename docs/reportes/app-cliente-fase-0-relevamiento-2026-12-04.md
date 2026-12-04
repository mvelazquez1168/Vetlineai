# App del cliente (PWA) — Fase 0: relevamiento

**4 de diciembre de 2026** · Rama `integracion/2026-11-28` · Sin commitear, sin código escrito.

Cumple la **fase 0** de `docs/prompts/vetline-clinic-app-cliente-fase-1-acceso-y-mascotas.md`.
Diseño de referencia leído: `docs/diseno/app-cliente/recorrido.html` (22 pantallas; las 5 de la
fase 1 leídas pantalla por pantalla, no solo sus títulos).

> **Al terminar este informe me detengo.** La fase 1 no está empezada.

---

## 0. Resumen en diez líneas

| Tema | Decisión |
|---|---|
| Dónde vive la app | **Ruta**: `https://app.vetlineai.com/c/<clinica>`. El subdominio queda anotado, no se construye. |
| Autenticación del cliente | **Sesión propia del backend con código por correo.** Nada de Keycloak para clientes. |
| Cómo se arma la PWA | **Entrada aparte dentro del mismo paquete `frontend/`** (segundo HTML + segundo `main`), con manifiesto generado por el backend por clínica. |
| Lo más reutilizable | `preventivos_vigentes` (migración 234), `exp_certificados_vacunas` + su página pública de QR, `tenantModulos.ts`, `almacenamiento/`, `correos.ts`/`email.ts`, `tema.ts`, `marcaClinica.ts`. |
| Lo que hay que crear de cero | El módulo `app_cliente`, `tenants.slug`, la sesión de cliente, los términos por clínica, la foto de la mascota, el estado de un preventivo, el bloqueo de correos de la clínica de demostración, el verificador. |
| Estimación de la fase 1 | **3 a 4 sesiones de trabajo** (~27–37 h), con la fidelidad visual como el tramo largo. |
| Riesgo principal | **La «Clínica Demo Vetline» no existe** (ver §9.1): la fase 1 pide encenderla ahí y crear un cliente de prueba dentro. Hay que decidir antes de escribir código. |

---

## 1. El frontend actual y su configuración PWA

### 1.1 Lo que hay, verificado archivo por archivo

| Pieza | Estado real |
|---|---|
| Paquete | Uno solo: `frontend/`, Vite 5 + React 18 + react-router-dom 6 + Tailwind 3. |
| Entradas | **Una**: `frontend/index.html` → `src/main.tsx`. Un `createBrowserRouter` con el árbol de `App.tsx` (~110 pantallas importadas de forma estática). |
| Tipografía | **Manrope**, por `<link>` a Google Fonts en `index.html` (prompt 01c). |
| Service worker | Sí: `vite-plugin-pwa` 1.3, `registerType: "prompt"`, `devOptions.enabled` (este stack no tenía build de producción cuando se construyó). |
| Manifiesto | **Estático y único**, dentro de `vite.config.ts`: nombre «Vetline Ai», `theme_color #1B2A4A`, `start_url "/"`, `scope "/"`. |
| Íconos | `frontend/public/`: `icon-192.png`, `icon-512.png`, `icon-512-maskable.png`, `apple-touch-icon.png`, `favicon.png`, y la carpeta `brand/` (el logo público que usan los correos). |
| Caché de API | `/api/*` → **`NetworkOnly`**, decisión de privacidad explícita y comentada: sin conexión **falla** en vez de servir datos clínicos viejos. |
| Caché de navegación | `NetworkFirst` sobre `request.mode === "navigate"`, con `navigateFallback: undefined` forzado a mano (hallazgo real: el default de la librería lo reponía). |
| Precarga | `globPatterns: ["**/*.{js,css,ico,png,svg,woff2}"]` — `html` deliberadamente afuera. Tope subido a 5 MiB porque **el bundle pesa 2,11 MB en un solo archivo** (deuda anotada en el propio `vite.config.ts`: falta partir por ruta con `import()`). |
| Servidor de producción | nginx (`frontend/nginx.conf`) con `try_files $uri /index.html`, y reglas de caché por tipo de archivo. |

### 1.2 ¿Entrada aparte o paquete propio? — **entrada aparte, mismo paquete**

**Decido: un segundo punto de entrada dentro de `frontend/`** (`app-cliente.html` →
`src/cliente/main.tsx`), declarado en `build.rollupOptions.input`, con su propio router, sus
propios proveedores y su propio módulo de API.

Por qué **no** un paquete propio:

- duplicaría el andamio entero —`tailwind.config.js`, `postcss.config.js`, `eslint.config.js`,
  `tsconfig`, `Dockerfile`, `Dockerfile.prod`, `nginx.conf`, `docker-entrypoint.sh`,
  `env-config.js.template`— y, sobre todo, **un servicio más en `docker-compose.prod.yml` y una
  imagen más que construir y subir**. Hoy las imágenes **no están en ECR** (el rol de la instancia
  no puede subirlas, ver `deploy-produccion-2026-12-03.md` §5.6): agregar un tercer artefacto a un
  despliegue que todavía se construye en el propio servidor es exactamente el tipo de costo que no
  compra nada esta semana;
- lo que la app del cliente comparte con la de la clínica **no es la interfaz, es el backend y los
  tokens de diseño**. Nada de eso gana con estar en otro paquete.

Por qué **no** una rama de rutas dentro del router actual (`/c/...` en `App.tsx`):

- `main.tsx` monta `AuthProvider` → `AparienciaProvider` → `ToastProvider` → router, y
  `AuthProvider` arranca Keycloak. Un cliente que abre la app **dispararía la inicialización de
  Keycloak** antes de ver nada;
- la tipografía es otra (**Plus Jakarta Sans** en el diseño, Manrope en la de la clínica) y se
  carga por `<link>` en el HTML: con un solo HTML habría que cargar las dos siempre;
- `lib/api.ts` **manda el token de la clínica en toda llamada por omisión** («lo seguro no se
  pide», defecto del 2026-11-27). En un teléfono donde alguien de la clínica también usó la app
  de la clínica, reusar `apiFetch` en la app del cliente mandaría el token del personal a los
  endpoints del cliente. Con entrada aparte y un `apiCliente.ts` propio, eso es estructuralmente
  imposible, no una regla que alguien tiene que recordar;
- el bundle de 2,11 MB entraría en el teléfono del cliente.

**Lo que cuesta la entrada aparte** (y va en el plan de la fase 1):

1. una línea de `build.rollupOptions.input` en `vite.config.ts`;
2. **un bloque de `location` en `frontend/nginx.conf`**: `location /c/ { try_files $uri /app-cliente.html; }`
   — hoy todo cae a `/index.html`. Sin esto, `/c/medicavet` sirve la app de la clínica. El
   `Caddyfile` **no se toca**;
3. el `HEALTHCHECK` del `Dockerfile.prod` sigue mirando `/index.html`: no hay que cambiarlo.

### 1.3 El service worker y el manifiesto: una sola decisión no obvia

**No agrego un segundo service worker.** Se queda el de `vite-plugin-pwa` con `scope "/"`, que ya
cubre `/c/...` por estar más arriba en el árbol, y que ya está configurado y verificado en este
repositorio. Dos service workers en el mismo origen (uno en `/`, otro en `/c/`) se resuelven por
especificidad y funcionarían, pero son dos cachés, dos ciclos de actualización y dos avisos de
«hay una versión nueva» para mantener.

Consecuencias, las dos importantes:

- **el manifiesto tiene que ser por clínica** (nombre, colores, `start_url`, `scope`, íconos) y el
  de `vite.config.ts` es estático. Se resuelve **generándolo en el backend**:
  `GET /api/app-cliente/:slug/manifest.webmanifest`, y `app-cliente.html` apunta su
  `<link rel="manifest">` ahí en tiempo de ejecución. Es la única forma de que `medicavet` se
  instale como «Medicavet» con su teal y no como «Vetline Ai» con el azul de la plataforma;
- **el «sin conexión» de la fase 1 no puede salir del service worker**, porque `/api/*` es
  `NetworkOnly` por una decisión de privacidad que no voy a invertir para esto. Se resuelve
  **guardando en el teléfono, desde la app, lo último que el cliente vio** (sus mascotas y su
  carné) en `localStorage`/IndexedDB, con su sello de fecha, y mostrando el aviso «Sin conexión:
  datos de la última vez». Esto además hace trivialmente cierto el «nada se edita sin conexión»,
  y se borra al cerrar sesión.

Lo que **sí** hay que verificar en el navegador y no se puede dar por hecho: iOS lee
`apple-touch-icon` del HTML y **no** del manifiesto, así que el ícono por clínica necesita también
un `<link rel="apple-touch-icon">` apuntando a un PNG cuadrado de 180×180 generado a partir del
logo de la clínica. **No hay biblioteca de imágenes en el backend** (`@napi-rs/canvas` figura en
`package.json` solo como binario de plataforma y **nadie lo importa**): el recorte y el relleno se
hacen con `<canvas>` en el navegador, o se sirve el logo tal cual con un aviso de que puede quedar
con bordes. Decidir al construir, y **medirlo** (ver
`feedback_pedir_o_fijar_una_medida_cuando_el_criterio_es_visual`).

---

## 2. Cómo se resuelve hoy la clínica, y dónde se sirve la app

### 2.1 Lo que hay hoy

- **La clínica NO se resuelve por el anfitrión.** Se buscó: no hay una sola lectura de
  `req.hostname`, `req.host` ni `X-Forwarded-Host` en todo el backend. El `tenant_id` sale
  **siempre** del token de Keycloak, cruzado contra `personas.tenant_id`
  (`middleware/auth.ts::resolverPrincipal`), y se pone en la transacción con
  `set_config('app.tenant_id', …, true)` para que la RLS tenga con qué comparar.
- **Producción es un solo anfitrión**: `https://app.vetlineai.com` (`APP_DOMAIN`), más
  `KEYCLOAK_DOMAIN` aparte. Caddy 2 con la imagen estándar `caddy:2-alpine` y certificados
  automáticos por **HTTP-01**.
- **`tenants` no tiene `slug`.** Columnas: `id, nombre, pais, ciudad, idioma, plan, logo_url,
  telefono, email, direccion, creado_en` (+ lo que agregaron migraciones posteriores, entre ellas
  `es_demostracion`). El único `slug` del esquema es el de `agentes`.
- Las páginas sin sesión que ya existen resuelven la clínica **desde un token de la URL**, en dos
  pasos: primero `SELECT tenant_id … WHERE token_hash = $1` con el pool administrativo, y recién
  después `conAlcanceTenant(tenantId, …)` para que todo lo demás corra con RLS puesta. Está así en
  `certificadoPublico.routes.ts`, `firmaPublica`, `respuestaPublica`, `referidoPublico` y
  `bajaAvisosPublica`.

### 2.2 Decisión: **`app.vetlineai.com/c/<clinica>`**

Funciona **hoy**, en el servidor que está corriendo, sin tocar DNS, ni Caddy, ni el grupo de
seguridad, ni el compose. Lo único nuevo es el `location /c/` de nginx (§1.2) y la columna
`tenants.slug`.

**La otra opción, anotada:** `<clinica>.vetlineai.com`. Lo que exige, para que quede escrito y no
haya que volver a investigarlo:

1. **DNS**: un registro comodín `*.vetlineai.com` → la IP de la instancia (hoy `44.197.21.104`).
   Lo hace Miguel, es una acción;
2. **TLS**: con comodín en DNS, Caddy puede emitir un certificado **por anfitrión** con HTTP-01
   usando `on_demand_tls` y un punto `ask` —un endpoint nuestro que responda «sí, esa clínica
   existe»— para no dejar que cualquiera provoque emisiones. Funciona con la imagen estándar. Un
   certificado **comodín** sería más limpio pero exige DNS-01, y eso exige **recompilar Caddy** con
   el módulo de Route 53: imagen propia, credenciales de AWS dentro del contenedor del proxy;
3. **Caddyfile**: un bloque de sitio nuevo con `on_demand_tls` y el `ask`;
4. **Keycloak y CORS**: `CORS_ORIGIN`/`FRONTEND_URL` son un valor único hoy. Con un anfitrión por
   clínica, el backend tiene que aceptar un conjunto de orígenes y los enlaces de los correos
   tienen que apuntar al anfitrión de **esa** clínica. `FRONTEND_URL` además es lo que
   `entorno.ts::diagnosticarEntorno()` usa para decidir si el ambiente es local y si los correos
   salen de verdad: tocarla sin cuidado es tocar la puerta de los envíos.

Con la ruta, además, el manifiesto puede declarar `scope: "/c/medicavet/"` y el teléfono instala
**una app por clínica** igual que con el subdominio. Lo que se pierde es la dirección bonita del
diseño (el mockup la muestra escrita bajo el logo: `medicavet.vetlineai.com`). **La pantalla 1
tiene que mostrar la dirección real**, no la del mockup.

---

## 3. La autenticación de los clientes

### 3.1 Lo que hay

- Todo el personal entra por **Keycloak** (JWKS, RS256, dos issuers aceptados). `authenticate`
  resuelve la persona contra `personas.keycloak_user_id`, exige `estado = 'activo'` y corta si la
  clínica está bloqueada. Los **roles y permisos se leen de la base en cada solicitud**, nunca del
  token.
- `soloPersonalDeLaClinica()` (en `permisos.ts`) ya rechaza con 403 a cualquier `auth` sin
  `tenantId` o sin roles.
- Dos guardas automáticas protegen la superficie: `guardaDeRutas.ts` corta el arranque si un
  router privado no pasa por `authenticate`, y `verificar_rutas_sin_sesion.ts` —que está en la
  cadena `antes-del-despliegue`— **llama de verdad** a cada ruta registrada sin cabecera y exige
  401/403, con una lista `PUBLICAS` donde cada excepción lleva su motivo escrito.
- El precedente de «un cliente de la clínica usa el sistema sin cuenta» ya existe cinco veces: las
  páginas por token del 15a, la firma a distancia, la baja de avisos, el referido y la verificación
  del certificado de vacunas. Ninguna crea sesión: son de un solo uso.

### 3.2 Decisión: **sesión propia del backend con código de 6 dígitos por correo**

**No un realm ni un cliente de Keycloak aparte.** Los dos criterios del prompt deciden solo:

| Criterio | Sesión propia | Keycloak aparte |
|---|---|---|
| «El cliente nunca puede llegar a una pantalla de la clínica» | **Imposible por construcción**: el token del cliente no lo firma Keycloak, así que `verificarFirma()` lo rechaza siempre. Ningún endpoint de la clínica lo puede aceptar ni por error. | Depende de que cada ruta mire el realm/los roles. Un olvido abre la puerta, y son ~60 routers. |
| «Nunca puede ver nada de otra clínica ni de otro cliente» | El `tenant_id` **y el `propietario_id`** salen de la fila de la sesión en nuestra base, no de un claim. | El `tenant_id` vendría de un atributo del usuario de Keycloak, que es exactamente el dato que hoy se vuelve a cruzar contra la base por desconfianza. |
| Costo de operación | Una tabla y dos endpoints. | Un realm nuevo, su cliente, su tema de login, su política de contraseñas, su ciclo de tokens, y **su propia base** en producción. Y Keycloak ya es el servicio que más memoria consume del compose (1,2 GB) y el que arrastra el defecto abierto D-002. |
| Experiencia del diseño | Es **exactamente** lo que el diseño pide: un correo, seis dígitos, sin contraseña. | Habría que construir ese flujo igual, encima de Keycloak. |

Forma concreta, para que la fase 1 no tenga que decidirlo:

- `app_cli_codigos`: `tenant_id`, `propietario_id` (puede ser nulo si el correo no existe —el
  intento se registra igual), `email_normalizado`, `codigo_hash` (SHA-256, nunca el código),
  `vence_en` (10 min), `intentos`, `usado_en`, `ip`. Los topes del prompt (5 códigos por correo
  por hora, 5 intentos por código, 15 min de espera) se cuentan sobre esta tabla, **no en
  memoria**: el backend puede reiniciar.
- `app_cli_sesiones`: `token_hash`, `tenant_id`, `propietario_id`, `creada_en`, `vence_en`
  (30 días), `ultimo_uso_en`, `cerrada_en`, `agente`. **Token opaco de 32 bytes, guardado
  hasheado** — el mismo criterio que `exp_certificados_vacunas.token_hash` y `exp_firmas_remotas`,
  no un JWT: así «cerrar sesión» es una fila, no una espera.
- `autenticarCliente` (middleware nuevo, hermano de `authenticate`, no una rama suya) resuelve la
  sesión, exige que `app_cliente` esté habilitado para esa clínica, y abre la transacción con
  `conAlcanceTenant`. **Pone también `app.propietario_id`** en la transacción, para que el
  aislamiento por cliente pueda vivir en la base y no solo en el `WHERE` de cada consulta.
- La respuesta de «le enviamos un código» es **idéntica** exista o no el correo, y el trabajo que
  se hace detrás también, para que el tiempo de respuesta no lo delate. Lo comprueba el
  verificador.
- **Si un correo pertenece a más de un cliente de la misma clínica**, el código es uno y al validar
  se devuelve la lista de fichas para elegir. Que el caso es real está escrito en el propio
  esquema: el comentario de la migración 235 dice «dos fichas con el mismo correo —que existen, el
  21b las trajo—», y el índice de `propietarios (tenant_id, lower(btrim(email)))` (migración 121)
  **no es único** a propósito. (En la base de desarrollo no hay ninguno repetido: son 67 clientes
  en la clínica de demostración y 14 en otra. Es un caso de producción, no de desarrollo.)
- **Nada de ampliar `AuthPayload`.** La sesión del cliente es un tipo propio (`ClientePayload`:
  `tenantId`, `propietarioId`, nada más). Meterla en `AuthPayload` con `roles: []` sería poner al
  cliente a un `if` de distancia del personal.

### 3.3 Lo que esto obliga a tocar en las guardas

- `guardaDeRutas.ts`: el router público de la app (`/api/app-cliente`) va en
  `SIN_AUTENTICACION_GLOBAL` con su motivo; el router privado del cliente **no**, porque autentica
  con su propio middleware global — y entonces la guarda, que busca una capa llamada
  `authenticate`, lo marcaría como olvidado. Hay que **enseñarle el nombre nuevo**
  (`autenticarCliente`), no agregar una excepción: una excepción taparía el día que de verdad se
  borre la línea.
- `verificar_rutas_sin_sesion.ts`: los endpoints del cliente deben contestar **401** sin sesión,
  así que pasan sin entrar en `PUBLICAS`. Solo entran los de pedir código, validar código, marca
  de la clínica, manifiesto y la página del QR.

---

## 4. Correos: Resend, interruptores, y el bloqueo de la clínica de demostración

### 4.1 Lo que hay

| Pieza | Dónde |
|---|---|
| Envío | `email.ts::enviarEmail` — única salida hacia Resend. Valida y **rechaza** el destinatario (no lo limpia), tope de adjuntos, y bloquea la inyección de cabeceras. |
| Plantillas y registro | `correos.ts::enviarCorreoTransaccional` — **28 tipos**, cada envío (exitoso o no) queda en `correos_enviados` con su motivo. Resuelve la marca con `marcaCorreo.ts::resolverMarca`: los correos al consumidor final salen con el nombre y el logo de la clínica y `Reply-To` a `tenants.email`. |
| Interruptores por clínica | `configuracion_notificaciones`, una fila por clínica, **leída por un solo lugar**: `notificaciones.ts::avisoActivo(db, tenant, columna, porOmisión)`. 13 interruptores con sus parámetros de días, más `envios_desde` (fecha de corte) y `piloto_medicos`. |
| Consentimiento por cliente | `crm/consentimientos.ts::puedeEnviar` — canal, franja de silencio en la zona de la clínica, mascota de baja, tope de frecuencia. |
| Interruptores de ambiente | `entorno.ts`: `enviosRealesHabilitados()` (local sin `ENVIOS_REALES=1` no manda nada), `CORREOS_APAGADOS=1` (no sale nada) y `CORREOS_SOLO_A=…` (sale de verdad, siempre a esa casilla, con el destinatario original en el asunto). **Hoy producción tiene los dos puestos**, con `CORREOS_SOLO_A=vamzz2026@gmail.com`. |

### 4.2 Lo que **no** hay, y hay que crear

**El bloqueo permanente de correos de la clínica de demostración (21c) no está construido.** Se
buscó: `tenants.es_demostracion` existe (migración 164) y la usan **solo los seis guiones de
siembra de demostración**, como guarda para no escribir en una clínica real. **Ninguna ruta de
envío la mira.** Lo que hay hoy es de ambiente (`CORREOS_APAGADOS`/`CORREOS_SOLO_A`), que apaga
**todo** el servidor: no distingue clínicas. El prompt 21c lo pide explícitamente: «Correos
apagados para esa clínica de forma permanente: ningún aviso, recordatorio ni campaña puede salir
a direcciones `@demo.vetlineai.com` ni a ninguna otra».

Lo que la fase 1 tiene que construir, y dónde:

1. **dentro de `enviarCorreoTransaccional`**, que es el único punto por el que pasan los 28 tipos:
   si `tenants.es_demostracion`, el correo **no sale** y se registra en `correos_enviados` como
   `fallido` con el motivo «clínica de demostración». No en el job, no en la ruta: en el único
   embudo, por el mismo motivo por el que `avisoActivo` vive en un solo lugar;
2. **una lista de direcciones de prueba, administrada por plataforma**, que es la **única**
   excepción a ese bloqueo y **solo para el código de acceso**. Con `vamzz2026@gmail.com` cargada;
3. **el código de acceso es transaccional**: no pasa por `avisoActivo` ni por `puedeEnviar`, por lo
   mismo que no pasan la invitación de médico ni el restablecimiento de contraseña. Sí pasa por la
   validación de dirección y por el bloqueo de la clínica de demostración. Se agrega como **un tipo
   nuevo** en `TipoCorreo`, lo que obliga a **extender el `CHECK` de `correos_enviados.tipo`** —ya
   pasó dos veces (migración 050 y la del 15a) y es la clase de olvido que falla recién al enviar.

---

## 5. Mascotas, vacunas, desparasitaciones y `preventivos_vigentes`

### 5.1 Se reutiliza tal cual

- **`preventivos_vigentes`** (migración 234, `security_invoker = true`): la **única** definición de
  qué preventivo cuenta —la última aplicación de cada serie de un paciente activo—, donde «serie»
  es la vacuna en vacunación y el **subtipo** (interna/externa) en desparasitación. Diez consultas
  del sistema ya la leen (ficha, asesor, CRM, tableros, salud del negocio). **La app lee de acá y
  de ningún otro lado**: es literalmente lo que pide la fase 1 §4.
- **`cuidados_preventivos`**: `tipo`, `fecha_aplicacion`, `fecha_proxima_recomendada`, `vacuna`,
  `subtipo_desparasitacion`, `producto_desparasitacion`, `lote`, **`historico`** (lo que la clínica
  no aplicó), `origen_sistema`, `confianza`, `confirmada_en`.
- **Los umbrales de «por vencer» ya existen y son por clínica**:
  `configuracion_notificaciones.dias_aviso_vacunacion` (7 por omisión) y
  `dias_aviso_desparasitacion` (7). La app usa **esos**, no un número propio: si el correo dice
  «vence en 7 días» y la app pintara ámbar a los 30, serían dos verdades. El mockup muestra
  «Vence en 12 días» en ámbar: con el umbral de 7, esa misma vacuna aparecería como «al día, próxima
  el 13 dic». Es el dato real ganándole al dato de ejemplo, que es lo que el prompt pide.
- **`pacientes`**: `nombre`, `especie`, `raza`/`raza_id`, `sexo`, `fecha_nacimiento` (+
  `fecha_nacimiento_estimada`), `estado`, `microchip`, `color`, `numero_expediente`.
- **`edadPaciente.ts::calcularEdadEfectiva`** resuelve la edad (y `edad_anios` ya no se escribe).
  **`especiePaciente.ts`** canoniza especie y raza.
- **El peso** vive en `atenciones.peso`, y `expediente/resumen.ts` ya lo expone como `pesoActual`.
- **`exp_certificados_vacunas`** (migración 174) + **`certificadoVacunas.ts`** + la página pública
  **`/api/certificado/:token`** son, casi completos, la pantalla 5: PDF con pdfkit, marca de la
  clínica, marca «histórico» en lo que la clínica no aplicó, **QR con token de 32 bytes guardado
  hasheado**, huella SHA-256 del contenido, tabla inmutable por trigger, y una página pública que
  muestra **el contenido emitido** y no una consulta nueva al expediente.

### 5.2 Lo que falta, con su tamaño

| Falta | Tamaño | Nota |
|---|---|---|
| **El estado de un preventivo** («al día» / «vence en N días» / «vencida») | pequeño | No existe como función: hoy cada pantalla compara fechas. Va **una sola vez**, al lado de la vista, y la usan la app, la ficha de la clínica y el correo. |
| **La fecha del último peso** | trivial | `resumen.ts` devuelve el peso, no su fecha. El diseño muestra «32,4 kg · pesado el 28 nov». |
| **Revocar el QR del carné** | pequeño | `exp_certificados_vacunas` **no tiene columna de revocación**, y su trigger de inmutabilidad bloquea los `UPDATE` de las columnas de contenido —no de una columna nueva—. Hace falta `revocado_en`/`revocado_por`, que `verificarCertificado` mire, y el botón en la ficha de la clínica. |
| **El carné sin datos de contacto** | pequeño, pero hay que mirarlo | El `contenido` que hoy se guarda **no** lleva correo, teléfono ni dirección del cliente, así que el requisito del prompt ya se cumple. Pero **sí lleva `propietario.identificacion`** (la cédula), que es un dato personal aunque no sea «de contacto». **Recomiendo quitarla del carné que ve el cliente** y que el verificador lo compruebe. Es una decisión de producto: la anoto, no la tomo sola. |
| **El carné emitido por el cliente** | mediano | Hoy el certificado lo **emite el personal** (`emitirCertificadoVacunas(db, tenant, paciente, personaId)`), con `emitido_por` apuntando a `personas`. Que lo pueda pedir el cliente obliga a aceptar `emitido_por IS NULL` (la columna ya lo permite) y a decidir si **reemite** cada vez o **reusa el último**. Recomiendo **reusar el último vigente** y reemitir solo si cambió el contenido: un token por toque llena la tabla y multiplica los enlaces que después hay que poder revocar. |
| **La foto de la mascota** | mediano | **No existe**: `pacientes` no tiene ninguna columna de foto y no hay una sola mención en el backend. Hace falta `pacientes.foto_clave` + `foto_actualizada_en`, subida con el patrón de `archivos.routes.ts` (multer en memoria, tope explícito), al **ámbito privado** de `almacenamiento/` (es un dato personal: el ámbito público es para logos) y servida por un endpoint con sesión. Recorte circular y reducción **en el navegador** antes de subir (§1.3), con el tope de 5 MB del prompt aplicado **también en el servidor**. |
| **Mascotas inactivas o fallecidas** | trivial | `pacientes.estado` ya distingue; `preventivos_vigentes` ya excluye a los no activos, y los 10 avisos ya se frenan para un fallecido. La app solo tiene que respetarlo en Inicio y mostrarlas aparte en Mascotas. |

---

## 6. El almacenamiento de archivos

`backend/src/almacenamiento/` ya es exactamente lo que hace falta, y no hay que agregar nada:

- **dos ámbitos separados a propósito**: `almacenamientoPrivado` (`guardar`/`leer`/`eliminar`) y
  `almacenamientoPublico` (lo mismo + `url()`);
- **dos implementaciones** detrás de la misma interfaz: `local` (disco del contenedor, solo
  desarrollo) y `s3` (producción: `ALMACENAMIENTO_PROVEEDOR=s3`, bucket privado y bucket público,
  con `S3_URL_PUBLICA_BASE`). Hay MinIO levantado en desarrollo;
- **construcción perezosa**: un guion que importe el módulo sin usarlo no valida credenciales que
  no necesita;
- **`contentType.ts` es la única tabla de extensión → tipo** del backend (había tres y ya habían
  divergido). En S3 el tipo se fija **al subir**: una foto guardada como `binary/octet-stream` se
  sirve mal para siempre.

**La foto de la mascota va al ámbito privado**, con clave
`pacientes/<tenant>/<paciente>/<uuid>.jpg`, servida por un endpoint que valida la sesión (del
cliente **o** del personal). El logo de la clínica sigue en el ámbito público, que es lo que
permite que aparezca en los correos y en el manifiesto sin sesión.

Lo único que hay que escribir con cuidado: **borrar la anterior** al reemplazar. `archivo_ref` de
`documentos_conocimiento` ya enseñó que una referencia sin archivo detrás es peor que no tener
referencia (150 de 153 filas).

---

## 7. El módulo `app_cliente`

**No existe.** La única aparición de `app_cliente` en todo el repositorio es en tres prompts
(17, 17b y éste): el prompt 17 **no está implementado**. Entonces **se crea acá**.

Lo que implica, concretamente:

- agregar `"app_cliente"` a `MODULOS` en `tenantModulos.ts` **y** al `CHECK` de
  `tenant_modulos.modulo` —el comentario del archivo lo dice: «se toca la migración y esta lista,
  nunca una sola de las dos»—, más su entrada en `ETIQUETA_MODULO` («App del cliente»);
- declarar de qué se alimenta. **Decido `SE_ALIMENTA_DE["app_cliente"] = ["expediente"]`, y no
  `["expediente", "crm"]` como dice el prompt 17.** El motivo: `cambiarModulo` **arrastra en
  cascada**, y `crm` se alimenta de `ventas` y `expediente`. Declarar `crm` ahora significaría que
  encender la app del cliente enciende **cuatro módulos**, incluida la caja — justo lo que
  Medicavet tiene apagado a propósito hasta enero. La fase 1 (acceso, mascotas, carné) no lee nada
  del CRM. **Cuando el prompt 17 traiga los banners, ahí se agrega `crm`**, que es cuando es
  verdad. Queda reportado como diferencia con el prompt 17, como pide la guía rectora;
- el gate `requiereModulo("app_cliente")` en el router del cliente, y además **dentro de
  `autenticarCliente`**: con el módulo apagado, ningún endpoint devuelve datos **y** una sesión ya
  abierta deja de servir. Con el módulo apagado, `/c/<clinica>` sirve una página neutra («Esta
  clínica todavía no tiene su app») que **no revela si la clínica existe**;
- el interruptor en Plataforma › Clínicas › detalle › Módulos **ya lo dibuja la pantalla sola**:
  recorre `MODULOS`. No hay pantalla nueva que escribir para encenderlo;
- `clinicasConModulo(db, "app_cliente")` ya existe para cuando haya trabajos nocturnos (no en esta
  fase);
- `verificar_modulos_plataforma.ts` está en `antes-del-despliegue` y recorre los módulos: hay que
  comprobar que no asuma que son seis.

**Dónde va la pantalla de términos.** El menú se arma en `AppShell.tsx` (`GRUPOS`, con `modulo` y
`permiso` por opción). El lugar natural, y el que deja al prompt 17 entrar sin mover nada:
**`CRM › App del cliente`**, con pestañas, y en la fase 1 una sola: **«Términos y privacidad»**
(después, «Banners»). No va en `Clínica › Políticas`: eso son parámetros de operación (descuento
máximo, margen mínimo, qué necesita aprobación), no textos legales. Permiso: `clinica.configurar`.
Las tablas nuevas (`app_cli_terminos` con versión y fecha de vigencia, `app_cli_aceptaciones` con
quién, qué versión y cuándo) se modelan sobre `documentos_legales` (migración 006), que es el
mismo problema ya resuelto a nivel plataforma. El texto base editable toma el teléfono de
`tenants.telefono` y lleva el aviso «Esta app no atiende emergencias».

---

## 8. Estimación de la fase 1

Medida en bloques, con lo que cada uno incluye. El orden es el de construcción.

| # | Bloque | Esfuerzo |
|---|---|---|
| 1 | Migración: módulo `app_cliente`, `tenants.slug` (+ relleno de las 18 clínicas), `app_cli_codigos`, `app_cli_sesiones`, `app_cli_terminos`, `app_cli_aceptaciones`, lista de correos de prueba, `pacientes.foto_clave`, `exp_certificados_vacunas.revocado_en`, `CHECK` de `correos_enviados.tipo`, RLS + `FORCE` en todas las nuevas | 2–3 h |
| 2 | Sesión del cliente: `autenticarCliente`, pedir/validar código, topes y espera, elección entre fichas, cierre de sesión, correo del código, bloqueo de la clínica de demostración y lista de prueba | 4–5 h |
| 3 | API del cliente: marca de la clínica, manifiesto por clínica, inicio, ficha de la mascota, carné, foto, términos — **con el conjunto explícito de campos permitidos** y el estado de preventivo compartido | 4–5 h |
| 4 | Carné: emisión desde el cliente, reuso del último, revocación, PDF, compartir, y la página pública del QR sin datos de contacto | 2–3 h |
| 5 | Pantalla de términos para la clínica (CRM › App del cliente) + texto base editable | 1–2 h |
| 6 | Frontend: entrada nueva, nginx, shell de 390 px con las 4 pestañas, y **las 5 pantallas fieles al diseño** | **7–9 h** |
| 7 | PWA: manifiesto por clínica, íconos, instrucción de iPhone, «sin conexión: datos de la última vez» | 2–3 h |
| 8 | `verificar_app_cliente_fase1.ts` (los 7 puntos del §8, por HTTP, con datos reales) + cadena `antes-del-despliegue` + `npm run build` | 3–4 h |
| 9 | Cliente de prueba con dos mascotas y los tres estados, marcado como de prueba | 1 h |
| 10 | Despliegue + informe | 1–2 h |
| | **Total** | **27–37 h** → **3 a 4 sesiones** |

El tramo largo es el 6, y no por cantidad de pantallas: es que **las medidas, los colores y los
textos del diseño son el criterio de aceptación**. El recorrido trae 390×844, áreas táctiles de
44 px, radios de 12/14/18 px, `#0B6B6A` / `#C2541B` / `#F4F7F6` / `#12302F` / `#4A6563`, los fondos
de estado `#FDF0E8` y `#EAF3F2`, y Plus Jakarta Sans en 400–800. Convertir eso en tokens **antes**
de escribir el primer componente es lo que evita las tres vueltas que ya costó el logo.

Dos cosas que la estimación **no** incluye y que no son trabajo de código: la decisión del §9.1, y
medir cuántos clientes de Medicavet tienen correo registrado.

---

## 9. Riesgos

### 9.1 La «Clínica Demo Vetline» no existe — **hay que decidir antes de empezar**

La fase 1 §1 pide encender la app **en la Clínica Demo Vetline** y la §9 pide crear ahí un cliente
de prueba con dos mascotas. Verificado contra la base de desarrollo: **esa clínica no está**. Las
18 clínicas son AgroVet, Clínica All Pets, tres de «Prueba Registro», San Martín 2, Dr Alejandro
Benavides, Medicavet, MundoVet, Petmarket, probe-ventas-caja-clinica, tres de «QA Cobros»,
Tumascota, Tupets, Vetfriends y VicoVet. **La única con `es_demostracion = true` es «Clínica All
Pets»** (67 clientes, 66 con correo, un logo cargado y los seis módulos encendidos).

«Clínica Demo Vetline» es el **valor por omisión del argumento `--clinica`** de
`operacion/anonimizarDigitalVet.ts`, y ese guion **solo escribe archivos**: no crea ninguna
clínica. O sea que el prompt nombra una clínica que todavía no se creó, y no puedo saber si existe
en producción sin mirar producción.

Las dos salidas:

- **usar «Clínica All Pets»**, que ya está marcada como de demostración, tiene datos y módulos. Es
  lo más rápido y no inventa nada; o
- **crear «Clínica Demo Vetline»** con `es_demostracion = true` y cargarle los datos anonimizados
  del 21c. Es lo que el prompt parece suponer, y es trabajo que el prompt no presupuesta.

**No elijo por mi cuenta**: encender un módulo y sembrar un cliente de prueba en la clínica
equivocada es escribir datos inventados donde no corresponde. Lo pregunto antes de la fase 1.

### 9.2 Los demás

| Riesgo | Por qué importa | Cómo lo acoto |
|---|---|---|
| **El correo del cliente es la llave, y muchos no lo tienen** | Sin correo registrado no hay acceso, y la pantalla 1 ya lo dice («pídale a la recepción que lo actualice»). En Medicavet, de **429 dueños** con preventivos pendientes, **3 no tienen ni correo ni teléfono** (informe del 4/12); cuántos de sus clientes tienen correo **no está medido**. | Medirlo antes del piloto y ponerlo en el informe de cierre. Es un número de producto, no un defecto. |
| **El piloto de Medicavet es el 9 de diciembre** y la app va después del punto 4 de la cola | La regla de alcance del prompt obliga a pausar la app si el piloto destapa algo urgente. | No arrancar la fase 1 sin que los puntos 1–4 de la cola estén cerrados. |
| **Los correos de producción están apagados** (`CORREOS_APAGADOS=1`) | El código de acceso **no va a salir** en producción hasta el 16. Con `CORREOS_SOLO_A` puesto, iría todo a `vamzz2026@gmail.com`. | Es justamente lo que hace posible la prueba de Miguel, no un problema — pero el informe final tiene que decir que **para un cliente real la app no abre hasta que se levanten los correos**. |
| **El commit diferido de `withTenantClient`** | Hallazgo sistémico ya conocido: la respuesta sale después del COMMIT en `res.send`, y los caminos que cierran la transacción a mano usan `conAlcanceTenant`. El flujo «pedir código → validar código» son dos solicitudes seguidas sobre la misma fila. | Escribir el código con `conAlcanceTenant` desde el principio y verificarlo con dos llamadas HTTP seguidas, no con una consulta a la base. |
| **La RLS no protege de un error de `WHERE`** | La RLS aísla por **clínica**, no por **cliente**. Un `WHERE paciente_id = $1` sin `propietario_id` deja a un cliente leer la mascota de su vecino de la misma clínica. | `app.propietario_id` puesto en la transacción + política por cliente en la base, **además** del filtro explícito. Y el verificador probándolo cambiando identificadores en la URL, que es lo que pide el §8. |
| **La superficie de «campos permitidos» se degrada sola** | Hoy sería una lista; en la fase 2 alguien agrega un campo al `SELECT` y entra una nota clínica. | La lista vive en **un** módulo y el verificador compara la respuesta **contra ella**, fallando por cualquier campo de más — no contra una lista de campos prohibidos. |
| **Service worker y caché vieja** | El service worker actual tiene `scope "/"` y ya está instalado en los navegadores que visitaron la app de la clínica: va a atender también `/c/...`. Además `html` está fuera de la precarga, así que sin conexión solo responde la URL que ya se visitó. | No agregar un segundo (§1.3), y verificar en el navegador que tras un despliegue la app del cliente carga la versión nueva. Ya hubo un bug real de dos despliegues seguidos con `index.html` precacheado. |
| **La dirección del diseño no es la real** | El mockup muestra `medicavet.vetlineai.com` y se va a servir en `app.vetlineai.com/c/medicavet`. | La pantalla 1 muestra la dirección real. Si Miguel quiere la del mockup, eso es el trabajo de DNS + Caddy del §2.2, y es una decisión suya. |
| **Las pestañas «Citas» y «Cuenta» son de la fase 3** | El diseño exige las cuatro pestañas, y la fase 1 exige «cerrar sesión en Cuenta». | Las cuatro se dibujan. **Cuenta** existe con lo mínimo verdadero: nombre, clínica, términos y cerrar sesión. **Citas** queda inerte y visiblemente apagada, no con contenido de relleno. Lo anoto como decisión, no lo doy por aprobado. |
| **El bundle de 2,11 MB** | La deuda ya está anotada en `vite.config.ts`. La entrada nueva la vuelve visible: si la separación no sale bien, el cliente descarga la app de la clínica. | Medir el peso del bundle de la app del cliente y ponerlo en el informe final. Un número, no «quedó liviano». |

---

## 10. Tabla final: qué se reutiliza y qué se crea

### Se reutiliza sin tocar

`preventivos_vigentes` (234) · `cuidados_preventivos` · `pacientes` · `propietarios` ·
`atenciones.peso` · `edadPaciente.ts` · `especiePaciente.ts` · `tenantModulos.ts`
(`requiereModulo`, `cambiarModulo`, `clinicasConModulo`) · `almacenamiento/` (privado, público,
`contentType.ts`) · `email.ts` · `correos.ts` · `marcaCorreo.ts` · `marca/marcaClinica.ts` ·
`tema.ts` · `apariencia.ts` · `alcanceTenant.ts` (`conAlcanceTenant`) · `permisos.ts` ·
`pdf/marcaPdf.ts` · `qrcode` + `pdfkit` (ya instalados) · `configuracion_notificaciones`
(umbrales de días) · `AppShell.tsx` (el menú se arma solo) · `Caddyfile` ·
`docker-compose.prod.yml`

### Se reutiliza con un agregado

`exp_certificados_vacunas` + `certificadoVacunas.ts` (+ revocación, + emisión por el cliente) ·
`certificadoPublico.routes.ts` (+ el carné del cliente) · `expediente/resumen.ts` (+ la fecha del
peso) · `vite.config.ts` (+ la entrada) · `frontend/nginx.conf` (+ `location /c/`) ·
`guardaDeRutas.ts` (+ el nombre del middleware nuevo) · `verificar_rutas_sin_sesion.ts`
(+ las públicas de la app) · `correos_enviados.tipo` (+ el `CHECK`) · `TipoCorreo` (+ el código de
acceso) · `verificar_modulos_plataforma.ts` (+ el módulo nuevo)

### Se crea

`tenants.slug` · `pacientes.foto_clave` · `app_cli_codigos` · `app_cli_sesiones` ·
`app_cli_terminos` · `app_cli_aceptaciones` · la lista de correos de prueba de plataforma ·
el módulo `app_cliente` · `autenticarCliente` · `appCliente.routes.ts` (público) y
`appClienteDatos.routes.ts` (con sesión) · el conjunto de campos permitidos · el estado de un
preventivo (al día / por vencer / vencida) · el bloqueo de correos de la clínica de demostración ·
el manifiesto por clínica · `app-cliente.html` + `src/cliente/` (shell + 5 pantallas + almacén
sin conexión + `apiCliente.ts`) · la pantalla de términos de la clínica ·
`verificar_app_cliente_fase1.ts` · el cliente de prueba

---

## 11. Cómo se verificó este informe

Todo lo que dice «existe» o «no existe» se comprobó así, y no de memoria:

- **el código**, leído: `vite.config.ts`, `index.html`, `nginx.conf`, `Dockerfile.prod`,
  `docker-entrypoint.sh`, `main.tsx`, `App.tsx`, `lib/api.ts`, `lib/session.ts`,
  `middleware/auth.ts`, `guardaDeRutas.ts`, `permisos.ts`, `tenantModulos.ts`, `alcanceTenant.ts`,
  `config.ts`, `entorno.ts`, `email.ts`, `correos.ts`, `notificaciones.ts`, `almacenamiento/*`,
  `expediente/certificadoVacunas.ts`, `expediente/resumen.ts`, `routes/certificadoPublico.routes.ts`,
  `routes/legal.routes.ts`, `scripts/verificar_rutas_sin_sesion.ts`, `Caddyfile`,
  `docker-compose.prod.yml`, `backend/package.json`, `frontend/package.json`;
- **el esquema real**, consultado contra la base de desarrollo: columnas de `tenants`,
  `pacientes`, `propietarios`, `cuidados_preventivos`, `atenciones`,
  `configuracion_notificaciones`, `exp_parametros_clinicos`; las 18 clínicas con su
  `es_demostracion`; las filas de `tenant_modulos`; los correos repetidos entre clientes;
- **las migraciones**, leídas: 001, 006, 047, 057, 087, 121, 164, 174, 234, 235;
- **los informes previos**, para los números de producción:
  `deploy-produccion-2026-12-03.md`, `recordatorios-del-arranque-2026-12-04.md`,
  `preventivos-vencidos-una-definicion-2026-12-03.md`;
- **los prompts**: el de la fase 1, el 17, el 21c y la cola de prioridades del 3 de diciembre.

**Nada se verificó en el navegador** — no había código que mirar. Lo que este informe **no** puede
afirmar: si «Clínica Demo Vetline» existe en producción (§9.1), y cuántos clientes de Medicavet
tienen correo registrado.

---

**Fase 0 cerrada. Me detengo acá: la fase 1 no está empezada, y antes de empezarla hace falta la
decisión del §9.1 sobre la clínica de demostración.**
