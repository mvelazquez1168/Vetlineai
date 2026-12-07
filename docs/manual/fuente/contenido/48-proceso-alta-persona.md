---
id: proceso-alta-persona
titulo: Dar de alta a alguien del equipo
icono: personas
resumen: De la invitación a su primer día de trabajo.
bajada: Por qué se invita en vez de crear un usuario, qué hay que revisar antes de que entre y qué le falta para poder recetar.
origen: sistema
modulo: expediente
---

## El recorrido

{{esquema proceso-alta-persona | De la invitación al primer turno cargado.}}

## Paso a paso, y dónde está cada cosa

| # | Qué se hace | Detalle |
|---|---|---|
| 1 | **Invitar** | [Personal y roles](cap:personal#como-entra-alguien-nuevo) |
| 2 | **Reservar el cupo** | Pasa solo |
| 3 | **Aceptar y elegir clave** | La persona, desde su correo |
| 4 | **Revisar sus permisos** | [Roles y permisos](cap:personal#roles-y-permisos) |
| 5 | **Asignarle agentes de IA** | [Personal y roles](cap:personal) |
| 6 | **Cargarle el turno** | [Turnos](cap:personal#turnos) |

## Por qué se invita

:::importante
**Nadie crea un usuario con una contraseña puesta a mano.** Se manda una invitación y **la persona
elige su propia clave**.

La diferencia no es de comodidad: una contraseña que alguien más eligió y pasó por WhatsApp deja
de ser una firma. Lo que ese médico firme después tiene que ser suyo.
:::

## Lo que hay que revisar antes del primer día

| Qué | Por qué |
|---|---|
| **Los roles** | Una persona puede tener varios, y se suman |
| **La colegiatura**, si es médico | **Sin ella no puede recetar**, aunque tenga el permiso |
| **Los permisos que se encienden aparte** | Cargar ítems en una atención, aplicar descuentos, ver costos |
| **Los agentes de IA** | Un médico sin agentes asignados no ve ninguno |
| **El turno** | Y las sedes, si hay más de una |

:::consejo
El error más común es invitar a un médico sin colegiatura: entra, ve el expediente, escribe… y al
emitir la receta se encuentra con que no puede. Cárguela al invitar.
:::

## Cuando no sale así

| Lo que pasa | Qué hacer |
|---|---|
| No quedan cupos | Una invitación pendiente **ya ocupa uno**: cancele las que no van, o amplíe el plan |
| La invitación no llegó | Revise la dirección y la carpeta de no deseados; sigue pendiente hasta aceptarse o cancelarse |
| La persona ya trabajó antes acá | Si está desactivada, reactívela en vez de invitarla de nuevo |
| Es administradora **y** médica | Déle los dos roles: ve la suma de los dos |
| Se va de la clínica | **Desactívela**, no la borre: lo que firmó tiene que seguir con su nombre |

## Relacionado

- [Personal, roles, turnos y comisiones](cap:personal)
- [Qué es Vetline Clinic y cómo entrar](cap:entrar)
- [Receta](cap:receta)
- [Caso con IA](cap:caso-ia)
