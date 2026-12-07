---
id: asesor
titulo: Asesor de gestión
icono: agente
resumen: Preguntarle a la clínica en castellano, y que conteste con sus propios datos y la tabla de dónde salieron.
bajada: El asesor contesta con números de su clínica, muestra de dónde salen, avisa cuándo el dato está flojo y deja la recomendación anotada para medirla después.
origen: sistema
modulo: expediente
---

## Para qué sirve

Las pantallas de gestión contestan preguntas que alguien ya previó. El **asesor** contesta las
que se le ocurren a usted, escritas como las diría: «¿por qué bajaron las ventas este mes?», «¿qué
clientes no han vuelto?», «¿cuánto trabajo se hizo y no se cobró?».

Lo que lo distingue de un chat cualquiera está escrito debajo del cuadro de texto: **«Las cifras
las calcula el sistema»**. La IA no suma: consulta, y después lee.

**Quién lo usa.** Quien tenga el permiso de usar el asesor —por omisión, la dirección y la
administración—.

:::importante
**Cada pregunta consume [crédito de IA](cap:plan#el-credito-de-ia) de la clínica**, igual que un
caso clínico. En el consumo del período aparece como **operativo**, junto con el resumen del día
y el panel **Preguntar…**.
:::

## Antes de empezar

:::antes
- Movimiento cargado: el asesor contesta con **los datos de su clínica**, no con generalidades.
- Los **costos** de productos y servicios. Sin ellos, el asesor contesta igual **pero avisa que el
  [[margen]] está sobrevaluado**.
- El permiso de usar el asesor.
:::

## Dónde está

{{captura asesor-panel | El asesor abierto sobre **Reportes**: no saca al usuario de su pantalla.}}

{{partes
1. **El cuadro de preguntar**, con «Las cifras las calcula el sistema» debajo.
2. **De esta pantalla**: preguntas pensadas para lo que está mirando.
3. **Qué significa cada cosa de esta pantalla**: para entender un número antes de preguntarle
   nada.
4. **Recientes**: las últimas preguntas de la clínica.
}}

Se abre con el botón **Asesor** de la barra de arriba, desde cualquier pantalla, y **no saca al
usuario de donde está**. También está en el menú, en **Inteligencia › Asesor de gestión**.

:::consejo
Las preguntas sugeridas **cambian según la pantalla** y según la pestaña: en el tablero propone
unas, en rentabilidad otras. Es la diferencia entre «hágame una pregunta» y «estas son las cuatro
que se suelen hacer acá».
:::

## Preguntar

{{captura asesor-respuesta | Una respuesta real: la frase, la tabla con **Ver de dónde sale**, y la lectura de la IA.}}

:::pasos
1. Abra el asesor.
2. Escriba la pregunta, o toque una **sugerida**.
3. **Preguntar**.
4. Lea la respuesta de arriba hacia abajo: **la frase**, **la tabla** y **la lectura**.
:::

Una respuesta real tiene cuatro partes, y vale la pena saber cuál es cuál:

| Parte | Qué es | Quién la hace |
|---|---|---|
| **La frase** | «Grooming deja el mayor margen (₡88 000, 100 %) y Farmacia el menor (₡754)» | El sistema |
| **La tabla** | Las filas exactas, con **Ver de dónde sale** | El sistema |
| **Lectura de la IA** | Qué significa y **qué hacer** | La IA, sobre esa tabla |
| **La salvedad** | «Hay cargos sin costo cargado: el margen de esas filas está sobrevaluado» | El sistema |

:::importante
**La IA no inventa los números: los lee.** La tabla la calculó el sistema con las mismas consultas
que usan las pantallas de gestión, y **Ver de dónde sale** muestra cómo. Si la IA se equivoca, se
equivoca interpretando algo que usted puede comprobar renglón por renglón.
:::

En el mismo bloque, el asesor **explica los términos que usa**: «margen de contribución: lo que le
queda a la clínica de cada línea después de pagar lo que costó producirla, antes de tocar los
gastos generales como alquiler o servicios».

### Lo que el asesor no se calla

La respuesta del ejemplo es un buen caso: la línea con «mayor margen» lo tiene **porque no tiene
costo cargado**, y el asesor lo dice antes de que alguien tome una decisión con eso:

> «Grooming encabeza el margen porque su costo directo registrado es cero, lo que **infla el
> porcentaje al 100 %**… así que el número real podría ser menor.»

Y después propone **qué hacer**, concreto: cargar el costo de los insumos de grooming; revisar si
en farmacia hay facturas de proveedor sin registrar.

### Sirvió / No sirvió

Al pie de cada respuesta. Es la forma de que las respuestas malas se detecten.

### Otras cosas del panel

| Control | Para qué |
|---|---|
| **Nueva conversación** | Empezar de cero, sin el contexto anterior |
| **La estrella** de una pregunta | Guardarla para tenerla a mano |
| **Agrandar** | El panel a pantalla completa |
| **Recientes** | Lo último que preguntó **cualquiera** en la clínica |

## De la respuesta a la acción: las iniciativas

{{captura asesor-iniciativas | **Administración › Iniciativas**: lo que el asesor recomendó, se ejecutó y hay que medir.}}

Cuando una respuesta termina en una acción —crear una campaña, contactar una lista—, el asesor la
puede **ejecutar**, y eso crea una **iniciativa**: «Lo que el asesor recomendó, se ejecutó y hay
que medir».

{{partes
1. **En curso** y **vencidas sin medir**, con el aviso de que **se miden solas a las 6:00**.
2. **Cómo leer esta pantalla**, con la advertencia de causalidad.
3. **La tabla**: qué se hizo, sobre cuántos, qué métrica, antes → después, horizonte, estado y
   resultado.
}}

Cada iniciativa **guarda el valor de su métrica al empezar** y lo vuelve a medir al llegar su
horizonte, **con la misma función**.

:::importante
Las tres frases que hacen honesta a esta pantalla:

> «Que la métrica haya mejorado **no prueba que la acción la movió**: en el mismo período pasaron
> otras cosas.»
>
> «Y **lo que no se puede medir se cierra diciéndolo, no con un cero**.»
>
> «Mientras no haya campañas medidas, **las estimaciones del asesor usan el supuesto de la
> política y lo dicen**.»
:::

Una iniciativa se puede **cancelar**, y la cancelación **pide motivo y queda escrito**: «Cancelada:
duplicada por un doble clic en el botón de acción del asesor. Se conserva la primera».

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Hay cargos sin costo cargado: el margen de esas filas está sobrevaluado» | Falta el costo en el catálogo | Cárguelo. El asesor contesta igual, pero avisando |
| «Todavía no se midió: se mide al llegar su horizonte» | La iniciativa está en curso | No es un error: espere al vencimiento |
| «todavía no hay campañas medidas» | Ninguna iniciativa cumplió su horizonte | Las estimaciones usan el supuesto de la política mientras tanto |
| No aparece el botón **Asesor** | No tiene el permiso | Lo habilita quien administra |
| La respuesta tarda | El modelo está pensando | Es normal; la tabla aparece cuando termina |
| Una respuesta no sirve | La pregunta era ambigua, o la IA leyó mal | **No sirvió**, y reformule |

## Preguntas frecuentes

**¿La IA inventa los números?**
No. Los calcula el sistema y la IA los lee. **Ver de dónde sale** muestra el cálculo.

**¿Ve los datos de otras clínicas?**
No. Contesta únicamente con los datos de su clínica.

**¿Las preguntas quedan guardadas?**
Las últimas quedan en **Recientes**, a la vista de quien use el asesor en su clínica.

**Le pregunté desde la pantalla equivocada.**
No importa, pero las **sugeridas** salen de donde está: pregunte desde la pantalla del tema y las
sugerencias le van a servir más.

**¿Puede hacer cosas, o solo contestar?**
Puede proponer una acción y ejecutarla. Eso crea una **iniciativa**, que se mide sola.

**Una iniciativa mejoró. ¿Fue por la campaña?**
El sistema no lo afirma, y la pantalla lo dice: en el mismo período pasaron otras cosas.

:::sedes
Con varias sedes, el asesor contesta sobre **la sede activa o sobre la clínica entera**, según el
permiso de quien pregunta, y lo dice en la respuesta. Ver [Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Reportes](cap:reportes)
- [Salud del negocio y análisis](cap:analisis)
- [Resultados y rentabilidad](cap:resultados)
- [Simulador](cap:simulador)
- [CRM](cap:crm)
- [Inicio, menú y buscador](cap:inicio)
