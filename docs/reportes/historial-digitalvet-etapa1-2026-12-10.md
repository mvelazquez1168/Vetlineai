# Historial clínico de Digital Vet — Etapa 1, relevamiento

**Fecha:** 2026-12-10 · **Prompt:** `docs/prompts/vetline-clinic-historial-digitalvet.md` ·
**Solo lectura, no se cambió ningún dato**

---

## 0. La conclusión primero

**El historial clínico YA ESTÁ importado en Vetline, en la tabla `atenciones`, con sus once
campos y su fecha real.** No es texto libre en una nota: motivo, anamnesis, diagnóstico, plan,
recomendaciones y laboratorio están cada uno en su columna.

Entonces, según el propio prompt («si el relevamiento muestra que el historial ya está completo en
Vetline y solo falta mostrarlo, saltar directo a la etapa 3»), **lo que sigue es la etapa 3**, con
una salvedad grande que hay que confirmar con un conteo:

> **La línea de tiempo del expediente NO lee `atenciones`: lee `crm_interacciones`.** Una atención
> importada aparece en la ficha solo si además existe su fila de evento. Ese relleno existe
> (`registrarEventosDeLoImportado`), **se corre a mano** con un guion de operación, y no hay ningún
> job ni ruta que lo dispare. Si en Medicavet no se corrió después de agregar el tipo
> `atencion_cerrada` a la lista, el historial está cargado y **no se ve**.

Es exactamente el defecto que ya pasó el 3 de diciembre con los preventivos de Maylo: 3 064 filas
cargadas y cero eventos, las pestañas decían «Nada registrado de este tipo».

**Lo que falta medir para cerrar esto es un conteo de dos líneas, y hoy no lo puedo correr**: ver
la sección 6.

---

## 1. Qué se migró del historial clínico, y dónde quedó

Lo hace `backend/src/migracion/etapa2Carga.ts` y `etapa2Clinico.ts`, desde el reporte de
**expedientes** de Digital Vet.

| Qué | Dónde quedó en Vetline | Cómo se marca |
|---|---|---|
| La consulta entera | `atenciones` | `origen_sistema = 'digital_vet'`, `origen_id`, `importado_en` |
| Motivo de consulta | `atenciones.motivo_consulta` | |
| Detalle (anamnesis y examen) | `atenciones.anamnesis` | |
| Diagnóstico presuntivo | `atenciones.evaluacion` | |
| Plan de tratamiento | `atenciones.plan_tratamiento` | |
| Recomendaciones | `atenciones.indicaciones_cliente` | |
| Seguimiento + Notas + Exámenes de laboratorio | `atenciones.nota_medica` (los tres, separados por línea en blanco) | |
| Médico | `atenciones.medico_id` si el nombre coincide con una persona de la clínica; si no, el nombre crudo en `medico_nombre_origen` | |
| Fecha de la consulta | `creado_en` **y** `cerrada_en`, las dos con la fecha real | la atención nace `estado = 'cerrada'` |
| Recetas del plan | `recetas` + `receta_items`, solo lo inequívoco | |
| Exámenes de laboratorio | `exp_estudios_lab` con `es_externo = true`, `estado = 'resultado_recibido'`, la conclusión en `observaciones` y **sin una sola fila de resultados** | |
| Patología permanente | `exp_problemas` (lista de problemas del paciente) | |
| Vacunas y desparasitaciones | `cuidados_preventivos` con `historico = true` | |
| Lo que no se pudo vincular | `mig_pendientes`, por cola | |

Dos decisiones del importador que conviene recordar al construir la vista:

* **no se inventan valores de laboratorio.** De 574 consultas con exámenes, unas 11 traen números
  con unidades. Un hemograma sin valores igual dice que se hizo, cuándo y qué vio el médico; eso es
  lo que se carga. Las gráficas de evolución empiezan con los estudios nuevos;
* **el plan de tratamiento se guarda tal cual** dentro de la atención, y solo se estructura en
  `recetas` lo que viene sin ambigüedad.

---

## 2. Qué trae una consulta de Digital Vet

Las columnas que el lector busca en el reporte de expedientes —con sus variantes de nombre, porque
el export cambia según cómo se pida—:

```
Id / Consulta / expediente        → la clave de origen
Fecha / Fecha Consulta            → la fecha de la consulta
Usuario / Médico / Veterinario    → quién atendió
No. expediente / Expediente       → con qué paciente se liga
Cliente, Mascota                   → para el cruce cuando el expediente no alcanza
Motivo de consulta
Detalle (anamnesis y examen)
Diagnóstico presuntivo
Plan de tratamiento
Recomendaciones
Seguimiento
Notas / Observaciones
Exámenes de laboratorio
Patología permanente
```

**No se tomó ningún dato de un paciente real para este informe.** Las columnas salen del código
del lector (`etapa2Carga.ts`), no de un archivo con datos.

Lo que **no** trae el reporte, y por eso no está en Vetline:

* **adjuntos** —radiografías, fotos, PDF—: el reporte de expedientes es tabular y no los
  referencia. Ninguna parte de la migración escribe en `archivos` desde el historial clínico;
* **signos vitales estructurados** (peso, temperatura, FC, FR): si el médico los escribió, vienen
  dentro del texto de «Detalle», no en columnas propias;
* **valores de laboratorio**, por lo dicho arriba.

---

## 3. Cómo se vincula una atención con su paciente

Dos pasos, los dos en `etapa2Carga.ts`:

1. **La atención con su origen**: `atenciones.origen_id = claveDeOrigen(origenId)`, y si el reporte
   no trae id de consulta, se arma con `expediente-fecha`. Antes de insertar, busca por
   `(tenant_id, origen_sistema, origen_id)`: **por eso el importador es idempotente** y correrlo dos
   veces no duplica.
2. **El paciente**: por el número de expediente de Digital Vet contra `pacientes` —que se
   importaron en la etapa 1 con su propio `origen_id`— y, cuando el expediente no alcanza, por
   nombre de cliente + mascota.

Lo que no se puede vincular **no se descarta en silencio**: va a `mig_pendientes` con su cola
—`consulta_sin_cargar` cuando no hay paciente al que colgarla— y se ve en Calidad de datos →
Migración.

---

## 4. Lo que hay hoy en `datos-locales/digitalvet/`

```
medicavet-costos-digitalvet-2026-12-08.csv       (122 KB) — insumos: costo, precio, existencia
medicavet-proveedores-digitalvet-2026-12-08.csv  (6,6 KB) — proveedores
```

**Ninguno de los dos es del historial clínico.** El reporte de **expedientes** que alimentó la
importación del 27 de noviembre no está en la carpeta: los datos reales no se guardan en el repo,
y esa carpeta se limpió.

Eso no bloquea nada por ahora —el historial ya está en la base— pero sí significa que **una corrida
en seco de la etapa 2 no se puede hacer hoy**: no hay archivo contra el que correrla.

---

## 5. Qué habría que descargar de Digital Vet

Solo si los conteos de la sección 6 muestran que falta historial. En ese caso, y en este orden:

1. **Transacciones → Expedientes** (el reporte de consultas), el mismo que se usó el 27 de
   noviembre, con el rango completo de la clínica. Es el que trae las catorce columnas de la
   sección 2.
2. **Adjuntos**, si Digital Vet permite exportarlos: es lo único que con certeza **no** está en
   Vetline. Si no hay un reporte, hace falta saber si la pantalla del expediente permite
   descargarlos uno por uno —en ese caso no es un trabajo de importación, es una decisión de si vale
   la pena.

No pido credenciales de Medicavet ni entro a ese sistema.

---

## 6. Lo que NO pude medir hoy, y por qué

Los conteos del punto 3 del prompt —cuántos pacientes tienen historial, cuántos lo muestran,
cuántos no, y el rango de fechas— **salen de la base de Medicavet en producción, y hoy no tengo
acceso**: el SSH al servidor no responde desde acá (cuatro intentos, «connection timed out»),
aunque el sitio está sano (`/api/health` responde 200). No toqué el grupo de seguridad ni las
reglas de red.

Las tres consultas que faltan correr, para cuando vuelva el acceso:

```sql
-- a. Cuánto historial hay, y de cuándo a cuándo
SELECT count(*) AS atenciones_importadas,
       count(DISTINCT paciente_id) AS pacientes_con_historial,
       min(creado_en)::date AS desde, max(creado_en)::date AS hasta
  FROM atenciones a JOIN tenants t ON t.id = a.tenant_id
 WHERE t.nombre = 'Medicavet' AND a.origen_sistema = 'digital_vet';

-- b. CUÁNTAS SE VEN HOY EN LA FICHA (la que decide si hace falta la etapa 2)
SELECT count(*) AS importadas,
       count(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM crm_interacciones i
          WHERE i.tipo = 'atencion_cerrada' AND i.origen_tabla = 'atenciones'
            AND i.origen_id = a.id)) AS con_evento_y_visibles
  FROM atenciones a JOIN tenants t ON t.id = a.tenant_id
 WHERE t.nombre = 'Medicavet' AND a.origen_sistema = 'digital_vet';

-- c. Cuántas quedaron sin vincular
SELECT cola, count(*) FROM mig_pendientes p JOIN tenants t ON t.id = p.tenant_id
 WHERE t.nombre = 'Medicavet' AND p.estado = 'pendiente' GROUP BY 1;
```

**La (b) es la que decide el camino**: si `con_evento_y_visibles` es mucho menor que
`importadas`, no hay que importar nada —hay que correr el relleno de eventos, que ya existe:

```
node dist/operacion/eventosDeLoImportado.js --tenant <uuid>            # en seco
node dist/operacion/eventosDeLoImportado.js --tenant <uuid> --aplicar  # aplicando
```

Es idempotente (`ON CONFLICT DO NOTHING`), usa la fecha real del registro y **no dispara ningún
envío**: registrar un evento no manda nada.

---

## 7. Lo que la etapa 3 va a necesitar, visto desde el código

Para no sorprenderse al construirla:

1. **La línea de tiempo ya distingue lo importado**: `resumenAtencion.ts` devuelve
   `importada: Boolean(f.origen_sistema)`, así que la etiqueta «Digital Vet» tiene de dónde salir.
2. **«Ver la atención completa» todavía no existe** —es el punto 5 de la cola de Miguel—, y es
   justo la vista que la etapa 3 necesita. Conviene construirla **una sola vez**, sirviendo a los
   dos: una atención de Vetline y una importada. La diferencia es que la importada no tiene examen
   por sistemas ni signos estructurados, así que esas secciones tienen que saber decir «no se
   registró» en vez de dibujarse vacías.
3. **El médico puede no ser una persona del sistema**: `medico_nombre_origen` guarda el nombre
   crudo. La vista completa tiene que mostrarlo, y no «—».
4. **El asesor y el resumen del paciente** leen el expediente por las mismas funciones, así que
   heredan el historial sin trabajo extra en cuanto los eventos existan.

---

## 8. Resumen para decidir

| Pregunta del prompt | Respuesta |
|---|---|
| ¿Qué se migró? | La consulta entera en `atenciones`, con once campos, más recetas, estudios, problemas y preventivos |
| ¿Qué trae una consulta de DV? | Catorce columnas, listadas en §2. Sin adjuntos ni valores de laboratorio |
| ¿Cuántos pacientes tienen historial y cuántos lo ven? | **Pendiente**: hace falta la base de producción (§6) |
| ¿Falta descargar algo? | El reporte de expedientes **no está** en `datos-locales/` (no bloquea hoy). Los **adjuntos** nunca se importaron |
| ¿Cómo se vinculan? | Por `origen_id` de la consulta y el número de expediente del paciente; lo que no liga va a `mig_pendientes` |
| ¿Hace falta la etapa 2? | **Probablemente no.** La sospecha fuerte es que falta el relleno de eventos, no la importación |
