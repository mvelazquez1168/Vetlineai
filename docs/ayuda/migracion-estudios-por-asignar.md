# Estudios de laboratorio por asignar

## Para qué sirve

Para poner en el expediente de la mascota correcta los **análisis de laboratorio** que vinieron del
sistema anterior y que no se pudieron ligar solos.

El reporte de ventas de Digital Vet dice de qué **cliente** fue el hemograma, no de **cuál de sus
mascotas** era la muestra. Cuando el cliente tenía una sola mascota, la carga lo resolvió sola;
cuando tenía tres, la fila quedó esperando a que una persona elija.

Es la cola más grande de la migración: en una clínica real son **miles de filas**.

## Cuándo se usa

- En los **días posteriores a la carga**, junto con el resto de las colas.
- Cuando alguien pregunta por un resultado viejo y no aparece en el expediente de su mascota.
- Al cerrar la migración: lo que no valga la pena resolver una por una se **cierra en bloque** con
  su motivo, en vez de quedar pendiente para siempre.

## Quién puede usarla

Quien configura la clínica: permiso `clinica.configurar` (Administración › **Calidad de datos** ›
**De la migración**). Es la misma persona que resuelve el resto de las colas.

## Paso a paso

1. **Administración › Calidad de datos › De la migración**.
2. Abra **«Estudios de laboratorio por asignar»**. Arriba dice cuántos son de los últimos 18 meses
   y cuántos más viejos.
3. Las filas vienen **agrupadas por cliente**, porque el trabajo es por cliente: «Ana tiene dos
   mascotas y tres estudios sin asignar» se resuelve mirando los tres juntos.
4. En cada estudio hay **un botón por mascota del cliente**, con su especie y su edad:
   **«Asignar a Max · canino · 4 años»**.
5. Si los estudios de ese cliente son **todos de la misma mascota**, abajo del grupo está
   **«Asignar los 3 a Max»**. La casilla de cada fila sirve para dejar afuera el que no corresponde
   sin perder el bloque.
6. Si **no se puede saber de cuál mascota era**, use **«No aplica…»** y elija el motivo. La fila
   queda cerrada con ese motivo; nada se borra.
7. Si el cliente **no tiene ninguna mascota cargada**, use **«Crear mascota…»**: se crea y se le
   asignan sus estudios en el mismo paso.

### El cierre en bloque de lo viejo

**«Cerrar en bloque los viejos…»** cierra de una vez todos los estudios de más de N meses.

Primero **cuenta**: dice «se van a cerrar 2 359» y recién después se confirma. Son miles de filas y
no hay «deshacer» de a miles.

El mínimo es **6 meses**. Un cierre en bloque de «lo de los últimos tres meses» no es limpiar la
cola: es taparla.

## Qué NO hace

- **No le escribe a ningún cliente.** Y acá es más fuerte que en las vacunas: un estudio **no
  vence**, así que no entra en ninguna vista de preventivos ni en el envío diario de recordatorios.
  Puede asignar dos mil estudios sin que salga un solo correo.
- **No inventa valores.** Digital Vet no exporta los resultados numéricos, así que el estudio queda
  **sin valores** y su observación lo dice con esas palabras: no se perdieron, nunca estuvieron. Si
  el médico escribió una conclusión en la consulta de ese día, esa conclusión sí queda.
- **No borra nada.** Ni al descartar, ni al cerrar en bloque: la venta sigue registrada y la fila
  conserva su motivo.
- **No le asigna el estudio a la mascota de otro cliente**: si lo intenta, se rechaza y se dice por
  qué.

## Qué pasa después

Al asignar un estudio:

1. queda en el expediente de esa mascota, en su pestaña de **estudios**, con la **fecha del día en
   que se hizo** —no la de hoy—;
2. si ese día hubo una consulta de esa mascota, **el estudio queda colgado de esa consulta**, que es
   donde el médico lo busca;
3. queda su evento en la **línea de tiempo** del cliente y de la mascota;
4. la fila sale de la cola como **resuelta**, diciendo a quién se asignó.

## Preguntas frecuentes y errores comunes

**«¿Por qué el estudio no tiene resultados?»** Porque el sistema anterior no los exporta. Lo que
viajó es que el estudio se hizo, cuándo, y de qué laboratorio era. Los números, si hacen falta, hay
que pedirlos al laboratorio.

**«Me equivoqué de mascota.»** Abra la ficha de esa mascota y borre el estudio desde su pestaña de
estudios; después cárguelo a mano en la correcta. La fila de la cola ya quedó resuelta.

**«El cliente tiene cuatro mascotas y no sé de cuál era.»** Si no se puede saber, use «No aplica»
con el motivo, o déjelo pendiente. Un estudio en el expediente equivocado es peor que un estudio
que falta: queda como historia clínica de un animal que no lo tuvo.

**«Asigné todo y el número no bajó a cero.»** Mire si está con el filtro de 18 meses: lo más
antiguo sigue ahí. Con **«Todos»** se ven todas.

**«¿Esto es lo mismo que la cola de vacunas?»** Es el mismo flujo a propósito —la pregunta es la
misma—, pero son dos colas distintas: las vacunas van a los preventivos y fijan un próximo
vencimiento; los estudios van al expediente y no vencen. Hasta el 4 de diciembre de 2026
compartían cola y el número que mostraba la pantalla no cuadraba con el de la cola.

## Glosario

- **Cola de la migración** — lo que el guion de carga no pudo resolver con certeza y dejó anotado
  en vez de descartarlo en silencio.
- **Candidata** — una mascota del cliente entre las que hay que elegir.
- **«No aplica»** — la fila se cierra con un motivo, sin escribir nada en ningún expediente.
- **Cierre en bloque** — cerrar de una vez todas las filas más viejas que un plazo, con el motivo
  escrito en cada una.
