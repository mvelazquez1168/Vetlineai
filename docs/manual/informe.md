# Manual de usuario de Vetline Clinic — informe final

**Qué se entrega:** `docs/manual/manual-de-usuario-vetline-clinic.html`, un solo archivo que se
abre con doble clic, sin servidor y sin conexión.

| | |
|---|---|
| **Tamaño** | 12,13 MB (el tope del prompt era 40 MB) |
| **Capítulos** | 54 |
| **Capturas** | 156, todas reales, a 1280 px, en WebP |
| **Esquemas** | 15 diagramas SVG propios |
| **Glosario** | 114 términos |
| **Enlaces internos** | 941 en el texto fuente · **2 432 en el DOM**, todos con destino |
| **Contraste** | 12 pares comprobados, el peor en **5,18:1** (AA pide 4,5) |

---

## 1. Qué cubre

### Por origen

| Origen | Capítulos | Qué significa |
|---|---|---|
| **sistema** | 47 | Se recorrió la pantalla en el navegador y se escribió lo que pasó |
| **mixto** | 6 | Parte construida y capturada, parte escrita desde la especificación |
| **especificación** | 1 | No existe en esta base: se escribió desde el prompt, con esquemas SVG |

Los seis **mixtos** son compras, controlados, WhatsApp asistido y tres procesos de punta a punta.
El único de **especificación** es **Varias sucursales**: en esta base no existe la tabla de sedes,
así que el capítulo salió del prompt de sucursales y del relevamiento del 4 de diciembre, con tres
esquemas dibujados con la paleta y la tipografía del sistema.

### Por parte

| Parte | Capítulos |
|---|---|
| Arranque | 3 |
| La clínica | 11 |
| Operación y dinero | 9 |
| Clientes y crecimiento | 6 |
| Gestión | 10 |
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
| **Plan y suscripción** | Es la relación de la clínica con Vetline, no la gestión de la clínica. Aparece nombrado en «Dónde está cada cosa» y no tiene capítulo |
| **Lo que administra la plataforma** | Tarifas, países, consumo global: no lo ve una clínica |
| **Las pantallas de Vetline Ai** fuera del caso clínico | El manual es de Vetline Clinic; Vetline Ai se explica donde se cruzan |
| **Instalación y despliegue** | No es de usuario |
| **Lo que no existe ni en el sistema ni en ninguna especificación** | La regla del prompt: el manual no lo inventa. Lo que falta está en `vacios-encontrados.md` |

Y dos cosas que el manual **describe sin haber podido recorrer**:

- **Varias sucursales**, que no está construido en esta base.
- Las partes de compras, controlados y WhatsApp que viven en otra rama.

Están marcadas con su origen en el propio archivo: el lector sabe cuándo está leyendo una pantalla
que existe.

---

## 3. Los 21 vacíos

`docs/manual/vacios-encontrados.md`. Cada uno con qué se esperaba, qué pasa, **cómo se comprobó** y
qué efecto tuvo en el manual. **Ninguno se corrigió**: era una sesión de documentación.

Los cinco que más cambian lo que el manual puede prometer:

| # | Qué |
|---|---|
| **V-013** | No hay hoja de hospitalización ni tablero de internados |
| **V-015** | Se puede llegar al cobro sin sesión de caja, y entonces no cobra |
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
| **Lo mismo para compras, controlados y WhatsApp** | Son mixtos: les falta la parte que vive en otra rama |
| **Un capítulo de «Plan y suscripción»** | Si se decide que el manual del usuario también lo cubra |
| **Los 21 vacíos** | Son del código, no del manual |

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

*Generado el 2026-12-07 desde la rama `manual/usuario`. El avance tarea por tarea está en
`docs/manual/avance.md`.*
