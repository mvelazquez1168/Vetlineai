---
id: inicio
titulo: Inicio, el menú, el buscador y el asistente
icono: inicio
resumen: La pantalla con la que arranca el día, cómo moverse por el sistema y a quién preguntarle.
bajada: Lo que se ve al entrar, cómo llegar a cualquier pantalla en dos teclas, y los dos asistentes que contestan preguntas.
origen: sistema
---

## Para qué sirve

**Inicio** es el tablero con el que arranca el día: cuántas citas hay, quién está adentro de la
clínica ahora mismo, cuánto se cobró y qué está esperando a alguien. No se usa para registrar nada:
se usa para decidir qué mirar primero.

Alrededor de esa pantalla está el **marco** que acompaña a todas las demás: el menú de la
izquierda, el buscador de arriba, el asistente, los avisos y el chat del equipo.

**Quién lo usa.** Todo el equipo. Inicio no pide ningún [[permiso]]: lo ve cualquier persona con
sesión. Lo que cambia según el [[rol]] es **qué tarjetas trae** y **cuántas opciones tiene el
menú**.

## La pantalla de Inicio

{{captura inicio-pantalla | Inicio, visto por la administradora de la clínica.}}

{{partes
1. **El menú**, siempre a la izquierda. Arriba, el logo y el nombre de la clínica.
2. **Buscar** {{tecla Ctrl+K}}: el buscador de todo el sistema. Ver [El buscador](#el-buscador).
3. **Asesor** {{tecla D}}: el asistente que contesta cómo va la clínica. Solo aparece si su rol
   puede usarlo.
4. **Chat del equipo**: abre el panel de conversaciones internas.
5. **Los avisos**: la campana, con el número de avisos sin leer.
6. **Las cuatro tarjetas del día**: Citas de hoy, En sala de espera, Cobrado hoy y Vacunas por
   vencer.
7. **En la clínica ahora**: los pacientes que entraron y todavía no salieron.
8. **El resumen de la mañana**: lo que el sistema detectó y conviene mirar.
}}

### Las cuatro tarjetas del día

| Tarjeta | Qué cuenta | Dónde se resuelve |
|---|---|---|
| **Citas de hoy** | Las [[cita\|citas]] de hoy, y cuántas están sin confirmar | [Agenda](cap:inicio#el-menu) |
| **En sala de espera** | Los que llegaron y todavía no entran a consulta | Agenda › Centro de comando |
| **Cobrado hoy** | Lo que entró hoy, y cuántas [[cuenta\|cuentas]] quedan abiertas | Caja |
| **Vacunas por vencer** | [[vacuna\|Vacunas]] vencidas o que vencen en 30 días | CRM › Envíos a clientes |

Cada tarjeta tiene un **?** al lado del título: lo abre el [asistente](#el-asistente) con la
explicación de ese número, calculada sobre los datos de su clínica.

### En la clínica ahora

Es **quién está adentro**, no quién está internado. Un paciente entra a esta lista cuando se le
registra la llegada y sale cuando alguien marca su salida.

Si pasaron más de seis horas y nadie marcó la salida, la tarjeta se pone en rojo con **SIN SALIDA
REGISTRADA** y el tiempo que lleva. Tiene dos botones:

- **Avisarle al médico**: le manda un aviso a quien lo está atendiendo.
- **Marcar salida**: cierra su paso por la clínica.

:::consejo
Si el paciente se quedó internado, no lo marque como salida: márquelo como **estancia** desde su
[[atención]]. Así deja de figurar como alguien a quien se olvidaron adentro y pasa a figurar como
lo que es.
:::

### El resumen de la mañana

Lo arma el sistema todas las mañanas con sus propias reglas, y cada bloque lleva **Abrir**, que
lleva a la pantalla donde se resuelve. Algunos traen además **Preguntarle al asesor**.

| Bloque | Qué dice |
|---|---|
| Stock que hay que pedir | Productos bajo el mínimo y en punto de reorden |
| Laboratorios con resultado sin ver | Resultados que llegaron y nadie abrió |
| Por cobrar | Cuánto deben los clientes, y entre cuántos |
| Vencimientos | [[lote\|Lotes]] que vencen pronto |
| Controles recomendados sin cita | Controles que el médico indicó al cerrar y nadie agendó |
| Iniciativas | Las mejoras en curso |

Abajo del resumen quedan **Para resolver** (lo que está esperando a alguien: aprobaciones, ajustes,
casos abiertos) e **Inventario**.

### Lo que cambia según el rol

Inicio no es el mismo para todos. Estas son las diferencias que se ven:

| | Administración | Médico | Recepción, caja y el resto |
|---|---|---|---|
| Las cuatro tarjetas del día | sí | sí | sí |
| En la clínica ahora | sí | sí | sí |
| El resumen de la mañana | sí | no | no |
| Para resolver | sí | sí | sí |
| Cómo va la clínica | sí | no | no |
| Apariencia de la clínica | sí | no | no |

{{captura inicio-medico | Inicio, visto por una médica: sin el resumen de la mañana y sin el botón del asesor.}}

{{captura inicio-recepcion | Inicio, visto por recepción: el mismo tablero y un menú de cuatro grupos.}}

:::importante
Hoy **solo quien administra la clínica ve el nombre y el logo de la clínica** arriba del menú. A
todos los demás les dice «Vetline». No es una configuración: es un defecto conocido, anotado en
`vacios-encontrados.md` como V-010.
:::

## El menú de usuario

{{captura menu-de-usuario | El menú de usuario, abierto desde el círculo con las iniciales.}}

Arriba a la derecha, al lado de la campana, hay un **círculo con dos letras**: son las iniciales
de su rol —`AD` administración, `MV` medicina, `AM` las dos—. Al tocarlo se abre **el menú de
usted**: lo suyo, no lo de la clínica.

| Qué hay | Para qué |
|---|---|
| **Su rol** y «Sesión activa» | Con qué permisos está trabajando |
| **Al entrar, ir a** | Con qué pantalla arranca su sesión. **La que corresponda** deja que decida el sistema según su rol |
| **Avisarme con un sonido** | Cuándo suena el [chat del equipo](#los-avisos-y-el-chat): **Solo cuando me nombran**, **En cada mensaje nuevo** o **Nunca** |
| **Mi calendario** | Conectar su calendario externo |
| **Cambiar contraseña** | La suya |
| **Cerrar sesión** | Separado abajo, lejos de lo que se toca todos los días |

:::importante
**Las dos preferencias son personales**, no de la clínica: cambiarlas no afecta a nadie más, y
quedan guardadas al instante.

Debajo del aviso sonoro está la regla que evita el ruido inútil: «**No suena la conversación que
tenga abierta, ni una que haya silenciado**».
:::

:::consejo
**Esto vivía abajo del todo del menú lateral.** Salir del sistema pedía bajar siete grupos, los
recientes y dos selectores. Desde el 10 de diciembre está donde está en todo lo demás: arriba a
la derecha, y **se llega sin desplazarse desde cualquier pantalla**.
:::

## El menú

{{captura inicio-menu | El menú de la administradora: arriba, lo de todos los días, y los dos primeros grupos.}}

{{captura inicio-menu-abajo | La segunda mitad del mismo menú: de Clientes hasta Datos.}}

Las opciones están repartidas en **siete grupos con título**, más dos que van arriba sin ninguno.
**Cada grupo se pliega** haciendo clic en su título, y el sistema recuerda cómo lo dejó.

| Grupo | Qué hay adentro |
|---|---|
| *(sin título, arriba)* | Inicio · Chat del equipo |
| **Clínica** | Agenda · Pacientes · Propietarios |
| **Ventas** | Caja · Facturación electrónica · Facturas de proveedores · Inventario · Medicamentos controlados |
| **Clientes** | CRM · App del cliente · Fidelización · Envíos a clientes · Lo que se enviaría |
| **Análisis** | Finanzas · Resultados y rentabilidad · Asesor de gestión · Reportes · Iniciativas · Ventas y estacionalidad · Análisis |
| **Vetline Ai** | Casos clínicos · Casos sin actividad · Agentes IA · Área de trabajo |
| **Configuración** | Personas · Clínica · Catálogos y cumplimiento · Plan y suscripción · Estado de Vetline Clinic |
| **Datos** | Calidad de datos · Importar ventas de Digital Vet · Migración y envíos |

:::consejo
Los grupos están ordenados **por cuánto se usan**: arriba lo del día —la agenda, los pacientes, la
caja—, y abajo lo que se toca una vez y no se vuelve a mirar. **El menú tiene alto fijo y se
desplaza adentro**, así que lo de arriba queda siempre a la vista.
:::

**Un grupo sin ninguna opción visible no aparece.** Por eso el menú de recepción tiene menos
grupos que el de la administración.

Lo que usted ve depende de dos cosas a la vez:

- **El [[módulo]]**: si su clínica no tiene encendido el de inventario, no hay opción de Inventario
  para nadie.
- **El [[permiso]]**: dentro de lo que la clínica tiene encendido, cada [[rol]] ve lo suyo.

Esta es la lista completa de quién ve qué:

| Opción | Admin. | Médico | Recep. | Caja | Farm. | Asist. | Esté. | Cont. |
|---|---|---|---|---|---|---|---|---|
| Inicio | sí | sí | sí | sí | sí | sí | sí | sí |
| Chat del equipo | sí | sí | sí | sí | sí | sí | sí | sí |
| Agenda | sí | sí | sí | sí | — | sí | sí | — |
| Pacientes | sí | sí | sí | sí | sí | sí | sí | — |
| Propietarios | sí | sí | sí | sí | sí | sí | sí | — |
| Caja | sí | sí | sí | sí | sí | — | — | sí |
| CRM | sí | — | sí | — | — | — | — | — |
| App del cliente | sí | — | — | — | — | — | — | — |
| Facturación electrónica | sí | sí | — | sí | sí | — | — | sí |
| Facturas de proveedores | sí | sí | — | sí | sí | — | — | sí |
| Inventario | sí | sí | — | sí | sí | sí | — | sí |
| Medicamentos controlados | sí | sí | — | — | sí | — | — | — |
| Finanzas | sí | — | — | — | — | — | — | sí |
| Resultados y rentabilidad | sí | — | — | — | — | — | — | sí |
| Asesor de gestión | sí | — | — | — | — | — | — | — |
| Casos clínicos | sí | — | — | — | — | — | — | — |
| Casos sin actividad | sí | — | — | — | — | — | — | — |
| Agentes IA | sí | — | — | — | — | — | — | — |
| Área de trabajo | — | sí | — | — | — | — | — | — |
| Reportes | sí | sí | — | — | — | — | — | sí |
| Iniciativas | sí | — | — | — | — | — | — | — |
| Fidelización | sí | — | sí | — | — | — | — | — |
| Ventas y estacionalidad | sí | — | — | — | — | — | — | sí |
| Análisis | sí | — | — | — | — | — | — | — |
| Personas | sí | sí | sí | sí | sí | sí | sí | sí |
| Clínica | sí | — | — | — | — | — | — | — |
| Catálogos y cumplimiento | sí | sí | — | — | sí | — | — | sí |
| Envíos a clientes | sí | sí | sí | sí | sí | sí | sí | — |
| Lo que se enviaría | sí | sí | sí | sí | sí | sí | sí | — |
| Calidad de datos | sí | sí | sí | sí | sí | sí | sí | — |
| Importar ventas de Digital Vet | sí | sí | sí | sí | sí | — | — | sí |
| Migración y envíos | sí | — | — | — | — | — | — | — |
| Plan y suscripción | sí | — | — | — | — | — | — | — |
| Estado de Vetline Clinic | sí | — | — | — | — | — | — | — |

:::consejo
**Área de trabajo** es la única opción que la administración **no** ve: es el escritorio clínico de
Vetline Ai y hace falta poder escribir en el expediente. Una persona que administra *y* atiende sí
la ve, porque tiene los dos roles.
:::

Si escribe a mano la dirección de una pantalla que su rol no incluye, no entra: aparece **«Esta
sección no está habilitada para su rol»**, con su rol a la vista y un botón para volver.

## El buscador

{{tecla Ctrl+K}} —o **Buscar**, arriba a la derecha— abre el buscador de todo el sistema. Es el
camino más rápido para llegar a cualquier lado.

{{captura paleta-comandos | El buscador recién abierto: la lista de a dónde se puede ir y qué se puede crear.}}

Busca tres cosas a la vez:

- **A dónde ir**: cualquier pantalla del sistema, con su nombre.
- **Qué crear**: una cita, un paciente, un [[comprobante electrónico]], un producto, un
  [[movimiento de inventario]], un [[toma física|conteo físico]].
- **Pacientes y propietarios**: escriba dos letras o más del nombre.

{{captura paleta-buscando | Buscando «Nala»: primero los pacientes, con su número, su especie y su dueño; después los propietarios, con su identificación y cuántas mascotas tienen.}}

:::pasos
1. Presione {{tecla Ctrl+K}} en cualquier pantalla. Funciona **incluso mientras escribe** en un
   formulario.
   > Se abre el buscador con la lista de lo más usado y lo que abrió hace poco.
2. Escriba lo que busca.
   > La lista se filtra mientras escribe.
3. Muévase con {{tecla ↑}} y {{tecla ↓}}, y abra con {{tecla Enter}}. {{tecla Esc}} cierra.
:::

### Los atajos de teclado

Los atajos sueltos **no funcionan mientras está escribiendo** en un campo: ahí las teclas son
texto. Salen de un campo con {{tecla Esc}} o haciendo clic afuera.

| Atajo | Qué hace |
|---|---|
| {{tecla Ctrl+K}} | Abre el buscador. El único que funciona también dentro de un campo de texto |
| {{tecla ?}} | Muestra el cartel con todos los atajos |
| {{tecla A}} | Abre **Preguntar**, el asistente de uso |
| {{tecla D}} | Abre el **Asesor de gestión** |
| {{tecla Esc}} | Cierra el panel o el buscador que esté abierto |
| {{tecla G}} y después {{tecla P}} | Pacientes |
| {{tecla G}} y después {{tecla T}} | Propietarios |
| {{tecla G}} y después {{tecla C}} | Casos clínicos |
| {{tecla G}} y después {{tecla W}} | Área de trabajo (solo médicos) |
| {{tecla G}} y después {{tecla N}} | Nueva cita |

La segunda tecla de una secuencia hay que presionarla **dentro de un segundo y pico**; pasado ese
rato, la `g` se olvida.

:::importante
El buscador muestra la etiqueta **g a** al lado de «Agenda», pero esa secuencia **no lleva a la
agenda**: la `a` suelta abre «Preguntar» antes de que el sistema mire que venía de una `g`. Para ir
a la agenda, use el menú o escriba «agenda» en el buscador. Está anotado como V-006.
:::

## El asistente

Son **dos**, y conviene no confundirlos, porque contestan preguntas distintas.

| | **Preguntar** {{tecla A}} | **Asesor de gestión** {{tecla D}} |
|---|---|---|
| Contesta | cómo se usa el sistema | cómo va la clínica |
| Ejemplo | «¿Cómo registro una vacuna?» | «¿Cuánto vendí este mes?» |
| De dónde saca la respuesta | de este manual y de la ayuda del sistema | de los datos de su clínica |
| Quién lo tiene | todo el equipo | quien tenga el permiso de usarlo |

### Preguntar: cómo se hace algo

{{captura panel-ayuda | El panel **Ayuda**, con cuatro preguntas de ejemplo.}}

Se abre con {{tecla A}} o escribiendo «Preguntar» en el buscador. Trae cuatro ejemplos para
arrancar —«¿Cómo registro una vacuna?», «¿Cómo cierro la caja?», «¿Cómo invito a una
recepcionista?», «¿Dónde veo lo que le debo a los proveedores?»— y un campo para escribir la suya.

:::importante
Dice, debajo del campo: **«Responde sobre este sistema. No da consejo clínico ni de dosis.»** Para
lo clínico está Vetline Ai, que es otra cosa y se abre desde el **Área de trabajo**.
:::

### El asesor de gestión: cómo va la clínica

{{captura panel-asesor | El **Asesor de gestión** abierto sobre Inicio.}}

Se abre con {{tecla D}}, con el botón **Asesor** de la barra o desde **Inteligencia › Asesor de
gestión**. No es una pantalla: es un panel que se abre encima de donde esté, y **sabe en qué
pantalla está usted**. Tiene cuatro partes:

{{partes
1. **El campo** para escribir la pregunta, con el aviso «Las cifras las calcula el sistema» —el
   texto lo redacta la IA, los números no—.
2. **De esta pantalla**: preguntas armadas para lo que está mirando. La primera es siempre
   **«¿Qué estoy viendo aquí?»**, que explica la pantalla entera.
3. **Qué significa cada cosa de esta pantalla**: cada número de la pantalla con su explicación.
   Es lo mismo que abre el **?** que tiene cada tarjeta al lado del título.
4. **Recientes**: las últimas preguntas que se hicieron en la clínica, para repetirlas con un clic.
}}

La estrella al lado de una pregunta la deja **guardada como favorita**, arriba de la lista.

## Los avisos y el chat

{{captura avisos | La campana abierta, con los avisos sin leer.}}

La **campana** muestra el número de avisos sin leer y, al abrirla, los últimos. Se reparten en dos
grupos:

- **Los suyos**: un resultado de laboratorio que llegó, un paciente que lleva horas adentro, una
  aprobación que le pidieron.
- **Del plan y el consumo**: avisos sobre la suscripción de la clínica. Solo los ve quien
  administra.

**Ver todas →** abre la lista completa.

El **ícono de conversación**, al lado de la campana, abre el [chat del equipo](cap:inicio) sin
salir de la pantalla. La opción **Chat del equipo** del menú abre la pantalla completa, que es la
que sirve en el teléfono.

:::importante
En los avisos del plan, algunos títulos salen con el nombre interno del aviso —`COBRO_FALLIDO`,
`SUSCRIPCION_SUSPENDIDA`— en vez de una frase. El texto de abajo sí está escrito en castellano y es
el que hay que leer. Anotado como V-009.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Esta sección no está habilitada para su rol.» | Entró a una pantalla que su [[rol]] no incluye | Pídale el [[permiso]] a quien administra el personal, o vuelva con **Ir a mi inicio** |
| «No encontramos nada con eso.» (en el buscador) | Ninguna pantalla ni ningún paciente coincide | Con menos de dos letras el buscador no busca nombres. Pruebe con el nombre del paciente o del dueño |
| «Verifique su correo. Le mandamos un enlace a…» (banda azul arriba) | Su dirección todavía no está confirmada | Abra el enlace del correo. Si no llegó, **No me llegó — reenviar**; si está mal escrita, **Lo escribí mal — corregir** |
| «Todavía no tiene agentes asignados» (en Área de trabajo) | Es médico pero nadie le habilitó ningún agente de IA | Se asignan en **Administración › Personas › su nombre › Agentes de IA** |

## Preguntas frecuentes

**¿Puedo achicar el menú para ver más pantalla?**
Sí. Al final del menú, al lado de **Cerrar sesión**, está el botón **Colapsar el menú**: deja solo
los íconos y el nombre de cada uno aparece al pasar el cursor. Queda así —solo para usted— hasta
que lo vuelva a expandir.

**¿Por qué mi compañero ve opciones que yo no veo?**
Porque tiene otro [[rol]]. El menú muestra lo que cada quien puede usar; no es un error ni una
configuración de su computadora.

**Cambié «Al entrar, ir a» y sigue abriendo donde antes.**
Es por sesión: cierre la sesión y vuelva a entrar.

**¿El asesor ve los datos de otras clínicas?**
No. Contesta únicamente con los datos de su clínica.

**¿Las preguntas que escribo quedan guardadas?**
Las últimas quedan en **Recientes** del panel, a la vista de quien use el asesor en su clínica.

:::sedes
Con varias sedes, el **selector de la barra de arriba** decide de qué local habla el sistema. El
**Inicio** —las citas de hoy, quién está en la clínica ahora, lo que hay pendiente— muestra el de
la **sede activa**.

El [[buscador]] y el asistente **no** se limitan a la sede: un cliente o una mascota se encuentran
estén donde estén, porque son de la clínica. Ver [Varias sucursales](cap:sucursales).
:::

:::consejo
Tanto **Preguntar…** como el [asesor de gestión](cap:asesor) le piden algo a un modelo, así que
**consumen [crédito de IA](cap:plan#el-credito-de-ia)**. El buscador no: busca en los datos de la
clínica.
:::

## Relacionado

- [Qué es Vetline Clinic y cómo entrar](cap:entrar)
- [Glosario](cap:glosario)
- [Varias sucursales](cap:sucursales)
