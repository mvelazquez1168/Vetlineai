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

## 3. "Por qué cambió el margen": la mezcla en ₡0

- La columna **Por mezcla** da ₡0 en todas las líneas. En líneas con muchos ítems (cirugía, farmacia, consulta) la mezcla casi nunca es cero: verifica que la descomposición se calcule a **nivel de ítem** dentro de cada línea (volumen y margen unitario por producto o servicio; la mezcla como el efecto de cambiar la proporción entre ellos), no con la línea como si fuera un solo ítem. Prueba con datos sembrados donde la mezcla sea conocida y distinta de cero.
- Marca las líneas cuyo margen unitario está afectado por ítems sin costo ("margen unitario parcial: N ítems sin costo"), para que no se lea como una mejora real.

## 4. Lectura para quien no es experto

Las notas y los títulos son correctos pero técnicos ("margen de contribución", "criterio del reparto", "costo real con tiempo"). Cada sección de Finanzas lleva el ícono **"¿Qué significa?"** (ver `vetline-clinic-16b-ampliacion-preguntas-contextuales.md`) o, si esa ampliación aún no está, una explicación breve desplegable con un ejemplo de la clínica.

## Verificación y entrega

- Pruebas de las secciones 1, 2 y 3; capturas en la bitácora; manual de Resultados y rentabilidad actualizado.
- Nada a producción ni a `main`.
