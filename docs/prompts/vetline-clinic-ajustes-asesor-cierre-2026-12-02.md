# Vetline Clinic — Cierre del asesor (prueba en navegador, 2 dic 2026)

> Va inmediatamente después del 16c. Cierra lo que apareció al probar el asesor en Inicio. Tres correcciones chicas que juntas dejan el panel usable en cualquier pantalla.

## 1. «Preguntas sugeridas» nunca queda vacía

**Lo que pasa:** con la conversación iniciada, la rama `conversando` de `PanelAsesor.tsx` solo muestra `deLaPantalla`. En una pantalla sin preguntas propias en el catálogo, como Inicio, al desplegar «Preguntas sugeridas» no aparece nada.

**Lo que tiene que quedar:**
- La lista desplegada muestra, en este orden y sin repetir: las preguntas de la pantalla, las favoritas, las recientes y las principales de cada categoría, hasta unas 8.
- El título muestra la cantidad, «Preguntas sugeridas (8)», con su chevron, para que se lea como control.
- La vista inicial, antes de conversar, aplica el mismo respaldo: si la pantalla no tiene preguntas propias, «De esta pantalla» muestra solo «¿Qué estoy viendo aquí?» y debajo aparecen favoritas, recientes y categorías.
- **Preguntas propias para Inicio** en `agente_preguntas`, con ruta a diagnósticos que existan:
  - «¿Cómo va la clínica hoy?»
  - «¿Qué es lo más urgente hoy?»
  - «¿Cómo voy este mes contra el mismo mes del año pasado?»
  - «¿Qué clientes debería llamar esta semana?»
- **Relevamiento:** recorrer cada opción del menú y listar en el informe qué pantallas quedan sin preguntas propias. Para las principales (Agenda, Pacientes, Caja, CRM, Inventario, Finanzas) se agregan 2 o 3 cada una.

## 2. «¿Qué estoy viendo aquí?» en una pantalla sin explicación escrita

**Lo que pasa:** en Inicio responde «Todavía no tengo escrita la explicación de /inicio. Queda registrado para agregarla». Muestra la ruta cruda y no usa el respaldo del modelo que pedía el urgente.

**Lo que tiene que quedar:**
- **Explicación escrita de Inicio**, con el mismo estándar de las otras 24 y sección por sección: las cuatro tarjetas (citas de hoy, en sala de espera, cobrado hoy, vacunas por vencer), «En la clínica ahora», «El resumen de la mañana», «Stock que hay que pedir» y las demás que tenga la pantalla.
- **Explicaciones escritas** para Agenda, Pacientes (ficha y expediente), Caja, CRM e Inventario, si no las tienen. El informe lista qué pantallas quedan sin explicación.
- **Respaldo:** si una pantalla no tiene explicación escrita, la pregunta va al modelo con el contexto de la pantalla (nombre legible, pestaña, secciones visibles). Si no hay modelo o no hay crédito, se dice por qué y se ofrecen las preguntas sugeridas.
- **Nunca la ruta cruda** en una respuesta: siempre el nombre legible, «Inicio» o «Reportes › Ventas › Tendencia».

## 3. «El resumen de la mañana» muestra el markdown crudo

**Lo que pasa:** el texto que redacta la IA se ve con los asteriscos: `**Lo más urgente: …**`.

**Lo que tiene que quedar:** el texto se renderiza con el mismo componente seguro que usa el asesor para sus respuestas: negritas, listas y párrafos, sin HTML crudo. Revisar los demás lugares que muestran texto redactado por la IA (iniciativas, informes, resúmenes) y aplicar lo mismo.

## 4. Lo que apareció al probar «¿Cómo está realmente el negocio?» (16c)

1. **Markdown crudo en la lectura de la IA.** Se ven `**ACCION:**` y `**GLOSARIO:**`. Se corrige con el mismo componente del punto 3.
2. **Respuesta duplicada.** El párrafo de «ACCION» se repite completo en «Qué hacer». Cada parte de la respuesta sale una sola vez.
3. **Trato de usted, nunca voseo.** La respuesta dice «podés», «revisá», «tenías». El asesor trata de usted en toda respuesta (Costa Rica, tono de la clínica). Hay que ajustar el prompt del modelo y agregar una aserción en el banco de evaluación que rechace las formas de voseo.
4. **Recomendación que contradice sus propios datos.** Los datos dicen «0 clientes sin actividad en 12 meses», y la lectura recomienda «filtrar los pacientes sin actividad en los últimos 12 meses». La lectura solo recomienda acciones que tengan clientes detrás; si la lista sale vacía, propone la acción que corresponda (por ejemplo, los que no volvieron este año calendario) o no recomienda esa.
5. **Coherencia de la retención.** La lectura dice que en años anteriores la retención fue 100 %. Hay que revisar en la clínica de demostración si es real o un efecto del cálculo con pocos datos. Si hay muy pocos clientes en el año base, el diagnóstico lo advierte («pocos datos para medir retención») en lugar de mostrar 100 %.
6. **Forma de la respuesta.** El 16c pide primero una tabla corta por año (clientes, frecuencia, venta por cliente, retención, nuevos, venta) y después lectura, palancas, límites y métrica a seguir. Hoy sale un párrafo. Tiene que salir con esa estructura.
7. **Favorita desde la conversación.** Una pregunta del catálogo que se hizo escribiéndola, o desde la conversación, tiene que poder marcarse como favorita ahí mismo: una ☆ junto a la pregunta en el hilo, cuando corresponde a una pregunta del catálogo.

## Verificación

- **Verificador contextual:**
  - la lista desplegada no queda vacía en ninguna ruta del menú;
  - Inicio tiene preguntas propias;
  - «¿Qué estoy viendo aquí?» en Inicio da la explicación escrita;
  - en una pantalla sin explicación pasa al modelo, y sin crédito da el mensaje con su motivo;
  - ninguna respuesta contiene una ruta cruda.
- **Prueba en navegador con capturas:**
  - en Inicio, preguntar «¿Qué estoy viendo aquí?» y desplegar «Preguntas sugeridas»;
  - lo mismo en Agenda;
  - el resumen de la mañana sin asteriscos;
  - «¿Cómo está realmente el negocio?» en Análisis › Salud del negocio, con tabla por año, en usted, sin duplicados ni asteriscos, y la ☆ en el hilo.
