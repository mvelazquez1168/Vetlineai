# Simulación del arranque de los avisos: qué sale el primer día y la primera semana

**Fecha:** 16 de diciembre de 2026, 00:15 (hora de Costa Rica)
**Cómo se midió:** lecturas de solo consulta sobre producción, llamando a la **misma función que
usa el job** (`colaDeResumenes` y `excluidosDelResumen` del `dist` de producción). No se escribió
nada y no salió ningún correo.

---

## Lo que importa: la primera semana va a ser casi silenciosa

| Día | Dueños | Mascotas | Dosis | Sin correo |
|---|---:|---:|---:|---:|
| mié 16/12 | **4** | 4 | 4 | 0 |
| jue 17/12 | **5** | 5 | 5 | 0 |
| vie 18/12 | 5 | 5 | 5 | 0 |
| lun 21/12 | 5 | 5 | 5 | 0 |
| mar 22/12 | 5 | 5 | 5 | 0 |
| mié 23/12 | 5 | 5 | 5 | 0 |
| jue 24/12 | 5 | 5 | 5 | 0 |

**OJO CON ESOS NÚMEROS: no se suman.** La simulación no envía nada, así que los mismos cuatro
dueños del miércoles vuelven a aparecer el jueves y el viernes — el antirrepetido se activa cuando
el aviso **sale**, no cuando se calcula. En la realidad, el día 1 salen 4 correos, esos 4 quedan
excluidos por la ventana del antirrepetido, y los días siguientes solo sale **lo que venza nuevo**.
Decir «34 correos la primera semana» sería falso.

Lo que la simulación sí dice con certeza es el **tamaño de la cola: 4 o 5 dueños por día**, y eso es
lo que hay que saber antes del jueves.

## Por qué la cola es tan chica

Del total de lo vencido, el jueves 17 queda afuera:

| Dosis | Mascotas | Dueños | Por qué |
|---:|---:|---:|---|
| **545** | 232 | 211 | **Espera la revisión de la clínica** |
| 89 | 29 | 23 | Ya recibió un aviso en los últimos días |
| 32 | 18 | 18 | La clínica lo quitó de la lista |
| 3 | 2 | 2 | Sin correo ni teléfono |

**Las 545 que esperan revisión son el 85 % de todo.** Es la regla que fijó Miguel el 9 de diciembre
—lo vencido hace más que el corte no se notifica hasta que alguien lo acepte— y está funcionando
exactamente como se diseñó.

**Entonces el arranque no corre riesgo de inundar a nadie: corre el riesgo contrario.** Si nadie
revisa, el sistema manda cuatro correos el primer día y después casi nada. Lo que destraba el
volumen es que Fiorela revise, y la pantalla para eso ya está.

---

## Clientes sin forma de contactar

| | |
|---|---:|
| Clientes | 2 948 |
| Sin correo | **651** |
| Sin teléfono | 1 319 |
| **Sin ninguno de los dos** | **604** |
| De los 430 dueños con algo vencido, sin correo | **8** |

El dato tranquilizador es el último: **de los 430 dueños que tienen algo vencido, solo 8 no tienen
correo.** El problema de los 604 sin contacto es real pero no bloquea los avisos, porque son en su
mayoría clientes sin nada pendiente.

---

## Diez ejemplos, con el texto que de verdad sale

```
ANDREA PATRICIA GOMEZ MESEN <and.remesen@hotmail.com>
    Estrellita: la vacuna anual (múltiple+tos+rabia), pendiente desde el 11 de septiembre de 2025

INGRID ROSENBERG ARBENZ <facturasrosen67@gmail.com>
    Caramelo: la vacuna anual felina (triple + leucemia + rabia), pendiente desde el 24 de octubre de 2021

MARIA FERNANDA VALVERDE MONTERO <mavalverdem@yahoo.com>
    Chester: la vacuna completa (múltiple+rabia+tos), pendiente desde el 28 de mayo de 2021

FLOR DE MARIA DE LOS ANGELES OVARES MARTINEZ <jaferrandino@hotmail.com>
    Toby: la vacuna anual canina (múltiple + rabia), pendiente desde el 05 de marzo de 2021

VERNY JAVIER MORALES SOTO <verny.morales@gmail.com>
    Baggy: la desparasitación externa, recomendada para el 24 de diciembre de 2026
```

Las frases se leen bien y la fecha está en castellano. **Pero hay algo que mirar antes del jueves:**
tres de los cinco ejemplos dicen «pendiente desde» **2021**. A un dueño que no viene desde hace cinco
años, «la vacuna pendiente desde el 28 de mayo de 2021» le va a sonar raro, y es el caso que el
desglose de antigüedad ya había señalado: la mitad de lo vencido es de hace más de dos años.

**Lo que recomiendo, y es coherente con el otro informe de esta noche:** que la primera tanda salga
con lo que venció hace menos de 12 meses. En estos cinco ejemplos, solo dos califican.

Esa decisión es de Miguel y Fiorela; acá solo digo qué texto le llega hoy a quién.
