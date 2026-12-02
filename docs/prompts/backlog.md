# Backlog — anotado, fuera de la cola

> Lo que surge mientras la cola corre. No se ejecuta hasta que Miguel lo priorice. Lo urgente se marca como urgente.

## 2026-12-02 · Asesor en Inicio (prueba en navegador)

> Los puntos 1 a 3 pasaron a `vetline-clinic-ajustes-asesor-cierre-2026-12-02.md`, que va después del 16c. Queda en backlog solo el punto 4.

1. **«¿Qué estoy viendo aquí?» en una pantalla sin explicación escrita.** En `/inicio` responde «Todavía no tengo escrita la explicación de /inicio. Queda registrado para agregarla».
   - Muestra la ruta cruda, cuando el urgente pedía siempre el nombre legible.
   - No pasa al modelo con el contexto de la pantalla, que era el respaldo pedido.
   - Hay que escribir la explicación de Inicio y revisar qué otras pantallas del menú no tienen la suya.
2. **Al conversar, «Preguntas sugeridas» queda vacía.**
   - Con la conversación iniciada, el panel solo muestra `deLaPantalla` (`PanelAsesor.tsx`, rama `conversando`). Si la pantalla no tiene preguntas propias en el catálogo, como Inicio, al desplegar no aparece nada.
   - Corrección: que la lista desplegada muestre siempre algo. Primero las de la pantalla; si no hay, las favoritas, las recientes y las principales por categoría.
   - Inicio necesita preguntas propias: «¿Cómo va la clínica hoy?», «¿Qué es lo más urgente?», «¿Cómo voy este mes contra el pasado?».
   - El título plegado tiene que verse como un control: que muestre la cantidad, por ejemplo «Preguntas sugeridas (6)».
3. **«El resumen de la mañana» muestra el markdown crudo.** Se ven los asteriscos: `**Lo más urgente: …**`. El texto de la IA no se renderiza.
4. **«En consulta · 113 h 42 min».** Hay pacientes de demostración que llevan días «en consulta». Revisar si la demo debería cerrar esas atenciones o si la tarjeta debería marcar las atenciones abiertas demasiado tiempo.

## 16c restante, para enero

El 16c quedó cerrado con A, B y C (`d006f9f`). Lo construido está verificado por cadena y build;
lo que falta es **la pasada visual**, que Miguel decidió no bloquear:

- **Reportes › Análisis › Salud del negocio** — leer la tabla por período, cambiar un supuesto y
  ver recalcular, abrir las dos listas (clientes perdidos y de una sola visita), comprobar que el
  aviso de cambios sin guardar aparece al salir con un supuesto a medio escribir.
- **Las cinco preguntas del asesor** (migración 222) — que aparezcan en «De esta pantalla» estando
  en `/reportes/analisis` y que el botón «ver de dónde sale» caiga en la pestaña correcta.
- **El manual** `docs/ayuda/salud-del-negocio.md` — ya escrito y en el índice; falta leerlo contra
  la pantalla real para que no prometa un botón que no está donde dice.

Queda además una decisión de producto, no de código: **qué fuente se cita como referente del
sector** para la retención. `referentes_sector` está creada y vacía a propósito.
