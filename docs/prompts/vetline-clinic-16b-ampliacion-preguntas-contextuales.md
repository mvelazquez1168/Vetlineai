# Vetline Clinic — 16b · Ampliación: preguntas contextuales sobre la pantalla

> Prompt para Claude Code. Ampliación del asesor de gestión (`vetline-clinic-16-agente-gestion.md`). **Se agrega al final de la cola vigente; no cambia las prioridades actuales.**
> Rige la guía rectora y el documento de pilares: las cifras las calcula el sistema, nunca el modelo ("sin dato no hay recomendación").

## Por qué existe

Estando en Finanzas › Rentabilidad, frente a la matriz de volumen y margen, la pregunta "¿puedes explicarme la interpretación de la matriz de volumen y margen?" recibe una respuesta en rojo: "Eso todavía no está entre las preguntas que puedo contestar". Justo en ese momento —una persona mirando un concepto que no conoce— es cuando el asesor más sirve. La dirección de una clínica no es experta en finanzas: el asesor tiene que poder explicar **lo que está en pantalla, con los números que está viendo**.

## 1. El asesor sabe dónde está

El panel del asesor recibe el **contexto de la pantalla**: ruta, pestaña, período, filtros aplicados y los identificadores de lo que el usuario tiene a la vista (por ejemplo, la línea o el ítem seleccionado). Lo usa para interpretar la pregunta y para elegir qué datos traer.

## 2. Explicaciones por sección (contenido escrito, no generado)

- Un **catálogo de explicaciones** para cada sección de cada pantalla de gestión: dashboards, Resultados y rentabilidad (estado de resultados, reparto de gastos generales, matriz de volumen y margen, "Por qué cambió el margen", simulador, flujo, presupuesto, IVA), Ventas y estacionalidad, Análisis, CRM, Fidelización y Caja.
- Cada explicación dice: **qué es**, **cómo se lee**, **qué decisiones permite** y **un ejemplo**. Es contenido escrito y versionado (en el repo o en la base), no generado por el modelo. Reutiliza los manuales de `docs/ayuda/`.
- La respuesta del asesor **combina esa explicación con los valores actuales de la pantalla**, obtenidos del mismo diagnóstico o endpoint que la dibuja. Ejemplo: "La matriz clasifica cada producto y servicio por volumen y margen por unidad, con cortes en la mediana (2,5 unidades y ₡341). Usted tiene 7 estrellas —la principal es la castración de perro—, 4 caballos de batalla, 4 enigmas y 7 perros. Lo primero que conviene revisar son los caballos de batalla: una mejora pequeña de precio o costo rinde mucho por la cantidad."
- Las explicaciones siguen la forma de respuesta del asesor cuando corresponde (hallazgo, por qué, qué hacer, lista, medición) y terminan con 2 o 3 preguntas siguientes pulsables.

## 3. Ícono "¿Qué significa?"

En cada tarjeta, gráfico y tabla de esas pantallas, un ícono discreto **"¿Qué significa?"** que abre el asesor con la pregunta y el contexto ya cargados. Sin escribir nada.

## 4. Preguntas conceptuales libres

- El modelo puede explicar con sus palabras conceptos de gestión (margen de contribución, punto de equilibrio, rotación, índice estacional, NPS, retención, ticket promedio…), usando el glosario y, cuando hay, el ejemplo con datos de la clínica.
- **Las cifras solo salen del sistema.** Si la pregunta pide un número que ninguna herramienta da, lo dice y ofrece lo más cercano que sí puede calcular.

## 5. Cuando no puede responder

Nunca un mensaje de error en rojo. Responde: "Todavía no tengo esa pregunta. Estas se le parecen:" con las **3 preguntas predefinidas más cercanas** para pulsar, y registra la pregunta como hoy (las no cubiertas alimentan el catálogo).

## 6. Nombres de la matriz de volumen y margen

En Finanzas › Rentabilidad › Matriz de volumen y margen, usa los nombres clásicos de la ingeniería de menú, cada uno con su explicación y su acción sugerida:

| Cuadrante | Explicación | Acción sugerida |
|---|---|---|
| **Estrella** | Se vende mucho y deja buen margen | Cuidarlo: disponibilidad, no descontarlo |
| **Caballo de batalla** | Se vende mucho, deja poco | Revisar precio o costo |
| **Enigma** | Deja buen margen, se vende poco | Promoverlo: campañas, recomendarlo en consulta |
| **Perro** | Se vende poco y deja poco | Evaluar si se mantiene en catálogo e inventario |

Actualiza el manual y las explicaciones del asesor con esos nombres.

## Verificación y entrega

- Agrega al banco de evaluación al menos **10 preguntas contextuales** (la matriz, la descomposición del margen, el reparto de gastos generales, el índice estacional, la proyección con rango, la retención, el NPS, la voz del cliente, la bandeja del día, lo que debería haber en caja), cada una con su pantalla de origen; el banco verifica que las cifras coincidan con la pantalla y que no aparezca ninguna cifra sin fuente.
- Pruebas: el contexto llega al asesor; el ícono abre la pregunta correcta; una pregunta sin cobertura devuelve sugerencias y no un error.
- Manual del asesor actualizado.
- Un commit por sección; nada a producción ni a `main`.
