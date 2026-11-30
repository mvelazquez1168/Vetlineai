<!-- ayuda permisos=clinica.configurar -->
# Salas y equipos

## Para qué sirve

Que la agenda sepa **dónde** se atiende y **con qué**, para no ofrecer un horario que en realidad
no se puede dar: dos cirugías en el único quirófano, o dos ecografías con un solo ecógrafo.

## Cuándo se usa

- Al empezar a usar la agenda.
- Cuando la clínica suma un consultorio, un equipo nuevo o uno sale a reparación.

## Quién puede usarla

Verla, todo el personal de la clínica. **Cargar y editar**, quien tenga *Configurar la clínica*,
que por omisión es el administrador.

## Paso a paso

1. *Administración › Clínica › **Salas y equipos***.
2. **+ Nueva sala**: el nombre («Quirófano 1», «Consultorio 2») y el tipo.
3. **+ Nuevo equipo**: el **nombre del equipo**, la **categoría** —de una lista: Diagnóstico por
   imagen, Laboratorio, Cirugía, Anestesia, Odontología, Otro— y **cuántos hay**. Si su categoría
   no está, **Otra…** la agrega al catálogo de la clínica y queda disponible para la próxima vez.
4. Para que la agenda los **exija sola**, hay que pedirlos en un tipo de cita: *Administración ›
   Clínica › Agenda › Tipos de cita*. Pero no hace falta esperar a eso: desde el 28 de noviembre de
   2026 **cualquier cita puede tomar un equipo a mano** (vea
   [Reservar un equipo en una cita](#reservar-un-equipo-en-una-cita), más abajo).

### Reservar un equipo en una cita

En **Nueva cita** y **Editar cita**, al lado de *Sala*, hay un campo **Equipos** con los equipos
activos de la clínica:

- Los que **exige el tipo de cita** aparecen marcados y dicen *requerido por el tipo*. No se pueden
  desmarcar: una «Ecografía abdominal» sin ecógrafo no es una ecografía. Si hace falta cambiarlo, se
  cambia el tipo de cita.
- Los demás se marcan y desmarcan con un clic. Es el caso de todos los días: la consulta en la que
  **la necesidad aparece en el momento**.
- Si de un equipo **hay más de uno**, el chip lo dice.

Al elegir la hora, si la sala o algún equipo están ocupados, aparece un aviso que dice **qué** está
ocupado y **a qué hora sí se puede**, con un botón para mover la cita a ese horario. Se puede
guardar igual: la agenda avisa, no impide.

### Ver la ocupación de un equipo

En la agenda, el panel de filtros tiene **Equipo**. Eligiendo uno se muestran **solo las citas que
lo reservaron**: es la forma de responder «¿cómo viene la ocupación del ultrasonido esta semana?».

## Un ejemplo con números

La clínica tiene **un** quirófano y **dos** ecógrafos.

El tipo de cita «Cirugía» exige el quirófano; «Ecografía» exige el ecógrafo con cantidad 2.

A las 10:00 ya hay una cirugía: la agenda **no ofrece** otra cirugía a esa hora. Pero sí ofrece
**dos** ecografías a las 10:00, y la tercera no.

## Qué pasa después

- Los huecos que la agenda ofrece pasan a tener en cuenta la sala y el equipo.
- En el detalle de una cita se ve qué sala y **qué equipos** quedaron reservados. Antes del 28 de
  noviembre de 2026 la cita ocupaba los equipos y no los mostraba: para saber cuál había quedado
  tomado había que entrar a editarla.
- Un médico con el permiso de **sobrecarga** puede agendar igual sobre un recurso ocupado,
  diciendo por qué. Queda registrado.

## Preguntas frecuentes y errores comunes

**¿Por qué no puedo borrar una sala?**
Porque las citas pasadas la usaron, y borrarla se las llevaría por delante. Se **desactiva**: deja
de ofrecerse y la historia queda intacta. Para verla de nuevo, marque *Ver también los
desactivados*.

**Desactivé una sala por error.**
Marque *Ver también los desactivados* y toque **Activar**. Antes del 28 de noviembre de 2026 solo
se podía apagar, nunca volver a encender; ya no.

**¿Para qué sirve «cuántos hay»?**
Es lo que permite agendar en paralelo. Con cantidad 1, el equipo es un cuello de botella y la
agenda lo trata así. Con cantidad 3, acepta tres citas simultáneas que lo necesiten.

**¿Puedo agregar un equipo a una cita que no lo exige?**
Sí, y es para lo que se construyó: se marca en el campo **Equipos** de la cita. Bloquea el horario
igual que uno exigido por el tipo — el motor no distingue de dónde salió.

**Agregué una categoría de equipo y desaparecieron las demás.**
No debería: al guardar la primera categoría propia, el sistema **copia** las de Vetline al catálogo
de la clínica, así que quedan todas. Si ve que falta alguna, está en *Administración › Catálogos ›
Categorías de equipo*, probablemente desactivada.

**Cargué los equipos y la agenda no cambió nada.**
Falta la otra mitad: hay que decir **qué tipo de cita los exige**. Un equipo que ningún tipo de
cita pide no restringe nada — la columna *Lo exigen* de la tabla lo dice.

**La agenda dice «Sin salas configuradas».**
Ese aviso lleva directo a esta pantalla.
