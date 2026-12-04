# App del cliente (PWA) — Fase 1: acceso y mascotas

**4 de diciembre de 2026** · Rama `app-cliente/fase-1`, en un worktree aparte
(`..\vetplatform-app-cliente`) · **Sin desplegar**, como se pidió.

Ejecuta la fase 1 de `docs/prompts/vetline-clinic-app-cliente-fase-1-acceso-y-mascotas.md`
(commit `a17f587`), con las decisiones de la fase 0 ya aprobadas en su encabezado.

| | |
|---|---|
| Commits | `7215b58` · `a2a5a2d` · `c79051c` · `3aea588` (sobre `488f22e`) |
| Migración | **238** |
| Archivos | 50 tocados, +8 411 líneas |
| Verificador | `verificar_app_cliente_fase1.ts` — **58 aserciones, todas en verde** |
| Cliente de prueba | `npm run cliente-prueba-app -- --aplicar` |

---

## 1. La dirección de la app, y cómo instalarla

**En producción, al desplegar:** `https://app.vetlineai.com/c/clinica-demo-vetline`

El `<slug>` lo deriva del nombre un disparador de la base (migración 238), así que la Clínica
Demo Vetline va a quedar en `clinica-demo-vetline` sin que nadie lo escriba. La dirección exacta
también se ve en la clínica, en **CRM › App del cliente**, con un botón para copiarla.

**En el worktree, ahora mismo:** `http://localhost:5175/c/clinica-all-pets` (la clínica de
demostración de la base local; en producción la marcada es la Demo Vetline, ver §6).

### Para instalarla

**Android (Chrome):** abrir la dirección → menú **⋮** → **Instalar aplicación** (o *Agregar a la
pantalla de inicio*). Queda con el nombre y el color de la clínica.

**iPhone (Safari):** abrir la dirección → botón **Compartir** (el cuadrado con la flecha hacia
arriba, abajo en el centro) → **Agregar a inicio**. Safari **no ofrece instalar nada solo**: hay
que hacerlo a mano, y por eso la app lo explica en *Cuenta* mientras no esté instalada.

Las dos indicaciones están dentro de la app, en **Cuenta**, y desaparecen cuando ya está
instalada.

---

## 2. Qué mirar en cada pantalla

### 1 · Entrar
Escribir `vamzz2026@gmail.com` y tocar **Enviarme el código**.

- **El logo, el nombre y el color son los de la clínica**, no los de Vetline: salen de su
  configuración de apariencia, calculados por el mismo `tema.ts` que usa la app de la clínica;
- debajo del nombre está **la dirección real**. El mockup escribe `medicavet.vetlineai.com`; la
  app vive en `app.vetlineai.com/c/<clínica>`, y poner la del mockup habría sido poner una
  dirección que no existe;
- el código llega en **seis casillas**: se puede pegar el código entero y se reparte solo, y al
  completar la sexta entra sin tocar el botón;
- **escribir un correo que no existe da exactamente la misma respuesta.** Es a propósito: si
  dijera algo distinto, la pantalla sería un detector de quién es cliente de esa clínica;
- «Reenviar código» y «Usar otro correo» están donde el diseño los pone.

> **Importante para la prueba:** en una clínica de **demostración** el código solo sale a las
> direcciones de `app_cli_correos_prueba`, y `vamzz2026@gmail.com` ya está cargada. Cualquier otra
> dirección recibe la misma respuesta en pantalla y el correo **no sale** (queda en
> `correos_enviados` como fallido, con su motivo).

### 2 · Términos y privacidad
Se ve **la primera vez y cada vez que la clínica publica una versión nueva**. Mientras la clínica
no publique ninguna, la app no la muestra y deja entrar: una clínica que enciende el módulo y no
redacta nada no puede tener una app que no abre.

- El **último punto del resumen** va con el acento y en negrita: es el aviso «Esta app no atiende
  emergencias», con el teléfono de la clínica. El backend **se niega a guardar** un resumen que no
  lo incluya;
- los textos completos se leen en la misma pantalla y se vuelve;
- al pie, la versión y su fecha de vigencia, y «Redactados por la clínica», que es la verdad.

### 3 · Inicio
- Saludo con el **primer nombre** del cliente;
- las mascotas **activas** en tarjetas, con foto, raza y edad;
- en cada tarjeta, **un renglón con lo próximo que necesita atención**: la vacuna o
  desparasitación más urgente, o «Todo al día». Sale de `preventivos_vigentes` —la misma vista que
  usan la ficha de la clínica, el CRM y los tableros— y de los umbrales de recordatorio de esa
  clínica. No hay un segundo criterio de «vencido» en ninguna parte;
- **el carrusel de promociones y «Lo próximo» no están**, y en su lugar no hay un rectángulo que
  diga «próximamente»: eso sería contenido de relleno. El orden del diseño queda intacto y los dos
  lugares están marcados en el código para las fases 2 y 4;
- las mascotas fallecidas o inactivas **no aparecen acá**. Si las hay, al pie hay un enlace a
  Mascotas, donde están en su sección aparte.

### 4 · Ficha de la mascota
- Foto, nombre, raza, sexo, edad y **el último peso con su fecha**;
- **el botón de la cámara cambia la foto** (cámara o galería). Se recorta cuadrada y se reduce
  **en el teléfono** antes de subirla, respetando la orientación de la foto —una foto vertical de
  iPhone llega acostada si nadie mira la etiqueta EXIF—. **La foto nueva se ve también en la ficha
  de la clínica**;
- **vacunas**, cada serie con su última aplicación y su estado, y el enlace **Ver carné**;
- **desparasitación**, igual;
- una dosis que la clínica **no** aplicó dice «(declarada por usted)». Presentarla como propia
  sería hacerle creer al cliente que la clínica la vio;
- **no hay sección de visitas, documentos ni laboratorio.** Son de la fase 2 y el prompt pide no
  mostrarlas vacías.

**Qué mirar con cuidado:** el estado de cada vacuna. El mockup pinta de ámbar «Vence en 12 días»;
con el umbral de aviso por omisión de la clínica (7 días) esa misma vacuna sale **«Al día»**. No
es una infidelidad al diseño: es el dato real ganándole al dato de ejemplo, que es lo que el punto
4 pide («la misma definición de `preventivos_vigentes` que usa la clínica»). Si la clínica sube su
umbral a 15, pasa a ámbar.

### 5 · Carné de vacunas
- Fondo verde oscuro y el carné como tarjeta blanca, con **la franja del color de la clínica y su
  logo**;
- la tabla **vacuna · aplicada · próxima**;
- **el QR**, con su explicación al lado;
- **Descargar PDF** (lo genera el servidor, con el logo y el QR) y **Compartir** (abre el menú del
  teléfono; en un escritorio copia el enlace).

**Escanear el QR** lleva a una página pública que muestra el carné **sin ningún dato de contacto**
del cliente: ni correo, ni teléfono, ni dirección, ni cédula, ni ningún identificador interno. Y
desde la ficha de la clínica se puede **dar de baja el enlace**: a partir de ahí, quien lo escanee
ve «Este carné no es válido».

### En la clínica
- **CRM › App del cliente**: la dirección para compartirla y el editor de términos, con sus
  versiones y cuántos clientes aceptaron cada una;
- **Ficha del paciente → Vacunas**: junto a «Certificado de vacunas» aparece **«Dar de baja el
  carné de la app»** cuando hay algún enlace vivo. Dice cuántos corta.

---

## 3. Las tres decisiones de la fase 0, ya construidas

| Decisión | Cómo quedó |
|---|---|
| **Dónde vive** | `app.vetlineai.com/c/<slug>`. Cero cambios de DNS, Caddy o compose. Lo único nuevo: `tenants.slug` (con disparador que lo deriva del nombre) y dos `location` en `nginx.conf`. |
| **Autenticación** | Sesión propia: código de 6 dígitos hasheado, token opaco de 32 bytes guardado hasheado, 30 días, cerrable. **El token no lo firma Keycloak**, así que ningún endpoint de la clínica puede aceptarlo ni por error. |
| **PWA** | Entrada aparte (`app-cliente.html`) en el mismo paquete, manifiesto generado por el backend por clínica, y el «sin conexión» resuelto por la app. |

### Tres cosas que no eran obvias y conviene que estén escritas

**1. El `slug` no es `NOT NULL`, y no es por comodidad.** Hay **veinticinco** `INSERT INTO tenants`
repartidos entre rutas y verificadores. Una columna obligatoria los rompe todos y, peor, la
próxima clínica creada desde un lugar nuevo nacería sin dirección sin que nadie se entere. El slug
se **deriva** del nombre, y lo que se deriva se calcula en un solo lugar: un disparador, que es el
único punto por el que pasan los veinticinco.

**2. El token del QR del carné se deriva, no se guarda.** El certificado de vacunas guarda solo el
SHA-256 de su token, para que quien lea la base no pueda fabricar enlaces. Eso funciona cuando el
token se entrega una vez; el carné se vuelve a abrir mañana desde la app, y de un hash no se
vuelve. Las dos salidas malas eran guardar el token en claro (pierde la propiedad) o emitir uno
nuevo en cada apertura (multiplica los enlaces que después hay que poder revocar). La salida:

```
token = HMAC-SHA256(JWT_SECRET, "carne:" + id de la fila)
```

La URL es reconstruible desde la fila, la base sola **no alcanza** para fabricarla —hace falta la
clave del servidor, que no está en la base— y `token_hash` se sigue guardando igual.

**3. `SE_ALIMENTA_DE["app_cliente"] = ["expediente"]`, y no `["expediente", "crm"]`** como decía el
prompt 17. Ese mapa lo lee `cambiarModulo()`, que **arrastra en cascada**, y `crm` arrastra
`ventas`. Declarar `crm` habría hecho que encender la app del cliente encienda **cuatro módulos,
incluida la caja** que Medicavet tiene apagada a propósito hasta enero. La fase 1 no lee nada del
CRM; `crm` se agrega cuando el 17 traiga los banners, que es cuando va a ser verdad. **Queda
reportado como diferencia con el prompt 17**, como pide la guía rectora.

---

## 4. Lo que no existía y se construyó de paso

### El bloqueo de correos de las clínicas de demostración (prompt 21c)

**No estaba construido.** `tenants.es_demostracion` existe desde la migración 164 y la miraban
**solo los seis guiones de siembra**, como guarda para no escribir datos inventados en una clínica
real. **Ninguna ruta de envío la consultaba.** Lo que había era de ambiente
(`CORREOS_APAGADOS`/`CORREOS_SOLO_A`), que apaga el servidor entero y no distingue clínicas.

El riesgo era concreto: la Clínica Demo Vetline tiene los datos **anonimizados de Medicavet**, y
nada garantiza que una dirección real no haya sobrevivido en una ficha que el anonimizador no
cubrió. Un recordatorio de vacuna firmado por una clínica que no existe, a una persona real, no se
puede desenviar.

Ahora vive **dentro de `enviarCorreoTransaccional`**, el único punto por el que pasan los 29
tipos, y se registra como fallido **con su motivo**. La única excepción es el código de acceso a
las direcciones de `app_cli_correos_prueba`.

El verificador lo comprueba con los dos casos y con un tercero que importa: un **recordatorio de
cita** de esa clínica no sale ni siquiera a una dirección de la lista de prueba.

### El estado de un preventivo

`preventivos_vigentes` (migración 234) ya decía **qué** aplicación cuenta. Lo que no existía era
**en qué estado está**: eso se comparaba a ojo en cada pantalla y el umbral se elegía suelto.
`expediente/estadoPreventivo.ts` lo resuelve una vez, con los umbrales de la clínica
(`dias_aviso_vacunacion`, `dias_aviso_desparasitacion`), para que el correo y la app no digan dos
cosas sobre la misma vacuna.

---

## 5. Lo verificado, y cómo

### Verificado en el navegador — literalmente

Chrome headless a 390 px, locale `es-CR`, zona `America/Costa_Rica`, con capturas de pantalla:

| Pantalla | Qué se vio |
|---|---|
| 1 · Entrar | logo y nombre de la clínica, dirección real, campo de correo, aviso del pie |
| 3 · Inicio | las dos mascotas con foto, edad y su renglón de estado; barra de cuatro pestañas con «Citas» apagada |
| 4 · Ficha | foto con el botón de cámara, peso con fecha, los **tres** estados (vencida / vence en 4 días / al día) |
| 5 · Carné | franja de la clínica, tabla, **QR real** y los dos botones |
| Encabezado | el manifiesto, el `apple-touch-icon` y el `theme-color` apuntando a la clínica |

**Tres defectos se encontraron así, no leyendo el código:**

1. **el QR no cargaba** — la ruta `carne.png` no estaba montada (el contenedor no se había
   reiniciado);
2. **«Desparasitación interna» se montaba encima de la fecha** — el diseño dibuja tres columnas
   iguales porque sus ejemplos son cortos («Antirrábica», «Múltiple»); con un nombre real no
   entra. Ahora la primera columna lleva 1,4 partes;
3. **el carné mostraba la huella en vez de la foto** de la mascota.

Y un cuarto, de redacción: el saludo decía «**Hola, Cliente**», porque el cliente de prueba se
llamaba «Cliente de prueba (app)» e Inicio saluda con el primer nombre. Ahora es «Ana Prueba
(cliente de la app)» y el saludo dice «Hola, Ana».

### Verificado por HTTP contra el backend real

`verificar_app_cliente_fase1.ts`, **58 aserciones, todas en verde**, enganchado a
`antes-del-despliegue`. Las siete del punto 8, y dos más que aparecieron escribiéndolo:

- la sesión **ya abierta** deja de servir en cuanto se apaga el módulo, sin esperar los 30 días;
- la página del QR revocado responde **exactamente lo mismo** que un token inventado: decir
  «existía y lo revocaron» confirmaría que ese animal es paciente de esa clínica.

### Lo que **no** se verificó en el navegador

Con el mismo criterio de siempre: si no fue literal, se dice.

| Qué | Por qué |
|---|---|
| **La instalación real en Android y en iPhone** | No hay teléfono en este entorno, y el manifiesto necesita HTTPS para que el navegador ofrezca instalar. Lo que sí se comprobó es que el manifiesto, el ícono y el color que sirve el backend son los de la clínica, y que el HTML los apunta. |
| ~~El modo sin conexión~~ | **Sí se verificó**, con el contenedor del backend **parado**: Inicio muestra «Sin conexión: datos de la última vez (4 dic, 00:50)» y las dos mascotas desde lo guardado en el teléfono. Lo que no se probó es el carné sin conexión (misma mecánica, otra clave). |
| **El menú de compartir del teléfono** (`navigator.share`) | No existe en un escritorio: ahí el botón copia el enlace, y eso sí se ejercitó. |
| **La pantalla de términos y la de elegir ficha** | Se construyeron y compilan, pero las capturas fueron de las otras cuatro. |
| **La pantalla de la clínica (CRM › App del cliente)** y el botón de dar de baja el carné | Compilan y pasan los verificadores del frontend; no se abrieron en el navegador. |
| **El correo del código, recibido de verdad** | En desarrollo los envíos están simulados. Lo que sí se comprobó: el correo se arma, pasa por el embudo, y el asunto —que lleva el código— aparece en el registro. En producción los correos siguen **apagados** (`CORREOS_APAGADOS=1`), así que la app no abre para un cliente real hasta que se levanten. |

### La cadena y el build

- `npm run build` del frontend: **pasa**. El bundle de la app del cliente pesa **47 KB + 211 KB
  compartidos + 56 KB de CSS**, contra **2,44 MB** el de la app de la clínica;
- `npm run antes-del-despliegue`: ver §8.

---

## 6. La clínica de demostración, en los dos ambientes

La migración 238 marca `es_demostracion = true` en la Clínica Demo Vetline **por su id**
(`8e2ce86d-dc24-4571-898f-d4d0b99e927b`) y no por su nombre: un nombre se edita desde la pantalla
de configuración, y un `WHERE nombre = '…'` que un día no coincide deja a una clínica de
demostración mandando correos.

Después enciende `app_cliente` **en toda clínica marcada como de demostración**. En producción eso
es exactamente la Demo Vetline; en la base local es «Clínica All Pets», que es la que está
marcada ahí. **Medicavet no es de demostración y queda apagada**, como pide el punto 1.

El cliente de prueba lo crea un comando de operación —`src/operacion/`, no `src/scripts/`, porque
`tsconfig.build.json` excluye los scripts del build y en el despliegue del 3 de diciembre eso ya
dejó un guion fuera de la imagen—:

```
# mirar primero
docker run --rm --network ubuntu_interna --env-file .env.prod <imagen> \
  node dist/operacion/clienteDePruebaApp.js
# aplicar
docker run --rm --network ubuntu_interna --env-file .env.prod <imagen> \
  node dist/operacion/clienteDePruebaApp.js --aplicar
```

Deja: **Ana Prueba (cliente de la app)** con `vamzz2026@gmail.com`, **Toby** (perro, con foto) y
**Luna** (gata), con seis preventivos que muestran los tres estados. Es **idempotente** y recalcula
las fechas contra el día de hoy, así que dentro de un mes siguen siendo tres estados y no tres
vencidas. Marcado con `origen_sistema = 'prueba_app_cliente'` en el cliente y en las dos mascotas:
una marca que se puede consultar, no un comentario.

---

## 7. Lo que no entró en esta fase

Por el alcance del prompt, no por olvido:

- **visitas, documentos, recetas y laboratorio** en la ficha (fase 2) — la sección no se dibuja
  vacía;
- **el carrusel de promociones, «Lo próximo» y la dosis de hoy** en Inicio (fases 2 y 4) — su
  lugar queda marcado en el código, sin relleno;
- **Citas** (fase 3) — la pestaña está, visiblemente apagada;
- **Mi cuenta completa** (fase 3) — hay lo mínimo que es verdad hoy: nombre, clínica, términos,
  cómo instalar la app y cerrar sesión, que el punto 2 pide;
- **las notificaciones push** — el punto 7 las excluye.

### Dos cosas anotadas para después

**El ícono de la app no es cuadrado.** El manifiesto sirve el logo de la clínica tal cual, y los
logos casi nunca son cuadrados. Se declara `purpose: "any"` y **no** `maskable`, a propósito: un
ícono maskable se recorta en círculo y lo que se perdería son las esquinas, o sea las letras.
Para tener un ícono cuadrado de verdad hacen falta una de dos cosas: una biblioteca de imágenes en
el backend (hoy no hay ninguna) o que la clínica suba una versión cuadrada de su logo. **Es una
decisión de producto, no un defecto a corregir sin preguntar.**

**El bundle de la app de la clínica sigue en 2,44 MB** en un solo archivo. No es de esta fase y la
deuda ya estaba anotada en `vite.config.ts`, pero ahora hay un número al lado con el que
compararla.

---

## 8. Resultado de `antes-del-despliegue`

**Los 34 verificadores en verde: 1 174 aserciones, 0 fallos.**

En la primera corrida fallaron dos cosas, las dos reales:

1. **`pantallas-prometidas`** — el catálogo de pantallas del backend derivaba el nombre de la ruta
   («App cliente») y el menú decía «App del cliente». El verificador exige que coincidan y tiene
   razón: el asesor nombra pantallas con ese catálogo, y mandar a alguien a una opción que en su
   menú se llama distinto es mandarlo a buscar. Corregido con una entrada explícita en
   `pantallas.ts`;
2. **`ortografia`** — la clase CSS `casilla-codigo`, dentro de un `className`, le pareció «código»
   mal escrito. No puede distinguir una clase de una etiqueta —las dos son una cadena— y el
   arreglo barato estaba de mi lado: la clase ahora se llama `casilla`.

`npm run build` del frontend también pasa, con sus nueve verificadores propios. Uno de ellos
encontró un defecto real: **`CRM › App del cliente` no avisaba antes de perder lo escrito**, y lo
que se escribe ahí es una política de privacidad de dos mil palabras. Ahora usa
`useCambiosSinGuardar`.

---

## 9. Para desplegar (cuando se una la rama)

1. `npm run migrate` → aplica la **238**;
2. `npm run cliente-prueba-app:prod -- --aplicar` en la imagen, para dejar a Ana y sus dos
   mascotas en la Clínica Demo Vetline;
3. comprobar en **Plataforma › Clínicas › Clinica Demo Vetline › Módulos** que «App del cliente»
   quedó encendido, y que en **Medicavet** quedó apagado;
4. abrir `https://app.vetlineai.com/c/clinica-demo-vetline` y entrar con `vamzz2026@gmail.com`.

**Antes del paso 4 hay que levantar los correos**, o el código no va a llegar: hoy producción
tiene `CORREOS_APAGADOS=1`. Con `CORREOS_SOLO_A=vamzz2026@gmail.com` puesto, el código llega a esa
casilla y a ninguna otra, que es exactamente lo que hace falta para probar.
