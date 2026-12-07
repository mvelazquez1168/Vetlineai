# App del cliente: presencia visual, aviso de versión y el nombre en el iPhone

**Fecha:** 7 de diciembre de 2026
**Rama:** `integracion/2026-11-28`
**Alcance:** el punto 3 del plan de la noche (3a, 3b y 3c), que quedó pendiente
cuando se cerró la sesión de App Cliente. Se trabajó directo en integración.

---

## 1. Qué se pidió y qué quedó

| Pedido | Estado |
|---|---|
| 3a · Encabezado de color de 120–160 px en cada pantalla interna, con volver y título | **Sí** — 140 px medidos |
| 3a · Foto y datos de la mascota sobre la franja, con la foto montada en su borde | **Sí** |
| 3a · Fondo con un tono suave de la marca en lugar del gris casi blanco | **Sí** — `rgb(238 249 250)` con la marca de la demo |
| 3a · Tarjetas con sombra suave | **Sí** |
| 3a · Ícono de color por sección, en un círculo con el tono suave | **Sí** — vacunas, desparasitación, visitas, documentos, resultados, cuenta y citas |
| 3a · Barra inferior también en las internas, con la pestaña activa marcada | **Sí**, y se corrigió que no estaba pegada abajo |
| 3a · Todo del tema de la clínica, con contraste AA, probado con marca clara y oscura | **Sí** — capturas 6 y 7 |
| 3b · Aviso de versión nueva, sin interrumpir formulario, pago ni asistente | **Sí** |
| 3b · Buscar versión al volver a primer plano y cada cierto tiempo | **Sí** — `visibilitychange` + 15 min |
| 3b · Versión instalada visible en Cuenta | **Sí** |
| 3b · Mismo hueco en el sistema de la clínica | **Sí**, corregido |
| 3c · El nombre de la clínica bajo el ícono en iPhone, armado del lado del servidor y cacheado | **Sí** |
| Pasada visual a 390 px con capturas de Inicio, ficha, carné, cuenta y citas | **Sí** — `capturas-app-cliente-presencia-2026-12-07/` |

**Cada función quedó igual.** No se cambió ningún endpoint de datos, ningún
cálculo y ninguna regla: lo que cambió es dónde y de qué color se dibuja.

---

## 2. Las capturas

Todas a 390 px de ancho (iPhone 14/15), con el navegador real y una sesión de
cliente de la clínica de demostración.

| Archivo | Qué muestra |
|---|---|
| `1-inicio.png` | La cinta alta con el logo y el saludo, el carrusel de promociones **con su imagen** y las dos mascotas |
| `2-mascota.png` | La franja de 140 px, la foto montada sobre su borde, los íconos de vacunas y desparasitación |
| `3-carne.png` | El carné, con su diseño propio (ver §4) |
| `4-citas.png` | El encabezado con el ícono y «Pedir cita», y la barra abajo con Citas marcada |
| `5-cuenta.png` | «Mi cuenta» con su ícono, y más abajo la versión instalada |
| `6-marca-clara.png` | La misma ficha con una marca amarilla (`#FFD400`) |
| `7-marca-oscura.png` | La misma ficha con una marca azul noche (`#1A1D4E`) |

Las dos últimas se tomaron cambiando el color de la clínica de demostración y
**volviendo a dejarlo como estaba** (`#0AA4B8`, verificado al terminar).
Ninguna toca datos de Medicavet.

---

## 3. Cinco defectos reales encontrados al verificar

Ninguno estaba en el pedido. Los cinco se encontraron mirando y midiendo, no
leyendo.

### 3.1 La barra inferior no estaba pegada abajo

`Pantalla` usaba `min-h-[100dvh]`. Con `min-h-`, el contenedor **crece con el
contenido**, así que `main` nunca desborda y la barra —que es `shrink-0`, al
final de la columna— terminaba al final del *documento*, no de la pantalla.

Medido antes del arreglo, con la ventana en 844 px:

| Pantalla | Borde de abajo de la barra |
|---|---|
| Inicio | 891 px — **47 px fuera de la pantalla** |
| Citas | 2 021 px — dos pantallazos más abajo |
| Cuenta | 1 399 px |

Con `h-[100dvh]`, las tres dan 844. Hay aserción.

### 3.2 El primer rótulo de la pantalla quedaba tapado por el color

El contenido subía 36 px dentro de la franja en **todas** las pantallas. Donde
lo primero es una tarjeta se ve bien; donde lo primero es un rótulo chico, se
lo come: en Citas, «Próximas» quedaba debajo del color (empezaba en 124 px con
la franja terminando en 140).

El montaje pasó a ser opcional (`montado`) y lo usa solo la ficha de la
mascota, que sí tiene algo pensado para montarse ahí: su foto.

### 3.3 La foto de la mascota quedaba tapada por la primera tarjeta

`.foto-montada` llevaba `margin-bottom: -44px`. Eso no subía la foto sobre la
franja —de eso ya se encargaba `.bajo-la-cabecera`—: subía **la tarjeta de
Vacunas por encima de la foto**.

### 3.4 La imagen de las promociones no se podía pedir: es la SEGUNDA vez

`urlDeImagen` armaba la dirección con `encodeURIComponent(clave)`, y eso
convierte `banners/<clínica>/<id>.webp` en `banners%2F<clínica>%2F<id>.webp`.
Así, la ruta `/imagen/*` **contesta 404**: comprobado contra el backend, la
forma escapada da 404 y la de barras reales da 200.

Es la segunda vez que esta misma dirección se rompe —la primera le faltaba
`/publico/`— y las dos veces se veía igual: la tarjeta se dibuja sin imagen,
con el color de la marca de fondo, o sea **como una decisión de diseño**. Por
eso ninguna se notó mirando la pantalla.

Ahora se escapa segmento por segmento, y `verificar_banners` tiene una sección
nueva (1b) que **guarda un objeto de verdad, arma el banner con su clave y pide
la dirección que el backend le da al navegador**, comprobando el 200 y los
bytes. Mirar la cadena no alcanzaba: lo que importa es qué contesta el
servidor. 64 aserciones, todas en verde.

### 3.5 El frontend no estaba en la misma red Docker que el backend

Defecto del entorno de desarrollo, no del producto. El servicio `frontend` de
`docker-compose.yml` no declaraba `networks:`, así que Compose lo dejaba en la
red por omisión del proyecto, donde el nombre `backend` no resuelve. Resultado:
el proxy de `/api` fallaba con `EAI_AGAIN` y Vite devolvía 500 a **toda ruta
relativa** `/api/...`.

No se notaba porque casi todo el frontend pide por `VITE_API_URL`, que es
absoluta y sale por el host. La imagen del banner es de las pocas que el
navegador pide por ruta relativa (`<img src>`, no `fetch`). En producción nginx
sirve los dos del mismo origen y esto no ocurre.

Se agregó `networks: [postgres_default]` y `VITE_DEV_API_PROXY`.

---

## 4. Lo que NO lleva encabezado de color, y por qué

**El carné** (`Carne.tsx`). Es la única pantalla con su propia paleta
(`--color-carne-*`) porque imita un carné de papel, la marca de la clínica ya
está adentro de la tarjeta, y abajo tiene sus dos acciones grandes —«Descargar
PDF» y «Compartir»— donde iría la barra. Mantiene su botón de volver y su
título. La aserción lo comprueba así, a propósito.

---

## 5. 3b: el aviso de versión nueva

`vite.config.ts` decía `registerType: "prompt"` y remitía a un
`PwaUpdatePrompt.tsx` **que nunca existió**. Con «prompt», el worker nuevo se
descarga y se queda esperando para siempre; sin nadie que lo active, el cliente
seguía con la versión vieja hasta cerrar todas las pestañas de la app —cosa
que en un teléfono, con la app instalada, puede no pasar en semanas—.

`AvisoDeVersionNueva.tsx` habla con la API del navegador directo, contra el
registro de alcance `/c/` que la app del cliente hace por su cuenta (no pasa
por `virtual:pwa-register`).

- **No recarga solo. Nunca.** Recargar sin avisar en medio de un pago o del
  asistente pierde lo escrito, y eso es peor que una hora con la versión vieja.
- La barra se esconde en `/asistente`, `/paquetes`, `/pedir-cita` y `/pagos`.
  No se cancela el aviso: vuelve al salir de ahí.
- Busca al volver a primer plano (`visibilitychange`) y cada 15 minutos. Lo
  primero es lo que importa en un teléfono: la app pasa días en segundo plano y
  el temporizador también está dormido.
- La versión instalada es la fecha del build (`__VERSION_APP__`), visible en
  Cuenta. No es un número que alguien tenga que acordarse de subir.

**El sistema de la clínica tenía el mismo hueco** al volver a primer plano:
`components/PwaPrompts.tsx` ahora también llama a `registration.update()` con
`visibilitychange`.

---

## 6. 3c: el nombre de la clínica bajo el ícono

En un iPhone, el nombre que queda debajo del ícono al hacer «Agregar a inicio»
sale de `apple-mobile-web-app-title`, y si no está, del `<title>`. Los dos
decían **«Mi veterinaria»**: todas las clínicas quedaban con el mismo rótulo.

No alcanza con JavaScript —Safari lee el documento tal como llegó, y
`marca.tsx` corre después—, así que la página la arma el backend
(`appCliente/paginaDeLaClinica.ts`): le pide el HTML construido al propio
frontend, le cambia las dos etiquetas, reemplaza `__SLUG__` y saca el
manifiesto de la plataforma. **Se cachea por clínica, diez minutos.**

nginx consulta esa ruta con `try_files … @pagina_de_la_clinica` y, si el
backend no contesta, **cae al archivo de siempre**: un nombre bonito no vale
una pantalla en blanco.

---

## 7. Qué quedó probado y cómo

- `verificar_app_cliente_presencia` (nuevo, en la cadena de antes del
  despliegue): contraste AA del título sobre el primario con cuatro marcas
  —oscura, clara, casi blanca y negra—; el armado de la página del 3c, su
  caché y el escape de un nombre con comillas y ampersand.
- `verificar_banners`: 64 aserciones, con la sección 1b nueva.
- Pasada visual a 390 px, **en el navegador de verdad**: 19 aserciones, con las
  medidas de la franja, de la barra y de lo que queda tapado. El guion quedó en
  `capturas-app-cliente-presencia-2026-12-07/prueba_app_cliente.mjs`.
- `tsc --noEmit` del frontend y del backend.

**Lo que NO está probado con una aserción, y conviene saberlo:** el 3b. El
aviso solo aparece cuando hay un service worker nuevo **esperando**, y fabricar
esa condición pide construir y publicar dos versiones: no entra en una corrida.
Se intentó leer el código desde el servidor del frontend y no sirve —el plugin
de desarrollo contesta el HTML de la app para cualquier ruta, así que la
lectura pasaba leyendo otra cosa—, y una aserción que pasa por el motivo
equivocado es peor que ninguna. Lo que sí lo respalda: `tsc` lo compila, el
build lo empaqueta y la pasada visual muestra la app corriendo con el
componente montado.

---

## 8. Entrar a la app para probarla: `sesion_app_cliente.ts`

Para mirar la app en el navegador hace falta una sesión, y el camino de verdad
no sirve para una prueba repetida. Se intentó, y las tres defensas que lo
impiden **están bien que existan**:

1. el código vive hasheado, así que hay que escribir la fila a mano;
2. `verificarCodigo` toma siempre el más reciente, y pedirlo desde la pantalla
   genera uno al azar que tapa al conocido;
3. pedir dos códigos seguidos choca con el límite de quince minutos, así que la
   segunda corrida del día ya no entra.

El guion nuevo escribe directamente la fila de `app_cli_sesiones` que
escribiría `verificarCodigo`, con el mismo hash y el mismo plazo, y la prueba
la siembra en `localStorage`. **Se saltea el envío del código, no la sesión.**
No manda ningún correo y solo corre en desarrollo.

Reemplazó a `codigo_app_cliente.ts`, que se borró: escribía un código conocido
que el de la app tapaba siempre, o sea que no servía para nada.

---

## 9. Residuos

- **El carné no tiene barra inferior** (§4). Es deliberado; si se quiere igual,
  hay que decidir qué pasa con sus dos botones de abajo.
- **El arreglo de la red de desarrollo no viaja: `docker-compose.yml` está en
  `.gitignore` y no hay plantilla.** En otra máquina el 500 sigue entero.
  Queda como **D-019** con su criterio de cierre.
- **El proxy de desarrollo y `VITE_API_URL`** siguen siendo dos caminos para lo
  mismo: uno absoluto al host y otro relativo por el proxy. Hoy los dos
  funcionan; sería más sano que el frontend pidiera siempre relativo, como en
  producción. No se tocó: está fuera del alcance de esta noche.

---

Ningún correo ni aviso sale por estos cambios.
