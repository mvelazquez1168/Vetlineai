# Migración y envíos

## Para qué sirve

Dos cosas que van juntas:

1. Ver **de dónde salieron los datos** de la clínica cuando vinieron de otro sistema, y resolver
   lo que la importación no pudo resolver sola.
2. **Encender los envíos** al terminar. Mientras una clínica está entrando, Vetline no le escribe
   a ningún cliente, y el día que la clínica decide que sí, se enciende acá.

## Cuándo se usa

Las primeras semanas, una vez. Después, solo si hace falta volver a apagar los envíos.

## Quién puede usarla

Quien administra la clínica (permiso **Configurar la clínica**). Es la misma persona que decide
precios y horarios: encender los envíos es una decisión de la dirección, no una tarea de
mostrador.

## Paso a paso

### Ver cómo quedó la importación

1. **Administración › Migración y envíos**.
2. Arriba dice si los envíos están **apagados** o **encendidos**.
3. **Lo que se importó** cuenta clientes, mascotas y servicios que vinieron del otro sistema.
4. **Las corridas** lista cada vez que se corrió la importación. Una corrida en modo *ensayo en
   vacío* calculó todo y no escribió nada: sirve para ver qué pasaría antes de que pase.

### Resolver lo que quedó pendiente

1. **Administración › Calidad de datos › De la migración**.
2. Cada fila es una cola. El número de la derecha es cuánto falta; en verde significa que no
   falta nada.
3. Al abrir una cola se ven los casos, cada uno con **qué pasa** escrito en castellano, su
   **estado** —pendiente, resuelto o no aplica— y un enlace a la ficha donde se arregla.
4. Primero corrija el dato en la ficha. **Después** vuelva acá y use **Marcar como resuelto**: la
   pantalla le pregunta *«¿Ya lo corrigió en la ficha?»* y guarda, si usted quiere, qué corrigió.
   Si el caso no aplica —un servicio que la clínica no va a facturar nunca, por ejemplo—, **No
   aplica**, con su motivo.

> **Marcar como resuelto no corrige nada.** Solo dice que usted ya lo corrigió. Si lo aprieta sin
> haber tocado la ficha, el dato queda malo y encima se pierde el recordatorio de que estaba malo.

Las filas ya resueltas se siguen viendo, abajo de las pendientes, con **quién** las resolvió y
**cuándo**. Las que cerró el sistema solo dicen «automático».

**Tres colas se resuelven acá mismo**, sin ir a otra pantalla, y por eso no ofrecen «Marcar como
resuelto»:

- **Pacientes por asignar dueño**: hay un buscador y, al elegir el cliente, la mascota pasa a su
  ficha. Ver [Cambiar de dueño una mascota](paciente-cambiar-de-dueno.md).
- **Vacunas y desparasitaciones por asignar**: se elige a cuál mascota del cliente se le aplicó.
  Ver [Vacunas y desparasitaciones por asignar](migracion-vacunas-por-asignar.md).
- **Servicios sin CABYS**: se busca el código una vez y se aplica a todos los servicios que van con
  él. Ver [El código CABYS de los servicios y los productos](codigo-cabys.md).

### Encender los envíos

1. En **Migración y envíos**, botón **Encender los envíos…**.
2. La confirmación dice **a cuántos clientes se les podría escribir** y cuántas cosas quedan sin
   revisar. Léalo: ese número es la decisión.
3. **Sí, encender los envíos**.

Queda registrado quién lo hizo y cuándo. Se puede volver a apagar con **Volver a apagarlos**.

## Qué NO hace

- **No importa nada desde la pantalla.** La importación la corre quien administra el servidor,
  con los archivos del otro sistema. Acá se ve el resultado.
- **No borra ni descarta nada.** Marcar una cola como resuelta no borra el dato; solo saca el
  caso de la lista de pendientes.
- **No manda mensajes.** Encender los envíos solo quita el freno: a partir de ahí mandan los
  avisos que estén activos en **Administración › Notificaciones**, con las reglas de siempre
  (consentimiento del cliente, franja horaria, topes).

## Lo que conviene saber

**Con los envíos apagados, los avisos se siguen registrando.** No se mandan, pero queda la
anotación con el motivo. Sirve para ver, antes de encender, qué se habría mandado.

**Las mascotas sin dueño sí están cargadas.** Aparecen colgadas de una ficha llamada
*Dueño por identificar (importado)*. Están en el sistema, se pueden buscar y tienen su expediente;
lo único que les falta es el dueño real. No se dejaron afuera a propósito: una mascota que existe
en la clínica y no existe en el sistema es una mascota que alguien va a volver a dar de alta a
mano el día que entre por la puerta, con otro número de expediente.

**El número de expediente del sistema anterior se conserva** cuando está libre. Cuando chocaba con
uno que ya existía en Vetline, la ficha lleva una etiqueta **Antes N.º …** con el viejo, porque la
clínica lo va a seguir buscando por ese número durante meses.

**La antigüedad del cliente es la que traía.** Un cliente que entró al otro sistema en 2019 figura
como cliente desde 2019, no desde el día de la importación. Por eso no le llega la bienvenida de
cliente nuevo ni el festejo del primer año.

**Correr la importación otra vez no duplica nada**, y tampoco pisa lo que la clínica corrigió:

| Lo que trajo antes | Lo que hay hoy en Vetline | Lo que trae ahora | Qué pasa |
|---|---|---|---|
| 8888-1234 | 8888-1234 | 8888-9999 | Se actualiza: nadie lo había tocado |
| 8888-1234 | 7777-0000 (corregido acá) | 8888-1234 | No pasa nada |
| 8888-1234 | 7777-0000 (corregido acá) | 8888-9999 | **Conflicto**: se deja el de acá y va a la cola |

## Si algo sale mal

**La pestaña «De la migración» no aparece.**
Necesita el permiso **Configurar la clínica**. Si lo tiene y sigue sin verla, la clínica no tiene
datos importados: no hay nada que mostrar.

**Encendí los envíos y no salió ningún mensaje.**
Encender quita el freno de la migración, pero los avisos tienen su propio interruptor en
**Administración › Notificaciones**, y cada cliente tiene su consentimiento. Revise los dos.

**Encendí los envíos sin querer.**
**Volver a apagarlos**, en la misma pantalla. Los mensajes que ya salieron no vuelven, pero el
freno queda puesto de nuevo al instante.

**Un cliente aparece dos veces.**
Es lo que la cola **Posibles duplicados** lista. Se unifican desde
**Administración › Calidad de datos › Posibles duplicados**, que conserva el historial de los dos.

**Una mascota quedó con el dueño equivocado.**
Se cambia desde la ficha de la mascota. La unión se hizo por el nombre del dueño escrito a mano en
el otro sistema, así que dos clientes con nombres parecidos pueden haberse cruzado; por eso lo
ambiguo nunca se adivinó y quedó en la cola.
