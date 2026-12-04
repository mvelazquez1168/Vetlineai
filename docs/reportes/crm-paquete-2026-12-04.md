# El paquete de CRM: tres listas que no se podían trabajar — punto 6 de la cola del 3 de diciembre

Rama `integracion/2026-11-28`. **Sin migración.** Hallazgos **6**, **7** y **8** de
`docs/prompts/hallazgos-pruebas-produccion-pendientes.md`.

---

## 1. Lo que los tres tenían en común

Ninguno era un error de cálculo. Los tres eran **capacidad construida a la que no se llegaba**:

| Hallazgo | El backend ya sabía | La pantalla ofrecía |
|---|---|---|
| 6 · Por recuperar | la lista correcta de clientes | los 234 en una tabla, sin paginar, sin buscar, sin exportar y **sin dónde anotar la llamada** |
| 7 · Segmento abierto | evaluar la regla y listar a todos | «los 100 de mayor gasto», sin forma de ver el resto ni de hacer nada con ellos |
| 8 · Segmentos nuevos | guardar, editar y borrar reglas con **18 condiciones** | los cuatro sugeridos de fábrica, y **ningún botón** |

**Sin migración y sin tabla nueva**: todo lo que hacía falta ya estaba en la base.

---

## 2. Hallazgo 6 — la lista para llamar

- **Paginada de 25 en 25**, con búsqueda por nombre o teléfono —sin tildes: «Penaranda» encuentra a
  «Peñaranda»— y **descarga de la lista completa** en Excel para repartir las llamadas.
- **El total viaja con las filas** (`count(*) OVER ()`), no en una segunda consulta. Es deliberado:
  contarlo aparte obliga a repetir el `HAVING` y el filtro de actividad reciente, y el día que uno
  de los dos cambie, la pantalla diría «234 clientes» mostrando otra cantidad.
- **El seguimiento de la llamada**, que era la parte que de verdad faltaba. Cinco resultados
  —agendó, no contesta, ya no tiene la mascota, se cambió de clínica, no quiere avisos—, con nota
  opcional, y la columna que dice en qué quedó, cuándo y **quién llamó**.

### No hay tabla nueva: es una tarea

El seguimiento es una fila de `crm_tareas` con `origen = 'por_recuperar'`. Esa tabla ya tiene
responsable, estado, resultado y cierre, y es la que alimenta Iniciativas y la bandeja del día. Una
tabla propia habría dejado el trabajo de llamar a los clientes **fuera de todo lo que ya mide el
avance del equipo**.

**Una tarea por cliente, no una por llamada:** la segunda llamada actualiza. Y las dos llamadas
quedan igual en la **línea de tiempo del cliente** — la lista guarda en qué quedó, la historia
guarda los intentos. Está verificado: una tarea, dos interacciones.

### Y las dos acciones delicadas se OFRECEN, no se hacen

«Ya no tiene la mascota» y «se cambió de clínica» ofrecen dar de baja la mascota, **con los nombres
a la vista**; «no quiere avisos» lleva a la ficha a quitar el consentimiento. Ninguna de las dos
pasa sola, y hay una aserción que lo comprueba: después de marcar «ya no tiene la mascota», la
mascota sigue activa.

El motivo es concreto: una llamada de treinta segundos no puede dar de baja al paciente equivocado
de un cliente que tiene cuatro.

---

## 3. Hallazgo 7 — el segmento abierto

- **Paginado** (25) con su total, y **búsqueda dentro del segmento** por nombre, teléfono o correo.
  Buscar **no cambia el segmento**: el total del segmento sigue siendo el mismo, y se dice cuántos
  coinciden con la búsqueda. Hay una aserción para eso.
- **Exportación a Excel** de todas las filas.
- **Las dos acciones directas**, arriba de la tabla y no escondidas en Campañas:
  - **Crear campaña con este segmento** — abre Nueva campaña con el segmento ya elegido. La campaña
    sigue siendo la del prompt 14: consentimiento, enlace de baja y aprobación. Acá no se manda
    nada.
  - **Crear iniciativa de llamadas** — una tarea por cliente, **repartida por turnos** entre las
    personas que se elijan, más una iniciativa que mide a 30 días cuántos volvieron.
- **Casillas para marcar algunos**, con «usar los N del segmento» cuando se quiere todo. La
  selección **acota**; su ausencia no: sin marcar a nadie, la acción toma el segmento entero, y la
  pantalla lo dice antes de apretar. Evita el peor malentendido: creer que se llamó a 248 cuando se
  marcaron 3.

**La métrica de la iniciativa es la que ya existía** —«clientes de la lista que volvieron»— y no una
nueva: es exactamente lo que una campaña de llamadas quiere mover, y medirla de otra forma daría dos
números para lo mismo.

---

## 4. Hallazgo 8 — «Nuevo segmento»

El armador construye una **lista plana** de condiciones unida por «se cumplen todas» o «se cumple
alguna», con catorce condiciones en lenguaje de pantalla, **vista previa del número real** calculado
por el servidor mientras se arma, y nombre y descripción. Los **sugeridos se duplican** —no se
editan— y los propios se editan, duplican y borran.

### El límite, dicho y no disimulado

**No arma grupos anidados** («(A y B) o (C y D)»), que el motor sí acepta. Es una decisión: una
interfaz de paréntesis es otro trabajo entero, y un segmento mal agrupado da una lista de clientes
equivocada sin que nada falle.

Lo que sí hace es **no romper lo que no entiende**: un segmento con anidamiento —el asesor los
crea— se abre en modo solo lectura, con el motivo escrito, en vez de aplanarlo y cambiar en silencio
a quién incluye. Hay una aserción sobre eso.

---

## 5. Dos cosas que encontré de paso

**El tipo del frontend se había quedado seis condiciones atrás.** `Condicion` en
`crmGestionApi.ts` tenía las doce originales; el motor acepta dieciocho desde los prompts 13 y 16b y
los filtros del fichero. Un segmento guardado desde otra pantalla con una de las seis nuevas no se
podía ni describir en el CRM. Agregadas.

**La paleta de comandos tenía una cuarta copia de la búsqueda de clientes**, con su propio
`similarity()` y su propio `WHERE`, al lado de la función que hace lo mismo y además encuentra por el
nombre de la mascota. Ahora llama a esa función. (Esto es del punto 5 y se cerró ahí; se menciona
porque apareció tocando el mismo CRM.)

**Y un defecto real de Postgres, encontrado al correr el verificador:** el `INSERT` del seguimiento
usaba el mismo parámetro como valor de una columna `varchar` y dentro de un `CASE WHEN`, y Postgres
se niega — «inconsistent types deduced for parameter». La decisión de cuándo cerrar la tarea pasó a
JavaScript, que además se lee mejor. **No habría salido sin correr la consulta de verdad.**

---

## 6. Las pruebas

**`verificar_crm_paquete.ts`, 40 aserciones, todas en verde.** En la cadena previa al despliegue
(ahora **36 verificadores**). Sobre datos reales, con una clínica de prueba que se borra.

**Con treinta clientes, no con tres:** con 25 por página, la paginación solo se puede probar con más
de una página. Con tres filas, el `LIMIT` nunca corta y la aserción pasaría con el defecto puesto.

Lo que comprueba, además de lo ya dicho:

- la primera página trae 25 y el total dice 30; la segunda trae los 5 que faltan; **ninguna fila se
  repite** y el total es el mismo en las dos páginas;
- una búsqueda sin resultados devuelve total 0 **y** cero filas;
- antes de llamar, el seguimiento es `null` — «sin llamar» es distinto de «no contesta»;
- «no contesta» deja la tarea **abierta**; los otros la cierran;
- **guarda vista fallar**: un resultado que no está en la lista se rechaza;
- seis aserciones leídas de las fuentes de las pantallas: que «Nuevo segmento» exista, que estén las
  dos acciones del segmento, las casillas, la vista previa real y el aviso del anidamiento.

### Lo que NO se verificó

**No hubo prueba en navegador.** Las tres pantallas se comprobaron por módulo, por base y por
verificador, más `tsc`, `eslint` y `npm run build`.

Y **la exportación a Excel no se abrió en Excel**: el endpoint usa el mismo exportador que el
fichero de clientes y el kardex, que ya está en producción, pero el archivo de estas dos listas no
lo vio nadie.

---

## 7. Qué mirar en el navegador

1. **CRM › Por recuperar** en Medicavet: tiene que decir **234** —o lo que haya hoy— y mostrar 25.
   Pasar a la página 2.
2. Buscar un apellido; después **Descargar Excel** y contar las filas: tienen que ser todas.
3. **Llamado…** en un cliente, «No contesta»: la columna Seguimiento tiene que mostrarlo con su
   nombre.
4. Otro cliente, «Ya no tiene la mascota»: tiene que **ofrecer** dar de baja, con los nombres de sus
   mascotas.
5. **CRM › Segmentos › Nuevo segmento**: armar «Perros · senior · sin visita hace más de 180 días» y
   mirar cómo cambia el número de la vista previa al agregar cada condición.
6. Abrir un segmento grande: paginar, buscar, marcar tres clientes y ver que los botones dicen
   «Sobre 3 cliente(s)».
7. **Crear iniciativa de llamadas** sobre esos tres, y buscar la iniciativa en **Iniciativas**.

---

## 8. El despliegue

Desplegado como **`38b7ba7`**. Respaldo verificado antes
(`vetplatform-20261204-105736.dump`, restaurado entero en un Postgres limpio). **Sin migración**:
«Nada por aplicar (240 migraciones, todas ya registradas)».

| | |
|---|---|
| `https://app.vetlineai.com` | **200** |
| `https://app.vetlineai.com/api/health` | **200** |
| Los dos contenedores | en `38b7ba7`, `healthy` |

**Lo que no se comprobó en producción:** los endpoints nuevos no se llamaron contra producción, por
lo mismo que en el punto 4 — el token a mano estaba vencido. La primera llamada real la va a hacer
usted al abrir el CRM.
