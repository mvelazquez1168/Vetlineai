# Los preventivos importados: que se vean y que estén — 3 de diciembre de 2026

Ejecuta el pedido del 3 de diciembre: «Vacunas y desparasitaciones importadas: no se ven en la
ficha y faltan las del último año».

Rama `integracion/2026-11-28`. **Sin migración.**

---

## 1. Por qué no se veían

Maylo (expediente 1015) tiene 50 preventivos cargados y sus pestañas Vacunas y Desparasitaciones
dicen «Nada registrado de este tipo». Medido en producción:

| Qué | Cuántos |
|---|---|
| Filas en `cuidados_preventivos` | **3 064** |
| Eventos `vacuna_aplicada` + `desparasitacion` | **0** |

**La causa es el modelo del expediente, y es correcta.** La línea de tiempo —y las pestañas, que
son la misma línea filtrada por tipo— se arma desde `crm_interacciones`. Cuando la clínica
registra una vacuna desde la interfaz, el mismo código que la guarda registra el evento. La
migración escribió las filas clínicas **sin pasar por ese punto**.

**Se rellena, no se cambia la consulta.** Que `lineaDeTiempo` leyera además las tablas clínicas
sería un segundo camino para lo mismo, y un día dirían cosas distintas. El evento es parte de
guardar un preventivo; lo que faltó fue hacerlo.

El relleno pasa por `registrarInteraccion`, el mismo punto que usa la interfaz. De ahí salen tres
cosas gratis: es **idempotente** (su `ON CONFLICT` por clave de origen), el dueño se deduce del
paciente, y **no dispara ningún envío** —los avisos los manda el job de notificaciones, que mira
`cuidados_preventivos` y respeta `migracion_en_curso`—. La fecha del evento es la **real**, no la
de la migración.

### Lo que faltaba, medido en producción (ensayo sin escritura)

| Tipo | Importadas | Ya tenían evento | Faltaban |
|---|---|---|---|
| Vacunas | 2 083 | 0 | **2 083** |
| Desparasitaciones | 981 | 0 | **981** |
| Consultas | 4 354 | 0 | **4 354** |
| Estudios de laboratorio | 1 440 | 0 | **1 440** |
| Recetas históricas | 12 | 0 | **12** |
| **Total** | | | **8 870** |

**Las patologías quedan afuera a propósito:** `exp_problemas` no se lee desde `crm_interacciones`
sino directo, por `problemasDePaciente`, y ya se ven en el Resumen del paciente. Inventarles un
tipo de evento sería agregar una segunda forma de mostrarlas.

---

## 2. Las que faltan: el recruce, desde la base

El cruce original lee las planillas de Digital Vet, y esas planillas **se borraron del servidor**
al terminar la carga. No hace falta volver a subirlas: las **48 851 líneas de venta están en la
base** —`vta_cargos` de cuentas con `origen_sistema`— con su fecha, su descripción y su cliente.
El recruce trabaja sobre eso, así que no vuelve a subir datos personales a producción y **no
escribe ninguna venta**: lo único que puede crear son preventivos que faltaban.

### Diagnóstico de los últimos 18 meses (desde el 2025-06-03)

| Qué | Cuántas |
|---|---|
| Aplicaciones en las ventas importadas | **807** |
| Ya asignadas a una mascota | *(ver el defecto de abajo)* |
| De clientes **sin ninguna mascota** cargada | **211**, de 29 clientes |
| Por asignar, con mascotas donde elegir | **596** |

### La cascada, y qué resolvió cada regla

| # | Regla | Resolvió |
|---|---|---|
| 1 | el cliente tiene una sola mascota | **309** |
| 2 | una sola mascota de la especie de la vacuna | **0** |
| 3 | consulta de esa mascota el mismo día o 3 días antes | **164** |
| 4 | el nombre de la mascota en la venta o en la consulta | **0** |
| 5 | la serie previa de esa vacuna en una sola mascota | **35** |
| — | siguen sin resolverse: quedan en la cola | **88** |

**508 de 596 (85 %).**

**Las dos reglas que dieron cero, y por qué** —importa, porque son las que uno esperaría que
ayudaran—:

- **La especie.** De los 966 pacientes con la ficha por completar, la especie está vacía: la
  importación no la traía. La regla está escrita y va a empezar a resolver sola a medida que la
  clínica complete las fichas.
- **El nombre en el texto.** Las descripciones de Digital Vet son el nombre del producto
  («VACUNA ANUAL (MULTIPLE+TOS+RABIA)»), sin la mascota; y las notas de consulta de esos días
  tampoco la nombran.

**Las 88 que no se resuelven no se asignan al azar.** Quedan en la cola, de lo más reciente a lo
más antiguo. Una vacuna de hace seis años no cambia ninguna decisión de mañana; una de hace dos
meses sí.

**Lo que se asigna entra como «probable», no como «confirmada»:** no venían asignadas, las dedujo
la cascada, y la regla que la resolvió queda escrita en la nota del evento.

---

## 3. El defecto que el ensayo sin escritura encontró

El primer ensayo contra producción dijo **«ya estaban asignadas: 0»** con 683 preventivos ya
cargados en esa ventana. El recruce armaba la clave de origen con el **id del cargo** y la carga
del 21b la había armado con el **número de documento** del sistema anterior: el `ON CONFLICT` no
enganchaba.

**Aplicarlo así habría creado 508 aplicaciones duplicadas en la ficha de los pacientes.** Para eso
es el ensayo.

Corregido, y con una aserción que lo fija: el verificador carga un preventivo con la clave del 21b
y comprueba que el recruce lo reconoce como ya asignado y no lo vuelve a crear.

---

## 4. Verificación

`verificar_preventivos_importados.ts` (nuevo, **20 aserciones**), enganchado a
`antes-del-despliegue`. Arma una clínica con **un caso por regla** —no alcanza con «la cascada
resolvió muchas», porque son de confianza distinta— y comprueba:

- el ensayo no escribe ni una fila;
- cada una de las cinco reglas resuelve **su** caso, y ninguna otra;
- la que no se puede distinguir **no se asigna al azar**;
- la vacuna felina **no** se le pone al perro;
- la clave de origen es la misma que usó la carga;
- correrlo dos veces no duplica;
- el paciente pasa a ver sus vacunas en la pestaña.

También encontró un defecto mío antes de llegar a producción: `cuidados_preventivos.tipo` admite
`'vacunacion'`, y yo había escrito `'vacuna'`. El recruce habría fallado al insertar y el relleno
de eventos —que solo filtra— habría encontrado **cero** vacunas sin que nadie se enterara.

---

## 5. Lo aplicado en producción

*(Se completa al aplicar.)*
