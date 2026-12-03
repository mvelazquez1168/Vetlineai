# Ortografía de los textos que ve el usuario

**Fecha:** 2026-12-02 · **Prompt:** `docs/prompts/vetline-clinic-ajustes-ortografia-textos-2026-12-02.md`

## 1. Lo que había

La explicación de «Salud del negocio» que el asesor le muestra al usuario decía:

> La lectura de fondo de la **clinica**, **ano** por **ano**: **cuantos** clientes vinieron…

Hoy dice:

> La lectura de fondo de la **clínica**, **año** por **año**: **cuántos** clientes vinieron,
> cuántos eran nuevos, cuántos volvieron, **cuánto** gasta cada uno y de **qué** vive la venta.
> No es «cuánto **vendí** este mes»: es si el negocio **está** creciendo o solo facturando.

## 2. Cuántas cadenas se corrigieron

| Área | Textos corregidos |
|---|---|
| backend (`src/`, sin `scripts/`) | 215 |
| frontend (`src/`) | 26 |
| a mano, después del barrido | 7 |
| **Total** | **248**, en 94 archivos |

## 3. El verificador

`backend/src/scripts/verificar_ortografia_textos.ts`, en la cadena como `npm run ortografia`.
Comparte lista y recorrido con el corrector (`ortografia.ts`), para que no puedan divergir.

**Se le vio fallar primero:** 1 427 hallazgos en la primera corrida, 811 al sacar las
interpolaciones y los contratos JSON, 439 al dejar fuera los scripts, y **0** al final.

**Las palabras que mira** (270 en total, la lista completa está en `ortografia.ts`): año/años,
clínica, médico, número, teléfono, diagnóstico, análisis, información, categoría, período,
retención, captación, atención, sección, configuración, facturación, notificación, cancelación,
conexión, dirección, identificación, prescripción, descripción, desparasitación, vacunación,
días, últimos, próxima, práctico, rápido, automático, básico, público, único, mínimo, máximo,
método, crédito, código, artículo, cálculo, parámetro, histórico, electrónico, técnico,
económico, estadística, gráfico, dólar, útil, fácil, difícil, móvil, versión, razón, también,
después, aquí, ahí, según, además, interés, español, dueño, diseño, tamaño, mañana, pequeño,
señal, compañero, cumpleaños, y las formas verbales con tilde (será, estará, podría, tendría…).

**Lo que NO mira, con su motivo escrito en el código:**

- **las palabras ambiguas** —`esta`/`está`, `si`/`sí`, `que`/`qué`, `como`/`cómo`,
  `donde`/`dónde`, `mas`/`más`, `aun`/`aún`—: las dos formas existen y cuál va depende de la
  frase. Una lista no puede decidirlo, y equivocarse en la mitad de los casos es peor que el
  problema. Hay una docena de **frases** completas que sí son decidibles («Dónde está», «Qué
  tan») y esas sí se corrigen;
- **los identificadores**: cadenas de una sola palabra (son claves), SQL, nombres de clase de
  Tailwind, rutas, interpolaciones `${…}`, marcadores `{{…}}`, contratos JSON de los prompts, y
  cualquier palabra pegada a un `_` o a un `.`;
- **`src/scripts/`**: sus cadenas son valores esperados de una aserción. «Corregirlas» cambiaría
  lo que un verificador compara.

## 4. El defecto que yo mismo introduje, y cómo apareció

La **primera pasada del corrector acentuó código**:

- la clave de un objeto: `paquete_sesión_programada`;
- una condición de SQL: `pr.categoría = $4`, `s.médico_id = $1::uuid`;
- una columna: `c.receptor_número_identificación`;
- una etiqueta de prompt: `<informe_del_médico>`.

La causa: en TypeScript normal el `>` de una función flecha abre un «texto JSX» que termina en el
primer `<`, y lo de en medio es código; y filtrar SQL por sus palabras clave no alcanza cuando el
fragmento es solo `pr.categoria = $4`.

**La pasada entera se revirtió** (`git checkout`, nada commiteado) y se rehízo con tres reglas
nuevas: texto suelto solo en `.tsx` y nunca en una línea con `=>`; descartar todo trozo que
«huela a código» (`$1`, `::`, `algo_cosa`, `x.y`, `=`); y descartar los trozos con una
interpolación partida.

Los últimos 13 casos los encontró **`tsc`**, que es el oráculo correcto para esto: un
identificador acentuado no compila. Se revirtieron uno por uno usando sus propios mensajes.

## 5. Estado

- `npm run antes-del-despliegue`: **verde**, con `ortografia` adentro.
- `npm run build` del frontend: **verde**.
- La corrección del frontend se aplicó **desde el host**: el contenedor del backend monta
  `frontend/src` de solo lectura, y está bien que lo haga. El script del host lee la misma lista
  del mismo archivo TypeScript, no una copia.
