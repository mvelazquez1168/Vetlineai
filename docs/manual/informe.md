# Manual de usuario de Vetline Clinic — informe final

**Qué se entrega:** `docs/manual/manual-de-usuario-vetline-clinic.html`, un solo archivo que se
abre con doble clic, sin servidor y sin conexión.

| | |
|---|---|
| **Tamaño** | 13,60 MB (el tope del prompt era 40 MB) |
| **Capítulos** | 56 |
| **Capturas** | 175, todas reales, a 1280 px, en WebP |
| **Esquemas** | 14 diagramas SVG propios |
| **Glosario** | 115 términos |
| **Enlaces internos** | 998 en el texto fuente · **2 557 en el DOM**, todos con destino |
| **Contraste** | 12 pares comprobados, el peor en **5,18:1** (AA pide 4,5) |

---

## 1. Qué cubre

### Por origen

| Origen | Capítulos | Qué significa |
|---|---|---|
| **sistema** | 53 | Se recorrió la pantalla en el navegador y se escribió lo que pasó |
| **mixto** | 2 | Parte construida y capturada, parte escrita desde la especificación |
| **especificación** | 1 | No existe en esta base: se escribió desde el prompt, con esquemas SVG |

**Los tres que no son enteramente del sistema, y nada más que esos tres:**

| Capítulo | Origen | Qué le falta |
|---|---|---|
| **Varias sucursales** | especificación | En esta base no existe la tabla de sedes. Salió del prompt de sucursales y del relevamiento del 4 de diciembre, con **tres esquemas** dibujados con la paleta del sistema |
| **WhatsApp asistido** | mixto | La bandeja existe y está capturada —con el canal apagado, que es como viene—; la cola por prioridad, los cinco estados y los botones de resultado salen del prompt 20 |
| **Una campaña de punta a punta** | mixto | Solo por su paso de despacho por WhatsApp, que depende del anterior |

Todo lo demás se recorrió. **Compras y medicamentos controlados pasaron de `mixto` a `sistema`**
el 7 de diciembre: la compra directa dejó de ser un esquema dibujado y ahora es la pantalla
**«Registrar una compra ya hecha»**, capturada como todas.

### Por parte

| Parte | Capítulos |
|---|---|
| Arranque | 3 |
| La clínica | 11 |
| Operación y dinero | 10 |
| Clientes y crecimiento | 6 |
| Gestión | 11 |
| De punta a punta | 10 |
| Varias sucursales | 1 |
| Consulta rápida | 3 (atajos, dónde está cada cosa, glosario) |

Cada capítulo de módulo trae las nueve secciones que pide el prompt: para qué sirve y quién lo
usa, antes de empezar, la pantalla con sus partes numeradas, el paso a paso con lo que pasa en
otras pantallas, los campos, los estados, los errores y mensajes, las preguntas frecuentes y
«relacionado». Y, cuando corresponde, el bloque plegable **«Si la clínica tiene varias sedes»**,
que está en 39 capítulos.

---

## 2. Qué NO cubre

| Qué | Por qué |
|---|---|
| **Lo que administra la plataforma** | Tarifas, países, consumo global: no lo ve una clínica |
| **Las pantallas de Vetline Ai** fuera del caso clínico | El manual es de Vetline Clinic; Vetline Ai se explica donde se cruzan |
| **Instalación y despliegue** | No es de usuario |
| **Lo que no existe ni en el sistema ni en ninguna especificación** | La regla del prompt: el manual no lo inventa. Lo que falta está en `vacios-encontrados.md` |

Y lo que el manual **describe sin haber podido recorrer** son los tres capítulos de la tabla de
arriba, marcados con su origen en el propio archivo: el lector sabe cuándo está leyendo una
pantalla que existe.

---

## 3. Los vacíos: 21 encontrados, 1 corregido

`docs/manual/vacios-encontrados.md`. Cada uno con qué se esperaba, qué pasa, **cómo se comprobó** y
qué efecto tuvo en el manual. **Ninguno se corrigió**: era una sesión de documentación.

**V-015 —se podía llegar al cobro sin sesión de caja— se corrigió en integración el 7 de
diciembre**, se volvió a comprobar en el navegador y el capítulo de caja ya no lo advierte.

Los cuatro que siguen abiertos y más cambian lo que el manual puede prometer:

| # | Qué |
|---|---|
| **V-013** | No hay hoja de hospitalización ni tablero de internados |
| **V-017** | «Avisar al médico» existe entero en el servidor y ningún botón lo usa |
| **V-018** | El pedido «cárgale esto» no tiene pantalla |
| **V-021** | La auditoría muestra direcciones internas en la columna «Qué pasó» |

---

## 4. Cómo se regenera

Todo vive en `docs/manual/`. El HTML es **un producto**, no una fuente: se vuelve a armar de cero
con un comando.

```
cd docs/manual
npm run manual
```

Eso lee `fuente/contenido/*.md`, las capturas y los esquemas, y escribe el HTML.
**Falla y no escribe nada** si hay un enlace roto, un término del glosario sin definir, una
captura que no existe o un par de colores que no llega a AA.

### Los otros comandos

| Comando | Qué hace |
|---|---|
| `node fuente/capturar.mjs` | Vuelve a tomar **todas** las capturas, recorriendo el sistema con Playwright |
| `node fuente/capturar.mjs nombre-1 nombre-2` | Solo esas |
| `node fuente/esquemas-procesos.mjs` | Redibuja los 10 esquemas de los procesos |
| `node fuente/revisar-lenguaje.mjs` | Busca jerga de desarrollo, tuteo y términos fiscales sin enlazar |
| `node fuente/comprobar-html.mjs` | Abre el archivo terminado en el navegador y comprueba enlaces, buscador, impresión y celular |

Las capturas **necesitan el ambiente de esta sesión levantado** —frontend 5191, backend 4300, base
`vetplatform_manual`—. Está documentado en `ambiente/README.md`, con las ocho personas de la
clínica de demostración y sus roles.

### Cómo se escribe un capítulo nuevo

1. Copie `fuente/contenido/_plantilla-capitulo.md`.
2. Agréguelo a `fuente/contenido/indice.json`, en su parte y en su grupo de la portada.
3. Escriba el guion de sus capturas en `capturas/guiones/` y córralo.
4. `npm run manual`.

El dialecto de marcado está documentado en el encabezado de `fuente/marcado.mjs`: recuadros
(`:::antes`, `:::importante`, `:::consejo`, `:::irreversible`, `:::sedes`, `:::pasos`), capturas
con marcas numeradas, esquemas, teclas, términos del glosario (`[[así]]`) y enlaces entre
capítulos (`cap:id`).

---

## 5. Lo que hace confiable al archivo

Tres cosas que se automatizaron, porque una revisión a mano sirve una vez y un verificador sirve
siempre:

| Qué se comprueba | Dónde | Qué pasa si falla |
|---|---|---|
| Enlaces, glosario, capturas y contraste | `npm run manual` | **No escribe el archivo** |
| Jerga, tuteo y términos sin enlazar | `revisar-lenguaje.mjs` | Los lista |
| Enlaces en el DOM, buscador, impresión y celular | `comprobar-html.mjs` | Los lista y deja capturas en `comprobacion/` |

Las **marcas numeradas de las capturas no están pintadas** sobre la imagen: se calculan desde el
selector del elemento, así que al volver a capturar una pantalla que cambió, las marcas se
recalculan solas. Y si una queda fuera del recorte, el guion **lo avisa** en vez de dibujar un
rectángulo imposible.

---

## 6. Lo que quedó pendiente

| Qué | Por qué |
|---|---|
| **Recapturar «Varias sucursales»** cuando el módulo exista | Hoy son esquemas; el día que haya pantallas, el capítulo pasa de «especificación» a «sistema» |
| **Completar «WhatsApp asistido»** y, con él, el proceso de campaña | Son los dos mixtos que quedan |
| **Volver a capturar la app del cliente** cuando se despliegue su presencia visual nueva | Estaba anunciada para las horas siguientes a este cierre |
| **Los 20 vacíos abiertos** | Son del código, no del manual |

---

## 7. Cómo leerlo

Se abre con doble clic. La **portada** tiene una tarjeta por capítulo, agrupadas por tema; el
**índice lateral** lleva a cualquier sección; el **buscador** de arriba encuentra cualquier
palabra y, al elegir un resultado, **la deja resaltada** con sus flechas para recorrer las
coincidencias.

Se imprime entero desde el navegador —sale con portada, sin índice ni barra, y cada enlace interno
dice a dónde iba— y se lee en el teléfono, donde el índice pasa a ser un cajón y las tablas anchas
se desplazan solas.

---

*Última actualización el 2026-12-14, con integración traída esa noche: 281 commits desde el 6 de
diciembre. El relevamiento de esa pasada está en `relevamiento-2026-12-14.md`.*

*Generado desde la rama `manual/usuario`. El avance tarea por tarea está en
`docs/manual/avance.md`.*
