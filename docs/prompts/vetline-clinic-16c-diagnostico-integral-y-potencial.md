# Vetline Clinic — 16c · Diagnóstico integral del negocio y potencial de crecimiento

> Va inmediatamente después del 16b. Amplía el agente de gestión (16) con un diagnóstico más: la lectura integral del negocio y la estimación de cuánto puede crecer, por palanca. Respeta todas las reglas del 16: herramientas tipadas y no SQL libre, ninguna cifra calculada por el modelo, "ver de dónde sale" en cada número, y referentes externos solo si están configurados con su fuente.

## Por qué existe

Hoy el asesor responde preguntas puntuales: ventas del mes, inventario, rentabilidad de un servicio. Ni el asesor ni Análisis financiero responden la pregunta que más le importa a la dueña: **¿cómo está realmente el negocio y cuánto más podría vender?**

Esa respuesta existe en los datos. Se hizo a mano con la historia de ventas de Medicavet (2020–2026), y salió así:

- el gasto por cliente se mantiene, pero la retención cayó de 61 % a 52 %;
- las visitas por cliente bajaron de 6,4 a 3,9;
- los clientes nuevos se redujeron a casi la mitad;
- el 29 % de los clientes vino una sola vez;
- la desparasitación pesa 2 % de la venta.

Con esa lectura se estimó un potencial de +15 % a +25 % en 12–18 meses, palanca por palanca y con sus supuestos a la vista. Que el asesor pueda producir esta síntesis solo, para cualquier clínica, es lo que pide este prompt.

## 0. Relevamiento primero

Antes de construir, se releva qué existe y se reutiliza. No se duplica nada:

- las métricas del diccionario del 12 y su drill-down;
- los diagnósticos deterministas del 16 (sección 1);
- las métricas de retención del 15a (retención anual, clientes en riesgo y perdidos);
- el simulador del 10b;
- la clasificación de productos y servicios por categoría en el catálogo;
- los recordatorios de vacunas y desparasitación del expediente.

El informe del relevamiento dice qué se reutiliza, qué falta y dónde va lo nuevo. Si algo de lo que sigue ya existe con otro nombre, se usa lo existente.

## 1. Diagnóstico "Salud del negocio" (determinista, en código)

Es un diagnóstico más del catálogo del 16, con su pantalla propia en **Análisis › Salud del negocio**, para que sirva también sin IA. Calcula, por año y por los últimos 12 meses móviles, comparado con el período anterior:

| Métrica | Definición |
|---|---|
| Clientes activos | Clientes con al menos una venta o atención en el período |
| Clientes nuevos | Activos del período sin actividad previa |
| Retención | Activos del período anterior que también están activos en este |
| Clientes perdidos | Sin actividad en 12 meses (umbral configurable), con su venta histórica anual promedio |
| Frecuencia | Facturas, y visitas si existen, por cliente activo |
| Venta por cliente | Venta neta sin IVA entre clientes activos |
| Clientes de una sola visita | Porcentaje de activos con una sola factura en el período |
| Concentración | Porcentaje de la venta que hace el 20 % de los clientes que más compran |
| Mezcla por categoría | Porcentaje de la venta por categoría del catálogo |
| Cumplimiento preventivo | Vacunas y desparasitaciones aplicadas a tiempo, contra las que vencieron sin aplicarse |
| Cohortes | Para los clientes que entraron cada año, qué porcentaje sigue activo en los años siguientes |
| Tendencia | Venta anual y 12 meses móviles, con la variación contra el pico de los últimos tres años |

Reglas:
- Se excluyen las ventas de contado sin cliente identificado, y se informa cuánto pesan.
- Los períodos incompletos se marcan como tales (ejemplo: "2026, 11 meses") y se anualizan solo donde se diga.
- Si una categoría no está asignada en el catálogo, la venta va a "sin categoría" y se informa su porcentaje. Si supera el 15 %, el diagnóstico lo señala como dato insuficiente y entrega la lista de ítems que hay que categorizar.
- Cada número abre su drill-down: los clientes perdidos son una lista, los de una sola visita también.

## 2. Diagnóstico "Potencial de crecimiento" (determinista, con supuestos editables)

Lo calcula el motor, no el modelo. Toma la salud del negocio y estima el impacto anual de cada palanca:

| Palanca | Cálculo base | Supuesto por defecto (editable) |
|---|---|---|
| Retención | (retención objetivo − actual) × clientes activos × venta por cliente del primer año de retención | +8 a +12 puntos, sin superar el referente configurado |
| Recuperar perdidos | % recuperado × clientes perdidos de los últimos 3 años × venta media del primer año de vuelta | 5 % a 8 % |
| Cumplimiento preventivo | % de aumento × venta de las categorías preventivas (vacunas, desparasitación, controles, laboratorio de rutina) | +20 % a +40 % |
| Paquetes y planes | % de activos que se inscriben × gasto adicional por inscrito, medido en la propia clínica si hay historia del 15b, o si no, el supuesto | 10 % a 15 % de inscripción |
| Recompra (alimento y servicios recurrentes como grooming) | % de aumento × venta de esas categorías | +10 % a +20 % |
| Análisis y campañas | % sobre la venta total | +1 % a +3 % |

- Cada palanca da un **rango bajo–alto** en colones y en porcentaje sobre la venta base de los últimos 12 meses.
- **El total no es la suma.** Las palancas se traslapan, así que se combinan como 1 − ∏(1 − pᵢ) y luego se aplica un factor de traslape configurable (por defecto 0,7). Se presentan dos horizontes: **realista (12–18 meses)** con el rango bajo, y **maduro (2–3 años)** con el alto.
- Los supuestos viven en una tabla configurable por clínica (`potencial_supuestos`), con valor por defecto de plataforma y nota de por qué. La pantalla permite cambiarlos y recalcular, igual que el simulador.
- **Referentes externos** (ejemplo: retención de referencia 68 %) en tabla de plataforma `referentes_sector`: valor, fuente, año, nota. Si no hay referente configurado, la comparación es solo contra la historia de la clínica.
- **Límite de capacidad:** con la agenda (05), se calcula la ocupación de las horas pico. Si pasa del 85 %, el resultado lo advierte: parte del crecimiento depende de llenar horarios flojos o de sumar personal.

## 3. Qué hace el asesor

Preguntas predefinidas nuevas en `agente_preguntas`, categoría clientes y crecimiento, con ruta directa a estos dos diagnósticos:

- ¿Cómo está realmente el negocio?
- ¿Cuánto podríamos crecer y con qué?
- ¿A quién estamos perdiendo?
- ¿Por qué bajaron las ventas este año?
- ¿Qué métrica debo vigilar?

También entran como tarjetas del panel rediseñado en el 16b, y en contexto en Análisis financiero y en el dashboard de la clínica.

La respuesta sigue esta forma, con las cifras de los diagnósticos y el modelo solo redactando:

1. **Lo que muestran los datos:** una tabla corta por año con clientes, frecuencia, venta por cliente, retención, nuevos y venta.
2. **La lectura:** dónde está el problema (precio, frecuencia, retención o captación) en tres a cinco frases, cada una apoyada en una cifra.
3. **Potencial por palanca:** tabla con supuesto e impacto, el total combinado en los dos horizontes, y "los supuestos se pueden cambiar aquí".
4. **Límites honestos:** que el resultado depende del uso de la herramienta, la capacidad y la calidad del dato (porcentaje sin categoría, contado excluido, meses parciales).
5. **La métrica a seguir:** normalmente la retención, con su valor actual y la meta del primer año.

Cada palanca termina con su acción: **"Crear iniciativa"**, que abre el borrador en Iniciativas con la lista ya filtrada. Por ejemplo, los clientes perdidos con su valor, o las vacunas vencidas sin aplicar. Las acciones pasan por sus puertas únicas, como en el 16.

## 4. Seguimiento

La pantalla Salud del negocio muestra la métrica guía mes a mes, con la meta que fije la clínica, para ver si la estimación se está cumpliendo.

## Verificación y entrega

- **Verificador `verificar_salud_negocio`:** un historial sintético con valores conocidos (retención, perdidos, cohortes, concentración, mezcla, contado excluido y meses parciales), y las cifras deben coincidir exactamente.
- **Verificador `verificar_potencial`:** fórmulas por palanca, combinación con traslape, supuestos editados que recalculan, comportamiento sin referentes y advertencia de capacidad.
- **Banco de evaluación del 16:** se suman las cinco preguntas nuevas. Se revisa que las cifras de la respuesta coincidan con el diagnóstico, que el total no sea la suma de palancas y que estén los límites.
- **Validación con datos reales (fuera del repo):** cuando se importe la historia de Digital Vet de Medicavet, el diagnóstico debe reproducir el análisis manual. Retención 2024→2025 ≈ 51 %, frecuencia 2025 ≈ 4,9, clientes 2025 ≈ 523, una sola visita 2025 ≈ 29 %. Los datos reales no entran al repo.
- **Ayuda:** `docs/ayuda/salud-del-negocio.md`, con el estándar de la guía: qué significa cada métrica, cómo se calcula el potencial, cómo cambiar supuestos, un ejemplo con números y por qué el total no es la suma.
- **Informe:** qué se reutilizó del relevamiento, las fórmulas finales, los resultados de los verificadores y del banco, y el costo de IA por respuesta.
