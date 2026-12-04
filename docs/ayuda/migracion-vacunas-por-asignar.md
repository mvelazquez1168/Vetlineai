# Vacunas y desparasitaciones por asignar

## Para qué sirve

En el sistema anterior, muchas vacunas quedaron registradas **en la venta** y no en el expediente
de la mascota. La venta dice «VACUNA ANUAL, 12 de marzo, Ana Jiménez», pero no dice a cuál de las
tres mascotas de Ana se le puso.

Esta pantalla sirve para decirlo, una por una, eligiendo entre las mascotas de ese cliente. Al
asignarla:

- la vacuna queda **en el expediente** de esa mascota, con su fecha real;
- queda **su próximo vencimiento**, que es lo que hace que la clínica pueda avisarle al cliente;
- la fila sale de la lista.

## Cuándo se usa

Las primeras semanas después de la importación, de a ratos. No hace falta terminarla de una vez:
la lista espera.

Conviene hacerla **antes de encender los avisos a los clientes**, porque una vacuna sin asignar es
un recordatorio que nunca va a salir.

## Quién puede usarla

Quien administra la clínica (permiso **Configurar la clínica**). No hace falta ser médico: no se
está diagnosticando nada, se está diciendo de quién era una vacuna que ya se puso.

## Paso a paso

1. **Administración › Calidad de datos › De la migración**.
2. Abra **Vacunas y desparasitaciones por asignar**.
3. Arriba dice cuántas hay **de los últimos 18 meses** y cuántas **más antiguas**. Por omisión se
   muestran las de los últimos 18 meses, que son las que sirven para avisar. Para ver el resto,
   **Todas**.
4. Las filas vienen **agrupadas por cliente**, porque el trabajo es por cliente: se mira lo que
   tiene y se reparte.
5. Por cada aplicación, un botón por cada mascota del cliente: **Asignar a Max · perro · 4 años**.
   La especie y la edad están ahí para poder elegir sin abrir la ficha.
6. Si el cliente tiene **varias aplicaciones y son todas de la misma mascota**, abajo del grupo
   está **Asignar las 3 a Max**.
7. Si ninguna de las mascotas es la correcta, **Crear mascota…**: nombre, especie y sexo. Se crea
   en ese cliente y la aplicación se le asigna en el mismo paso.
8. Si la fila no corresponde a ninguna mascota —una vacuna que se vendió y se la llevó el cliente,
   una línea duplicada—, **No aplica…**, con su motivo.

### Clientes con vacunas y sin ninguna mascota

Más abajo en la misma pantalla está la lista de **clientes que compraron una vacuna y no tienen
ninguna mascota en Vetline**. Son los que no aparecían en ninguna cola, porque no había a quién
asignarles nada.

Con **Crear mascota…**, al crearla **se le asignan todas sus aplicaciones de una vez** y el cliente
desaparece de la lista.

## Qué NO hace

- **No le escribe a nadie.** Asignar una vacuna de 2024 no manda ningún correo ni WhatsApp. Los
  recordatorios los decide el envío diario, con su propio tope de antigüedad, y solo cuando los
  avisos están encendidos.
- **No borra nada.** «No aplica» deja la fila con su motivo: la venta sigue registrada igual.
- **No inventa fechas.** La fecha de aplicación es la de la venta, no la de hoy.
- **No asigna sola.** Si el sistema pudiera saber de qué mascota es, ya lo habría hecho en la
  importación: estas son justamente las que quedaron en duda.

## Qué pasa después

La aplicación aparece en:

- la **ficha de la mascota**, pestaña de preventivos, con su próximo vencimiento;
- la **línea de tiempo** del paciente, **con la fecha en que pasó** y no la de hoy — en la historia
  quedó lo que ocurrió ese día;
- el **certificado de vacunas**, si es una vacuna.

Y la mascota entra en los recordatorios cuando le toque, si sus avisos están encendidos.

## Preguntas frecuentes y errores comunes

**«¿Y los estudios de laboratorio?»** Tienen **su propia cola**, «Estudios de laboratorio por
asignar», con este mismo flujo: ver
[Estudios de laboratorio por asignar](migracion-estudios-por-asignar.md). Hasta el 4 de diciembre
de 2026 compartían cola con las vacunas y el número de arriba los contaba a todos: en una clínica
real son miles, así que la cola decía «2 755» y esta pantalla mostraba 97.

**«Me equivoqué y le asigné la vacuna a la mascota que no era.»** Abra la ficha de esa mascota y
borre la aplicación desde su pestaña de preventivos; después vuelva a la cola — la fila ya está
resuelta, así que para volver a asignarla hay que cargarla a mano en la mascota correcta. Conviene
mirar el nombre dos veces antes de apretar.

**«Este cliente tiene cuatro mascotas y no sé de cuál era.»** Si no se puede saber, déjela: es mejor
una fila pendiente que una vacuna en el expediente equivocado, porque de ahí sale el próximo
vencimiento y un aviso con la mascota equivocada se nota.

**«Asigné todo y el número de la cola no bajó a cero.»** Mire si está con el filtro de 18 meses: lo
más antiguo sigue ahí. Con **«Todas»** se ven todas.

**«¿Por qué me pide la especie al crear la mascota?»** Porque sin especie la ficha no sirve para
casi nada: ni para dosis, ni para esquemas de vacunación. El resto de los datos —raza, fecha de
nacimiento— se completan cuando la mascota venga; hasta entonces aparece en **Pacientes** con el
filtro **Ficha por completar**.
