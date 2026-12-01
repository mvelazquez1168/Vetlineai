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

## 7. Rediseño del panel del asesor (se hace junto con esta ampliación)

Revisión de Miguel en el navegador (1 dic 2026): el panel es una lista blanca con muchas preguntas, todas con el mismo peso, y una caja de diálogo angosta al pie. Parece un menú de preguntas, no una conversación. Se rediseña aquí para que el ícono «¿Qué significa?» (§3) ya abra el panel nuevo.

**Antes de tocar nada, releva y anota en la bitácora** qué hace hoy el panel:
- componentes y archivos (`PanelAsesor.tsx` y los que use) y su ancho actual;
- cómo se eligen las preguntas «De esta pantalla» y cuántas hay por pantalla;
- dónde vive el catálogo de preguntas predefinidas, cuántas son, sus categorías y qué datos lleva cada una (ruta directa, selectores, seguimientos);
- qué hacen hoy las dos cajas («Buscar una pregunta» y «Escriba su pregunta»);
- los selectores (período, línea, producto) y cómo se muestran;
- los bloques de la respuesta (hallazgo, por qué, qué hacer, lista, medición, acciones, glosario, supuestos) y cómo se dibujan las tablas largas;
- si se guarda historial, recientes o favoritas;
- los accesos: tecla D, botón de la barra, menú y resumen de Inicio.

**Nada de lo que hoy existe se pierde.** Toda función relevada tiene su lugar en el panel nuevo; la bitácora lleva la tabla de equivalencias.

**El panel nuevo:**

1. **Una sola caja, arriba y grande.** Se fusionan «Buscar una pregunta» y «Escriba su pregunta» en una caja de varias líneas. Al escribir aparecen como sugerencias las preguntas del catálogo que coinciden (autocompletar). Si ninguna coincide, se envía como pregunta libre. Enter envía y Shift+Enter hace salto de línea.
2. **Pocas sugerencias, bien elegidas.** De la pantalla actual se muestran solo **3 o 4 preguntas**, como tarjetas con el color del módulo e ícono (regla «Todo lleva color»). Debajo va «Ver más preguntas».
3. **Categorías en vez de una lista corrida.** Ventas, Inventario, Clientes, Finanzas, Agenda, Fidelización, etc., como fichas de color. Al tocar una, se despliegan sus preguntas. Encima van **Recientes** (las últimas preguntas de ese usuario) y **Favoritas** (marcadas con una estrella), persistidas por usuario.
4. **Fondo tenue y tarjetas.** El panel lleva un fondo suave de la paleta, distinto del de la pantalla, con las preguntas y las respuestas en tarjetas. Contraste AA en claro y oscuro.
5. **Más ancho, y con modo amplio.** Por defecto ocupa alrededor de un tercio de la pantalla (mínimo cómodo para tablas). Un botón **Expandir** lo lleva a casi toda la pantalla para respuestas largas o conversaciones, y otro lo regresa. El ancho elegido se recuerda.
6. **Al conversar, las sugerencias se retiran.** Tras la primera pregunta, la lista se colapsa en una fila de fichas («Preguntas sugeridas ▾»). El espacio queda para la conversación, con las 2 o 3 preguntas de seguimiento como fichas debajo de cada respuesta. Un botón **Nueva conversación** vuelve al inicio.
7. **La nota «las cifras las calcula el sistema»** queda como una línea pequeña con ícono de información, con el texto completo al pasar el cursor, no como párrafo fijo.
8. **El contexto de pantalla se ve.** Cuando el panel se abre desde «¿Qué significa?» o con contexto (§1), arriba hay una ficha que dice sobre qué está («Finanzas › Rentabilidad · Matriz · nov 2026»), y se puede quitar.
9. **Accesos:** se mantienen la tecla D, el botón de la barra, el menú y el resumen de Inicio, y se suma el ícono «¿Qué significa?» del §3.

## Verificación y entrega

- Agrega al banco de evaluación al menos **10 preguntas contextuales** (la matriz, la descomposición del margen, el reparto de gastos generales, el índice estacional, la proyección con rango, la retención, el NPS, la voz del cliente, la bandeja del día, lo que debería haber en caja), cada una con su pantalla de origen; el banco verifica que las cifras coincidan con la pantalla y que no aparezca ninguna cifra sin fuente.
- Pruebas: el contexto llega al asesor; el panel nuevo conserva cada función relevada (tabla de equivalencias); la caja única sugiere preguntas al escribir y envía preguntas libres; recientes y favoritas persisten; el modo expandido funciona; las sugerencias se colapsan al conversar; pruebas de pantalla, no solo de API; el ícono abre la pregunta correcta; una pregunta sin cobertura devuelve sugerencias y no un error.
- Manual del asesor actualizado.
- Un commit por sección; nada a producción ni a `main`.
