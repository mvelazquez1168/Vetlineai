# La cola decía 964 y el trabajo eran 105 — punto 3 de la cola del 3 de diciembre

Rama `integracion/2026-11-28`. Migración **237**. **Se despliega junto con los puntos 1 y 2.**

---

## 1. Lo que la clínica veía

964 filas pendientes en «Pacientes por asignar dueño». Desglosadas contra producción:

| | |
|---|---|
| Apuntan a una mascota que **de verdad** está en la ficha de paso | **105** |
| Apuntan a una mascota que **ya tiene su dueño real** | **691** |
| **No apuntan a ninguna mascota** | **168** |

Para el piloto del 9 eso no servía: nadie encuentra ciento cinco entre novecientas.

---

## 2. Las 691 no eran lo que parecían

En el informe anterior las llamé «filas que quedaron viejas». **Me equivoqué, y leer una muestra lo
mostró.** Dicen:

> «Bonny» no estaba en el reporte de pacientes: se creó desde su expediente. Le falta la especie, la
> raza y el sexo.

y su dueño es *CARLOS VARGAS BENAVIDES*, un cliente de verdad. No se resolvieron después: **estaban
en la cola equivocada desde el primer día**. La mascota tiene dueño; lo que le falta es especie, raza
y sexo, que es otra cosa.

### Y por eso cerrarlas no pierde nada

Esa información **ya está en otro lado y mejor puesta**: esas mascotas nacen con la ficha incompleta
y aparecen en el filtro **«Ficha por completar»** del listado de pacientes, con la insignia que dice
qué dato falta. El comentario de `etapa2Carga.ts` ya lo decía al crearlas.

Si esa información no viviera en ningún otro lugar, esto no se podría cerrar: sería borrar trabajo
pendiente. Es la única razón por la que cerrarlas es seguro.

### Cómo se cerraron

Migración **237**, no un script a mano: corre una vez, queda registrada, va en orden con las demás y
sirve para cualquier clínica en el mismo estado.

- **No toca pacientes ni clientes.** Solo `mig_pendientes`.
- **El motivo va en su propia columna** (`motivo_resolucion`), no en `detalle`. `detalle` cuenta por
  qué la fila estaba pendiente; pisarlo destruiría la única explicación que la fila tiene.
- **`resuelto_por` queda vacío** porque nadie las cerró a mano, y la pantalla muestra «Resuelto ·
  automático», que es la verdad.
- El motivo que se ve en la fila: *«Resuelta en la etapa 2 de la migración: la mascota ya tiene su
  dueño real. Lo que falta de su ficha —especie, raza o sexo— se ve en Pacientes, con el filtro
  “Ficha por completar”.»*

**La cola quedó en 275 pendientes** (107 con trabajo real + 168 sin destino), medido en producción
después de desplegar. Eran 964.

Los 107 en vez de los 105 que medí antes: dos filas volvieron a pendiente entre una medición y la
otra —es lo que hace «Dejar sin dueño»—, y los 691 cerrados más los 2 que ya estaban resueltos de
antes dan los 693 que faltan para 968. La aritmética cierra.

---

## 3. Las 168 sin destino: qué son

**No las toqué**, como pidió Miguel. Y son otra cosa de lo que yo suponía: no son «filas que
perdieron el vínculo». Todas dicen lo mismo:

> La consulta del 2020-01-10 no trae nombre de mascota y su expediente «000989» no está entre los
> pacientes importados. **No se cargó.**

Medido:

| | |
|---|---|
| Filas | 168 |
| Expedientes distintos | **37** |
| De esos 37 expedientes, cuántos existen hoy como paciente | **0** |
| Época | consultas de 2020 en adelante |

Son **consultas que no se pudieron cargar**: Digital Vet las tiene, su expediente no aparece en el
reporte de pacientes, y la consulta tampoco trae el nombre de la mascota, así que no había con qué
crearla. Son historia clínica perdida de 37 expedientes, no mascotas esperando dueño.

### Lo que propongo

1. **Sacarlas de esta cola.** No son «pacientes por asignar dueño» y por eso confunden el número.
   Su lugar natural es una cola propia, «Consultas que no se pudieron cargar», con el expediente del
   sistema anterior y la fecha, para que la clínica pueda decidir.
2. **Y después, una de dos**, que es decisión de la clínica y no mía:
   - si los 37 expedientes importan —son 168 consultas de clientes que quizá siguen viniendo—, se
     pueden recuperar creando primero esas 37 mascotas a mano con su número de expediente, y
     volviendo a correr la carga de consultas: el guion las encontraría por el número;
   - si no importan —son de 2020 y ninguno de esos expedientes volvió a aparecer en seis años—, se
     cierran como «no aplica» con ese motivo, y queda escrito.

**Espero tu respuesta antes de hacer cualquiera de las dos.**

---

## 4. Las pruebas

`verificar_cambio_de_dueno.ts` pasó de 29 a **44 aserciones** (38 de este punto más las 6 del defecto de §6). La sección nueva **corre el `UPDATE`
de la migración leído del archivo**, no una copia: una copia divergiría el día que alguien ajuste la
condición y entonces la prueba estaría comprobando otra cosa. `mig_pendientes` tiene RLS forzada, así
que corriéndolo dentro del alcance de la clínica de prueba solo puede tocar sus propias filas.

Con tres filas, una por cada caso de la cola real:

- la de la mascota **con dueño real** se cierra, con el motivo visible;
- **el `detalle` original no se pisa**: la fila sigue diciendo por qué estaba pendiente;
- la de la mascota **en la ficha de paso** sigue pendiente — es trabajo real;
- la que **no apunta a ninguna mascota** no se toca — son las 168;
- `resuelto_por` queda vacío y la pantalla recibe el «automático».

### Lo que NO se verificó

**No hubo prueba en navegador.** La cola con las filas cerradas y su motivo se comprobó por módulo,
por base y por verificador.

---

## 5. Qué mirar en el navegador

1. **Administración › Calidad de datos › De la migración**: «Pacientes por asignar dueño» tiene que
   decir **275** y no 964.
2. Al abrirla, las filas cerradas aparecen con **«Resuelto · automático»** y con el motivo en verde
   debajo del detalle original.
3. Una fila pendiente de las 105 tiene que seguir ofreciendo **«Asignar dueño…»**.
4. **Pacientes**, filtro **«Ficha por completar»**: ahí están las mascotas de las 691 filas, que es
   donde corresponde que estén.

---

## 6. Y un defecto de «cambiar de dueño» (`ebfbc72`), corregido acá

Lo encontró Miguel en la pantalla el 4 de diciembre: en la cola, **«¿De quién es Lilith?» buscaba
«Lilith»**, no encontraba a nadie —ningún cliente se llama como la mascota— y lo único que quedaba
era «Crear cliente nuevo». La precarga, que existe para ahorrar trabajo, estaba estorbando.

La causa: la precarga tomaba **el primer texto entre comillas angulares** del detalle, y la
migración escribe **la mascota primero**:

> «Lilith»: el dueño «sergio mora montenegro» no coincide con un solo cliente. Está cargada con una
> ficha de paso.

### Los cinco formatos que la migración escribe de verdad

Se leyeron de producción antes de tocar el código, con su conteo en Medicavet:

| | Formato | Filas | Nombre de dueño |
|---|---|---|---|
| A | `«Luna» no trae nombre de dueño en Digital Vet. …` | 0 | **no hay** |
| B | `«Coco»: el dueño «sergio mora montenegro» no coincide con un solo cliente. …` | **16** | **el SEGUNDO texto entre comillas** |
| C | `«Cocoa» no estaba en el reporte de pacientes: … Le falta la especie, la raza y el sexo[, y el dueño].` | 782 | **no hay** — y la frase termina con la palabra «dueño» sin nombre detrás |
| D | `La consulta del 2020-03-02 … su expediente «000811» no está entre los pacientes importados. No se cargó.` | 168 | **no hay** — lo que va entre comillas es un número de expediente |
| E | `«Lilith» quedó sin dueño desde la ficha del paciente: …` | las que vuelven por «Dejar sin dueño» | **no hay** |

**De los cinco, solo el B trae nombre de dueño.** En los otros cuatro lo correcto es dejar el
buscador vacío: una precarga equivocada es peor que ninguna, porque hace buscar dos veces.

### La regla, y su cinturón

Se toma el texto entre comillas que viene **después de la palabra «dueño»**, y nada más. Y además se
compara contra el nombre de la propia mascota: si coincide, se descarta. Lo segundo es redundante
con lo primero —y por eso mismo vale la pena—: es lo que impide que un formato nuevo vuelva a poner
el nombre de la mascota en el buscador.

**La función se mudó de `pacientes.routes.ts` a `pacientes/duenoDelPaciente.ts`.** Estaba dentro del
archivo de rutas y por eso el verificador no podía llamarla: una función que no se puede probar sola
es una función que se prueba por casualidad, y este defecto lo encontró Miguel en la pantalla, no una
aserción.

**Seis aserciones nuevas** (sección 11 del verificador), una por formato más el cinturón. **Guarda
vista fallar:** con la lógica vieja caen las seis.

---

## 7. El despliegue de los puntos 1, 2 y 3

Desplegado como **`fa08ef9`**. Respaldo verificado antes de migrar
(`vetplatform-20261204-055850.dump`, restaurado entero en un Postgres limpio).

Comprobado contra producción:

| | |
|---|---|
| `https://app.vetlineai.com` | **200** |
| `https://app.vetlineai.com/api/health` | **200** |
| Los dos contenedores | en `fa08ef9`, `healthy` |
| Migración 237 en `schema_migrations` | **una** fila |
| Columna `motivo_resolucion` | existe |
| **Cola «Pacientes por asignar dueño»** | **275 pendientes** (eran 964) |
| Filas cerradas con su motivo | **691** |
| De las 275, cuántas apuntan a una mascota que ya tiene dueño real | **0** |

Las 275 son 168 sin destino —las que Miguel dejó aparte— y **107 con trabajo real**: mascotas que de
verdad están en la ficha de paso. Eso es lo que la clínica va a ver el 9.

### Lo que el despliegue dejó ver del punto 1

El guion volvió a tardar más de los 20 minutos que espera por la construcción —el servidor estuvo
lento— y hubo que relanzarlo. En la segunda corrida la migración ya estaba aplicada, **no había nada
pendiente, y el paso 5 pasó sin ruido**: el arreglo del punto 1 no cambia el camino feliz, solo el de
fallo. Queda pendiente verlo cortar de verdad en producción, lo que —con suerte— no va a pasar.
