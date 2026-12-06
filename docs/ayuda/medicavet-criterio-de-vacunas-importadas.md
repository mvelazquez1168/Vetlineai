# De dónde salieron las vacunas y desparasitaciones de su historial

**Para Medicavet. Diciembre de 2026.**

Esta página explica **cómo se armó el historial de vacunas** que ahora ve en Vetline, para que
usted confirme que el criterio es el correcto. No hace falta saber nada técnico para leerla.

---

## El problema de origen

**Digital Vet no tiene un registro de vacunas.** No hay una pantalla donde quede «a Luna se le puso
la triple felina el 4 de marzo». Lo único que quedó registrado es **lo que se le cobró al dueño**.

Así que el historial se dedujo de las **líneas de venta**: si una factura dice «VACUNA MULTIPLE
CANINA», se asume que ese día esa mascota recibió esa vacuna.

Eso es razonable, pero tiene dos consecuencias que conviene tener claras:

- **Lo que no se cobró, no está.** Una vacuna de cortesía, una aplicada en una campaña gratuita o
  una que se puso sin facturar no aparece en el historial.
- **Lo que se cobró y no se aplicó, está.** Si se facturó una vacuna que al final no se puso —el
  animal estaba con fiebre, el dueño la llevó para otro día—, el sistema cree que se aplicó.

---

## Qué se tomó como vacuna

Un ítem de la factura se tomó como **vacuna** si su nombre contiene:

- la palabra **«vacuna»** en cualquier forma («VACUNA RABIA», «VACUNACIÓN», «Vacuna anual»);
- o **«bordetella»** o **«tos de las perreras»**, que son vacunas aunque el nombre no lo diga.

**Las combinadas cuentan por dos.** «VACUNA ANUAL CANINA (MULTIPLE + RABIA)» generó **dos**
registros, no uno: múltiple y rabia tienen vencimientos distintos y si contaran como una sola, el
recordatorio saldría en la fecha equivocada. La regla se aplicó a los nombres con el patrón
«múltiple + rabia» y a los «anual (… + …)».

## Qué se tomó como desparasitación

- **Externa** (pulgas y garrapatas): Bravecto, NexGard, Simparica, Frontline, Advantix, Seresto, y
  cualquier ítem que diga «pipeta».
- **Interna**: Drontal, Panacur, Endogard, praziquantel, mebendazol, pamoato, Ovistop, y cualquier
  ítem que diga «desparasit…».

## Qué quedó afuera a propósito

- **Medicamentos, consultas, cirugías, alimentos y accesorios.** Son ventas, no aplicaciones.
- **Los exámenes** (hemograma, bioquímica, ultrasonido, radiografía, test de parvo o de FeLV…)
  entraron como **estudios de laboratorio**, no como vacunas.
- **Lo que se menciona en el texto de una consulta pero no se aplicó.** Si la nota dice «pendiente:
  vacuna de rabia» o «refuerzo en 21 días», **no** se cargó nada. La regla es: ante la duda, no es
  una aplicación. Usted puede agregar lo que falte; lo que se cargó de más no hay cómo detectarlo.

---

## Lo que hay que revisar

### 1. Los ítems que el sistema no supo clasificar

Quedaron **1 487 nombres de ítem** de las ventas que no coinciden con ningún servicio del catálogo.
Están en **Migración y envíos › Ítems sin catálogo**. La venta se cargó igual, con el nombre tal
como venía; lo que falta es decirle al sistema qué es cada uno.

### 2. Las mascotas sin especie

**782 de las 1 308 fichas** llegaron sin especie, porque el export de pacientes de Digital Vet no la
trae. De las que tienen historial, el sistema **dedujo** la especie cuando la evidencia era
inequívoca —una triple felina solo se le pone a un gato, una de tos de perreras solo a un perro— y
las marcó **«Especie deducida»** en la ficha, con el motivo a la vista. Al abrir «Editar» y guardar,
la marca se va.

Lo que **no** se usó para deducir, aunque sea tentador:

| No decide | Por qué |
|---|---|
| «VACUNA RABIA» | se le pone a perros y a gatos |
| «VACUNA MULTIPLE» a secas | normalmente es la canina, pero «normalmente» no alcanza |
| Endogard, Drontal, Ovistop | hay presentación para perro y para gato |
| «VACUNACIÓN» a secas | no dice nada |

### 3. Las fechas de vencimiento

El sistema calculó la **próxima fecha recomendada** de cada vacuna a partir de la fecha de
aplicación y del tipo. Si su criterio de refuerzo es distinto al estándar —por ejemplo, si usted
revacuna la múltiple cada 2 años y no cada año—, díganoslo y se ajusta: es un parámetro, no está
grabado en piedra.

---

## Lo que necesitamos de usted

1. **¿Falta alguna palabra?** Si hay vacunas que usted factura con un nombre que no dice «vacuna»
   —como pasa con bordetella—, díganos cuál y se agrega.
2. **¿Sobra alguna?** Si algún ítem de los de arriba en su clínica **no** es una vacuna ni un
   desparasitante, díganos cuál.
3. **¿Las combinadas son las correctas?** Confirme que «VACUNA ANUAL CANINA (MULTIPLE + RABIA)» son
   efectivamente dos aplicaciones.

Con eso el historial queda cerrado y los recordatorios del 16 salen con la fecha correcta.
