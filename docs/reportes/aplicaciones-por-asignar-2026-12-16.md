# Las 299 aplicaciones «por asignar»: cuántas cierran solas y qué pantalla hace falta

**Fecha:** 16 de diciembre de 2026, 00:05 (hora de Costa Rica)
**Cómo se midió:** lecturas de solo consulta sobre producción. No se escribió nada.

---

## La respuesta corta: ninguna se asigna sola

| | |
|---|---:|
| Sin resolver | **299** |
| Con **un solo** candidato (se asignarían sin inventar) | **0** |
| Con **varios** candidatos | **299** |
| Sin ningún candidato | 0 |

**Las 299 tienen dos o más mascotas candidatas.** No hay ni una que se pueda cerrar con una regla
automática, y eso responde la pregunta de fondo: **no hay un guion que haga este trabajo.** Lo tiene
que hacer una persona, mirando cada caso.

Era esperable y vale saberlo: la cola se armó justamente con las aplicaciones que la importación **no
pudo** atribuir, y la importación ya resolvió sola todas las de mascota única. Lo que queda es el
residuo difícil por construcción.

---

## Pero el residuo es más fácil de lo que parece

| Candidatos | Casos |
|---:|---:|
| **2** | **180** |
| 3 | 63 |
| 4 | 32 |
| 5 | 11 |
| 6 | 6 |
| 7 | 5 |
| 10 | 2 |

**180 de 299 son una elección entre dos mascotas.** Eso no es revisar un caso: es apretar uno de dos
botones. Y 243 de 299 (el 81 %) son entre dos o tres.

Por tipo, deducido del texto de la venta: **150 vacunaciones**, **74 desparasitaciones** y 75 que el
texto no permite clasificar.

---

## La propuesta de asignación rápida

Una sola pantalla, con el caso típico resuelto en un clic:

1. **Una fila por aplicación**, con el texto de la venta tal cual («VACUNA MULTIPLE + RABIA del
   2025-03-14, cliente JUAN PÉREZ») y **las mascotas candidatas como botones**, no como un selector:
   con dos candidatos, elegir es un clic, y un selector obliga a abrir, leer y confirmar.
2. **El dato que decide, al lado de cada mascota**: especie y edad. Una vacuna triple felina no es de
   un perro, y eso resuelve solo buena parte de los 150 casos de vacunación — la especie descarta
   candidatos sin que nadie tenga que acordarse de nada.
3. **«No sé» también es una respuesta**, y tiene que estar: forzar una elección entre dos mascotas
   cuando la persona no se acuerda es lo que mete una vacuna en el expediente equivocado. Lo que se
   marca así sale de la cola y queda aparte.
4. **Ordenadas por lo que más cierra**: primero las de 2 candidatos, y dentro de esas las de
   vacunación, que son las que después alimentan los avisos.

Con eso, un rato de trabajo de una persona cierra los 180 casos de dos candidatos. **El resto no
urge**: son aplicaciones viejas cuyo vencimiento ya pasó.

---

## Lo que no se puede prometer

Cuántos vencimientos cerrarían **no se puede medir antes de asignarlas**: una aplicación sin mascota
no está en `preventivos_vigentes` —la vista cuelga del paciente— así que no hay forma de saber si la
que se asigne va a superar a una anterior o a crear un vencimiento nuevo hasta que tenga dueño. Lo
que sí se puede decir es el techo: **299 aplicaciones sobre un máximo de 299 pacientes**, y por el
tipo, hasta 150 vencimientos de vacunación.

Prefiero decir eso a inventar un número.
