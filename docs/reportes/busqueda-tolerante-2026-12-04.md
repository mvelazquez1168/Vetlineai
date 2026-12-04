# «Mylo» ya encuentra a «Maylo» — punto 5 de la cola del 3 de diciembre

Rama `integracion/2026-11-28`. Migración **240**. Hallazgo 2 de
`docs/prompts/hallazgos-pruebas-produccion-pendientes.md`.

---

## 1. La causa no era la que parecía

El hallazgo dice que el buscador de pacientes no tolera errores. Pero la búsqueda tolerante
**existe desde la migración 090**, con su umbral calibrado contra casos reales, y «Mylo/Maylo» da
**0.375** — por encima del umbral. La paleta de comandos (`Ctrl`+`K`) **sí lo encontraba**.

Lo que había eran **cuatro búsquedas de nombres distintas**:

| Dónde | Cómo buscaba |
|---|---|
| La paleta de comandos | trigramas, con el umbral `0.3` escrito ahí |
| `busquedaPropietarios.ts` | trigramas, con **otra copia** del `0.3` |
| El **fichero de Pacientes** | `ILIKE '%texto%'` — subcadena, cero tolerancia |
| El buscador de clientes del wizard | `ILIKE '%texto%'` — ídem |

Y la paleta, además, tenía su **propia consulta de clientes** al lado de la función que ya hacía
eso mismo mejor —encontrando también por el nombre de la mascota—.

Cuatro criterios para la misma pregunta. Miguel escribió «Mylo» en el fichero, que es donde se
busca de verdad, y era el que no toleraba nada. Arreglar solo ese habría dejado tres.

**Ahora hay una sola definición**, en `backend/src/busquedaTolerante.ts`, y los cuatro la usan.

---

## 2. Lo que los trigramas solos no alcanzaban

Al unificar quedó a la vista el límite en los nombres **cortos**. Medido contra la base:

| | similitud | ¿pasa el 0.3? |
|---|---|---|
| mylo / maylo | 0.375 | sí — el caso del hallazgo |
| tobi / toby | 0.429 | sí |
| rocky / roky | 0.375 | sí |
| **mora / mura** | **0.250** | **no** |
| **milo / mylo** | **0.250** | **no** |
| lucas / luna | 0.222 | no, y está bien |

Una letra cambiada en cuatro se lleva demasiados trigramas. Y bajar el umbral a 0.22 para rescatar
«mora/mura» metería «lucas/luna», que no es un error de tipeo sino otro nombre.

Y un caso peor, que no se ve en la tabla: **«Velazquez» contra «Sergio Velásquez Mora»**.

| | |
|---|---|
| similitud de la cadena entera | **0.28** — por debajo del umbral, por dos centésimas |
| distancia de edición de la cadena entera | 3 — fuera de tolerancia |
| distancia de la palabra «velasquez» | **1** |

Nadie escribe los tres nombres del cliente. Y el 0.28 muestra lo fino que era: pasaba o no pasaba
por centésimas según cuántos nombres tuviera la persona.

**Por eso la tolerancia se dice de tres formas, y basta con una:** trigramas, subcadena, y
**distancia de edición** (migración 240, `fuzzystrmatch`) sobre la cadena entera **y palabra por
palabra**. Una letra de diferencia hasta cinco caracteres, dos desde seis, y **ninguna con menos de
cuatro** — con «Sol» a distancia 1 entran «sal», «col», «son»: eso no es tolerar un error, es
listar el diccionario.

---

## 3. Un defecto mío, encontrado por mi propio verificador

Escribí en el módulo que la rama de trigramas «usa el índice GIN». **El plan de la consulta decía
`Seq Scan`.** Un `OR` entre una condición indexable y otras que no lo son apaga el índice para toda
la consulta.

Medido con 10 000 nombres (tabla temporal, índice GIN, `ANALYZE` hecho):

| | |
|---|---|
| Solo la rama de trigramas, con el índice | **7,1 ms** (`Bitmap Heap Scan`) |
| La condición completa, con distancia de edición | **256 ms** (`Seq Scan`) |

Treinta y seis veces más caro, y creciendo con la tabla. Hoy la clínica más grande tiene 2 619
pacientes y 5 883 clientes, así que «funcionaba» — pero un buscador que se escribe letra por letra
no puede costar un cuarto de segundo por tecla, y el número empeora solo.

### La búsqueda quedó de dos pasos

1. La condición **indexada** —trigramas y subcadena—, que resuelve el caso del hallazgo y casi todo
   lo demás.
2. **Solo si eso trajo menos de tres resultados**, la condición **tolerante**, que agrega la
   distancia de edición y sí recorre la tabla.

El costo del segundo paso se paga cuando la búsqueda **no encontró nada**, que es justo cuando a
nadie le molesta esperar. En el fichero, la decisión se toma con el conteo que la paginación ya
necesitaba: en el caso normal no agrega ni una consulta.

**No son tres resultados por capricho:** con cero, «mora» encontraría la mascota *Mora* y se
detendría sin ofrecer nunca *Mura*, que puede ser la que se buscaba mal escrita.

---

## 4. Las pruebas

**`verificar_busqueda_tolerante.ts`, 29 aserciones, todas en verde.** En la cadena previa al
despliegue (ahora **35 verificadores**). Sobre datos reales, con una clínica de prueba que se borra.

- **El caso del hallazgo**: «Mylo» encuentra a «Maylo».
- Una letra de **más** («Maylos»), de **menos** («Mayl»), **cambiada** en un nombre corto («Mura» →
  *Mora*, «Roky» → *Rocky*), **sin tilde** («Tobias» → *Tobías*), en minúsculas, y por el segundo
  nombre («Bella» → *Luna Bella*).
- **Lo exacto primero**: «Mora» pone a la mascota *Mora* primera, aunque haya un cliente apellidado
  Mora; el nombre completo y exacto encabeza.
- **Las guardas, vistas fallar**: «Lucas» **no** trae a «Luna Bella»; «Rex», que no existe, no trae
  nada; con tres letras la tolerancia es cero.
- El buscador de clientes encuentra «Velazquez» → *Velásquez*, y «Mylo» → el dueño de *Maylo*
  **diciendo por cuál mascota**; el teléfono sigue por prefijo.
- **Que no vuelvan las copias**: el `0.3` no está escrito en ningún buscador, y ninguno de los dos
  ficheros usa `ILIKE` sobre el nombre.
- **El plan y el costo, medidos dentro del verificador**: el primer paso da `Bitmap Scan`, el
  segundo `Seq Scan`, y el segundo es más caro. Si alguien vuelve a meter la distancia en el paso
  indexado, esa aserción cae.

### Lo que NO se verificó

**No hubo prueba en navegador.** Todo se comprobó por módulo, por base, por plan de consulta y por
verificador, más `tsc` y `npm run build`.

---

## 5. Qué mirar en el navegador

1. **Pacientes**, buscar **«Mylo»** en Medicavet: tiene que aparecer *Maylo*.
2. Buscar un apellido con una letra cambiada —**«Velazquez»**, «Jimenes», «Rodrigues»— en
   **Clientes**.
3. `Ctrl`+`K` y el nombre de una mascota: el cliente tiene que aparecer **con el nombre de la
   mascota** que hizo la coincidencia.
4. Escribir un nombre **completo y bien**: tiene que ser el **primer** resultado.
5. Buscar algo que no existe («Rex»): no tiene que traer nada — y ahí es donde se nota el segundo
   paso, que tarda un poco más.

---

## 6. El despliegue, y la comprobación con el dato real

Desplegado como **`c1fa57b`**. Respaldo verificado antes
(`vetplatform-20261204-094941.dump`, restaurado entero en un Postgres limpio). La migración 240 se
aplicó: «1 migración(es) pendiente(s) de 240 totales. Aplicando
240_busqueda_distancia_edicion.sql… Migraciones aplicadas.»

| | |
|---|---|
| `https://app.vetlineai.com` | **200** |
| `https://app.vetlineai.com/api/health` | **200** |
| Los dos contenedores | en `c1fa57b`, `healthy` |
| Extensión `fuzzystrmatch` en producción | instalada |

### Y el caso del hallazgo, contra los datos reales de Medicavet

Corriendo el **primer paso** de la condición sobre la base de producción con el texto **«Mylo»**:

| Mascota encontrada | Su dueño |
|---|---|
| **Maylo** | MELISSA ARTAVIA HERRERA |
| **Maylo** | Felipe Salas Alfaro |

Son dos, y antes no aparecía ninguno. Es la comprobación que faltaba: no un caso de prueba, el dato
que Miguel buscaba el 3 de diciembre.
