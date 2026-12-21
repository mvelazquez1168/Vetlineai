# «Vacunas por vencer»: el desglose por antigüedad

**Fecha:** 15 de diciembre de 2026, 00:05 del 16 (hora de Costa Rica)
**Cómo se midió:** lecturas de solo consulta sobre producción, con la misma vista
`preventivos_vigentes` que usa el aviso. No se escribió nada.

---

## El número de hoy es 811, no 925

Hoy la vista devuelve **811 dosis vencidas de vacunación sobre 383 pacientes**. La diferencia con
las 925 de la medición anterior no es un error de ninguna de las dos: **la clínica ya revisó 65**
—5 aceptadas y 60 sacadas de la lista— y el resto se movió con las aplicaciones que se fueron
registrando. El número baja solo a medida que Fiorela revisa, que es como tiene que ser.

---

## El desglose

| Venció hace | Dosis | Pacientes | Clientes | **Vino en 12 meses** |
|---|---:|---:|---:|---:|
| 0 a 30 días | 24 | 15 | 14 | **14** |
| 1 a 3 meses | 29 | 18 | 18 | 10 |
| 3 a 12 meses | 207 | 108 | 100 | **133** |
| 1 a 2 años | 185 | 79 | 79 | 61 |
| 2 a 5 años | **333** | 141 | 136 | 53 |
| más de 5 años | 33 | 22 | 22 | 6 |
| **TOTAL** | **811** | **383** | | **277** |

---

## Lo que dice el desglose, y es la parte que importa

**Solo 277 de las 811 dosis son de animales que la clínica vio en el último año.** Las otras 534
son de pacientes que no aparecen hace más de un año, y la mitad del total —**333 dosis, 141
pacientes**— son vencimientos de entre **2 y 5 años**, de los cuales apenas 53 tuvieron contacto
reciente.

Eso cambia qué es cada grupo:

- **Las 260 dosis que vencieron hace menos de 12 meses** (24 + 29 + 207), sobre 141 pacientes, son
  un **recordatorio**: el dueño reconoce la vacuna, se acuerda de la visita y la respuesta esperable
  es que pida cita.
- **Las 551 de más de un año** son otra cosa: escribirle a alguien que no viene hace tres años
  «se le venció la vacuna» no es un recordatorio, es una **campaña de recuperación**, y Vetline ya
  tiene una pantalla para eso —«Por recuperar»— con su propio criterio y su propio texto.

**Mi recomendación para el arranque del jueves 17:** que la primera tanda salga solo con lo que
venció hace menos de 12 meses **y** tuvo contacto en el último año. Son **157 dosis**. Es un volumen
que Fiorela puede revisar de verdad en la hora que tiene antes de las 10:00, y el primer día de
avisos reales no es el momento de descubrir cómo responde un cliente de hace cuatro años.

El resto no se pierde: queda en la lista, revisable, y entra cuando la clínica decida hacer la
campaña de recuperación con el texto que corresponda.

**Esto es una recomendación, no un cambio.** No toqué ningún corte: la decisión es de Miguel y de
Fiorela.

---

## De paso, las colas de migración sin resolver

Salieron en la misma consulta y conviene tenerlas a la vista:

| Sin resolver | Cola |
|---:|---|
| 2 456 | estudio_por_asignar |
| 918 | item_sin_catalogo |
| **299** | aplicacion_por_asignar |
| 270 | posible_duplicado |
| 241 | identificacion_por_revisar |
| 197 | precio_por_revisar |
| 197 | servicio_sin_cabys |
| 107 | paciente_sin_dueno |
| 100 | telefono_invalido |
| 58 | raza_sin_mapear |
| 1 | conflicto_editado |

Dos de ellas las resuelve la carga del catálogo de esta misma noche: **`precio_por_revisar` (197)** y
**`servicio_sin_cabys` (197)** quedan en cero cuando se aplique, según la corrida en seco.
