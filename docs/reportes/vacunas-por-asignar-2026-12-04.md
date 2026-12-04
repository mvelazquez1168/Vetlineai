# La cola de las vacunas: de un JSON a 299 aplicaciones resolubles — punto 4 de la cola del 3 de diciembre

Rama `integracion/2026-11-28`. Secciones **1 a 4** de
`docs/prompts/vetline-clinic-colas-migracion-resolver-en-pantalla.md`. **Sin migración**: todo lo
que hacía falta ya estaba en la base.

---

## 1. Lo que la clínica veía

«Vacunas y desparasitaciones por asignar: 2 755», y al abrirla:

```
[{"nombre":"Negro","pacienteId":"0d50b5f4-f32c-4e0f-a774-b809b012cee9"},
 {"nombre":"Zuri","pacienteId":"074514f8-6de1-4e8a-8fde-e0b039a8b61c"}]
```

y **nada que apretar**. Era la cola más grande de la migración y la única grande que no se podía
trabajar.

---

## 2. Lo que esa cola tiene de verdad, medido antes de escribir código

Y no es lo que el prompt suponía. Contado en producción, por clínica:

| | Medicavet | Clínica de demostración |
|---|---|---|
| Filas pendientes | 2 755 | 2 882 |
| **Estudios de laboratorio** cuya muestra no se ligó a una mascota | **2 456** | **2 600** |
| **Aplicaciones** —vacunas y desparasitaciones— | **299** | **282** |
| De las 299: de los últimos 18 meses / más antiguas | 97 / 202 | — |
| Clientes con vacunas y **sin ninguna mascota** | 729 | — |

El contador de ejemplo del prompt («83 de los últimos 18 meses · 2 600 más antiguas») **está
contando los estudios como si fueran aplicaciones**. El trabajo real de vacunas son 299 filas, no
2 755.

**Lo que decidí, y por qué:** la pantalla resuelve las 299, que son las del piloto. Los estudios
**se cuentan y se dicen** en un aviso arriba —esconderlos haría que el número de la cola no cuadre
con lo que se ve— y siguen teniendo el trato de la sección 3: estado visible, lenguaje de pantalla.

> **Propuesta, para su respuesta:** ¿los 2 456 estudios merecen su propio flujo de asignación a
> mascota? Construirlo significa escribir en `exp_estudios_lab`, que la sección 1 no menciona nunca,
> y decidir qué pasa con un análisis cuya muestra nadie puede identificar seis años después. No lo
> hice: es una decisión de producto.

---

## 3. El hallazgo que cambió el diseño: los clientes sin mascota nunca estuvieron en ninguna cola

El prompt dice que los clientes con vacunas y sin mascota «no aparecen en ninguna cola». Medido, es
peor y más simple: **sus ventas nunca llegaron a `mig_pendientes`**. De las 299 aplicaciones
pendientes de Medicavet, **las 299 tienen mascotas candidatas** — porque la etapa 2 solo encola lo
*ambiguo*, y la venta de un cliente sin mascotas no es ambigua: no tiene a quién asignarse.

Eso obligó a un segundo camino: para esos clientes, las aplicaciones **se leen de las ventas**
(`vta_cargos` + `mig_items_aplicacion`), no de la cola. Si me hubiera fiado del supuesto, el botón
«Crear mascota» de la sección 2 habría creado la mascota y **no le habría asignado nada**, sin
error visible.

Y trajo su propia guarda: ese barrido **solo corre cuando el cliente no tenía ninguna mascota**. Si
corriera siempre, crear una segunda mascota le pondría las vacunas de la primera. Está verificado
viéndolo no pasar.

---

## 4. Lo que quedó construido

### Sección 1 — las aplicaciones, resolubles

`backend/src/migracion/aplicacionesPorAsignar.ts` (nuevo) y cinco endpoints en
`migracion.routes.ts`. En pantalla, `AplicacionesPorAsignar.tsx`:

- cada fila dice **tipo, producto, fecha, cliente (con enlace) y por qué no se asignó sola**;
- **un botón por mascota candidata**: «Asignar a Max · perro · 4 años»;
- **asignación en bloque** cuando el cliente tiene varias: «Asignar las 3 a Max», con una
  **casilla por fila** para dejar afuera la que no corresponde sin perder el bloque;
- **Crear mascota…** (nombre, especie, sexo) que crea y asigna en un paso;
- **No aplica…** con motivo obligatorio;
- orden de la más reciente a la más antigua, filtro **«Últimos 18 meses»** por omisión y contador.

**Las filas vienen agrupadas por cliente**, que es un cambio respecto del prompt: el trabajo es por
cliente —«tiene cuatro mascotas y tres vacunas»— y repartirlas mirándolas juntas es una decisión;
leer el mismo nombre tres veces seguidas no.

**Nada de prosa parseada.** El cliente sale de `vta_cuentas.propietario_id`, la fecha de
`COALESCE(cerrada_en, abierta_en)`, el producto del cargo que `mig_items_aplicacion` clasifica como
aplicación, y el tipo/subtipo de esa misma tabla —la que la clínica ya validó—. Es deliberado: el
defecto de «Lilith» del punto 3 salió justamente de leer un texto escrito para una persona.

**Asignar no manda ningún aviso**, y está verificado contando la cola de notificaciones antes y
después. Tampoco hay nada que «recalcular»: `preventivos_vigentes` es una vista y se evalúa en cada
lectura.

### Sección 2 — los clientes sin ninguna mascota

Lista propia dentro de la misma cola, con cuántas aplicaciones tiene cada uno, la última fecha y
qué le vendieron. **Crear mascota…** crea y le asigna todas de una vez (ver el punto 3 de arriba).

### Sección 3 — todas las colas

- **«Ya está resuelto» → «Marcar como resuelto»**, con la confirmación *«¿Ya lo corrigió en la
  ficha?»*, el enlace a la ficha dentro del propio modal y un motivo que se guarda. Las dos colas
  que se resuelven en pantalla no lo ofrecen.
- **El estado, siempre visible**, también cuando está pendiente. Antes, una fila sin insignia podía
  ser pendiente o resuelta, y había que deducirlo de qué botones tenía — que es exactamente cómo
  usted entendió que las vacunas estaban resueltas.
- **Quién y cuándo** en las resueltas; «automático» en las que cerró el sistema.
- **Ningún JSON.** Los candidatos llegan en palabras, con el nombre resuelto contra la ficha. Esto
  importaba sobre todo en «posible duplicado» (604 filas), cuyos candidatos son **solo ids**: antes
  la pantalla mostraba un uuid, ahora dice «Ana Jiménez · Digital Vet 452» con enlace.
- **Todas las colas piden también las resueltas.** Con un botón que marca a mano, esconderlas sería
  escribir un registro que nadie puede leer.

### Sección 4 — el dueño desde la ficha

El grueso ya estaba desde las secciones 5 y 6 (el modal compartido, la precarga, «Asignar dueño» en
la ficha). Lo que faltaba y se agregó:

- **«Si la mascota tenía vacunas pendientes de asignar a ese cliente, se ofrece resolverlas en el
  mismo paso»:** al asignar el dueño, los dos caminos devuelven cuántas aplicaciones de ese cliente
  siguen esperando mascota, y la pantalla lo avisa. **Se avisa, no se asignan solas**: a cuál de sus
  mascotas va cada una es justo la decisión que la cola existe para que tome una persona.
- **«En la cola, que se vean las últimas consultas, para reconocerlo»:** cada fila de «pacientes por
  asignar dueño» trae ahora sus tres últimas consultas con fecha y motivo («2026-09-04 · Vómitos»).
  De los cinco formatos de detalle que la migración escribe, **solo uno trae nombre de dueño**; en
  los otros cuatro esto es lo único con lo que reconocer la mascota.

---

## 5. Un defecto mío, corregido en el camino

El pre-filtro de la consulta decía, en su comentario, que `candidatos <> '[]'` separaba las
aplicaciones de los estudios. **Es falso:** medido, 2 924 de los 5 056 estudios *también* traen
candidatos. Lo que de verdad las separa es el `JOIN` con `mig_items_aplicacion`. El resultado en
pantalla era correcto por el `JOIN`, así que el defecto no se veía — y es el peor tipo: un
comentario que explica mal lo que el código hace, en una consulta que alguien va a modificar.
Corregido el comentario y dicho qué hace cada filtro, con los números.

También: con las resueltas incluidas, el `ORDER BY p.estado` alfabético ponía «descartado» arriba y
el tope de 500 filas podía dejar afuera trabajo pendiente. Ahora lo pendiente va primero, con su
aserción.

---

## 6. Las pruebas

**`verificar_aplicaciones_por_asignar.ts`, 68 aserciones, todas en verde.** Entra a
`npm run antes-del-despliegue` (ahora 34 verificadores). Sobre datos reales en la base, con RLS
forzada y una clínica de prueba que se borra al terminar.

Las cinco que más importan, todas **guardas vistas fallar**:

| | |
|---|---|
| Asignar una vacuna **no encola ningún aviso** | la cola de notificaciones queda idéntica |
| Una vacuna **no se puede asignar a la mascota de otro cliente** | lanza, y no escribe nada en ese expediente |
| Una fila **ya resuelta** no se vuelve a asignar ni a marcar | lanza |
| El cliente sin mascotas **recibe sus 2 aplicaciones** al crearle una, y desaparece de la lista | y se comprueba primero que **no estaban en ninguna cola** |
| Crear una segunda mascota a un cliente que ya tenía **no le copia nada** | su expediente nace vacío |

Más: el tipo y el subtipo salen del catálogo y no de la prosa; la fecha es la del hecho y no la de
hoy, tanto en el expediente como en la línea de tiempo; `preventivos_vigentes` ya la muestra sin
correr ningún job; «no aplica» no borra la venta; ningún texto de candidato contiene un uuid; y seis
aserciones leídas de las fuentes de las dos pantallas (ni `JSON.stringify`, ni «Ya está resuelto»,
la pregunta de confirmación palabra por palabra, el botón por candidata, la asignación en bloque
con su casilla, y el filtro).

### Lo que NO se verificó

**No hubo prueba en navegador.** Todo se comprobó por módulo, por base y por verificador, más `tsc`
y `npm run build`. La pantalla nueva no la vio nadie funcionando.

---

## 7. Qué mirar en el navegador

1. **Administración › Calidad de datos › De la migración › Vacunas y desparasitaciones por
   asignar**. Arriba: «97 de los últimos 18 meses · 202 más antiguas» y el aviso de los 2 456
   estudios.
2. Un cliente con varias: asignarle una a una mascota, y ver que **desaparece de la lista** y
   aparece en la ficha de la mascota con su próximo vencimiento.
3. Un cliente de la lista de abajo (**sin ninguna mascota**): «Crear mascota…» y comprobar que el
   aviso dice **cuántas aplicaciones se le asignaron**.
4. Cualquier otra cola —**Posibles duplicados** es la buena—: que los candidatos se vean con
   **nombre y enlace**, no como un JSON.
5. En esa misma cola, **Marcar como resuelto**: tiene que preguntar «¿Ya lo corrigió en la ficha?»
   y ofrecer el enlace a la ficha.
6. **Pacientes por asignar dueño**: que cada fila muestre sus **últimas consultas**.

---

## 8. El despliegue

Desplegado como **`1869514`**. Respaldo verificado antes de desplegar
(`vetplatform-20261204-071618.dump`, restaurado entero en un Postgres limpio). **Sin migración**:
este punto no agrega ninguna.

| | |
|---|---|
| `https://app.vetlineai.com` | **200** |
| `https://app.vetlineai.com/api/health` | **200** |
| Los dos contenedores | en `1869514`, `healthy` |
| Cola «aplicacion_por_asignar» en Medicavet | **299 aplicaciones** + 2 456 estudios |
| Ídem en la clínica de demostración | **282 aplicaciones** + 2 600 estudios |

**Lo que no se comprobó en producción:** los endpoints nuevos **no se llamaron** contra producción.
El token que tenía a mano estaba vencido y sacar uno nuevo pide crear un usuario desechable en
Keycloak; con el punto 14 en espera por la demostración de mañana, preferí no gastar ese tiempo.
Están cubiertos por el verificador contra la base, pero **la primera llamada real la va a hacer
usted al abrir la pantalla**. Si algo falla ahí, va a ser un 403 o un 404, no un dato mal escrito.
