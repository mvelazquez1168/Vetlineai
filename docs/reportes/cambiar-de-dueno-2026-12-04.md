# Un clic asignaba una mascota para siempre — 4 de diciembre de 2026

Ejecuta **solo las secciones 5 y 6** de
`docs/prompts/vetline-clinic-colas-migracion-resolver-en-pantalla.md` (commit `ddf9e2c`). Las
secciones 1, 2, 3 y 4 quedaron sin tocar, como se pidió.

Rama `integracion/2026-11-28`. Migración **236**.

---

## 1. El defecto, con su número

El único lugar del sistema que cambiaba el dueño de una mascota era la cola «Pacientes por asignar
dueño» de la migración. **Un clic en un resultado del buscador y la mascota quedaba asignada**: sin
confirmación, sin registro de quién lo hizo y sin forma de volver atrás.

En Medicavet esa cola tiene **964 filas**. Un error de dedo mandaba la mascota a otro cliente y no
había cómo corregirlo: no existía «cambiar de dueño» en ninguna pantalla, ni para arreglar el error
ni para el caso normal —la mascota pasa a otro miembro de la familia—.

---

## 2. Lo construido

### Sección 5 — cambiar de dueño, dejar sin dueño, deshacer

- En la ficha de **cualquier** paciente, tarjeta **Propietario**: **Cambiar de dueño** —o **Asignar
  dueño**, si la mascota todavía está en la ficha de paso de la importación— y **Dejar sin dueño**.
- **Motivo obligatorio**, de un conjunto cerrado de cuatro: se había asignado mal / la mascota
  cambió de dueño / no se sabe quién es / otro (que exige explicarlo). No es burocracia: la
  diferencia entre las dos primeras decide si lo pendiente se mueve.
- **Queda en la línea de tiempo del paciente**, con quién, cuándo, de quién a quién y el motivo.
  Filtrable por «Cambio de dueño».
- **La historia clínica no se mueve** y el número de expediente no cambia. Las ventas, las facturas
  y los paquetes ya consumidos **se quedan con el cliente anterior**: son de quien pagó, y mover una
  factura emitida sería reescribir un documento legal. Lo **pendiente** —un paquete vigente de esa
  mascota, los avisos que todavía no salieron— se ofrece mover, con una casilla que explica cuándo
  marcarla.
- **«Dejar sin dueño»** devuelve la mascota a la ficha de paso y **a la cola**, reabriendo su fila si
  ya tenía una (nunca creando una segunda).
- **«Deshacer» de 7 días** en la cola: devuelve la mascota al dueño anterior **y la fila a
  pendiente**. Pasados los 7 días el botón no aparece y el mensaje dice qué hacer en su lugar.

### Sección 6 — confirmar antes de asignar

- **La confirmación**, que es el paso que no existía: al elegir un cliente aparece con su
  identificación, su teléfono, sus mascotas actuales y su última visita, y un «No es este: buscar
  otro». El nombre solo no alcanza —hay tres Juan Méndez— y el id no le dice nada a nadie.
- **El buscador viene precargado** con el nombre de dueño que traía el expediente del sistema
  anterior. Sale del texto de la fila de la cola, que es donde la migración lo dejó escrito; hacer
  que la recepción lo vuelva a tipear es pedirle que adivine un dato que el sistema ya tiene.
- **Aviso con «Deshacer» inmediato** después de asignar, además del de 7 días de la cola.
- **El mismo panel en los dos lugares** —la ficha y la cola—. Si fueran dos, la confirmación
  existiría en uno y faltaría en el otro, que es exactamente la situación de la que veníamos.

---

## 3. Dos arreglos que hubo que hacer para que esto funcionara

### La cola tenía su propio `UPDATE`

`migracion/estado.ts` cambiaba el dueño con un `UPDATE pacientes SET propietario_id` propio.
Funcionaba, y **por eso** las 964 asignaciones no se podían revertir, no se veían en la línea de
tiempo y no dejaban quién las hizo.

Ahora la cola pasa por el mismo punto único que la ficha, con el id de su fila adentro para que el
«Deshacer» devuelva también la fila a pendiente. Sin esto, la sección 5 habría existido en la ficha
y no en la cola.

### El nombre de la ficha de paso estaba escrito tres veces

«Dueño por identificar (importado)» vivía como constante en `migracion/etapa1.ts` y como **dos
literales sueltos** en `migracion/etapa2Carga.ts`. Mientras solo escribía la migración era un
detalle; desde que «Dejar sin dueño» tiene que devolver la mascota a **esa misma ficha**, dejó de
serlo: con dos nombres distintos habría dos fichas de paso, la mascota volvería a una y la cola
miraría la otra, **sin ningún error visible**.

Quedó en `backend/src/pacientes/fichaDePaso.ts`, un solo lugar, y los tres usos la leen de ahí.

---

## 4. Las pruebas

**`verificar_cambio_de_dueno.ts`**, nuevo, **29 aserciones**, enganchado a `antes-del-despliegue`.
Las que importan:

- la cola asigna **por el punto único** y devuelve el id del cambio;
- la fila queda resuelta **y sabe qué cambio deshacer**;
- el cambio aparece **en la línea de tiempo** del paciente, con su motivo;
- el paquete ya vendido **no se mueve**; con «mover lo pendiente», el vigente **sí**;
- la mascota **conserva su número de expediente**;
- «Deshacer» devuelve la mascota **y la fila a pendiente**, y no se puede deshacer dos veces;
- «Dejar sin dueño» la devuelve a la cola **una sola vez**;
- a los 8 días **no se puede deshacer**, y el mensaje dice qué hacer en su lugar;
- el motivo «Otro» sin explicación **se rechaza**;
- asignarle el dueño que ya tiene **se rechaza con una frase**, no en silencio;
- el cambio deshecho **no se borra**.

Dos de esas aserciones encontraron errores míos al escribirlas: comparaba el número de expediente
contra una cadena cuando la columna es numérica, y contaba cinco cambios donde el deshacer no crea
uno nuevo.

**Cadena completa** `antes-del-despliegue`, sin `--transpile-only`, y `npm run build` del frontend.

### Lo que NO se verificó

**No hubo prueba en navegador.** Los dos paneles, la confirmación y el «Deshacer» se comprobaron
por módulo, por base y por verificador; nadie los abrió. Lo que conviene mirar está en §6.

---

## 5. Los números de la cola, y un hallazgo que conviene decidir

Medidos en producción, en solo lectura:

| Cola | Pendientes |
|---|---|
| Vacunas y desparasitaciones por asignar | 2 755 |
| **Pacientes por asignar dueño** | **964** |
| Posibles duplicados | 270 |
| Identificaciones por revisar | 241 |
| Líneas de venta sin catálogo | 200 |
| Servicios sin CABYS | 197 |
| Precios por revisar | 197 |
| Teléfonos que no se entendieron | 100 |
| Razas sin equivalente | 58 |
| Conflictos con lo editado acá | 1 |

**Los 964 de «Pacientes por asignar dueño» no son 964 mascotas sin dueño.** Desglosado:

| | |
|---|---|
| Filas que apuntan a una mascota **en la ficha de paso** (trabajo real) | **105** |
| Filas cuya mascota **ya tiene un dueño real** | **691** |
| Filas que **no apuntan a ninguna mascota** (`destino_id` vacío) | **168** |

Es decir: la clínica abre la cola, ve 964 y el trabajo de verdad son **105**. Los 691 son filas que
quedaron viejas —la mascota consiguió su dueño después, en la segunda etapa de la migración— y los
168 no apuntan a nada.

**No lo toqué**, porque limpiar 859 filas es un cambio de datos en producción que las secciones 5 y
6 no piden. Lo dejo como **propuesta**, con dos formas posibles:

1. **Cerrar solas las filas cuya mascota ya tiene dueño real** (691). Es seguro: la fila dice «hay
   que asignarle dueño» y la mascota ya lo tiene.
2. **Decidir qué hacer con las 168 sin destino.** Hay que mirar algunas antes de proponer nada: no
   sé todavía si son mascotas que no se cargaron o filas que perdieron el vínculo.

Con la primera, la cola bajaría de 964 a 273 y el piloto del 9 vería lo que de verdad falta.

---

## 6. Qué mirar en el navegador

1. **Ficha de Teo (expediente 876)** o cualquiera de los 105 que están en la ficha de paso: la
   tarjeta Propietario tiene que decir que está en la ficha de paso y ofrecer **Asignar dueño**.
2. Al elegir un cliente, que la **confirmación** muestre identificación, teléfono, mascotas y última
   visita, y que el buscador haya venido **precargado** con el nombre del expediente.
3. Asignar y mirar que el aviso traiga **Deshacer**; usarlo y ver que la mascota vuelve.
4. En una mascota con dueño real: **Cambiar de dueño** con motivo «la mascota cambió de dueño», y
   que el cambio aparezca en la pestaña **Línea de tiempo**.
5. **Dejar sin dueño** una mascota de prueba y ver que reaparece en la cola.
6. En la cola, que una fila resuelta hoy muestre **Deshacer la asignación**.

---

## 7. El despliegue

Desplegado como **`ebfbc72`**. Respaldo verificado antes de migrar
(`vetplatform-20261204-040741.dump`, restaurado entero en un Postgres limpio), migración **236**
aplicada, los dos contenedores `healthy`, `https://app.vetlineai.com` → 200 y `/api/health` → 200.

Comprobado contra producción, además de la respuesta de la app:

| | |
|---|---|
| `236_cambio_de_dueno_del_paciente.sql` en `schema_migrations` | **una** fila, 04:13 |
| Tabla `paciente_cambios_dueno` | existe, con sus dos índices |
| RLS | activa **y forzada** |
| Tipo de evento `dueno_cambiado` | presente en `crm_tipos_evento` |
| `GET /api/pacientes/:id/dueno/opciones` sin sesión | **401** (la ruta existe y está protegida) |
| `GET /api/baja-avisos/:token` sin sesión | **200** (pública a propósito, del trabajo anterior) |

### Un defecto del guion de despliegue, encontrado en este despliegue

El primer intento se cortó a mitad y lo relancé. El segundo volvió a correr la migración **236**,
que ya estaba aplicada, y falló como corresponde:

```
== 5. Migraciones ==
Error: Falló 236_…: duplicate key value violates unique constraint "schema_migrations_pkey"
```

**Y el guion siguió adelante e imprimió `DESPLEGADO`.** No hubo daño —la migración ya estaba
aplicada por el primer intento y el reintento se fue atrás entero, como se comprobó arriba—, pero
el guion habría dicho exactamente lo mismo si la migración hubiera fallado de verdad.

La causa es de una línea: el paso 5 corre `node dist/migrate.js | tail -15`, y en una tubería el
código de salida que `set -e` mira es el de `tail`, que siempre es 0.

**No lo corregí**, porque el despliegue de este trabajo salió bien y arreglarlo es otra vuelta
completa de cadena y despliegue. Lo dejo como **propuesta, y es la que pondría primero**: un guion
de despliegue que dice «DESPLEGADO» después de una migración fallida es peor que uno que falla.
