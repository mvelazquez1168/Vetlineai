---
id: caso-ia
titulo: Abrir caso con IA
icono: agente
resumen: Consultar un caso clínico con un agente especializado, con el expediente ya cargado.
bajada: Vetline Ai dentro del expediente: qué le llega al agente, qué no, y qué queda en la historia del paciente.
origen: sistema
---

## Para qué sirve

Es la puerta de Vetline Ai desde el expediente. Abre una conversación con un **agente
especializado** —cardiología, gastroenterología, medicina general— que **ya tiene el caso
cargado**: no hay que contarle quién es el paciente ni copiarle los laboratorios.

**Quién lo usa.** Solo el médico, y solo con los agentes que la clínica tenga habilitados y que le
hayan asignado a él.

:::importante
**Conversar con el agente consume [crédito de IA](cap:plan#el-credito-de-ia) de la clínica.** El sistema lo avisa antes de
abrir el caso. No es un gasto escondido: se ve en **Administración › Plan y suscripción**.
:::

## Antes de empezar

:::antes
- Que la clínica tenga **agentes habilitados**. Se encienden desde la plataforma.
- Que a usted le hayan **asignado** al menos uno, en **Administración › Personas › su nombre ›
  Agentes de IA**. Sin eso, su **Área de trabajo** solo muestra el aviso de que no tiene ninguno.
- El [expediente del paciente](cap:pacientes#la-ficha-del-paciente) con lo que quiera que el
  agente lea: peso, problemas, alergias, laboratorios.
:::

## Abrir un caso desde el expediente

{{captura caso-ia-abrir | **Abrir caso con Vetline Ai**, desde la ficha del paciente.}}

:::pasos
1. En la ficha del paciente, presione **Abrir caso con IA**.
   > Si el paciente ya tiene uno abierto, el botón dice **Caso de IA abierto…** y el panel avisa
   > cuál es.
2. Elija **¿Con cuál agente?** entre los que tiene asignados.
3. Escriba el **Motivo de consulta** (opcional).
4. Despliegue **Qué le llega al agente** y revise.
5. **Abrir el caso**.
:::

:::importante
Si el paciente **ya tiene un caso abierto**, el panel lo dice con su consecuencia: «Si abre otro,
la conversación queda partida en dos y ninguna de las dos tiene todo». Lo que casi siempre
corresponde es **Continuar el caso**, no abrir uno nuevo.
:::

## Qué le llega al agente, y qué no

{{captura caso-ia-que-le-llega | **Qué le llega al agente**, desplegado: siete bloques y lo que queda afuera.}}

Esto es lo que más conviene entender del capítulo, y el sistema lo muestra **antes** de abrir el
caso, no después. Lo primero que dice es lo que **no** va:

> **Nada del dueño: ni nombre, ni teléfono, ni correo, ni identificación. El caso es clínico.**

Y después, los siete bloques que sí van:

| Bloque | Qué incluye |
|---|---|
| **Paciente** | Especie, raza, sexo, estado reproductivo, edad y peso, con la fecha en que se midió |
| **Patologías permanentes** | Los problemas marcados como crónicos |
| **Problemas activos** | La [lista de problemas](cap:pacientes#cuatro-bloques-del-resumen-que-conviene-entender) abierta |
| **Alergias** | Las registradas, con su severidad |
| **Atención en curso** | El motivo de la consulta abierta |
| **Medicación actual** | Lo recetado cuya duración no terminó, con dosis y frecuencia |
| **Laboratorio** | Los resultados, con su valor, su unidad y su rango de referencia |

:::consejo
Si el agente contesta algo que no cuadra, lo primero que conviene mirar es esta lista. Un peso
viejo o un problema que nadie cerró cambian la respuesta, y acá se ve exactamente con qué está
razonando.
:::

## El área de trabajo

{{captura workspace-areas | El **Área de trabajo**: un área por agente asignado.}}

**Inteligencia › Área de trabajo** es el escritorio clínico. Muestra una tarjeta por agente
asignado, con su especialidad, cuántos casos activos tiene y **Ingresar al área →**.

Es la misma puerta que **Abrir caso con IA**, vista desde el otro lado: desde el expediente se
abre un caso **de este paciente**; desde el área de trabajo se entra al agente y se ven **todos**
sus casos.

## Los casos en el expediente

La pestaña **Casos de Vetline Ai** del paciente lista los casos abiertos con él, con su fecha.
Arriba, si hay uno abierto, dos botones: **Continuar el caso** y **Abrir uno nuevo**.

Un caso no es parte del expediente clínico firmado: es una **conversación de apoyo**. Lo que el
médico decide hacer con lo que el agente sugiere se escribe en la [[atención]], y eso sí se firma.

:::importante
Vetline Ai **acompaña, no decide**. Lo que sugiere queda como una opinión más dentro del caso,
nunca como un diagnóstico en el expediente.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «Todavía no tiene agentes asignados» | Es médico pero nadie le habilitó ninguno | **Administración › Personas › su nombre › Agentes de IA** |
| «Este paciente ya tiene un caso abierto…» | Hay una conversación en curso | **Continuar el caso**, salvo que de verdad sea otro tema |
| «Conversar con el agente consume crédito de IA de la clínica.» | Es el aviso fijo antes de abrir | No es un error |
| «Casos sin actividad» en el menú | Casos abiertos que nadie siguió | Ciérrelos o retómelos desde ahí |

## Preguntas frecuentes

**¿El agente ve el nombre del dueño?**
No. Nada del dueño sale del sistema: ni nombre, ni teléfono, ni correo, ni identificación.

**¿Puedo adjuntarle una radiografía?**
Sí, desde el caso. Los archivos adjuntos entran en la conversación.

**¿Dónde queda lo que me contestó?**
En el caso, y el caso queda listado en la pestaña **Casos de Vetline Ai** del paciente.

**¿Qué pasa si la clínica se queda sin crédito?**
El agente deja de contestar y el sistema lo dice. El expediente y el resto de Vetline Clinic
siguen funcionando igual.

**¿Puedo elegir un agente que no tengo asignado?**
No. La lista solo muestra los suyos.

:::sedes
El caso es del [[paciente]], y el paciente es **de la clínica**: un caso abierto en una sede se
sigue leyendo y contestando desde cualquier otra.

Los **agentes** y el **crédito de IA** también son de la clínica entera, no de cada local: no hay
que repartir consultas por sucursal. Ver [Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Qué es Vetline Clinic y cómo entrar](cap:entrar#vetline-clinic-y-vetline-ai)
- [Expediente y atención](cap:expediente)
- [Receta y validación con IA](cap:receta)
- [Clientes y pacientes](cap:pacientes)
- [Varias sucursales](cap:sucursales)
