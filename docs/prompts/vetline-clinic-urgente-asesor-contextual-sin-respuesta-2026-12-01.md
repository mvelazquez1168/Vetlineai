# Vetline Clinic — Urgente · El asesor contextual no responde a "explícame esta pantalla"

> Defecto del 16b recién cerrado. Se corrige antes de seguir con el 16c, o en paralelo si el relevamiento del 16c ya está corriendo.

## Lo que pasó (prueba en navegador, 1 dic 2026)

- **Pantalla:** Reportes › Ventas, pestaña **Tendencia** (`/reportes/ventas-estacionalidad?tab=tendencia`), con el panel del asesor abierto a un tercio.
- **Pregunta:** «explicame en lenguaje sencillo no tecnico la informacion de la pantalla».
- **Resultado:** ninguno. No hubo respuesta, ni error, ni aviso.

Lo que se vio en pantalla:
1. El aviso de contexto dice «Sobre: /reportes/ventas-estacionalidad». Muestra la ruta cruda y sin la pestaña, así que el asesor no sabe que la persona está en Tendencia.
2. La ruta sin modelo exige verbo + nombre de sección. "La información de la pantalla" no nombra ninguna sección, por lo que no hubo coincidencia y, aparentemente, tampoco se pasó al modelo.
3. Las sugerencias de la pantalla son preguntas de datos. Ninguna es "¿Qué estoy viendo aquí?", que es justamente lo que se busca al abrir el panel en una pantalla de reportes.

## Lo que tiene que quedar

**Primero, el diagnóstico de este caso.** Con los logs de esta petición, decir qué camino tomó (ruta contextual, catálogo o modelo), por qué terminó vacío y si el frontend recibió algo. El informe lo cuenta en dos o tres frases.

1. **El contexto incluye la pestaña y el nombre legible.** `ctx` lleva la ruta, la pestaña (`tab`) y el nombre que ve la persona («Reportes › Ventas › Tendencia»). El aviso muestra el nombre legible, nunca la ruta.
2. **"Explícame esta pantalla" es un caso propio de la ruta sin modelo.** Las frases que se refieren a la pantalla, sin nombrar una sección, explican la **pestaña activa**. Ejemplos: "explícame esta pantalla", "qué estoy viendo", "la información de la pantalla", "qué significa esto", "en lenguaje sencillo". Si la pestaña tiene varias secciones (por ejemplo, el gráfico desestacionalizado y la tabla "Qué crece y qué cae"), la respuesta las recorre en orden, en lenguaje simple, y ofrece profundizar en cada una.
3. **Tolerancia a escritura real.** Se reconocen sin tildes y con errores comunes: explicame, tecnico, informacion, q significa.
4. **Nunca una respuesta vacía.** Si la ruta sin modelo no coincide, la pregunta va al modelo con el contexto de la pantalla. Si el modelo no está disponible o no hay crédito, el panel lo dice ("No pude responder con IA porque…") y ofrece como tarjetas las explicaciones escritas de las secciones de esa pestaña. Es la regla de la guía rectora: un error dice qué pasó.
5. **Sugerencias de la pantalla.** La primera tarjeta de "De esta pantalla" es siempre «¿Qué estoy viendo aquí?», que dispara el caso 2 para la pestaña activa.
6. **El panel no tapa la pantalla.** A un tercio, hoy se monta encima del contenido: corta el subtítulo del gráfico, la leyenda y la tabla. El contenido tiene que reacomodarse al ancho que queda. En modo expandido, el panel puede cubrir.
7. **Eje del gráfico de Tendencia cortado.** Las etiquetas del eje Y pierden los dígitos de la izquierda: se ve «600 000, 950 000, 300 000, 650 000» donde deberían verse 2 600 000, 1 950 000, 1 300 000 y 650 000. Hay que darles el ancho necesario o usar un formato corto («₡2,6 M»). Revisar los demás gráficos de Reportes con el mismo componente.

## Verificación

- **Se suman al verificador contextual:**
  - las cinco frases del punto 2, en Tendencia, Estacionalidad y la matriz de volumen y margen;
  - las variantes sin tilde del punto 3;
  - el caso sin crédito, que debe dar un mensaje con tarjetas y no una respuesta vacía;
  - que el contexto incluya la pestaña.
- **Aserción nueva:** ninguna pregunta deja el panel sin respuesta. Siempre hay una respuesta, un error con su motivo o tarjetas.
- **Prueba en navegador de los tres puntos que quedaron pendientes del 16b:**
  - el panel a un tercio con una tabla de cinco columnas;
  - el modo expandido;
  - el contraste en tema oscuro.
  
  Más esta misma pregunta en Tendencia, con captura.
