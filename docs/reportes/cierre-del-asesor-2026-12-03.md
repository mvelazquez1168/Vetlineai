# Cierre del asesor — 3 de diciembre de 2026

Ejecuta `docs/prompts/vetline-clinic-ajustes-asesor-cierre-2026-12-02.md`, los tres puntos del
cuerpo y los siete del §4 (lo que apareció probando «¿Cómo está realmente el negocio?»).

Rama `integracion/2026-11-28`. Migración **233**.

---

## 1. Qué quedó terminado

| Punto del prompt | Qué se hizo |
|---|---|
| **1** · «Preguntas sugeridas» nunca vacía | Respaldo en el panel: pantalla → favoritas → recientes → primera de cada categoría, hasta 8, sin repetir. El título lleva la cantidad. Cuatro preguntas propias para Inicio y nueve más para Agenda, Pacientes, Caja y Finanzas |
| **2** · «¿Qué estoy viendo aquí?» en Inicio | 19 explicaciones escritas nuevas (13 de Inicio, 3 de Agenda, 3 de Pacientes), nombre legible de cada pantalla, respaldo del modelo cuando no hay explicación escrita |
| **3** · Markdown crudo en el resumen | Hecho el 2026-12-03 en `bde77d2` (cuatro lugares) |
| **4.1** · Markdown en la lectura de la IA | `bde77d2` |
| **4.2** · Respuesta duplicada | «Qué hacer» no se muestra si ya está dentro del «por qué» |
| **4.3** · Trato de usted | `bde77d2`: la causa era el prompt, que pedía voseo en tres agentes. Verificador `trato-del-modelo` |
| **4.4** · Recomendación que contradice los datos | El código calcula qué listas están vacías y **se las nombra al modelo una por una** |
| **4.5** · Retención del 100 % | Con menos de 10 clientes en el año base no se mide: «pocos datos para medir retención» |
| **4.6** · Forma de la respuesta del 16c | La tabla por año va **antes** de la lectura de la IA |
| **4.7** · ☆ desde la conversación | Estrella en el hilo, solo cuando el turno salió de una pregunta del catálogo |

**Verificadores:** `verificar_asesor_cierre.ts` nuevo (**34 aserciones**), enganchado a
`antes-del-despliegue`. `verificar_pantallas_prometidas` pasó de 11 a **17**.
`verificar_asesor_contextual` sigue en **87** y `verificar_salud_negocio` pasó de 27 a **30**.

---

## 2. Los cuatro defectos que aparecieron construyendo esto

1. **La ficha de un paciente no encontraba nada.** El catálogo busca por ruta exacta y la ruta real
   trae un UUID (`/pacientes/7f2a…`). Ahora `normalizarRuta()` cambia el tramo del id por `:id`, en
   un solo lugar que usan los tres que buscan por ruta: el nombre legible, las explicaciones y las
   preguntas.
2. **La Agenda no tiene pestañas, tiene seis rutas hermanas.** Una explicación colgada de `/agenda`
   no la habría visto nadie: `/agenda` redirige a `/agenda/calendario`. Las seis entraron al
   catálogo de pantallas con su nombre.
3. **El verificador de tarjetas cortaba el cuerpo de la etiqueta en el primer `/>`.** Una prop que
   recibe JSX —`explicacion={<QueSignifica …/>}`— tiene un `/>` adentro, así que las cinco tarjetas
   de Inicio pasaron a «no declara metrica, modulo ni estado» sin que nadie les hubiera sacado el
   `modulo`. Ahora cuenta llaves y corta en el cierre de verdad.
4. **El verificador de salud del negocio medía la retención con tres clientes.** Al poner el
   mínimo, dos de sus aserciones se cayeron —y tenían razón en caerse—. La clínica de prueba tiene
   tres clientes inventados, así que ahora el cálculo se comprueba bajando el mínimo a 1 y, en la
   misma corrida y con otra llamada, se comprueba que **con el valor de fábrica se niega a medir**
   y lo dice en las salvedades. Las dos mitades quedan probadas.

---

## 3. El relevamiento que pedía el prompt

### Pantallas sin preguntas propias

De las 25 rutas del menú, **14 tienen preguntas propias**. Las otras 11 se apoyan en el respaldo:

`/chat` · `/admin/propietarios` · `/facturacion` · `/admin/casos` · `/workspace` ·
`/admin/iniciativas` · `/admin/personas` · `/admin/clinica` · `/admin/administracion` ·
`/admin/plan` · `/clinic`

**Las de configuración se dejan así a propósito:** el asesor contesta sobre el negocio, no sobre
cómo se configura el sistema; para eso está el agente de ayuda. Las dos que sí valdría la pena
cubrir más adelante son **`/facturacion`** (cuánto se emitió, qué quedó rechazado) y
**`/admin/propietarios`** (quiénes no vuelven, quiénes gastan más), y quedan anotadas en el
backlog.

### Pantallas sin explicación escrita

Hoy hay **47 secciones escritas** repartidas en 15 pantallas: Inicio, las tres de la
Agenda, Pacientes, la ficha del paciente, Caja, CRM, Inventario, Finanzas, Resultados y
rentabilidad, Reportes, Análisis, Ventas y estacionalidad y Fidelización. Siguen sin explicación:

| Pantalla | Qué falta |
|---|---|
| Agenda › Horarios, Analíticas, Notificaciones | 3 pantallas |
| Caja | tiene una sección (`caja.por_cobrar`); faltan el cobro, los paquetes y el arqueo |
| CRM | tiene la bandeja del día; faltan segmentos, campañas y oportunidades |
| Inventario | tiene dos; faltan compras, movimientos y alertas |
| Expediente | las 12 pestañas se explican en bloque, no una por una |
| Facturación electrónica, Propietarios, Personal, Catálogos, Plan | sin ninguna |

No es un defecto abierto: en todas ellas «¿Qué estoy viendo aquí?» ahora contesta con el respaldo
del modelo y lo dice. Se escriben a medida que se usen.

---

## 4. Lo que NO se verificó

**No hubo prueba en navegador.** Todo lo de arriba está comprobado con los verificadores, con
`tsc`, con `npm run build` del frontend y contra la base; nada de esto se abrió en una pantalla.
Lo que falta mirar con los ojos, que es justo lo que pide la §Verificación del prompt:

- en Inicio, «¿Qué estoy viendo aquí?» y desplegar «Preguntas sugeridas»;
- lo mismo en Agenda;
- el resumen de la mañana sin asteriscos;
- «¿Cómo está realmente el negocio?» con la tabla arriba, en usted, sin duplicados y con la ☆.

Las cinco tarjetas de Inicio ahora llevan un ícono más (el de «¿qué significa?»), y eso **no se
vio dibujado**: conviene mirar que no apriete el título en una pantalla angosta.

---

## 5. Decisiones que tomé sin preguntar

1. **Dos preguntas pueden compartir un diagnóstico.** «¿Qué clientes no han vuelto?» (CRM) y «¿Qué
   clientes debería llamar esta semana?» (Inicio) ejecutan el mismo `clientes_en_riesgo`. No es una
   copia: la respuesta sale de un solo lugar y lo que cambia es cómo se pregunta según dónde está
   parado uno. Ya pasaba antes de esta migración.
2. **El período «dia» es nuevo.** Sin él, «¿Cómo va la clínica hoy?» habría contestado con el mes
   entero.
3. **El mínimo para medir retención es 10 clientes.** Con diez, un cliente pesa diez puntos
   porcentuales: ya es grueso, pero se puede leer con la salvedad al lado. Con menos, es ruido.
4. **El respaldo del modelo dice que lo redactó él.** Una explicación generada no es lo mismo que
   una escrita y revisada, y quien la lee tiene derecho a saber cuál de las dos está leyendo.
