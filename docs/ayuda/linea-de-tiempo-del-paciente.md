<!-- ayuda preguntas="dónde veo todo lo que le pasó a un paciente|cómo veo la historia de una mascota|línea de tiempo del paciente|dónde está el historial completo" -->
# La línea de tiempo del paciente

## Para qué sirve

Ver **todo lo que le pasó a un paciente en un solo lugar**, de lo más reciente a lo más antiguo,
sin abrir siete pestañas: visitas, vacunas, desparasitaciones, prescripciones, laboratorios,
grooming, documentos, consentimientos, casos de Vetline Ai y hasta los cambios de dueño.

## Cuándo se usa

Antes de atender a un paciente que no es suyo, cuando el dueño pregunta «¿cuándo fue la última
vez?», y cada vez que hay que reconstruir una historia para un certificado o un informe.

## Quién puede usarla

Todo el personal que puede ver el expediente.

## Paso a paso

1. Abra el paciente: **Clínica** › **Pacientes**, o escriba su nombre en el buscador
   ({{Ctrl+K}}).
2. Pestaña **Línea de tiempo**.
3. Filtre si hace falta: por **Tipo** —visita, vacuna, laboratorio…—, por **Desde/Hasta** o
   escribiendo en **Buscar en la historia**.
4. **Toque un evento** y se abre completo al lado, sin perder la lista.

## Un ejemplo con números

```
24 EVENTOS
2026
  Prescripción · 05 dic 2026 · Lucia Ramirez Mora      Amoxicilina 500 mg
  Vacuna       · 03 dic 2026 · Demo Vetline            lote VP-2026-A
  Laboratorio  · 26 nov 2026 · Demo Vetline            4 resultado(s), 2 fuera de rango
  Visita       · 26 nov 2026 · Demo Vetline            Dx: Ruptura de ligamento cruzado
```

## Qué pasa después

Nada: la línea de tiempo solo mira. Dos cosas que conviene saber:

- **La fecha de un evento es la del hecho, no la de cuando se cargó.** Una atención importada de
  otro sistema aparece el día en que se atendió al paciente.
- Las atenciones **importadas** se abren enteras —motivo, examen sistema por sistema,
  consentimientos y adjuntos— y se pueden **completar**, pero no se reescribe lo que vino firmado.
  Ver [Historial importado](historial-importado.md).

## Preguntas frecuentes y errores comunes

**No aparece algo que sé que pasó.**
Revise el filtro de **Tipo** y el rango de fechas: por omisión están todos, pero quedan puestos si
los cambió antes.

**La lista es larguísima.**
Escriba en **Buscar en la historia**: busca dentro de los eventos, no solo en sus títulos.

**¿Dónde quedó la pestaña «Visitas»?**
Se fue: el informe de cada visita vive pegado a su visita, y las visitas están acá, junto con todo
lo demás.
