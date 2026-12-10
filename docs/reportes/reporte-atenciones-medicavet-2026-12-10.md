# El reporte de atenciones de Medicavet: qué pasaba y qué dice ahora

**Fecha:** 2026-12-10 · **Reportado por:** Miguel, sobre producción · **Pantalla:** `/admin/reporte-atenciones`

Lo que Miguel vio, con el rango 01/12/2026 – 31/12/2026 y todos los médicos:

* **una sola fila**, con «Invalid Date» en «Fecha de atención», inicio 16:31, fin 17:01, sin
  expediente y colegiado `Frnc2026`;
* «Total de atenciones: 1 (Melany Velásquez Chaves: 1)»;
* «Casos del rango sin cita asociada: No hay casos sin cita en este rango».

---

## 1. El conteo de la base contra el conteo del reporte (1 al 10 de diciembre)

Medido sobre la base de producción de Medicavet, solo lectura:

| Qué se cuenta | Cuántos |
|---|---|
| **Citas completadas** — lo que el reporte contaba | **1** |
| Citas del rango, todos los estados | 6 (3 programadas, 2 en consulta, 1 completada) |
| **Atenciones del rango** — lo que el reporte debía contar | **3** (1 cerrada, 2 en borrador) |
| Atenciones del rango **con** cita | 3 |
| Atenciones del rango **sin** cita | 0 |
| Casos de Vetline Ai creados en el rango | **0** |

Y las tres atenciones, una por una:

| Día | Estado | ¿Tiene cita? | Expediente | Médico |
|---|---|---|---|---|
| 2026-12-04 | borrador | sí | 801 | Miguel Velásquez |
| 2026-12-05 | borrador | sí | 1684 | Miguel Velásquez |
| 2026-12-08 | cerrada | sí | 2167 | Melany Velásquez Chaves |

**Entonces: el «1» no era un error de filtro. Era la respuesta correcta a la pregunta
equivocada.** El reporte contaba citas completadas, y de las seis citas del rango solo una está
marcada «completada» —las otras quedaron en «programada» o «en consulta» aunque la atención se
hizo—. El número real de atenciones es **3**.

---

## 2. Los cuatro síntomas y su causa

El reporte estaba armado sobre el modelo de **Vetline Ai**: una cita que cuelga de un **caso**, y
el expediente tomado del caso. Medicavet trabaja con el de **Vetline Clinic**: la **atención** es
el registro clínico y el **paciente** tiene su número de expediente. De ahí salen los cuatro.

### 2.1 «Invalid Date»

`citas.fecha` es una columna `date`. node-postgres la convierte en un objeto `Date`, el JSON la
serializa como `"2026-12-08T00:00:00.000Z"`, y la pantalla hacía:

```js
new Date(`${iso}T00:00:00Z`)   // "2026-12-08T00:00:00.000Z" + "T00:00:00Z"
```

o sea `"2026-12-08T00:00:00.000ZT00:00:00Z"` → **Invalid Date**, literal.

Es la misma familia que D-018 y que la fecha del control de ayer: **una fecha sin hora no viaja
como instante.** Ahora sale `::text` de la base.

De paso, esa pantalla tenía **su propia copia** de `formatearFechaCorta`, con formato
`08/12/2026`, distinto del `8 dic 2026` del resto de la plataforma. Se fue: usa el compartido.

### 2.2 El total

Contaba `citas` con `estado = 'completada'`. Ahora cuenta **atenciones** no anuladas del rango, y
el total dice el reparto: «Total de atenciones: 3 — 1 cerrada, 2 en borrador».

El estado va a la vista en una columna propia. Es un respaldo para el colegio de médicos: no puede
dar por cerrada una atención que el médico dejó a medias.

### 2.3 El número de expediente

Venía de `casos.numero_expediente`, y la cita de Medicavet no tiene caso. **El paciente sí tenía
expediente: el 2167.** Ahora sale de `pacientes`.

### 2.4 «Casos del rango sin cita asociada»

Mira(ba) `casos` —los de Vetline Ai—, y Medicavet tiene **0** en el rango: el cuadro contestaba
«no hay casos sin cita» mientras había tres atenciones. Ahora son **las atenciones sin cita**, con
su fecha, su paciente y su médico, y **salen de la misma consulta** que la tabla de arriba —son un
subconjunto—, así que no hay forma de que las dos se contradigan.

El rótulo también cambió: decía «casos» y no eran casos.

---

## 3. Lo que el reporte va a mostrar ahora, con los mismos datos

Rango 01/12 – 31/12, todos los médicos, en Medicavet:

```
Total de atenciones: 3 — 2 en borrador, 1 cerrada

Fecha          Inicio  Fin    Expediente  Paciente  Estado       Colegiado
4 dic 2026     …       …      801         …         En borrador  …
5 dic 2026     …       …      1684        …         En borrador  …
8 dic 2026     16:31   17:01  2167        …         Cerrada      Frnc2026

Atenciones sin cita en la agenda
  Todas las atenciones del rango tienen su cita.
```

Las horas de la fila del 8 son las de su cita, que son las que Miguel ya veía. Las de las dos en
borrador salen de cuándo se abrió y se cerró la atención, porque sus citas no están completadas.

---

## 4. Las horas de una atención sin cita

Una atención **sin** cita no tiene hora de la agenda. Antes no aparecía en absoluto; mostrarla sin
horas tampoco sirve, porque el papel del colegio pide el horario. Así que toma las de la atención
misma: `creado_en` para el inicio, `cerrada_en` para el fin, **en la zona de la clínica**.

`AT TIME ZONE` y no `::date` a secas: el servidor corre en UTC, y en Costa Rica eso cambia de día
a las 18:00. Es D-010. Una atención cerrada a las 19:30 de un lunes aparecería el martes.

---

## 5. El PDF

Recibe exactamente los mismos datos que la pantalla, con la misma zona, y ahora lleva las mismas
columnas —entraron «Paciente» y «Estado»—. Dos cosas que cambiaron ahí:

* **la fecha se formatea sin `new Date`.** Construir un instante para imprimir un día obliga a
  elegir una zona, y la elección equivocada corre el papel un día entero. El formateador parte el
  texto `2026-12-08` y arma `8 dic 2026`;
* **«Emitido el» sí es un instante**, y va con el formateador de instantes, que recibe la zona de
  la clínica.

---

## 6. Verificación

`backend/src/scripts/verificar_reporte_atenciones.ts` — **15 aserciones, todas en verde**, en la
cadena de `antes-del-despliegue`.

Siembra el caso exacto que falló: una atención con cita, **una sin cita**, una en borrador, y una
cita completada **sin** atención (lo que el reporte contaba antes). Y afirma, entre otras:

* el total son 3 atenciones, y la cita completada sin atención **no** inventa una fila;
* la fecha llega como texto y con la forma de un día: si volviera a ser un `Date`, el «Invalid
  Date» vuelve;
* el expediente sale del paciente y se llena en las tres;
* la atención sin cita toma las horas de la atención (15:10 – 15:45) y la que tiene cita, las de la
  agenda (09:00 – 09:30);
* **el PDF se genera y no contiene «Invalid Date» ni «NaN» en ninguna parte.**

De paso, la consulta salió de `admin.routes.ts` a `reporteAtencionesDatos.ts`: un verificador no
puede importar el archivo de rutas sin arrastrar el express entero.

---

## 7. Lo que queda anotado y no se tocó

**Seis citas del rango y solo una «completada».** Dos quedaron en «en consulta» y tres en
«programada», con su atención hecha. O sea que **la agenda no se está cerrando**: alguien atiende,
escribe la atención, y la cita se queda como estaba. Eso no es de este reporte —el reporte ahora
cuenta bien igual—, pero es un dato de la operación que conviene mirar: la agenda del día siguiente
arrastra citas que ya pasaron.

Queda para la cola, no se corrigió acá.
