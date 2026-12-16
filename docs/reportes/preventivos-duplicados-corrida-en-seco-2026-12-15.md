# 4f — Preventivos duplicados de la importación: corrida en seco

**Fecha:** 15 de diciembre de 2026, 22:10
**Decisión que lo ordena:** Miguel, 15/12 a las 21:01 — primer punto de la cola.
**Estado:** **NO SE APLICÓ NADA EN PRODUCCIÓN.** Código commiteado (`f727e9d`) y verificado;
la limpieza espera la decisión de Miguel sobre el alcance.

---

## Por qué me detuve

Miguel pidió parar si el número se alejaba mucho de los **251 grupos y 256 filas** del informe del
14/12. Se aleja: son **516 grupos y 527 filas**.

**Pero los dos números concilian, y eso es lo que hay que decidir.** No son dos mediciones en
contradicción: son dos alcances.

| | Grupos | Filas de más | Mascotas |
|---|---:|---:|---:|
| **Lo vigente** — la última aplicación de cada serie de un paciente activo. Es lo único que la ficha y el aviso muestran. Es lo que midió el informe del 14/12. | **251** | **256** | 221 |
| **Toda la historia** — además, las aplicaciones viejas que una posterior ya superó. | **516** | **527** | 267 |

La cuenta cierra sola: 251 + 256 = **507**, que es exactamente cuántas filas *vigentes* salen hoy de
un grupo duplicado. Los duplicados de la historia vieja son los mismos duplicados, de la misma
carga, por el mismo motivo; la única diferencia es cuánto hacia atrás se limpia.

**Lo que necesito de Miguel:** `--solo-vigentes` (256 filas) o todo (527). Mi recomendación es
**todo**: la historia duplicada no se ve hoy, pero se va a ver el día que alguien abra el carné de
vacunas o el certificado de un paciente, y limpiar dos veces cuesta dos respaldos.

---

## Lo que encontré de paso, y es más grave que los duplicados

**Borrar la fila a secas le vuelve a escribir a los dueños.**

Cuatro tablas apuntan a `cuidados_preventivos`, las cuatro con `ON DELETE CASCADE`:

| Tabla | Qué es | Filas colgando de lo que se borraría |
|---|---|---:|
| `notificacion_preventivos` | **El antirrepetido**: por qué dosis ya se le escribió a cada dueño | **211** |
| `preventivos_revision` | Lo que la clínica aceptó o sacó de la lista, con su motivo | **11** |
| `notificaciones` | — | 0 |
| `cuidado_preventivo_enfermedades` | — | 0 |

Un `DELETE` directo se lleva las 222. Sin el antirrepetido, el resumen del jueves 17 le vuelve a
escribir al dueño por una dosis de la que ya le avisaron el 15. Y las 11 revisiones son **once
decisiones de Fiorela** que desaparecerían sin que nada avise.

Por eso la limpieza **mueve las referencias a la aplicación que se queda antes de borrar**, con el
UNIQUE de cada tabla resuelto, y deja en la auditoría cuántas movió de cada una.

---

## El envío del jueves no cambia. Está medido, no supuesto

Apliqué la limpieza completa **dentro de una transacción**, medí los tres días con la misma función
que usa el job (`colaDeResumenes`), y **deshice la transacción**. La tabla quedó con sus 3 203 filas.

| Día | Dueños | Mascotas | Dosis | Frases nuevas | Frases que dejan de salir |
|---|---|---|---|---:|---:|
| 16/12 | 4 → 4 | 4 → 4 | 4 → 4 | **0** | **0** |
| 17/12 | 5 → 5 | 5 → 5 | 5 → 5 | **0** | **0** |
| 18/12 | 5 → 5 | 5 → 5 | 5 → 5 | **0** | **0** |

Ni una frase distinta: la limpieza borra copias, no dosis.

Lo que sí baja son los contadores de «lo que no se envía», porque contaban la misma dosis varias
veces:

| Por qué no sale | Antes | Después |
|---|---:|---:|
| Espera la revisión de la clínica | 545 | **415** |
| Ya recibió un aviso en los últimos días | 89 | **78** |
| La clínica lo quitó de la lista | 32 | **27** |
| Sin correo ni teléfono | 3 | 3 |

**De las 222 referencias, solo 7 hubo que mover.** Las otras 215 eran la misma referencia dos veces:
el resumen que salió nombraba las dos copias de la dosis, así que la aplicación que se queda ya
tenía su fila de antirrepetido. Por eso el jueves no se mueve.

---

## Las desparasitaciones sin subtipo

Son **6**, todas del 11/12, y no vienen de la importación: las creó alguien a mano ese día
(15:08–18:16).

| Mascota | N.º | Producto | Aplicada | Vence |
|---|---|---|---|---|
| Camila | 1670 | 411 OVISTOP BLISTER 2 KG | 11/12 | 11/03/2027 |
| Camila | 1670 | 969 OVISTOP BLISTER 5 KG | 11/12 | 11/03/2027 |
| Dante | 1617 | ENDOGARD 10 kg | 11/12 | 11/03/2027 |
| Dante | 1617 | DRONTAL PLUS 10KG | 11/12 | 11/03/2027 |
| Dante | 1617 | ENDOGARD 10 kg | 11/12 | 11/03/2027 |
| Max | 2099 | ENDOGARD 10 kg | 11/12 | 11/03/2027 |

Sin subtipo, la serie de la aplicación es **la cadena vacía**: no es interna ni externa, es una
tercera cosa que no existe en ningún lado. La consecuencia real es que **no supera a ninguna interna
anterior**, así que al dueño le puede seguir llegando el aviso de una desparasitación que ya le
pusieron. Pasarlas a `interna` —lo que pidió Miguel— arregla eso y es lo que las vuelve agrupables.

**Dos cosas que conviene saber antes de apretar el botón:**

1. **No son de la importación.** La regla del 4f habla de los duplicados de la carga; estas seis las
   escribió una persona. Quedarse con una de las dos de Camila o con una de las tres de Dante es
   borrar un registro que alguien tecleó el viernes pasado. La fila entera queda en
   `preventivos_eliminados` y se puede devolver, pero es una decisión distinta y la señalo aparte.
2. **Los productos no coinciden entre sí.** Camila tiene OVISTOP 2 KG y OVISTOP 5 KG; Dante tiene
   ENDOGARD y DRONTAL PLUS. Quedarse con una pierde el nombre del otro producto de la ficha —no del
   sistema: sigue en la auditoría—. Si fueron dos presentaciones de la misma dosis, está bien; si
   fueron dos desparasitaciones distintas el mismo día, no. Eso lo sabe Fiorela.

Max no es un duplicado: solo le falta el subtipo.

---

## Los 15 grupos más grandes

| Copias | N.º | Mascota | Tipo | Serie | Aplicada |
|---:|---|---|---|---|---|
| 4 | 1505 | Melina | vacunación | multiple_canina | 12/08/2023 |
| 4 | 2118 | Duque | desparasitación | interna | 09/10/2026 |
| 3 | 1633 | Stufillo | desparasitación | interna | 03/02/2023 |
| 3 | 1633 | Stufillo | desparasitación | interna | 28/11/2024 |
| 3 | 947 | Pequis | desparasitación | interna | 05/10/2023 |
| 3 | 1314 | Bruno | desparasitación | interna | 09/01/2023 |
| 3 | 1314 | Bruno | desparasitación | interna | 28/09/2022 |
| 3 | 1617 | Dante | desparasitación | *(sin subtipo)* | 11/12/2026 |
| 3 | 1617 | Dante | desparasitación | interna | 20/07/2026 |
| 2 | 2100 | Lilo | vacunación | multiple_canina+rabia+tos_bordetella | 01/04/2025 |
| 2 | 905 | Morgan | vacunación | multiple_canina+rabia+tos_bordetella | 27/02/2025 |
| 2 | 1633 | Stufillo | vacunación | multiple_canina+rabia | 03/02/2023 |
| 2 | 1633 | Stufillo | vacunación | multiple_canina+rabia | 28/11/2024 |
| 2 | 1633 | Stufillo | vacunación | multiple_canina+rabia | 25/05/2020 |
| 2 | 1570 | Macchiato | vacunación | leucemia_felina+triple_felina | 08/01/2024 |

Por tipo: **456 vacunaciones** y **71 desparasitaciones**.
Por origen de la fila que se iría: 356 de la venta, 168 de venta+expediente, 3 sin origen.

---

## Qué quedó construido (y por qué no vuelve a pasar)

- **La carga ya no trae una aplicación que está.** Deduplicaba por `origen_id` —el documento y la
  línea de donde salió—, que es otra pregunta: la misma dosis llega por dos papeles distintos (la
  venta y el expediente, o dos líneas de la misma factura). Ahora pregunta por la **aplicación**.
- **Y se cerró un segundo camino que encontré leyendo el código**: la regla «MULTIPLE + RABIA» vale
  por dos aplicaciones, y las dos escribían el **mismo texto** en `vacuna`, o sea dos filas
  idénticas. Una sola ya cubre las dos vacunas, porque `prev_series_de_vacuna` las resuelve del
  texto. Esto explica buena parte de las 456 vacunaciones duplicadas.
- **«La serie» quedó en un solo lugar.** Estaba adentro de la vista `preventivos_vigentes` como un
  CASE. La limpieza tiene que agrupar por exactamente lo mismo que la vista —si no, borraría lo que
  ella considera otra cosa—, así que se extrajo a `prev_serie_de_aplicacion()` y la vista pasa a
  usarla. Es el mismo CASE, movido: no cambia ni una fila.
- **`preventivos_eliminados`** (migración 306) guarda la fila completa (`to_jsonb`, las 23 columnas,
  no una lista escrita a mano), cuál quedó en su lugar y cuántas referencias se movieron.

---

## Cómo se corre

```
# en seco (es lo que hace sin banderas)
docker compose exec -T backend ./node_modules/.bin/ts-node \
  src/scripts/limpiar_preventivos_duplicados.ts --tenant <uuid>

# de verdad, con respaldo antes
… --tenant <uuid> --escribir [--solo-vigentes]
```

**Verificadores:** `verificar_preventivos_duplicados.ts` **24/24**,
`verificar_migracion_dv_etapa2.ts` 62/62, `verificar_vacunas_por_vencer.ts` 42/42,
`verificar_aplicaciones_por_asignar.ts` 67/67. `tsc` limpio. Todos sin `--transpile-only`.

---

## Lo que espera a Miguel

1. **El alcance**: 256 filas (solo lo vigente) o 527 (toda la historia). Recomiendo las 527.
2. **Las 6 del 11/12**: el subtipo a `interna` es claro y lo pidió él. Lo que no es claro es si las
   3 de Dante y las 2 de Camila son la misma dosis cargada dos veces o desparasitaciones distintas
   con productos distintos. Si hay duda, se les pone el subtipo y no se borra ninguna.
