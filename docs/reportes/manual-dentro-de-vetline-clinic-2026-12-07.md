# El manual de usuario, publicado dentro de Vetline Clinic

**Fecha:** 7 de diciembre de 2026
**Rama:** `integracion/2026-11-28`
**Alcance:** el punto 5 del plan de la noche. Se unió `manual/usuario` (solo `docs/manual/`) y el
manual completo quedó disponible para quien inició sesión.

---

## 1. Qué se pidió y qué quedó

| Pedido | Estado |
|---|---|
| Unir `manual/usuario`, solo `docs/manual/` | **Sí** — la rama no toca una línea fuera de ahí |
| `GET /api/manual` con sesión de cualquier rol de la clínica | **Sí** |
| Servido desde el backend, fuera de la carpeta pública del frontend | **Sí** |
| Caché por versión | **Sí** — `ETag` con el hash del contenido, 304 en la segunda vuelta |
| La app lo descarga con el token y lo abre en una pestaña, como los PDF | **Sí** |
| Entrada «Manual de usuario» en el menú de ayuda y en Ctrl + K | **Sí** — tres puertas (ver §3) |
| «Ver en el manual» al final de las respuestas de «Preguntarle al sistema» | **Sí**, abierto en la sección que corresponde |
| «¿Qué estoy viendo aquí?» ofrece el capítulo de la pantalla actual | **Sí** |
| `desplegar.sh` incluye siempre el manual del commit que se despliega | **Sí**, con aserción |
| **Prueba: sin sesión, 401, y la dirección copiada no abre nada** | **Sí** — tres aserciones |

---

## 2. El archivo: trece megabytes en uno solo

`docs/manual/manual-de-usuario-vetline-clinic.html` pesa **13 127 820 bytes**: el manual entero
—53 capítulos, las capturas y las fuentes— adentro de un archivo, sin pedirle nada a la red. Eso
lo hace cómodo de abrir y pesado de servir, y esas dos cosas gobiernan el diseño.

**Por qué no está en `frontend/public/`.** Porque ahí lo lee cualquiera. El manual cuenta cómo
está armada la clínica por dentro —qué permiso hace falta para cada cosa, cómo se anula un
comprobante, dónde se ven los controlados—, con capturas de pantallas reales. Puesto en la carpeta
pública sería una dirección sin sesión, y la prueba que pidió el pedido sería imposible de
cumplir.

**La caché es por versión, no por tiempo.** El archivo solo cambia cuando se despliega otro, así
que la versión es el hash de su contenido. El navegador recibe un `ETag`, y en las visitas
siguientes manda `If-None-Match` y recibe **304 sin mover los trece megabytes**. No se usa un
`max-age` largo a propósito: con un año de caché, el día que se despliegue un manual corregido
quien ya lo abrió seguiría viendo el viejo sin forma de enterarse.

El proceso lo lee del disco **una vez** y lo guarda en memoria. Trece megabytes leídos en cada
apertura serían trece megabytes por persona y por vez.

La ruta **no usa `withTenantClient`**: no toca la base. Abrir una transacción para mandar un
archivo estático sería sostenerla durante trece megabytes de escritura al socket, que es
exactamente lo que deja conexiones «idle in transaction».

---

## 3. Las tres puertas, y por qué son tres

| Dónde | Para quién |
|---|---|
| **Ctrl + K** → *manual* | El que ya sabe lo que busca |
| La tecla **?** (cartel de atajos) | El que apretó «?» porque no sabe qué hacer y hasta hoy solo encontraba una lista de atajos |
| El panel de **Preguntar…** | El que fue a preguntar y lo que necesita es el libro, no una respuesta |

Las tres abren **en el capítulo de la pantalla donde estaba la persona**. Si estaba en
Inventario › Compras, abre en Compras.

Además, dentro de las respuestas:

- **«Ver en el manual»** cierra cada respuesta de «Preguntarle al sistema», y abre el capítulo que
  corresponde a la página de ayuda con la que se respondió.
- **«Abrir el capítulo del manual»** aparece después de «¿Qué estoy viendo aquí?» del asesor. El
  asesor explica **qué** dicen los números de esa pantalla; el manual explica **cómo** se usa. Son
  las dos mitades de la misma duda.

---

## 4. Una sola tabla de «qué capítulo es cada pantalla»

`backend/src/manual/capitulos.ts`. La usan el asesor y la ayuda; dos tablas con el mismo propósito
se separan en cuanto alguien mueve una pantalla, y la que no se usó queda mintiendo.

**Se resuelve por el prefijo más largo**, no por igualdad: una ruta real trae un id
(`/pacientes/9f3c…`), una pestaña (`?tab=rentabilidad`) o una subpantalla que la tabla no lista.
`/inventario/compras/nueva` cae en «compras» y no en «inventario» porque su prefijo es más largo.

**Lo que no está no es un olvido.** Una pantalla sin capítulo devuelve `null` y la interfaz **no
ofrece el botón**. Mandar a alguien a la portada cuando pidió «el capítulo de esta pantalla» es
peor que no ofrecerle nada: la primera vez lo prueba y la segunda ya no cree en el botón.

Hay una segunda tabla, de **página de ayuda → capítulo**, porque son dos manuales distintos:
`docs/ayuda/` son las páginas cortas con las que el agente contesta, y `docs/manual/` es el libro.
Se declara por prefijo del nombre del archivo (`atencion-*`, `inventario-*`), así que una página
nueva de una familia que ya existe queda cubierta sola. Hoy **81 de 81** páginas de la ayuda
llevan a un capítulo.

---

## 5. Un defecto propio, encontrado en el navegador

`abrirManual` abría la pestaña con `window.open("", "_blank", "noopener")`. Con esa bandera
**`window.open` devuelve `null`** —ese es justamente su punto: el que abre no puede tocar la
ventana nueva—, así que el camino de respaldo tomaba el control y el manual se abría **encima de
la pantalla donde estaba la persona**. Después de abrirlo, la app ya no estaba.

No lo encontró `tsc` ni una prueba de API: lo encontró la pasada del navegador, porque la
aserción siguiente —«el cartel de atajos abre»— falló sin motivo aparente.

La bandera se quitó. No hay riesgo que cubrir: la dirección es un `blob:` de este mismo origen,
armado por nosotros, no una página de afuera.

(La pestaña se abre **antes** del `await`, en el mismo gesto del clic: abrirla después la
bloquearía el navegador como ventana emergente.)

---

## 6. Que el archivo llegue a lo que corre

Es el **cuarto caso del mismo patrón** —el compose que no llegaba al servidor, las planillas de
CABYS, `docs/ayuda/`, y ahora el manual—: *un archivo que está en el repositorio y no en lo que
corre, no existe*.

`docs/manual/` vive en la raíz y el contexto del build del backend es `backend/`, así que
`desplegar.sh` lo copia a `backend/docs-manual` antes de construir —el mismo camino que ya hacía
`docs-ayuda`— y `Dockerfile.prod` lo trae con un `COPY`. En desarrollo esa ruta es un montaje de
solo lectura.

**Las dos mitades tienen aserción**: el verificador lee `desplegar.sh` y `Dockerfile.prod` y
comprueba que sigan copiándolo. Si falta, `GET /api/manual` contesta **503 diciendo que el manual
no está publicado en este servidor**, que es un problema del servidor y se dice así —no un 404,
que parecería un enlace roto.

---

## 7. Qué quedó probado

**`verificar_manual` (nuevo, en la cadena): 33/33.**

1. El archivo llega, pesa lo que tiene que pesar, es el que se cree y la segunda lectura sale de
   memoria. Más las dos aserciones del despliegue.
2. **Sin sesión no se abre:** 401 con la dirección pelada, 401 con un token inventado, 401 en la
   consulta del capítulo, y el cuerpo del error no deja escapar ni un pedazo del manual.
3. Los **38 capítulos** nombrados en la tabla existen de verdad en el HTML publicado.
4. Las **35 pantallas** de la tabla están en `App.tsx`.
5. El prefijo más largo gana, en doce casos.
6. 81 de 81 páginas de la ayuda llevan a un capítulo.
7. **Con sesión sí:** una clínica desechable registrada por el camino de verdad obtiene 200, con
   el `ETag` de la versión y los 13 127 820 bytes enteros; la segunda vez, **304**.

**Pasada en el navegador** (`capturas-manual-2026-12-07/`), con una clínica desechable creada y
una sesión real: Ctrl + K lo ofrece y lo abre en el capítulo correcto; el cartel de «?» lo ofrece;
el panel de ayuda lo ofrece antes de preguntar nada; y la respuesta a «¿cómo registro una compra?»
termina con **«Ver en el manual»**, que abre en `#compras`.

Además: `tsc --noEmit` del frontend y del backend, y la cadena completa de antes de desplegar.

---

## 8. Residuos

- **Quedaron tres clínicas desechables en la base de desarrollo** («Clinica Prueba Manual …»). El
  borrado choca con las claves foráneas que la purga difiere a propósito, así que la prueba avisa
  en vez de caerse. Se limpian con la purga.
- **El capítulo sale de una tabla escrita a mano.** Lo correcto sería que cada capítulo del manual
  declarara en su encabezado a qué pantallas corresponde, y que la tabla se generara de ahí —una
  sola fuente de verdad, del lado del manual—. Hoy el verificador cubre el riesgo (un capítulo que
  no exista o una pantalla que ya no esté ponen la cadena en rojo), pero la tabla hay que
  mantenerla.
- **Los 21 vacíos de `docs/manual/vacios-encontrados.md`** siguen sin repartir. Cinco de ellos
  (V-016 a V-020, el chat del equipo) ya están redactados en el backlog.

---

Ningún correo ni aviso sale por estos cambios.
