# Backlog — anotado, fuera de la cola

> Lo que surge mientras la cola corre. No se ejecuta hasta que Miguel lo priorice. Lo urgente se marca como urgente.

## 2026-12-02 · Asesor en Inicio (prueba en navegador)

1. **«¿Qué estoy viendo aquí?» en una pantalla sin explicación escrita.** En `/inicio` responde «Todavía no tengo escrita la explicación de /inicio. Queda registrado para agregarla».
   - Muestra la ruta cruda, cuando el urgente pedía siempre el nombre legible.
   - No pasa al modelo con el contexto de la pantalla, que era el respaldo pedido.
   - Hay que escribir la explicación de Inicio y revisar qué otras pantallas del menú no tienen la suya.
2. **Sugerencias plegadas después de la primera pregunta.** Se pliegan detrás de «Preguntas sugeridas» y quedan cerradas por defecto. Así lo pidió el 16b §7, pero en la prueba parecieron desaparecidas. Opciones: dejar visibles las 3 o 4 tarjetas principales, o que el plegado sea más evidente.
3. **«El resumen de la mañana» muestra el markdown crudo.** Se ven los asteriscos: `**Lo más urgente: …**`. El texto de la IA no se renderiza.
4. **«En consulta · 113 h 42 min».** Hay pacientes de demostración que llevan días «en consulta». Revisar si la demo debería cerrar esas atenciones o si la tarjeta debería marcar las atenciones abiertas demasiado tiempo.
