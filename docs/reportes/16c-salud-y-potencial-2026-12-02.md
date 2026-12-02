# 16c — Diagnóstico integral y potencial de crecimiento

**Fecha:** 2026-12-02 · **Rama:** `integracion/2026-11-28` ·
**Prompt:** `docs/prompts/vetline-clinic-16c-diagnostico-integral-y-potencial.md`

Tres bloques: A (un solo diccionario de métricas), B (el diagnóstico «Salud del negocio»), C (el
potencial de crecimiento, la pantalla, las preguntas del asesor y el manual).

---

## 1. Qué quedó construido

| Pieza | Dónde | Qué hace |
|---|---|---|
| Diccionario único de métricas | `backend/src/metricas/diccionario.ts` | `MONTO_SIN_IVA`, `ESTADOS_DE_VENTA`, `clientesConActividad` exportados. **Una sola** definición de venta neta y de cliente activo para todo el sistema. |
| Diagnóstico | `backend/src/metricas/saludNegocio.ts` | 12 indicadores por año + últimos 12 meses corridos; mezcla por línea; cumplimiento preventivo; cohortes; perdidos; tendencia contra el pico de 3 años; dos drill-down. |
| Potencial | `backend/src/metricas/potencial.ts` | 6 palancas con supuesto editable, combinación con traslape, 2 horizontes, aviso de capacidad, `limites[]`. |
| Pantalla | `frontend/src/pages/reportes/SaludDelNegocio.tsx` | Primera pestaña de **Reportes › Análisis**. Tabla, mezcla, cohortes, tarjetas de potencial con editor de supuestos, listas que abre cada número. |
| Cliente tipado | `frontend/src/lib/saludApi.ts` | Los tipos son los del backend uno a uno: si allá cambia una métrica, acá falla la compilación. |
| Asesor | `backend/src/asesor/herramientas.ts` | `salud_del_negocio`, `potencial_de_crecimiento`, `clientes_perdidos`. |
| Explicaciones | `backend/src/asesor/explicaciones.ts` | `analisis.salud` y `analisis.potencial` escritas (qué es / cómo se lee / qué decisiones / ejemplo). |
| Migraciones | 221, 222 | `potencial_supuestos` sembrada, `referentes_sector` **vacía a propósito**; 5 preguntas del asesor con sus categorías y su contexto. |
| Manual | `docs/ayuda/salud-del-negocio.md` | Siete partes, en el índice. |

**Verificadores nuevos, los dos en la cadena y sin `--transpile-only`:**
`verificar_salud_negocio.ts` (27/27) y `verificar_potencial.ts` (27/27), con historias sintéticas
de cifras conocidas de antemano.

---

## 2. Las decisiones que definen los números

1. **Cliente activo es uno solo.** El del diccionario —atención o venta en el período—. Antes
   había dos definiciones vivas cuyo comentario afirmaba que eran una.
2. **La venta sale de los comprobantes con la fórmula del módulo 12**, exportada en vez de
   copiada: incluye la conversión de moneda por tipo de cambio. Lo único agregado es el signo de la
   nota de crédito.
3. **El contado sin cliente no se reparte entre clientes.** Se excluye de todo lo que divida por
   cliente, y se informa cuánto pesa.
4. **El potencial combina, no suma.** `1 − ∏(1 − pᵢ)` y luego un factor de traslape visible. En la
   clínica de demostración: sumadas, las seis palancas daban ~40 %; combinadas, **9,5 % realista
   (₡2 889 417)** y **16,2 % maduro**, con traslape 0,7.
5. **Nada de referentes inventados.** `referentes_sector` existe y está vacía hasta que haya una
   fuente publicada y citable.
6. **Lo que no se puede calcular se dice.** Cada palanca sin su dato declara qué le falta; no
   devuelve cero.

---

## 3. Defectos encontrados y corregidos

Seis de los siete los encontró un verificador, no yo leyendo.

| # | Defecto | Cómo apareció |
|---|---|---|
| 1 | Los **clientes perdidos** se medían contra `now()` y no contra el día de corte: una clínica cuyo último dato es viejo veía a **todos** sus clientes como perdidos. | `verificar_salud_negocio` con una historia que termina en 2025 |
| 2 | El **31 de diciembre** quedaba marcado «año incompleto», y ese año no entraba en el pico de 3 años: la tendencia se comparaba contra el año anterior. | el mismo |
| 3 | El año en curso decía **«12 meses» el 2 de diciembre** (usaba el número del mes, no los meses corridos). Ahora dice 11,1. | el mismo |
| 4 | `masParecidas` del asesor podía devolver **cero** sugerencias. | `verificar_asesor_contextual` |
| 5 | **Pestañas anidadas con el mismo `?tab=`**: `ConfiguracionAgenda` dentro de `Clinica`. Al tocar «Tipos de cita» la página entera volvía a «Datos». | el navegador (reporte de Miguel) |
| 6 | **La regla 5 que escribí para el defecto 5 no miraba nada**: usaba `archivosTs` (solo `.ts`) sobre un frontend de `.tsx`, y reportaba «OK — las **0** pantallas…». | probando que la regla **fallara** al quitar el arreglo |
| 7 | `listaDeClientesPerdidos` cortaba por el **día de UTC**: en Costa Rica, abrirla después de las 6 de la tarde corre el umbral de 12 meses un día entero. | `verificar_dia_de_la_clinica` |

El 6 es el más instructivo: un chequeo que pasa sin mirar nada es peor que no tenerlo, porque
además tranquiliza. **Un chequeo nuevo no está terminado hasta que se lo vio fallar.** Es la
tercera vez que un parser que recorre el frontend devuelve una lista vacía y pasa en verde (las
dos anteriores, en este mismo archivo, las salvó la aserción de «se leyeron más de 60 rutas»).

Aparte, `verificar_cambios_sin_guardar.mjs` marcó la pantalla nueva: el editor de supuestos
sostenía su borrador adentro, y así el aviso al salir es **imposible** de dar —la pantalla no sabe
que hay algo a medio escribir—. Los valores subieron al componente padre.

---

## 4. Estado de la verificación

- `npm run antes-del-despliegue` (backend, sin `--transpile-only`): **verde**, incluyendo los 16
  verificadores de la cadena.
- `npm run build` (frontend, con sus 10 verificadores `.mjs` + `tsc -b` + `vite build`): **verde**.
- Migraciones 221 y 222 **aplicadas** sobre la base de desarrollo.
- Números reales de la clínica de demostración, leídos por API: potencial realista **+9,5 %**
  (₡2 889 417), maduro **+16,2 %**, factor de traslape 0,7, aviso de capacidad con **91,8 %** de
  ocupación.

**No verificado en navegador.** La pantalla se ejercitó por API y por la base; la pasada visual
—leer la tabla por año, cambiar un supuesto y ver recalcular, abrir las dos listas— queda
pendiente y está anotada en el avance del 2026-12-02.

---

## 5. Residuos

- **`referentes_sector` vacía**: la pantalla muestra «sin referente» hasta que haya una fuente
  publicada. Hace falta decidir cuál se cita.
- **Mezcla por línea de negocio con «sin categoría»**: en la clínica de demostración una parte del
  ingreso no tiene línea. El porcentaje se muestra para que se sepa cuánto de la mezcla no es
  confiable, pero el arreglo es clasificar el catálogo.
- **Cumplimiento preventivo subestimado** donde las vacunas se registran en texto libre: ya estaba
  anotado como salvedad del módulo de notificaciones y acá se ve medido.
