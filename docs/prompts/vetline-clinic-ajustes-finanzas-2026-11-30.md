# Vetline Clinic — Ajustes de Finanzas (revisión del 30 de noviembre por la noche)

> Prompt para Claude Code. Hallazgos de mi revisión de Finanzas › Resultados y rentabilidad (10b). **Se agrega al final de la cola vigente; no cambia las prioridades actuales.**
> Rige la guía rectora. Releva antes de cambiar; un commit por sección.

## 1. Comparaciones de período

Hoy el período anterior se calcula siempre por cantidad de días (`periodoAnterior` en `metricas/diccionario.ts`): "este mes" (1–30 nov) se compara contra 2–31 oct, no contra octubre completo.

- Cuando el período elegido es un **mes, trimestre o año calendario completo**, se compara contra el **mes, trimestre o año calendario anterior completo**. El cálculo por días queda solo para rangos libres (por ejemplo, 46 días).
- En la pantalla, cada comparación muestra las **fechas exactas** del período comparado ("vs. 1–31 oct 2026").
- Cuando el período elegido no tiene ventas, la pantalla lo dice y **sugiere otro período** ("No hubo ventas en este período. Ver el mes anterior"), en vez de dejar todo en cero.
- Pruebas para mes, trimestre, año y rango libre.

## 2. Tablas de rentabilidad: títulos, período y lectura

- **Título y período en cada tabla.** La tabla de rentabilidad por ítem (Ítem, Tipo, Línea, Volumen, Precio promedio, Costo unitario, Margen unitario, Margen total, Costo real con tiempo) no tiene título: no se entiende que son los productos y servicios vendidos en el período. Cada tabla y cada gráfico de Finanzas lleva **título y subtítulo con el período** (por ejemplo, "Rentabilidad por producto y servicio · vendidos del 1 al 30 de noviembre de 2026"), y una línea que diga cómo leerla.
- **Encabezado fijo:** los títulos de las columnas quedan fijos al desplazarse por la tabla, y la tabla se ajusta al ancho (la última columna no se corta).
- **Orden por columna**, con el margen total de menor a mayor disponible con un clic.
- **Vendido por debajo del costo:** un ítem con margen unitario negativo (por ejemplo, "LÁMINAS PORTA OBJETOS (UNIDAD)": precio ₡100, costo ₡491) se marca en rojo y entra como alerta a Calidad de datos y al resumen de la mañana, con la sugerencia de revisar unidad de medida, costo o precio.

### Rentabilidad por cliente

- La tabla **Rentabilidad por cliente** se muestra **ordenada de mayor a menor por margen del período** por defecto, y se puede reordenar por cualquier columna (ingresos, margen %, margen acumulado).
- **Hoy el orden está roto:** "Javier Obando" con ₡9 000 aparece antes que "Patricia Zúñiga" con ₡85 043. Parece un orden **como texto** ("9…" va después de "8…"), no como número. Corrige el orden numérico en el componente común de tabla para todas las columnas de montos, porcentajes y fechas del sistema, y agrega una prueba.
- **Cliente cancelado con reembolso:** "Demo 15b · Cancelado con reembolso" figura con ₡90 000 de ingresos y margen del período. Una venta cancelada con reembolso no debe contar como ingreso ni como margen (en esta tabla, en el estado de resultados y en el valor de vida del CRM). Revísalo junto con la cuenta #2694 que aparece abierta en la caja (paquete de la noche, §4).

### Presupuesto: la meta general no se puede guardar (defecto)

En Finanzas › Presupuesto › Cargar un presupuesto, se escribe una meta anual para toda la clínica (₡150 000 000), se pulsa **Repartir** y el sistema la reparte bien entre los doce meses según el índice estacional (12 filas con línea «general»). Al pulsar **Guardar** aparece: **"La línea de negocio «general» no existe."**

- La propia pantalla ofrece «general» como "toda la clínica" (en el repartidor y en las instrucciones de pegar desde Excel), pero el backend lo rechaza porque lo busca como una línea de negocio. Hay dos definiciones distintas de lo mismo.
- El presupuesto debe aceptar metas **generales** (de toda la clínica) y metas **por línea**, en la misma carga, y el "presupuesto contra real" compara la general contra el total y cada línea contra la suya.
- Los mensajes de error se escriben para quien usa la pantalla: nunca nombres internos entre comillas. Si algo no se puede guardar, dice qué fila, qué valor y qué hacer.
- El aviso de error tapa parte del botón **Guardar**: los avisos no se ubican encima de las acciones principales (regla de la guía para los avisos).
- Prueba: guardar una meta general repartida, una por línea y una mezcla de ambas.
- **Repartir también por línea de negocio.** El repartidor ofrece tres modos:
  1. **Meta general por meses** (lo de hoy): un monto anual para toda la clínica, repartido entre los meses según el índice estacional del total.
  2. **Meta general por línea y por mes:** el monto anual se reparte primero **entre las líneas de negocio según su participación** en los últimos 12 meses (editable antes de guardar: por ejemplo, subir grooming y bajar farmacia) y luego cada línea **entre los meses según su propio índice estacional** (el grooming pesa más en diciembre, los antiparasitarios en época lluviosa).
  3. **Meta anual por línea:** se escribe un monto anual para cada línea y cada una se reparte entre los meses con su propio índice estacional.
  - Atajo de crecimiento: "lo real de los últimos 12 meses **más X %**", general o por línea, como punto de partida.
  - Vista previa en una tabla línea × mes con totales por fila y columna, editable celda por celda antes de guardar; los totales siempre cuadran con la meta.
  - Si una línea no tiene historia suficiente para su índice estacional, se reparte en partes iguales y se indica.
- **Plantilla descargable** junto a "O pegarlo desde Excel": un botón **Descargar plantilla** que baja un Excel (.xlsx) listo para llenar, con:
  - las columnas mes, línea, tipo y monto, con sus encabezados;
  - las filas ya armadas para los 12 meses, con «general» y **las líneas de negocio reales de la clínica** (consulta, grooming, cirugía…) y los tipos ingreso y gasto, de modo que solo haya que escribir los montos;
  - listas desplegables en las columnas línea y tipo, para que no se escriban valores que el sistema no reconoce;
  - opcionalmente, una columna de referencia con lo real del mismo mes del año anterior, para orientarse;
  - una hoja de instrucciones breve.
- Además de pegar, se puede **subir el archivo** de la plantilla llena directamente (arrastrar y soltar o elegir el archivo), sin pasar por "Guardar como CSV". Antes de guardar, muestra la vista previa con las filas leídas y marca las que tienen errores, diciendo qué corregir.
- Prueba: descargar la plantilla, llenarla, subirla y guardar; y un archivo con una línea inexistente que se rechaza con un mensaje claro por fila.

### Simulador: la cuenta completa y de dónde salen los costos fijos

- **Cascada visible:** el simulador muestra, para la base y para el escenario, uno al lado del otro: ingresos → costos variables → margen de contribución → costos fijos → resultado operativo. Hoy solo muestra ingresos y resultado, y la diferencia entre ambos no se entiende.
- **Origen de los costos fijos:** hoy son la suma de todos los gastos registrados en Finanzas (`fin_gastos` con estado real) en el período. Eso tiene dos problemas: (1) cuenta como fijo cualquier gasto, aunque sea variable; (2) si la planilla, el alquiler o los servicios no están registrados como gastos, no aparecen (la demostración da ₡44 450 de costos fijos en un mes).
  - Cada gasto y cada categoría de gasto se marca como **fijo** o **variable** (con un valor por defecto por categoría: alquiler, planilla, servicios públicos, seguros → fijo; compras de insumos no inventariables → variable). Solo los fijos entran como costos fijos; los variables se suman a los costos variables.
  - Los **gastos recurrentes** de Finanzas (alquiler, planilla, servicios) entran aunque en el período todavía no se hayan registrado, con su monto mensual, marcados como "previsto".
  - La tarjeta de costos fijos muestra el **desglose** al tocarla (por categoría, con enlace a los gastos) y avisa si faltan categorías habituales sin ningún gasto en el período ("No hay gastos de planilla ni de alquiler registrados: el resultado puede estar sobrestimado").
- Los avisos de error se cierran al cambiar de pestaña o de pantalla (el de "«general» no existe" del presupuesto quedó visible en el simulador).

## 3. "Por qué cambió el margen": la mezcla en ₡0

- La columna **Por mezcla** da ₡0 en todas las líneas. En líneas con muchos ítems (cirugía, farmacia, consulta) la mezcla casi nunca es cero: verifica que la descomposición se calcule a **nivel de ítem** dentro de cada línea (volumen y margen unitario por producto o servicio; la mezcla como el efecto de cambiar la proporción entre ellos), no con la línea como si fuera un solo ítem. Prueba con datos sembrados donde la mezcla sea conocida y distinta de cero.
- Marca las líneas cuyo margen unitario está afectado por ítems sin costo ("margen unitario parcial: N ítems sin costo"), para que no se lea como una mejora real.

## 4. Lectura para quien no es experto

Las notas y los títulos son correctos pero técnicos ("margen de contribución", "criterio del reparto", "costo real con tiempo"). Cada sección de Finanzas lleva el ícono **"¿Qué significa?"** (ver `vetline-clinic-16b-ampliacion-preguntas-contextuales.md`) o, si esa ampliación aún no está, una explicación breve desplegable con un ejemplo de la clínica.

## Verificación y entrega

- Pruebas de las secciones 1, 2 y 3; capturas en la bitácora; manual de Resultados y rentabilidad actualizado.
- Nada a producción ni a `main`.
