# App del cliente — la cola del 6 de diciembre

Rama `app-cliente/fase-1`. Desde `7818425` (que ya estaba entregado) hasta el último commit de este
informe. **No se desplegó nada.**

---

## Los commits, en orden

| Commit | Punto | Qué resuelve |
|---|---|---|
| `3fae3cc` | **5** | La foto y la raza de la mascota, iguales en la app y en la clínica |
| `e9af0ec` | **7** | El ícono instalado abre la clínica correcta |
| `3ee9498` | **2** | D-015: causa encontrada y cerrada |
| `b088162` | **1** | «Por vencer» ámbar y «vencida» roja |
| `4068883` | **4** | «Comparte y gana» se alcanza siempre desde Mi cuenta |

El **4b** (compartir desde la pantalla del reto) quedó en `7818425`, ya reportado.

**El punto 6 no se hizo: nunca me llegó su texto.** En el chat recibí el 4b, el 5 y el 7, y después
la lista «1, 2, 3, 4». El 6 no está en ningún documento del repositorio; lo busqué en
`docs/prompts/` y en `docs/reportes/` antes de empezar.

**El punto 3 (presencia visual de las pantallas internas) tampoco se hizo, y por decisión.** Ver
§ «Lo que no se hizo».

---

## 1 · «Por vencer» y «vencida» ya no son el mismo color

Eran dos tonos del mismo marrón anaranjado —`#FDF0E8/#6E2B07` y `#FCE2D7/#8B2D0A`— con **1,11 de
diferencia de luminancia entre los fondos**. En el teléfono se leían igual: la pantalla de Inicio
mostraba «Antirrábica: vencida hace 45 días» y «Quedan 3 dosis para hoy» del mismo color, y son dos
cosas distintas —una ya falló, la otra es una tarea del día—.

Ahora el aviso es **ámbar** (`#FDF3E2` / `#7A4A05`) y la alerta es **roja** (`#FDE3E0` / `#9B1C1C`).
Los dos cumplen AA sobre su fondo, **medido**: 6,80:1 y 6,69:1.

El color no es lo único que los distingue: cada chip dice en palabras qué pasa. Quien no distinga
los colores lee lo mismo.

Los estados los decide el backend (`tonoDeEstado`: `al_dia → ok`, `por_vencer → aviso`,
`vencida → alerta`); acá no se tocó ninguna regla, solo lo que se ve.

---

## 2 · D-015, cerrado: era del verificador

**La causa.** `verificar_comparte_y_gana.ts` creaba el reto con
`new Date().toISOString().slice(0, 10)` —la fecha **UTC**— y el producto busca los retos vigentes
con el día de la clínica (`hoyEnLaClinica`, zona del tenant).

Entre las 00:00 y las 06:00 UTC, en Costa Rica todavía es el día anterior. Entonces
`hoy (clínica) < desde (UTC)`: `retosVigentes` no devolvía el reto, `anotarCompartido` no escribía
nada y `progresoDe` contestaba `esperando: 0`. Todo lo demás —la meta, el premio, el `TypeError` al
leer el premio ausente— era consecuencia. `verificar_instagram_follow.ts` tenía la misma función y
fallaba por lo mismo.

Coincide con lo que el defecto tenía anotado: fallaba a las **04:0x UTC** y dejó de fallar a las
**06:5x**, cuando las dos zonas volvieron al mismo día.

**No era del producto.** El producto siempre usó el día de la clínica en los dos lados. En
producción no podía pasar.

**Lo que se descartó, comprobándolo:**

- que el compartido se descartara por ser de prueba: `esPrueba` no lo pasa **ningún** llamador;
- que `periodo_inicio` lo pusiera un DEFAULT de la base: `anotarCompartido` lo escribe explícito;
- la dirección contraria: con la clínica un día **adelante** de UTC (`Pacific/Kiritimati`) el
  verificador pasaba 81/81. El defecto solo aparecía con la clínica **atrás**.

**Corregido**: los dos verificadores le preguntan a la base el día de la clínica, igual que el
producto. Y se agregó una **sección 0 que reproduce el defecto sin esperar a esa hora**: crea un
reto que empieza hoy y comprueba que `retosVigentes` lo devuelve con el día de la clínica y **no**
lo devuelve con el día anterior. Si alguien vuelve a mezclar las dos fechas, esa aserción lo dice a
cualquier hora.

> Al escribir esa sección, el reto de más le sumaba a Ana en dos retos a la vez y rompía las
> cuentas de los premios de más abajo. Vive en su propia clínica de prueba.

`comparte-y-gana` 83/83 y `instagram-follow` 27/27.

`DEFECTOS_ABIERTOS.md` queda con D-015 **cerrado**, con la causa y con el registro anterior
plegado debajo.

---

## 4 · «Comparte y gana» se alcanza siempre

Antes solo se llegaba tocando una promoción cuyo destino fuera «Comparte y gana». Sin una promoción
así, el cliente **no tenía forma** de ver cuánto le falta ni de abrir sus premios —«Mis premios»
cuelga de esa pantalla—, aunque ya hubiera ganado uno.

Ahora hay una entrada en **Mi cuenta**, junto a «Paquetes y pagos» e «Invite a un amigo».

Se muestra cuando la clínica **tiene** el programa: hay un reto vigente o el cliente tiene premios.
No es «siempre» en el sentido literal, y es a propósito: un enlace a una pantalla que diría «esta
clínica no tiene retos» sería la misma promesa incumplida que ya se evitó en Inicio con el enlace a
las promociones. Si lo querés incondicional, es una línea.

---

## 5 · La foto y la raza, iguales en los dos lados

### La raza

**La causa.** `pacientes` guarda la raza dos veces: `raza_id` apunta al catálogo y `raza` es el
texto libre que trae una importación o un alta rápida. Toby tiene `raza = 'Golden Retriever'` y
`raza_id = NULL`. La app leía el texto; la clínica leía el catálogo y mostraba «Desconocido».

**La regla ya existía**, escrita a mano en cinco archivos (`COALESCE(r.nombre, pa.raza)`), y
faltaba en diecisiete. Una regla copiada veintidós veces no es una regla.

Ahora hay **una**: la función `raza_visible(raza_id, raza)` de la migración **255**. Catálogo si
hay, texto si no, `NULL` si no hay ninguna de las dos. Los diecisiete lugares la llaman, y se
quitaron los diez `LEFT JOIN razas` que quedaron sin uso.

> De paso: la lista de pacientes le pasaba `r.nombre` a `pacientes_datos_basicos_faltantes` en el
> lugar del texto libre. Una ficha con raza escrita a mano y sin catálogo salía marcada «por
> completar» aunque la raza estuviera.

### La foto

`GET /api/pacientes/:id/foto` existe desde la fase 1 y la ficha ya armaba su URL con la marca de
tiempo, **en TypeScript, y esa era la única copia**: por eso ninguna otra pantalla tenía la foto.

Ahora la arma `foto_url_paciente(id, foto_clave, foto_actualizada_en)` —misma migración—, y la
devuelven la ficha, la lista de pacientes, el buscador, la agenda, el expediente y las mascotas de
un cliente.

En el frontend hay un solo componente, `AvatarDeMascota`: la foto si la hay, el ícono de huellas
si no **y también si la foto falla**, que desde la pantalla es el mismo caso.

La marca de tiempo no es decoración: sin ella el dueño cambia la foto desde la app y en la clínica
se sigue viendo la anterior hasta que el navegador suelte su caché.

### Lo que no pude ver

**La pasada visual de la clínica no se pudo hacer.** La ficha y la lista de pacientes se quedan en
su esqueleto de carga en mi arnés de capturas, aunque los mismos endpoints contestan 200 en 1–5 s
por `curl` **y** desde dentro de la propia página (`fetch` con el token sembrado devuelve
`raza: "Golden Retriever"` y la URL de la foto). Es una limitación del arnés —siembro el token en
`localStorage`, que no es como la app se autentica— y no pude descartarla a tiempo.

Verificado sí: la API devuelve la raza y la foto correctas en la ficha y en el buscador, y las dos
aplicaciones compilan y pasan `tsc`.

---

## 7 · El ícono instalado abre la clínica correcta

**La causa era la que vos planteaste.** `app-cliente.html` salía del build con el manifiesto
estático de la plataforma (`start_url: "/"`), y el de la clínica lo ponía `marca.tsx` por
JavaScript. Safari lee el manifiesto y el `apple-touch-icon` **cuando se toca «Agregar a pantalla
de inicio»**, del HTML tal como llegó: el ícono quedaba instalado apuntando a `/`.

**Qué se hizo**

1. **El HTML sale ya con la clínica.** `app-cliente.html` trae `__SLUG__` donde van el manifiesto y
   el `apple-touch-icon`, y nginx lo reemplaza con el slug de la dirección.
   - El `sub_filter` va en `location = /app-cliente.html`, **no** en `/c/`: `try_files` hace una
     redirección interna y un filtro escrito allá no se aplica. El slug se recupera con un `map`
     sobre `$request_uri`, que sobrevive a esa redirección.
   - `gzip off` en esa location: con la respuesta comprimida, `sub_filter` no ve el texto.
2. **El manifiesto de la plataforma no queda ni de rastro.** `vite-plugin-pwa` lo inyecta en todas
   las entradas y no tiene forma de excluir una: en desarrollo lo saca un plugin de
   `vite.config.ts`; en el build lo escribe *después* de `transformIndexHtml`, así que ahí lo saca
   nginx. Si algún día cambia el orden de los atributos y la línea deja de coincidir, no se rompe
   nada: el de la clínica está **antes** y el estándar manda usar el primero.
3. **El `apple-touch-icon`** es el de la clínica, en 180 px (el tamaño que pide Safari).
4. **El alcance del service worker.** La app del cliente **no registraba ninguno**: el único era el
   del sistema de la clínica, con alcance `/`. O sea que el teléfono de un cliente terminaba con el
   worker del sistema controlando sus pantallas, y los avisos push nunca llegaban a registrarse
   para él. Ahora la app del cliente registra el mismo archivo con alcance **`/c/`**; entre dos
   registros el navegador le da la página al más específico. Y las dos navegaciones usan **cachés
   distintas** (`html-navigation` y `html-navegacion-cliente`), para que sin conexión un cliente no
   reciba el armazón del sistema de la clínica.

**Verificado contra el build real servido por el nginx real** (contenedor levantado con
`frontend/dist` y `frontend/nginx.conf`):

| Dirección | Resultado |
|---|---|
| `/c/clinica-demo-vetline/inicio` | **un solo** `rel="manifest"`, apuntando a `/api/app-cliente/publico/clinica/clinica-demo-vetline/manifest.webmanifest`; `apple-touch-icon` = `…/clinica-demo-vetline/icono-180.png` |
| `/c/otra-clinica/citas` | resuelve a `otra-clinica` |
| `/` (sistema de la clínica) | sigue con `/manifest.webmanifest`, intacto |

**Lo que no se pudo resolver en el servidor: el `apple-mobile-web-app-title`.** nginx conoce el
slug porque está en la URL; el **nombre** de la clínica no, y averiguarlo pide una subpetición al
backend (`auth_request` + una cabecera) que este nginx hoy no puede hacer —no tiene al backend como
upstream, la API entra por otro camino—. Se dejó el literal «Mi veterinaria», **no** un
`__NOMBRE__` sin reemplazar, que terminaría como nombre de la app en la pantalla de inicio de
alguien. `marca.tsx` lo reescribe apenas resuelve el slug, y el manifiesto —que sí es de la clínica
desde el primer byte— lleva su `name` y su `short_name`, que es de donde **Android** toma el
nombre. Si en el iPhone ves «Mi veterinaria» debajo del ícono, eso es lo que falta y el arreglo es
el `auth_request`.

---

## Lo que tenés que comprobar en el teléfono

No tengo iPhone ni Android: esta parte la verificaste vos. Hay que hacerla **después del
despliegue**, porque depende del HTML que sirve nginx y del HTTPS.

### iPhone (Safari)

1. Borrá primero cualquier instalación vieja: mantené el ícono de la app → **Eliminar app**. Y en
   **Ajustes › Safari › Avanzado › Datos de sitios web**, borrá `app.vetlineai.com`. Sin esto
   Safari reusa el manifiesto que ya tenía y la prueba no dice nada.
2. Abrí `https://app.vetlineai.com/c/clinica-demo-vetline` en **Safari** (no en Chrome: en iOS solo
   Safari instala).
3. Entrá con el cliente de prueba, para que se vea la app y no la pantalla de ingreso.
4. **Compartir** (el cuadrado con la flecha) → **Agregar a pantalla de inicio**.
   - **Qué tenés que ver ahí**: el ícono con el **logo de la clínica** sobre su color, no el de
     Vetline.
   - El nombre propuesto: hoy va a decir **«Mi veterinaria»**. Es lo que quedó pendiente (arriba).
     Podés corregirlo a mano en ese mismo paso.
5. Cerrá Safari del todo (deslizá hacia arriba en el selector de apps).
6. Tocá el ícono de la pantalla de inicio.
   - **Qué tenés que ver**: la app de **esa clínica**, a pantalla completa (sin barra de
     direcciones), con su color en la cinta de arriba y en la barra de estado. **No** la pantalla
     de ingreso del personal.
7. Con la app abierta desde el ícono, entrá a **Avisos** y tocá **«Activar los avisos»**.
   - **Qué tenés que ver**: el permiso del sistema. Si no aparece y la pantalla dice que instales
     la app, cerrá y volvé a abrir desde el ícono: en iPhone el push **solo** existe con la app
     instalada.

### Android (Chrome)

1. Borrá la instalación vieja: mantené el ícono → **Desinstalar**. Y en **Chrome › Configuración ›
   Privacidad › Borrar datos**, los datos del sitio.
2. Abrí `https://app.vetlineai.com/c/clinica-demo-vetline` en Chrome y entrá.
3. Menú **⋮** → **Instalar aplicación** (o **Agregar a la pantalla de inicio**).
   - **Qué tenés que ver**: el diálogo con el **nombre de la clínica** y su ícono. Acá el nombre sí
     sale bien: lo toma del manifiesto.
4. Cerrá Chrome y abrí desde el ícono.
   - **Qué tenés que ver**: la app de esa clínica, sin barra, con la **barra de estado del color de
     la clínica**, y la pantalla de arranque con su logo sobre su color.
5. Entrá a **Avisos** → **Activar los avisos**, aceptá el permiso.
   - Después, pedile a alguien de la clínica que publique un informe o cambie una cita de esa
     mascota: el aviso tiene que llegar al teléfono y, al tocarlo, abrir la app en **Avisos**.

### Las dos cosas que conviene mirar de paso

- **Una promoción con foto** (pantalla 17 o el carrusel de Inicio): hasta hoy **ninguna imagen de
  promoción se vio nunca** —la URL se armaba sin `/publico/`—. Tiene que verse la foto.
- **«Por vencer» en ámbar y «vencida» en rojo** en Inicio, claramente distintos.

---

## La cadena y el build

`npm run build` del frontend: **verde** (`✓ built in 5m 15s`, salida 0).

`npm run antes-del-despliegue`: **54 de 55 pasos en verde.** El único rojo no es de esta rama:

> `permisos-declarados` — `controlados.registrar` no existe en el catálogo
> (`administracion.routes.ts:671` y `AdministracionCompleta.tsx:1181`). Viene de
> **integración**: `git grep` lo encuentra en `integracion/2026-11-28` y `git blame` lo atribuye a
> commits anteriores a esta rama. No lo corregí porque el catálogo ofrece diez `controlados.*` y
> adivinar cuál quisieron decir sería inventar un permiso.

El otro rojo del informe anterior, `fk-diferidas` por `ctl_plantillas_reporte`, **ya no aparece**:
era una tabla que la otra sesión tenía en la base de desarrollo compartida y que no está en
ninguna migración. Con eso queda confirmado que no era de esta rama.

---

## Cambios en código compartido

Para la unión. Los de la tanda anterior están en
`docs/reportes/app-cliente-fase-4-y-marca-2026-12-05.md`; estos son los nuevos.

- **Migración `255_raza_y_foto_una_sola_regla.sql`** — dos funciones nuevas, `raza_visible` y
  `foto_url_paciente`. No altera ninguna tabla.
- **Diecisiete consultas** de `backend/src` cambian `r.nombre AS raza` por
  `raza_visible(p.raza_id, p.raza) AS raza`, y diez pierden su `LEFT JOIN razas`, que quedó sin
  uso. Archivos: `casos/crearCaso.ts`, `clinica/documentosClinicos.ts`, `contextoCaso.ts`,
  `expediente/examenPdf.ts`, `expediente/resumen.ts`, `razaDocumento.ts`, `routes/admin.routes.ts`,
  `routes/busqueda.routes.ts`, `routes/casos.routes.ts`, `routes/pacientes.routes.ts`,
  `routes/propietarios.routes.ts`, `routes/workspace.routes.ts`.
- **`routes/citas.routes.ts`** — la agenda devuelve `paciente_foto_url`.
- **`components/ui/PageHeader.tsx`** — prop nueva `avatar`, que reemplaza al cuadrado del ícono en
  las dos variantes. Nadie más la usa todavía.
- **`components/PaletaComandos.tsx`** — `Fila` acepta `avatar`.
- **`frontend/nginx.conf`** — un `map` nuevo en el contexto `http` y `sub_filter` en
  `location = /app-cliente.html`. **Hay que revisarlo al unir**: si la otra rama también tocó este
  archivo, los dos cambios tienen que convivir.
- **`frontend/vite.config.ts`** — plugin nuevo `soloElManifiestoDeLaClinica()`, que va **después**
  de `VitePWA()` en el arreglo (entre dos plugins `post` manda el orden del arreglo), y dos reglas
  de navegación en workbox en vez de una.
- **`frontend/app-cliente.html`** — manifiesto y `apple-touch-icon` con `__SLUG__`.
- **`backend/src/scripts/verificar_comparte_y_gana.ts`** y **`verificar_instagram_follow.ts`** —
  `hoyISO()` reemplazada por `hoyDeLaClinica(tenantId)`.
- **`DEFECTOS_ABIERTOS.md`** — D-015 cerrado.

---

## Lo que no se hizo

- **El punto 6.** No me llegó su texto. Pasámelo y lo hago.
- **El punto 3, presencia visual de las pantallas internas.** Tampoco me llegó su texto, y acá sí
  decidí no adivinar. Lo que observé: las pantallas internas tienen la cinta de marca de 6 px y
  debajo un título oscuro sobre gris, sin logo ni nada más de la clínica; Inicio tiene la cinta
  alta con el logo y el saludo encima. Rehacer el encabezado de las quince pantallas internas sobre
  una suposición es mucho trabajo para tirar si la suposición no era la tuya, y «más presencia» no
  es una medida. **Lo que propongo**, si coincide: subir la cinta de las internas a la altura del
  encabezado y poner ahí el título y el botón de volver en `sobre-primary`, igual que Inicio hace
  con el saludo. Es un cambio en `Pantalla` más una línea por pantalla. Decímelo y lo hago.
- **La pasada visual de la clínica para el punto 5** (ver arriba).
- **El `apple-mobile-web-app-title` del lado del servidor** (ver el punto 7).
