# Vetline Clinic — Ajustes de Reportes › Ventas y estacionalidad · 30 nov 2026

> Prompt para Claude Code. Revisión visual de Miguel sobre `/reportes/ventas-estacionalidad`. Se agrega a la cola **junto con los ajustes de Finanzas**; no cambia las demás prioridades.
> Regla de la guía: las cifras las calcula el sistema; la pantalla siempre dice contra qué compara.

## 1. Resumen — "¿Por qué cambió la venta?" y "Contra el año anterior"

- **Decir contra qué se compara.** Debajo del título de la tarjeta y en la tarjeta "Contra el año anterior" van las fechas exactas de la base y sus totales. Ejemplo: "Comparado con 1 dic 2024 – 30 nov 2025: ₡29,9 M en 1.468 transacciones (ticket ₡20.370)".
- **Base de comparación elegible:** "Mismo período del año anterior" (por defecto) o "Período inmediatamente anterior". Usa las mismas funciones `mismoPeriodoAnioAnterior` y `periodoAnterior` de `metricas/diccionario.ts` que usa Finanzas; no crees una tercera regla.
- **Sin días duplicados.** El rango por defecto va del 1 dic 2025 al 1 dic 2026, así que el 1 dic 2025 entra en los dos períodos. El rango por defecto pasa a ser los últimos 12 meses cerrados, o 365 días exactos que terminan hoy (hoy en la hora de la clínica, ver D-010). La base nunca se solapa con el período.
- Si la base no tiene ventas, el sistema lo dice y sugiere otra base en lugar de mostrar 0% o un infinito.

## 2. Estacionalidad — "Por mes del año"

- **Línea de referencia horizontal en 1,00**, rotulada "mes normal".
- **El color comunica el índice.** Arriba de 1 va un tono intenso; abajo de 1, el mismo tono más tenue o un tono contrastante. Se acaba un color distinto por mes, que no significa nada. Usa la paleta de datos del sistema (`lib/paletaDatos.ts`).
- El tooltip muestra el índice y su lectura en palabras ("+24% sobre un mes normal").

## 3. Tendencia — "Lo observado y lo desestacionalizado"

- **Colores con contraste claro.** Hoy las dos líneas, vino y café oscuro, se ven prácticamente iguales.
  - **Observado:** gris azulado medio, más delgada, porque es el dato crudo y sirve de contexto.
  - **Desestacionalizado:** un color fuerte del sistema, por ejemplo azul intenso o el primario, más gruesa, porque es la línea que se lee.
  - Si la paleta no tiene ese par, usa azul y rojo/naranja. Verifica contraste suficiente en modo claro y oscuro y que se distingan con daltonismo (no rojo contra verde).
  - Además del color, distinguir por estilo: Observado punteada o con puntos, Desestacionalizado sólida.
- **Eje vertical sin cifras cortadas.** Hoy se lee "600 000" y "950 000" donde va ₡2.600.000 y ₡1.950.000. Usa formato compacto (₡2,6 M, ₡1,95 M) o deja margen suficiente.
- **Verificar la coherencia con el Resumen.** El Resumen dice -24,7% contra el año anterior, pero la línea desestacionalizada se ve casi plana y todas las líneas "oscilan". Revisa con los datos demo si:
  - la caída ocurrió antes de la ventana graficada, y entonces la gráfica debe poder ampliarse a 24 o 48 meses; o
  - hay un error en alguno de los dos cálculos.

  Deja anotado en la bitácora cuál de las dos fue, con las cifras. La pestaña Proyección sugiere la primera opción: la venta estuvo más alta en 2024 y la primera mitad de 2025, y bajó desde jul 25.

- **El mes en curso no se grafica como completo.** Hoy diciembre 2026, con dos días, cae a ₡0 y parece un desplome. El mes incompleto queda fuera de la línea, o se dibuja punteado con la etiqueta «parcial, al día X»; nunca como un mes cerrado. Lo mismo en las demás gráficas mensuales de la sección (§4).

## 3b. Proyección — "Lo real y lo proyectado"

- **Defecto: el valor "más probable" queda fuera de su propio rango.** La tarjeta dice "Lo más probable · dic 26: ₡1.783.644" y "Rango del 80%: ₡1.852.505 – ₡2.048.003". El valor central siempre tiene que estar dentro del rango. Revisa si las tarjetas toman meses distintos (por ejemplo, el valor de dic 26 y el rango de otro mes) o si el rango se calcula sobre otra serie. Agrega una prueba que lo garantice para cada mes proyectado.
- **El rango parece demasiado estrecho para el error del modelo.** El rango del 80% de dic 26 es ±5% alrededor de su centro, pero el error de validación es 9,7% en promedio. Con ese error, un rango del 80% bien calibrado andaría por ±15%. El rango debe salir de los errores reales del backtesting (cuantiles de los errores fuera de muestra, ampliados según el horizonte) y no solo de la fórmula del modelo. Agrega una prueba de calibración: en el backtesting, alrededor del 80% de los meses reales cae dentro del rango del 80% y alrededor del 95% dentro del de 95%. Muestra ese porcentaje de cobertura junto al error.
- **El mes en ₡0 (ago 24) distorsiona el modelo.** Un mes sin ventas registradas en una clínica abierta es un hueco de datos, no una venta de cero. Detéctalo y trátalo como dato faltante: se excluye o se interpola para ajustar el modelo y se marca en la gráfica como "sin datos". Avisa en pantalla cuántos meses se trataron así.
- **Eje vertical sin cifras cortadas** (hoy dice "200 000", "400 000"…): usa formato compacto (₡3,2 M), igual que en el §3.
- **Colores de la leyenda.** Real, Más probable, Rango 80% y Rango 95% se ven del mismo color oscuro.
  - Real: el mismo color fuerte que el Desestacionalizado del §3.
  - Más probable: el mismo tono, en trazos.
  - Rango 80%: franja de ese tono con transparencia media.
  - Rango 95%: la misma franja con más transparencia.
- **Tarjetas en palabras.** "Error en validación 9,7%" lleva una nota corta: "En los meses de prueba, la proyección se desvió en promedio 9,7% de lo real". "Método elegido" explica en una línea por qué ese método.

## 3c. Calendario de picos — confirmar y agregar fechas sin salir

El aviso "12 fecha(s) por confirmar… confírmelas o corríjalas en Administración › Calendario de eventos" no da forma de hacerlo desde aquí. El usuario lo busca en la misma pantalla y no lo encuentra.

- El aviso lleva un botón **"Revisar las 12 fechas"** que abre un panel lateral **en la misma pantalla**. El panel reutiliza `PanelCalendarioEventos`: lista de fechas por confirmar, con **Confirmar**, **Corregir** (fecha de inicio y de fin) y **Agregar un evento de la clínica** (nombre, fechas, tipo: feriado, vacaciones escolares, temporada, campaña propia, cierre de la clínica u otro).
- Botón **"Confirmar todas"** para las que están bien, con una confirmación previa que dice cuántas se confirman.
- Al guardar, el calendario de picos y la proyección se recalculan y el aviso se actualiza ("3 por confirmar") o desaparece.
- El texto del aviso en Administración es un **enlace directo** a la pestaña Calendario de eventos.
- Sin el permiso `calendario_eventos.editar`, el botón no aparece y el aviso dice quién puede hacerlo ("La dirección de la clínica puede confirmarlas"), en lugar de mandar a una pantalla donde no podrá editar.
- Revisa que el rol con el que entra Miguel (`admin_clinica`) tenga el permiso efectivo, también en la sesión activa.

## 4. Revisión de las demás gráficas de la sección

Aplica el mismo criterio a Día y hora, Proyección y Calendario de picos:
- toda serie distinguible por color y estilo;
- ejes sin cortes;
- referencia visible cuando hay un "normal".

## Verificación y entrega

- Pruebas:
  - fechas de la base sin solape;
  - cambio de base de comparación;
  - lectura de la base en la tarjeta;
  - formato compacto del eje.
- Capturas antes y después en la bitácora.
- Manual de Ventas y estacionalidad actualizado.
- Un commit por sección; nada a producción ni a `main`.
