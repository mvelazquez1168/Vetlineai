# Vetline Clinic — Historial clínico de Digital Vet en el expediente

## Resultado esperado
Cada paciente de Medicavet muestra en su expediente todas sus atenciones históricas de Digital Vet, en orden cronológico y junto a las atenciones hechas en Vetline. El médico las abre con la misma vista de «Ver la atención completa», en solo lectura.

## Etapa 1 — Relevamiento (solo lectura, sin cambiar datos)
Antes de construir, entregar un informe con:
1. Qué se migró de Digital Vet sobre el historial clínico: qué tablas o campos, en qué tablas de Vetline quedaron y cuántos registros hay. Puede estar en atenciones, notas, línea de tiempo, adjuntos o texto libre.
2. Qué contiene una atención de Digital Vet en los archivos disponibles en `datos-locales/digitalvet/`: fecha, médico, motivo, anamnesis, examen, diagnóstico, tratamiento, recetas, vacunas, adjuntos. Usar el ejemplo de un paciente real, sin copiar los datos al repo ni al informe más allá de lo mínimo.
3. Cuántos pacientes tienen historial en Digital Vet, cuántos lo muestran hoy en Vetline y cuántos no. Indicar el rango de fechas.
4. Qué falta descargar de Digital Vet, si algo falta. En ese caso, decir exactamente qué reporte o pantalla se necesita: Miguel lo descarga con Claude en modo de solo lectura. No pedir credenciales de Medicavet.
5. Cómo se vinculan las atenciones con el paciente (id de Digital Vet, número de expediente) y cuántas quedarían sin vincular.

Si el relevamiento muestra que el historial ya está completo en Vetline y solo falta mostrarlo, saltar directo a la etapa 3.

## Etapa 2 — Importación (si falta historial)
- Importador idempotente que se pueda correr varias veces sin duplicar, con una clave de origen (id de Digital Vet).
- Las atenciones importadas quedan marcadas como **históricas de Digital Vet**: cerradas, de solo lectura, con su fecha original, el médico si se puede identificar y el texto original sin perder nada.
- No generan cobros, ingresos, recordatorios, preventivos ni movimientos de inventario.
- No cambian el estado de las vacunas ni de los preventivos sin pasar por la lista con revisión (#151).
- Primero correrlo en seco contra la copia local de Medicavet y entregar los conteos (importadas, vinculadas, sin vincular, descartadas con motivo).
- En producción: respaldo previo, ventana nocturna (de 19:00 a 06:30) y transacción. Los datos reales quedan fuera del repo (`datos-locales/`).

## Etapa 3 — Vista en el expediente
- La línea de tiempo y el historial del paciente muestran las atenciones de Digital Vet con una etiqueta discreta «Digital Vet».
- Se abren con «Ver la atención completa». Si el origen solo trae texto libre, mostrarlo bien formateado.
- El asesor de IA y el resumen del paciente pueden leer este historial como contexto.
- Probarlo en el navegador con tres pacientes reales de Medicavet: uno con mucho historial, uno con poco y uno con historial en Digital Vet y en Vetline.

## Reglas
- No borrar ni modificar datos reales sin respaldo y sin confirmación.
- Nada de envíos a clientes.
- No desplegar entre las 07:00 y las 19:00.
- La tarea se da por hecha cuando se ve funcionar en el navegador.

## Prioridad
Entra en la cola **después del punto 4** (reporte de atenciones). La etapa 1 se puede hacer ya, porque es solo lectura.
