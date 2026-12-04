# Vetline Clinic — Abrir un caso de Vetline Ai desde el expediente

> **Prioridad:** cuando Miguel lo indique (no interrumpe el piloto del 9). Reutiliza lo que ya existe: el enlace del expediente a los casos de Vetline Ai (`09f0ce9`), la creación de casos de Vetline Ai y la asignación de agentes por médico.

## Por qué

Hoy la pestaña «Casos de Vetline Ai» de la ficha solo lista casos que ya existen. Vacía, dice «Nada registrado de este tipo» y no ofrece ninguna acción. Pero el momento en que el médico más necesita a Vetline Ai es justo cuando todavía no hay caso: tiene enfrente un paciente difícil. Si para abrirlo tiene que salir del expediente, ir a Vetline Ai y volver a escribir los datos del paciente, no lo va a hacer.

## Primero, relevar

Antes de construir, revisa y anota en el informe cómo funciona hoy: el enlace expediente → caso, cómo se crea un caso en Vetline Ai (pantalla y endpoint), qué datos del paciente recibe, cómo se asignan los agentes a cada médico y cómo se cobra el consumo de IA de un caso. Construye sobre eso; no dupliques la creación de casos.

## Lo que tiene que quedar

1. **Botón «Abrir caso con IA»** en tres lugares:
   - en la **atención en curso** (el lugar principal);
   - en el estado vacío de la pestaña «Casos de Vetline Ai» de la ficha;
   - en la cabecera de la ficha del paciente.
2. **El caso nace con los datos clínicos cargados**, sin que el médico reescriba nada: especie, raza, sexo, edad, peso, castrado, antecedentes y patologías permanentes, alergias, motivo de consulta y hallazgos de la atención en curso (si la hay), medicación actual y los últimos resultados de laboratorio con su rango. **No** se envían datos personales del dueño (nombre, teléfono, correo, cédula, dirección).
3. **Agente: solo los asignados al médico.** El médico elige únicamente entre los agentes que tiene asignados en Vetline Ai:
   - con uno solo, se usa directamente, sin preguntar;
   - con varios, elige entre esos; el sistema puede proponer uno según el motivo de consulta;
   - sin ninguno, el botón no ofrece agentes que no puede usar: explica que debe pedir la asignación al administrador de la clínica.
4. **Sin duplicados.** Si el paciente ya tiene un caso abierto, el botón ofrece «Continuar el caso» (y como segunda opción, «Abrir uno nuevo»).
5. **El caso vuelve al expediente.** Queda enlazado en la línea de tiempo del paciente y en su pestaña; si se abrió desde una atención, queda ligado a esa atención. Cuando el caso tiene conclusión, se ve en el expediente.
6. **Consumo visible.** Un aviso discreto de que abrir un caso consume crédito de IA de la clínica, con el mismo control de saldo que ya usa Vetline Ai (si no hay saldo, se dice antes de crear el caso).
7. **Solo donde corresponde:** visible si la clínica tiene Vetline Ai activo y el usuario es médico. Con Vetline Ai apagado, la pestaña y los botones no aparecen.
8. **Mismos patrones de interfaz** de Vetline Ai y de las demás pestañas del expediente; textos en usted.

## Pruebas

- Médico con un agente: un clic abre el caso con los datos cargados.
- Médico con varios: elige entre los suyos y solo los suyos.
- Médico sin agentes: ve el mensaje, no crea nada.
- Paciente con caso abierto: se ofrece continuar.
- El caso creado aparece en la línea de tiempo y en la pestaña del paciente, ligado a la atención.
- El caso no lleva datos personales del dueño.
- Clínica con Vetline Ai apagado: no se ve nada.
- Sin saldo de IA: se avisa antes de crear.

## Informe

El relevamiento, qué reutilizaste, qué cambió, el resultado de las pruebas y qué conviene mirar en el navegador. Despliega con el procedimiento habitual. Si necesitas una decisión mía, anótala y sigue con lo demás.
