# Las tarifas de servicios aprobadas, aplicadas — 30 de diciembre de 2026

Aprobadas por Miguel con Fiorela sobre la lista de
[`tarifas-iva-por-aprobar-2026-12-30.md`](../reportes/tarifas-iva-por-aprobar-2026-12-30.md).

## La regla de la clínica

> «Servicio no médico (grooming, peluquería, baño, corte de uñas, estética) = **08**, aunque el
> CABYS diga otra cosa.»

Por eso el script **no mira el CABYS para decidir**: mira qué es el servicio. El CABYS queda
anotado aparte para revisarlo, no manda.

## Lo aplicado: 15 servicios, de 04 a 08

Con respaldo verificado antes (`vetplatform-20261230-182850.dump`, restaurado entero en un
Postgres limpio) y en una sola transacción, con **ensayo previo en `READ ONLY`** que imprimió
exactamente las 15 filas antes de escribir nada.

| Clínica | Servicio | Precio sin IVA | Con 13 % |
|---|---|---|---|
| Pruebas | GROOMING COMPLETO | ₡12 123,89 | **₡13 700,00** |
| Pruebas | GROOMING COMPLETO FELINO | ₡14 159,29 | ₡16 000,00 |
| Pruebas | GROOMING COMPLETO PELO MEDIO | ₡13 982,30 | ₡15 800,00 |
| Pruebas | GROOMING COMPLETO PERRO GRANDE PELO CORTO | ₡17 699,12 | ₡20 000,01 |
| Pruebas | GROOMING COMPLETO PERRO GRANDE PELO LARGO | ₡30 973,45 | ₡35 000,00 |
| Pruebas | GROOMING COMPLETO PERRO MEDIANO PELO CORTO | ₡14 867,26 | ₡16 800,00 |
| Pruebas | GROOMING COMPLETO PERRO MEDIANO PELO LARGO | ₡16 017,70 | ₡18 100,00 |
| Pruebas | GROOMING COMPLETO PERRO PEQUEÑO PELO CORTO | ₡8 849,56 | ₡10 000,00 |
| Pruebas | GROOMING EXTRACCIÓN DE NUDOS MANTO LISO | ₡17 699,12 | ₡20 000,01 |
| Pruebas | GROOMING PERRO GRANDE (GOLDEN RETRIVER) | ₡30 973,00 | ₡34 999,49 |
| Pruebas | GROOMING PERRO PEQUEÑO | ₡14 400,00 | ₡16 272,00 |
| **Medicavet** | CORTE DE UÑAS PERRO GRANDE | ₡3 982,30 | ₡4 500,00 |
| **Medicavet** | CORTE DE UÑAS PERRO PEQUEÑO | ₡2 212,39 | ₡2 500,00 |
| Pruebas | CORTE DE UÑAS PERRO GRANDE | ₡3 982,30 | ₡4 500,00 |
| Pruebas | CORTE DE UÑAS PERRO PEQUEÑO | ₡2 212,39 | ₡2 500,00 |

Nueve de los once grooming dan **un número redondo exacto** al 13 %, que es la confirmación de que
el precio se armó con esa tarifa. Los dos que no —GROOMING PERRO GRANDE (₡34 999,49) y las dos
variantes de ₡20 000,01— quedan a un céntimo: es redondeo del precio guardado, no otra tarifa.

**Se quedan en 08, sin tocar**: GROOMING PERRO PEQUEÑO de Medicavet, Albeitar combo #5 y
PELUQUERÍA CANINA PAULINA. Ya estaban bien.

**Los productos no se tocaron.** Los 125 por clínica, incluidos los 77 accesorios al 13 % cuyo
CABYS dice 1 %, esperan al contador.

## Los CABYS que no cuadran con la regla

Cinco servicios quedan al **08** con un CABYS que dice **04**. Todos apuntan al mismo código:

| Clínica | Servicio | CABYS |
|---|---|---|
| Medicavet | Albeitar combo #5 (tinción gram, cultivos, antibiograma) | `8351000000000` |
| Medicavet | GROOMING PERRO PEQUEÑO | `8351000000000` |
| Medicavet | PELUQUERÍA CANINA PAULINA | `8351000000000` |
| Pruebas | Albeitar combo #5 | `8351000000000` |
| Pruebas | PELUQUERÍA CANINA PAULINA | `8351000000000` |

`8351000000000` es **«Servicios veterinarios para animales domésticos»**, que Hacienda pone al 4 %.
Para la peluquería y el grooming el código **está mal**: no son servicios veterinarios, son
estética, y les corresponde el `8612900000300` que ya usan sus hermanos.

El Albeitar combo #5 es otra cosa: **sí es un servicio médico** —tinción gram, cultivos,
antibiograma—, así que su CABYS parece correcto y la tarifa 08 sería la discutible. Queda señalado
porque la regla de la clínica habla de servicios **no** médicos y este no lo es; Miguel decidió
dejarlo en 08 y así quedó, pero conviene que el contador lo mire.

## Comprobado en Medicavet Pruebas, después de aplicar

Cuenta nueva con el usuario desechable de recepción, contra producción:

| Pago | Neto | Impuesto | Total | IVA devuelto | **Se cobra** |
|---|---|---|---|---|---|
| Efectivo (cuenta #54) | ₡12 123,89 | ₡1 576,11 | ₡13 700,00 | ₡0 | **₡13 700,00** |
| Tarjeta (cuenta #55) | ₡12 123,89 | ₡1 576,11 | ₡13 700,00 | ₡0 | **₡13 700,00** |

La devolución de la Ley 9635 ya no entra, que es lo correcto: solo aplica a la tarifa 04.

Las dos cuentas quedaron **anuladas** y el usuario desechable, desactivado.

## Corrección de la aprobación, aplicada a las 12:35 CR

Miguel corrigió su propia aprobación en el acto. Mismo procedimiento: respaldo verificado
(`vetplatform-20261230-183318.dump`), ensayo en `READ ONLY` y lista escrita código por código.

**5 servicios tocados:**

| Clínica | Servicio | Cambio |
|---|---|---|
| Ambas | Albeitar combo #5 | tarifa **08 → 04** · su CABYS `8351000000000` se queda: está bien |
| Ambas | PELUQUERÍA CANINA PAULINA | CABYS **`8351000000000` → `8612900000300`** · tarifa sigue 08 |
| Medicavet | GROOMING PERRO PEQUEÑO | CABYS **`8351000000000` → `8612900000300`** · tarifa sigue 08 |

El CABYS destino es exactamente **«Servicios de aseo de mascotas (baño, corte de pelo y uñas,
limpieza dental, entre otros)»**, y Hacienda lo pone al 08: ahora la tarifa y el código dicen lo
mismo, que era el punto.

### Tres casos que quedaron fuera de la lista

Aparecieron al imprimir el estado final. **No se tocaron** — esperan aprobación:

1. **Medicavet · GROOMING PERRO GRANDE (GOLDEN RETRIVER)**: tarifa **04** y CABYS
   `8351000000000`. Es el **único grooming de Medicavet que sigue al 4 %**: quedó fuera de las dos
   tandas porque la primera cubría los grooming de *Pruebas* y los de Medicavet ya estaban en 08,
   salvo este. Por la regla de la clínica le tocaría 08 y el CABYS de estética.
2. **Medicavet Pruebas · GROOMING PERRO GRANDE** y **GROOMING PERRO PEQUEÑO**: tarifa 08 ✔ pero
   **sin CABYS**. Les falta el código; por la regla sería el mismo `8612900000300`.

### Un dato sobre el precio del Albeitar

El precio de Medicavet Pruebas es ₡44 247,79, y **× 1,13 da ₡50 000,00 exacto**: ese precio se
armó pensando en el 13 %. Con la tarifa en 04 el cliente paga **₡46 017,70** en vez de ₡50 000 —
₡3 982,30 menos.

Es el mismo patrón del grooming pero al revés, y **no es un error**: si el servicio es médico, la
ley manda el 4 % y el precio con IVA baja. Queda anotado por si la clínica prefiere ajustar el
precio sin IVA para que el cliente siga pagando ₡50 000.

## Nota de la ventana de producción

Se aplicó a las **12:35 de Costa Rica**, dentro del horario de atención de Medicavet, con la
autorización explícita de Miguel («aplica ya»). Antes de tocar nada: cero atenciones, cargos y
cobros en los 20 minutos previos, cero consultas activas en la base y **una cuenta abierta sin
cargos** en Medicavet, que se reportó. El cambio son 15 `UPDATE` sobre el catálogo de servicios:
no reinicia nada, no toca ventas y no interrumpe una cuenta en curso.
