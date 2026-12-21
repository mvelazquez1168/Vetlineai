# Limpiezas dentales como preventivo (27) — medición y diseño

**Fecha:** 15 de diciembre de 2026, 23:45 (hora de Costa Rica)
**Pedido:** Miguel, 15/12 a las 22:31 · se mantiene esta semana «porque genera demanda», punto 8
**Cómo se midió:** lecturas de solo consulta sobre producción. No se escribió nada.

---

## Lo que hay vendido

| | |
|---|---:|
| Cargos de limpieza dental | **321** |
| Cuentas | 316 |
| Clientes distintos | **174** |
| Que ya saben de qué mascota son | **0** |
| Período | 22/04/2020 a 12/12/2026 |

Las descripciones son limpias, sin ambigüedad:

| Veces | Descripción |
|---:|---|
| 233 | LIMPIEZA DENTAL DE 0-10 KG |
| 49 | LIMPIEZA DENTAL DE 10-20 KG |
| 23 | LIMPIEZA DENTAL DE 20-30 KG |
| 14 | LIMPIEZA DENTAL DE 30-40 KG |
| 1 | LIMPIEZA DENTAL DE +40 KG |
| 1 | ODONTOVET TRATAMIENTO PERIODONTAL + LIMPIEZA DENTAL |

---

## Con la regla que fijaste, cuántas se asignan

La regla: **la última limpieza importada se asigna solo cuando el cliente tiene una única mascota
activa.**

| | |
|---|---:|
| Cargos con cliente conocido | 282 |
| La **última** de cada cliente | **174** |
| De esas, cliente con **una sola** mascota activa | **78** |

O sea: **78 pacientes quedarían con su limpieza dental registrada y su próximo vencimiento**, sin
inventar nada. Los otros 96 clientes tienen dos o más mascotas y no hay forma de saber cuál se la
hizo; esos quedan para que la clínica los resuelva desde la pantalla, como las vacunas por asignar.

---

## Las dos decisiones que necesito de vos

### 1. ¿Cada cuánto se repite una limpieza dental?

No lo puedo deducir de los datos: de los 174 clientes, la enorme mayoría tiene **una sola** limpieza
en seis años, así que no hay un intervalo observable. Y sin intervalo no hay vencimiento, que es
todo el punto de tratarla como preventivo.

Lo que se usa en la práctica veterinaria es **una vez al año** para la mayoría y cada seis meses en
razas pequeñas braquicéfalas. **Mi recomendación: 12 meses, configurable por clínica**, igual que el
umbral de los otros avisos. Pero es una decisión clínica y la tenés que dar vos o Fiorela.

### 2. ¿Las extracciones cuentan?

Hay procedimientos dentales que **no son limpiezas** y que hoy quedan afuera del patrón:

| Veces | Descripción |
|---:|---|
| 52 | EXTRACCION PIEZA DENTAL |
| 26 | EXTRACCIÓN DE 1 a 5 PIEZAS DENTALES |
| 8 | ODONTOVET TX PERIODONTAL + EXTRACCIÓN 1-5 PIEZAS |
| 6 | ODONTOVET TX PERIODONTAL EXTRACCION DE 6-10 PIEZAS |

**Mi recomendación: NO cuentan como limpieza.** Una extracción no reemplaza una profilaxis, y
contarla reiniciaría el reloj del aviso sin que la boca haya quedado limpia — le diría al dueño «ya
está, nos vemos en un año» justo en el animal que más seguimiento necesita. Las de «TX PERIODONTAL +
EXTRACCIÓN» son más discutibles porque el tratamiento periodontal sí incluye limpieza; son 14 casos.

Lo que **sí** queda afuera sin discusión son los productos: VEGGIDENT (109), pasta dental, enjuague
bucal, cepillos. Esos son ventas de mostrador, no procedimientos.

---

## Lo que hay que construir, con el camino ya mirado

1. **Un tercer tipo de preventivo.** Hoy `cuidados_preventivos.tipo` solo admite `desparasitacion` y
   `vacunacion` —lo verifiqué: son los dos únicos valores que existen en producción— así que hace
   falta extender el CHECK. Se hace con el patrón de la migración 295 (agregar al conjunto, sin
   reescribirlo), porque ya hay filas históricas que referencian los valores viejos.
2. **La asignación de las 78**, con la misma regla y el mismo guion en seco que el resto de las
   limpiezas de datos: primero cuenta, después aplica, con auditoría.
3. **El aviso**, que entra solo en la maquinaria que ya existe: `preventivos_vigentes` resuelve «la
   última aplicación de cada serie» por tipo, así que una limpieza dental con su
   `fecha_proxima_recomendada` aparece sin tocar el job ni el correo.
4. **Las 96 que no se pueden asignar** van a la cola de «por asignar» de Calidad de datos, que ya
   existe para vacunas y desparasitaciones.

**No lo construí esta noche** porque el entorno local está caído (ver la bitácora) y porque los dos
puntos de arriba cambian qué se escribe: el intervalo decide el vencimiento de las 78 filas, y si
las extracciones entran son 92 filas más.
