# Clientes duplicados de Medicavet — relevamiento

**Fecha:** 15 de diciembre de 2026
**Aprobado por Miguel:** 15/12, 20:51 · primer punto de la cola después de la tanda de esta noche
**Alcance:** solo lecturas sobre producción. **No se escribió nada.**

Esto es lo que destraba el enlace de las ventas con sus clientes: hoy se
enlazan **18 de 24 340**, y en Medicavet **4 593 de 4 648** quedan afuera
porque el nombre coincide con más de una ficha.

---

## El tamaño del problema

| | |
|---|---:|
| Grupos con el mismo nombre normalizado | **119** |
| Fichas involucradas | **271** (de 2 950) |
| Ventas sin enlazar que dependen de ellos | **4 593** |

## Por cuán seguro es cada grupo

El criterio es qué tan lejos está de «son la misma persona»:

| Confianza | Qué significa | Grupos | Fichas | Ventas que destraba |
|---|---|---:|---:|---:|
| **media** | no hay cédulas que se contradigan, y comparten teléfono o correo | 28 | 59 | 304 |
| **baja** | solo coincide el nombre | 87 | 204 | 4 263 |
| **contradictorio** | mismo nombre, **cédulas distintas** → NO son la misma persona | 4 | 8 | 26 |

**No hay ni un grupo de confianza alta**, y el motivo importa: la
confianza alta sería «dos fichas con la misma cédula», y de esas **no hay
ninguna**. Las fichas duplicadas de Medicavet casi no tienen cédula
cargada, así que la señal más fuerte no está disponible y la decisión
recae en la persona que revisa. Es exactamente por eso que nada se une
solo.

### Los 4 contradictorios — nunca se unen

Mismo nombre y cédula distinta: son dos personas.

- mario brenes acuna · melissa vargas quesada · melina mata mora · mario morales barth

La herramienta tiene que **proponerlos como «no son el mismo»**, no como
candidatos a unir.

### La cédula repetida: hoy no existe ninguna

Fichas distintas con la misma cédula: **ninguna**. O sea que la parte de
«cuando alguien intenta guardar una cédula que ya tiene otra ficha, se le
ofrece unir las dos» no corrige nada existente: es **preventiva**, para
que el problema no vuelva a entrar. Vale igual, pero conviene saber que
no mueve el número de hoy.

---

## Los 20 grupos que más ventas destraban

| Ventas | Fichas | Confianza | Nombre |
|---:|---:|---|---|
| **1 274** | **17** | baja | **ANDREA QUIROS MENDEZ** ← en espera, ver abajo |
| 217 | 2 | baja | ALFREDO ENRIQUE AZOFEIFA ALVARADO |
| 212 | 2 | baja | LORENA LEMUS |
| 189 | 2 | baja | PEGGY MARIA PORRAS WHITE |
| 181 | 2 | baja | ANDREA ALFARO ESCALANTE |
| 155 | 2 | baja | ALVIN OBANDO CORDERO |
| 131 | 2 | baja | KATIA GUIDO |
| 123 | 2 | baja | JANIA MARIA QUESADA CAMPOS |
| 112 | 2 | baja | LIGIA SOLANO OBANDO |
| 103 | 3 | baja | JOSE PABLO MONTERO ALFARO |
| 103 | 2 | baja | YESENIA VANESSA GUERRERO SOTO |
| 101 | 2 | baja | MARCO ANTONIO PEREZ ESPINOZA |
| 90 | 2 | baja | DANIELA ARTEAGA JIMENEZ |
| 86 | 2 | baja | JOSUE MONTERO SEGURA |
| 76 | 2 | baja | PRISCILLA GEORGINA BARRANTES MORA |
| 74 | 2 | baja | ANA TERESA ZUMBADO ULATE |
| 66 | 2 | baja | STACI DAS |
| 63 | 5 | baja | ANDREA GONZALEZ SALAZAR |
| 63 | 3 | **media** | ANA ROCIO QUIROS SOLIS |
| 62 | 4 | baja | MARY ALVAREZ COTO |

---

## «ANDREA QUIROS MENDEZ»: la evidencia, para la conversación con Fiorela

Miguel pidió no unirla ni proponerla hasta confirmar si es una persona
real o el cliente genérico de Digital Vet. Esto es lo que dicen los datos,
que es lo que esa conversación necesita:

**De sus 17 fichas, 16 están completamente vacías.** Sin cédula, sin
teléfono, sin correo, **sin mascotas y sin una sola venta enlazada**:

| Cédula | Teléfono | Correo | Mascotas | Ventas |
|---|---|---|---:|---:|
| 113320824 | +50688404331 | andreaq_326@hotmail.com | 1 | 0 |
| — | — | — | 0 | 0 |
| *(y 15 filas más, todas iguales a la anterior)* | | | 0 | 0 |

Dos cosas que se siguen de ahí:

1. **Ninguna de las 17 tiene ventas enlazadas.** Las 1 274 son cuentas
   cuyo `cliente_nombre` dice «ANDREA QUIROS MENDEZ» y que nunca se
   ligaron a ninguna ficha.
2. **1 274 ventas para una sola persona no es verosímil** en una clínica
   de este tamaño: son unas cuatro compras por día durante un año.

Las dos cosas juntas apuntan al cliente genérico, no a una persona. Pero
**es una conclusión que tiene que dar Fiorela, no los datos**: el nombre
es el de una persona concreta y hay una ficha con cédula y una mascota
que probablemente sí sea ella.

**Si Fiorela confirma que es el genérico**, lo que corresponde es lo que
Miguel ya definió: sus ventas van a un cliente «De contado» y **no se une
ninguna ficha**. Las 16 vacías, además, no son un problema de unión: son
filas sin contenido que se pueden desactivar.

---

## Cuánto mueve cada decisión

| Si se unen… | Ventas que se enlazan |
|---|---:|
| Solo los de confianza **media** (28 grupos) | 304 |
| **media + baja**, sin Andrea (114 grupos) | **3 293** |
| Lo anterior **+ Andrea como genérico** («De contado») | **4 567** |
| Los 4 contradictorios | **nunca** (26 ventas quedan sin enlazar) |

O sea: resolver los duplicados lleva el enlace de **18 a ~3 300**, y con
la decisión de Andrea a **~4 580**.

---

## Lo que propongo construir, en este orden

1. **La pantalla en Calidad de datos.** Grupos propuestos con su
   confianza, y la persona elige grupo por grupo cuál ficha queda.
   Los contradictorios aparecen marcados como «no son el mismo».
   **Andrea no se propone** hasta que Miguel confirme.
2. **La unión**, con todo lo que apunta al propietario y el relleno de
   los datos de contacto que falten en la que queda. La ficha absorbida
   no se borra: queda inactiva y apuntando a la otra.
3. **Auditoría y reversa**, con qué se movió y desde dónde.
4. **El aviso de cédula repetida**, que ofrece unir en el alta.

Y después de las uniones, **la corrida en seco del enlace otra vez**, con
el número real.

---

## Cómo se midió

Una sola lectura en `READ ONLY` sobre producción, con la misma
normalización de nombre que usa `ventas/clienteDeLaCuenta.ts` —para que
los grupos de acá y el cruce de allá hablen del mismo criterio— y el
teléfono reducido a dígitos sin el 506 de adelante.
