# Comparte y gana (prompt 17b)

**Rama** `app-cliente/fase-1` (worktree `vetplatform-app-cliente`), sobre la unión con
`integracion/2026-11-28`.
**Prompt** `docs/prompts/vetline-clinic-17b-programa-comparte-y-gana.md`.
**No se desplegó nada.**

| | |
|---|---|
| Commits | 16 (`41f4093` … `4eb861e`) |
| Migración | `246_comparte_y_gana.sql` — 9 tablas nuevas, 2 `CHECK` extendidos, 2 catálogos |
| Dónde quedó | **CRM › App del cliente › Comparte y gana**, debajo de las promociones |
| Pantallas del cliente | **19 · Comparte y gana** y **20 · Mis premios** |
| Verificadores | `verificar_comparte_y_gana` **81/81** · `verificar_instagram_follow` **27/27** |
| Cadena completa | `antes-del-despliegue`: **48 verificadores, 1 577 aserciones, cero fallos** |
| Ayuda | `docs/ayuda/app-cliente-comparte-y-gana.md` |
| Pasada visual | **pendiente** — ver §11 |

---

## 0. Lo que se reutilizó, y lo que hubo que crear

| Lo que ya existía | Qué se hizo |
|---|---|
| **`fid_beneficios`** — la tabla de beneficios otorgados, que desde la migración 205 ya servía a los referidos (15b) y a los programas de fidelización (15a) | **Un premio es una fila de ahí**, con `rol = 'premio'`. La caja no aprende ningún camino nuevo y `costoDeBeneficios.ts` sigue siendo el único lugar que los suma |
| **`aplicarBeneficioALinea`** de la caja | Se usa tal cual para servicio, descuento y crédito |
| **`registrarMovimiento`** del inventario | La salida del premio de producto va por el camino normal, con su lote y su FEFO |
| **`inv_proveedores`** (Compras) | El patrocinador es un proveedor, no una entidad nueva |
| **Banners compartibles del 17** y sus eventos | El reto se monta encima: un `compartido` entra al reto, una `visita_enlace` lo verifica |
| **`crearIniciativa`** del asesor | «Crear iniciativa» con los participantes filtrados |
| **`predicado()` / `evaluar()`** del CRM | La segmentación de quién participa y los seis segmentos nuevos |
| **`puedeEnviar()`** | Toda la mensajería del reto pasa por ahí, con la finalidad `promociones` |
| **`qrcode`** del backend | El QR del premio, como el del carné |
| **`pdfkit` + `marcaPdf`** | El reporte del patrocinador |

**Lo nuevo:** `app_retos`, `app_reto_publicaciones`, `app_patrocinios`, `app_compartidos`,
`app_premios`, `app_premio_compartidos`, `app_seguimientos_instagram`,
`app_instagram_config`, `app_instagram_cuentas`, `app_instagram_menciones`,
`app_reto_avisos`, `app_retos_config`, y el permiso `app_cliente.retos`.

> **El punto 15 de la cola («Referidos versionados») NO está en la rama de integración** —su
> última migración es la 241 y su último commit es el informe del punto 9—. Como me indicó
> Miguel, usé el motor de beneficios y los referidos **sin modificarlos**: lo único que toqué de
> `fid_beneficios` son dos valores más en dos `CHECK` y cuatro columnas nulables, con el mismo
> criterio con que la 205 agregó `programa`. El prompt del punto 15 dice además, textualmente,
> «Reutiliza lo que el 17b defina para premios de proveedores patrocinadores si ya existe»: eso
> es `app_patrocinios`, y queda definido acá.

---

## 1. Las tres decisiones que ordenan todo

### El premio es un beneficio del motor de siempre

Habría sido más rápido una tabla `premios` con su propio canje. Sería el tercer lugar donde se
otorga algo, y el día que alguien pregunte «¿cuánto regalamos este mes?» habría tres respuestas.
Lo que no cabía en `fid_beneficios` —el código QR, el período que lo ganó, los compartidos que
lo justifican, el vencimiento— vive en `app_premios`, que apunta al beneficio.

### El período se calcula, no se guarda

Una tabla de períodos exigiría que alguien creara la fila del mes que viene antes de la
medianoche del 31. Nadie lo hace, y el reto se quedaría quieto esa noche. `inicioDelPeriodo()`
es una función pura y cada fila lleva su `periodo_inicio`. Semana desde el lunes, mes y trimestre
**naturales**: un reto creado el 14 de febrero con trimestres propios reiniciaría el 14 de mayo,
que no es una fecha que nadie espere.

### Tocar «Compartir» no es compartir

Abre un menú. Un compartido suma cuando **otra persona** abre el enlace desde Instagram o
WhatsApp. Hasta entonces el cliente ve, con esas palabras, «Compartido · esperando la primera
visita».

---

## 2. El hueco del 17 que esto destapó

`app_banner_eventos` guardaba, para una `visita_enlace`, de qué banner era y de dónde venía —pero
**no de quién era el enlace**. `propietario_id` no servía y no se podía reinterpretar: en esa fila
significa «el cliente al que le pasó el evento», y en una visita no hay cliente porque quien abre
el enlace es un desconocido.

Sin eso, «un compartido cuenta cuando alguien abre SU enlace» no se puede comprobar: se sabría que
el banner recibió visitas, no de cuál de los treinta clientes que lo compartieron.

**Columna nueva `app_banner_eventos.compartidor_id`**, que la redirección pública resuelve desde el
código de referido. Es un cambio sobre una tabla del 17, que es de esta misma rama.

---

## 3. Qué cuenta y qué no

| Origen de la visita | ¿Suma? | Por qué |
|---|---|---|
| Instagram | Sí | |
| WhatsApp | Sí | |
| Sin `referer` | **Sí**, como WhatsApp | WhatsApp no manda `referer` al abrir un enlace desde un chat. Exigirlo dejaría afuera al canal que más se usa en Costa Rica |
| Facebook | **No** | Meta prohíbe premiar el compartido en el perfil personal. Y Facebook **sí** manda `referer`, así que se puede descartar con certeza |

Además:

- **La visita del propio cliente no cuenta.** Se compara la huella anónima del visitante contra la
  del dispositivo desde el que compartió, calculada con la **misma función**. Sin eso, las dos
  visitas se verían iguales.
- **Cada publicación suma una vez por cliente y período.** Lo impone un índice único, no una
  comprobación que alguien pueda esquivar.
- **La ráfaga queda en revisión.** Muchas visitas del mismo origen en pocos minutos no se premian
  solas y no se rechazan: quedan para que la clínica mire.

---

## 4. El reto de Instagram (§3b)

La integración se construyó adentro, con `ApiDeMeta` como interfaz y una implementación
**simulada**. No es un atajo para las pruebas: los permisos que esto necesita
(`instagram_business_manage_messages`, `instagram_business_basic` y la suscripción a los webhooks
de mensajes y menciones) requieren **revisión de Meta por aplicación**, y hasta que se apruebe no
hay forma de llamar a la API real desde ningún lado. El día que se apruebe se escribe
`ApiDeMetaReal` y cambia una línea.

**Mientras `revision_aprobada` sea falso, el reto de seguir y la verificación por mención quedan
apagados y las dos pantallas dicen por qué.** No se simula una aprobación que no existe.

El vínculo viaja al revés de lo obvio: si la app pidiera «escriba su usuario de Instagram»,
cualquiera escribiría el de otro. La app abre `ig.me/m/<clinica>?ref=<referencia>`; cuando el
cliente **manda el mensaje**, el webhook trae su IGSID con esa referencia. Una cuenta no se liga a
dos clientes, y un cliente no tiene dos cuentas: lo imponen dos índices únicos.

**No se guarda el contenido de las historias.** El verificador lo comprueba mirando el **esquema**:
la tabla de menciones no tiene ninguna columna donde pudiera caber. Una regla que se respeta por
costumbre se rompe el día que alguien agrega una columna «por si acaso».

---

## 5. Los endpoints

**De la clínica** (`/api/app-cliente/admin`, permiso `app_cliente.retos` salvo donde se diga):

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/retos` | Los retos con su resumen, más los catálogos que el editor necesita |
| POST | `/retos` | Crear |
| PUT | `/retos/:id` | Editar |
| GET | `/retos/sugerencias` | Las iniciativas que hoy tendrían sentido (§5c) |
| GET | `/retos/:id/participantes?filtro=` | Progreso por cliente, ordenado por cercanía |
| POST | `/retos/:id/iniciativa` | Abrir la iniciativa con los filtrados |
| POST | `/retos/:id/preparar-envio` | A quién le saldría el mensaje y a quién no, **con los datos de ahora** |
| GET | `/retos/:id/reporte` | Los números del reporte |
| GET | `/retos/:id/reporte-patrocinador.pdf` | El PDF, sin datos personales |
| GET/POST | `/patrocinios` | El stock que aporta un proveedor |
| PUT | `/instagram` | Conectar la cuenta (`clinica.configurar`) |
| GET | `/premios/:codigo` | Buscar un premio en la caja (**`caja.cobrar`**) |
| POST | `/premios/:id/canjear` | Canjearlo (**`caja.cobrar`**) |

> El permiso del canje es `caja.cobrar` y no `app_cliente.retos`: quien canjea es quien cobra, y
> no tiene por qué poder cambiar las reglas del reto.

**Del cliente** (`/api/app-cliente/mi`, sesión de cliente):

| Método | Ruta |
|---|---|
| GET | `/retos` — todo lo de la pantalla 19 en una llamada |
| GET | `/retos/:id/reglamento` |
| GET | `/premios` |
| GET | `/premios/:id/qr.png` |
| GET | `/instagram/enlace` |
| POST | `/instagram/verificar` |

Y la API de banners del 17 (`GET /mi/banners`) ahora devuelve, por banner, **el estado del reto
para ese cliente** (§5b): `suma` / `ya_sumo` / `esperando` / `agotado` / `no_aplica`, con la frase
ya armada. **La app no lo calcula**: depende de cupos, topes y de lo que otros clientes hicieron
hace un minuto, y una app que lo calculara mostraría un número distinto del que ve la clínica.

---

## 6. Defectos reales encontrados

| # | Qué | Dónde apareció |
|---|---|---|
| 1 | `cuentaLaPublicacion` devolvía `true` sin mirar nada cuando el reto decía «todas»: **un banner de otra clínica entraba en el reto de ésta**. La RLS no lo frenaba porque la fila que se insertaba sí era de esta clínica; lo ajeno era aquello a lo que apuntaba. Lo mismo en `participa` con el cliente | el verificador, §13 |
| 2 | `resumenDelReto` leía `citas.propietario_id`, que no existe: la cita cuelga del paciente | el verificador |
| 3 | `prepararEnvio` excluía a quien ya había ganado diciendo «el cupo se agotó». Las dos cosas eran ciertas, pero «3 excluidos: el cupo se agotó» esconde que uno de esos tres ya tenía su premio | el verificador |
| 4 | `guardarConfiguracion` de Instagram fallaba con `42P08 could not determine data type of parameter $2` — **el mismo error que apareció en `notificaciones.ts` en la fase 2**. Nadie lo habría visto hasta que una clínica intentara conectar su Instagram | el verificador de Instagram |
| 5 | Cualquier fallo de red al pedir la marca mostraba «**Esta clínica todavía no tiene su app**». Costó media hora de demo: el teléfono no alcanzaba al servidor y el mensaje mandaba a revisar módulos y slugs, que estaban bien | probando desde un teléfono |
| 6 | `VITE_API_URL` apuntaba a `http://localhost:4100/api`: desde un teléfono «localhost» es el teléfono, así que la app cargaba y después no podía hablar con nadie | íd. |
| 7 | El proxy de desarrollo con `http://backend:4000` resolvía **al backend de la otra sesión** —misma red externa, mismo nombre de servicio— y la API contestaba «No autenticado» sin explicar por qué | íd. |
| 8 | El manifiesto declaraba `type: "image/png"` para el ícono, que es el logo de la clínica y puede ser un JPEG | revisando la instalación |

| 9 | **`CREATE UNIQUE INDEX IF NOT EXISTS` mira el nombre, no la definición.** En la base de desarrollo compartida había un `crm_consentimientos_unico` de TRES columnas —sin `grupo`—, así que la migración 244 no hizo nada y no se quejó. El síntoma apareció horas después y lejos: «there is no unique or exclusion constraint matching the ON CONFLICT specification». Es el mismo índice que «desapareció» en la fase 3: ahora se sabe por qué vuelve | el verificador, al otorgar un consentimiento |
| 10 | **`anotarAviso` estaba escrita, exportada y no la llamaba nadie.** El tope de «un aviso de reto por cliente cada 7 días» existía como comentario y como tabla, y no se habría cumplido nunca | revisando qué exporta cada módulo sin que nadie lo use |
| 11 | **`vencerPremios` tampoco la corría nadie.** Un premio vencido seguía diciendo «Disponible» en la app hasta que alguien lo intentara canjear en el mostrador | íd. |

Los tres últimos son del mismo tipo: **código escrito que nadie ejecuta**. Una función exportada
que parece cumplir una promesa y no la cumple es peor que no tenerla, porque el comentario y la
tabla hacen creer que la regla existe. Después de encontrar el primero pasé el resto de los
módulos del 17b por ese filtro —exportado y sin usar— y aparecieron los otros dos, más dos
funciones muertas que se borraron.

Encontrados escribiendo el verificador, además: `inv_servicios.codigo` y `inv_productos.codigo`,
`linea_negocio` y `unidad_base` son NOT NULL; `inv_lotes` tiene `cantidad`, no `cantidad_base`; y
la base **rechaza todo movimiento de inventario sin lote** —lo que convirtió la prueba del
descuento de stock en una prueba de verdad, porque una salida inventada a mano lo habría
esquivado—.

---

## 7. Cambios en código compartido

> La otra sesión trabaja en paralelo. Esto es lo que hay que mirar al unir.

### ⚠️ Renumeración de migraciones pendiente en la próxima unión

Mis migraciones son **242 a 246**. La otra sesión ya creó su **242** (validación de receta con IA)
y puede crear más. **Al próximo `git merge integracion/2026-11-28` hay que renumerar las mías por
encima de la última de ellos**, como ya se hizo en la unión anterior, y además actualizar a mano
las filas de `schema_migrations` de la base local para que las renumeradas no se vuelvan a
aplicar. Son:

```
242_app_cliente_fase1.sql    244_app_cliente_fase3.sql    246_comparte_y_gana.sql
243_app_cliente_fase2.sql    245_banners_app_cliente.sql
```

### De este prompt (17b)

| Archivo | Qué cambió | Riesgo al unir |
|---|---|---|
| `backend/src/crm/segmentos.ts` | **Un miembro nuevo** en la unión `Condicion`: `{ campo: "reto", … }`, y su `case` en `compilar`. Ninguna firma cambia | Medio: la otra sesión está en el CRM. Es aditivo, pero el archivo se toca |
| `backend/src/inventario/movimientos.ts` | **Un miembro nuevo** en `TipoMovimiento`: `"premio"`. Su fila de `inv_tipos_movimiento` la pone la 246 | Bajo, aditivo |
| `backend/src/asesor/herramientas.ts` | Un bloque `DEL_17B` con una herramienta, y `HERRAMIENTAS` pasa a ser `[...DEL_10B, ...OTRAS, ...DEL_17B]` | Bajo |
| `backend/src/pantallas.ts` | Entrada `appCliente: "/crm/app-cliente"` | Bajo |
| `backend/src/appCliente/bannerEventos.ts` | `registrarVisita` acepta `compartidorId` y **devuelve el id** del evento (antes `void`); `registrar` acepta `huellaCliente` | Bajo: los dos parámetros son opcionales |
| `fid_beneficios` (migración 246) | `'premio'` en el CHECK de `rol`, `'producto'` en el de `tipo`, y las columnas `producto_id`, `unidades`, `patrocinio_id`, `movimiento_id` | **Mirar con el punto 15**: ese prompt va a tocar la misma tabla para los tipos de beneficio completos |
| `frontend/vite.config.ts` | Pasa a ser una **función** (para usar `loadEnv`), con `allowedHosts: true` y `proxy` de `/api` | Medio: el archivo entero se reindenta |
| `frontend/src/cliente/marca.tsx` y `main.tsx` | `EstadoDeMarca` acepta `sinConexion`, y `SinApp` recibe esa propiedad | Bajo |

### De los prompts anteriores de esta rama, que siguen vigentes

| Archivo | Qué cambió |
|---|---|
| `backend/src/agenda/citas.ts` | **Firma**: `moverCita(…, quien: string \| null, …)` |
| `backend/src/agenda/disponibilidad.ts` | `NivelQueFreno` acepta `"solicitud"`; `ocupacionDelDia` cuenta las solicitudes retenidas |
| `backend/src/crm/consentimientos.ts` | Dimensión `grupo`, con índice único nuevo |
| `backend/src/crm/interacciones.ts` | Tipos nuevos: `banner_tocado`, y la 246 agrega `premio_ganado` y `premio_canjeado` |
| `backend/src/notificaciones.ts` | Dos `::varchar` que arreglan un `42P08` real |
| `frontend/src/components/ui/charts/base.tsx` y `ChartBarras.tsx` | `EjeY` acepta `enteros` |
| **Renombre** `labModelo.ts` → `modeloDelExpediente.ts` | |
| **`firmarRecetaDeAtencion`** | Cambio de firma |

---

## 8. Verificación

### `verificar_comparte_y_gana` — 81 aserciones, 18 secciones

Las tres listas del prompt (`comparte_programa`, `compartido_verificado`, `premios_canje`) en un
solo archivo, porque las tres montan el mismo escenario y separarlas serían tres copias del mismo
armado. Cubre: el cálculo del período y su reinicio; el compartido que no suma sin visita, la
visita del propio dispositivo, Facebook, WhatsApp, la repetición y la ráfaga; un compartido
sumando en dos retos; la emisión del premio con su trazabilidad; el tope por cliente y el cupo
agotado; la alerta de meta imposible; los participantes y sus filtros; los seis segmentos; las
variables calculadas al enviar y las exclusiones; el canje en caja y el premio vencido; el
aislamiento entre clínicas; los cuatro tipos de premio con el stock del patrocinador; el descuento
real de inventario; y el reporte del patrocinador.

### `verificar_instagram_follow` — 27 aserciones, 7 secciones

Sin cuenta conectada, sin revisión de Meta, el vínculo por referencia, la cuenta que ya es de otro
cliente, sigue y no sigue, el premio una sola vez con su evidencia, la mención en historia que
verifica un compartido y no se registra dos veces, y el esquema sin lugar para el contenido.

### La cadena completa

`npm run antes-del-despliegue`: **48 verificadores, 1 577 aserciones, cero fallos**, con los dos
nuevos adentro.

> En una corrida, `plan-interno` falló con un **deadlock** (`Process X waits for ShareLock…`) y una
> violación de FK en `notificaciones_callback`. Corrido solo da **23/23**. Es concurrencia contra
> la **base de desarrollo compartida**: la otra sesión corre sus verificadores sobre las mismas
> tablas. No es un defecto de este prompt, pero conviene saber que la cadena puede fallar por eso.

---

## 9. Los datos de prueba

En la clínica de demostración (**Clínica All Pets** en la base local; en producción es la
Clinica Demo Vetline):

- **tres promociones compartibles**, no una. Un reto de «comparta N» necesita al menos N
  publicaciones que se puedan compartir, porque cada una suma una sola vez; con una sola, el reto
  más chico posible sería de 1;
- **«Reto de diciembre»**: mensual, meta 2, premio «Un baño y corte gratis», cupo 20;
- el cliente de prueba **a 1 de 2: la mitad exacta**, con un compartido verificado de verdad —su
  fila en `app_compartidos`, no un contador tocado a mano—.

> **La meta es 2 y no 4, y es una decisión, no un descuido.** Miguel pidió el cliente «a mitad de
> la meta». Con la regla de «cada publicación suma una vez», la mitad exacta de una meta de 4
> exigiría cuatro publicaciones compartibles y hay tres. Con meta 2 queda justo a la mitad, el reto
> es alcanzable, y la demo puede compartir una promoción en vivo y **ganar el premio en pantalla**,
> que se ve mejor que una barra que avanza.

---

## 10. Lo que el prompt pide y NO se construyó

| Qué | Por qué |
|---|---|
| **El envío real del aviso de reto** | `prepararEnvio` resuelve a quién, con qué texto y a quién excluir, y «Crear iniciativa» deja la iniciativa en el asesor. **El disparo del mensaje lo hace la iniciativa**, que ya existe: construir un segundo camino de envío habría sido el tercer lugar desde donde sale un correo |
| **La pantalla de patrocinios** | El backend está (`GET`/`POST /patrocinios`) y el editor del reto los ofrece en una lista. No hay pantalla para darlos de alta: hoy se crean por API. Queda anotado |
| **El reto de «ver un paquete»** como destino de banner | La pantalla 15 «Paquetes y pagos» es de la fase 4 y no existe (viene del 17) |

---

## 11. Lo que todavía no se verificó

**La pasada visual de las pantallas 19 y 20 está pendiente.** No es un olvido ni una excusa: el
navegador automatizado dejó de responder a mitad de la sesión y se colgó **seis veces seguidas**
(la herramienta aborta a los 1 800 s). La última prueba fue pedirle lo mínimo posible —abrir la
página y devolver solo la URL, sin captura— y también se colgó, así que no es el tamaño de la
respuesta: la herramienta está caída. Las capturas del prompt 17, horas antes, habían funcionado
con la misma herramienta.

Lo que sí está comprobado de las dos pantallas:

- `GET /mi/retos` devuelve, con una sesión real de cliente, el reto en 1 de 2, el cupo 20 de 20 y
  las tres publicaciones con su indicador (`Ya compartido · sumó en el reto`, `+1 en Reto de
  diciembre` ×2);
- `GET /mi/premios` devuelve la lista vacía, que es lo correcto: todavía no ganó;
- `npx tsc --noEmit` en verde en los dos lados;
- el **contrato de datos** de la pantalla 19 comprobado clave por clave contra lo que devuelve el
  backend: no falta ninguna.

**Queda hacerla apenas termine la demo**, junto con el `npm run build` —que tampoco rehice, para no
cambiar los archivos que el túnel está sirviendo en este momento—.

---

## 12. El túnel de la demo (fuera del prompt)

Durante el 17b, Miguel pidió abrir la app en su teléfono. Quedó montado:

- **`cloudflared`** contra un **proxy propio con lista blanca** (`filtro.js` en el scratchpad) que
  publica solo la app del cliente: `/c/…`, sus archivos, `/api/app-cliente/publico` y `/mi`, el
  enlace de referido y el QR del carné. `/`, `/index.html`, `/api/app-cliente/admin` y cualquier
  otro `/api/…` contestan **403**, comprobado por el túnel;
- sirve el **build**, no el servidor de desarrollo: en `vite dev` el service worker del plugin no
  se sirve, y sin service worker Android no ofrece «Instalar aplicación».

Durante la demo, Cloudflare descartó el túnel rápido («Tunnel not found») y `cloudflared` se quedó
reintentando contra uno muerto sin avisar. Hubo que levantarlo de nuevo, con otra dirección. Si
esto se repite, conviene un túnel con cuenta y nombre fijo: el gratuito no garantiza nada.

Los tres arreglos que esto destapó (los defectos 5, 6 y 7 de §6) **son de código y quedaron en la
rama**; el proxy y el túnel no, porque son andamio de una demo.
