# Vetline Clinic — Colas de la migración: que se puedan resolver en pantalla

> **Prioridad:** después de los recordatorios del arranque (tope de antigüedad, resumen por dueño, primer contacto y tandas) y antes del #79. Es para el piloto del 9: la clínica tiene que poder asignar las vacunas pendientes sin ayuda técnica.

## El problema

En Administración › Calidad de datos › **De la migración** (`frontend/src/components/migracion/ColasDeMigracion.tsx`):

1. Cada pendiente tiene un botón «Ya está resuelto», que se lee como un **estado**. Miguel entendió que todas las vacunas estaban resueltas. Si alguien lo presiona sin haber corregido nada, el pendiente desaparece y el problema queda.
2. En «Vacunas y desparasitaciones por asignar» los candidatos se muestran como **JSON crudo** (`JSON.stringify(f.candidatos)`) y **no hay ningún control para asignar** la aplicación a una mascota. Solo «Pacientes por asignar dueño» se resuelve en la misma pantalla.
3. Los 28 clientes con vacunas recientes y sin ninguna mascota cargada (185 aplicaciones) **no aparecen en ninguna cola**.

## Lo que tiene que quedar

### 1. Vacunas y desparasitaciones por asignar, resolubles ahí mismo

Cada fila muestra en lenguaje de pantalla: tipo (vacuna o desparasitación), producto, fecha de aplicación, cliente (con enlace a su ficha) y por qué no se asignó sola (varias mascotas, especie desconocida, etc.). Y debajo:

- **un botón por cada mascota candidata del cliente**, con nombre, especie y edad («Asignar a Max · perro · 4 años»). Al presionarlo, en una sola operación: la aplicación queda en el expediente de esa mascota (como `cuidados_preventivos`), se crea su evento en la línea de tiempo (`registrarInteraccion`, con el origen de migración), se recalcula lo vigente de esa mascota según `preventivos_vigentes` y la fila sale de la cola como resuelta. **Sin disparar ningún envío.**
- **«Crear mascota»**, cuando ninguna de las candidatas es la correcta o el cliente no tiene mascotas: un formulario corto (nombre, especie, sexo, raza opcional) que crea la mascota en ese cliente y le asigna la aplicación en el mismo paso.
- **«No aplica»**, con un motivo obligatorio (aplicación duplicada, venta que no fue a una mascota, producto mal clasificado, otro).
- **Asignación en bloque:** si el mismo cliente tiene varias aplicaciones pendientes, ofrecer «Asignar todas a Max» y que se puedan desmarcar las que no correspondan.
- **Orden y filtro:** de la más reciente a la más antigua, con un filtro por antigüedad cuyo valor por defecto es **«últimos 18 meses»**, que son las que alimentan recordatorios. Un contador arriba: «83 de los últimos 18 meses · 2 600 más antiguas».

### 2. Clientes con vacunas y sin mascota

Que los 28 clientes con aplicaciones de los últimos 18 meses y sin ninguna mascota cargada aparezcan en la misma cola (o en una cola propia, «Clientes con vacunas y sin mascota»), con «Crear mascota» y la asignación de sus aplicaciones en el mismo paso.

### 3. Todas las colas de la migración

- El botón «Ya está resuelto» pasa a **«Marcar como resuelto»** y pide confirmación («¿Ya lo corrigió en la ficha?»). En las colas que se resuelven en pantalla (dueño, vacunas) no aparece: se resuelven asignando.
- Cada pendiente muestra su **estado** (pendiente, resuelto, no aplica) y, si se resolvió, quién y cuándo.
- **Ningún JSON crudo** en ninguna cola: los candidatos y detalles, siempre en lenguaje de pantalla.
- Textos en usted y patrones de interfaz de Vetline.

### 4. Asignar el dueño también desde la ficha del paciente

Las mascotas creadas desde expedientes sin dueño identificable quedaron colgadas de la ficha de paso «Dueño por identificar (importado)» (ejemplo: Teo, expediente 876). Hoy el dueño solo se asigna desde la cola «Pacientes por asignar dueño». En la ficha del paciente, cuando el dueño es la ficha de paso, el bloque **Propietario** muestra **«Asignar dueño»** con el mismo buscador de la cola (nombre, teléfono o identificación) y **«Crear cliente nuevo»**. Al asignar, la mascota pasa al cliente con todo su historial, la fila sale de la cola y, si la mascota tenía vacunas o ventas pendientes de asignar a ese cliente, se ofrece resolverlas en el mismo paso. En la cola, que se vean el nombre de dueño que traía el expediente y las últimas consultas, para reconocerlo.

### 5. Cambiar de dueño, y deshacer una asignación equivocada

Hoy no hay forma de corregir un dueño mal asignado: el único lugar del sistema que cambia el dueño de una mascota es la asignación de la cola (`migracion/estado.ts`), y una vez resuelta la fila no se puede revertir. Que exista:

- En la ficha de **cualquier** paciente, en el bloque Propietario: **«Cambiar de dueño»**, con el mismo buscador y «Crear cliente nuevo». Sirve para corregir un error y también para los casos reales (la mascota pasa a otro miembro de la familia).
- Junto a «Cambiar de dueño», **«Dejar sin dueño»**: la mascota vuelve a la ficha de paso «Dueño por identificar (importado)» y entra (o vuelve) a la cola «Pacientes por asignar dueño», para asignarla después. Sirve cuando se asignó mal y todavía no se sabe quién es el dueño correcto.
- Pide un motivo (error de asignación, cambio de dueño, otro) y queda registrado quién, cuándo, el dueño anterior y el nuevo, visible en la línea de tiempo del paciente.
- La mascota conserva todo su historial clínico. Las ventas, paquetes y facturas ya emitidas **no** cambian de cliente (son del que pagó); lo pendiente (paquete activo, recordatorios futuros) se ofrece mover al dueño nuevo.
- En la cola «Pacientes por asignar dueño», las filas resueltas en los últimos 7 días muestran **«Deshacer»**, que devuelve la mascota a la ficha de paso y la fila a pendiente.
- Permiso: recepción y administración (el mismo que edita la ficha del paciente).

### 6. Confirmar antes de asignar (y sugerir al dueño probable)

Hoy, en «Pacientes por asignar dueño» (964 filas), basta un clic en un resultado del buscador para que la mascota quede asignada, sin confirmación. Con un error de dedo, la mascota pasa a otro cliente y no hay forma de revertirlo. En **todas** las asignaciones de las colas y de la ficha (dueño de una mascota, mascota de una vacuna, cambio de dueño):

- Al elegir, aparece una **confirmación** con los datos para reconocer al cliente: nombre, identificación, teléfono, sus mascotas actuales y su última visita. Por ejemplo: «¿Asignar a TOÑO al cliente Juan José Méndez Campos (cédula 1-2345-6789, 2 mascotas: Rocky, Luna; última visita: marzo 2026)?». Botones «Asignar» y «Cancelar».
- **Sugerencia del dueño probable:** el buscador viene precargado con el nombre de dueño que traía el expediente («juan jose mendez campos») y muestra primero los clientes más parecidos, con el motivo por el que no se unió solo (varios clientes con ese nombre, o ninguno igual).
- Después de asignar, durante unos segundos, un aviso con **«Deshacer»**, además del «Deshacer» de 7 días de la cola.

## Pruebas

- Asignar una aplicación a una mascota candidata: aparece en su pestaña Vacunas o Desparasitaciones y en la línea de tiempo, su estado de vencido se recalcula y la fila sale de la cola.
- Crear mascota desde la cola: la mascota nace en el cliente correcto y con la aplicación asignada.
- Asignación en bloque con una desmarcada: solo se asignan las marcadas.
- «No aplica» exige motivo y queda registrado.
- Ninguna de estas acciones dispara un correo ni un recordatorio.
- El filtro de 18 meses y el contador coinciden con los datos.
- Ninguna cola muestra JSON.
- Asignar el dueño desde la ficha de Teo (exp. 876): queda con su dueño real, conserva su historial y sale de la cola.
- Cambiar de dueño a una mascota: conserva su historial, el cambio queda en la línea de tiempo con motivo, y sus ventas pasadas siguen en el cliente anterior.
- Ninguna asignación ocurre con un solo clic: siempre hay confirmación con los datos del cliente.
- El buscador de la cola viene precargado con el nombre que traía el expediente.
- «Deshacer» en una asignación reciente devuelve la mascota a la ficha de paso y la fila a pendiente.

## Informe

Qué cambió, resultado de las pruebas, los números de cada cola antes y después, y qué mirar en el navegador. Despliega con el procedimiento habitual y **detente**: el #79 sigue en pausa hasta que Miguel lo indique.
