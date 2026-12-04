# Buscador de CABYS en servicios y productos — punto 9 de la cola

Rama `integracion/2026-11-28`. **Sin migración**: la tabla del catálogo (`fact_cat_cabys`) y su
cargador ya existían.

`docs/prompts/vetline-clinic-buscador-cabys-en-catalogo.md`.

---

## 1. El catálogo en producción: estaba vacío

Lo primero que pedía el prompt era verificarlo, y el resultado cambia el orden de todo lo demás:

| | |
|---|---|
| `fact_cat_cabys` en **producción**, antes | **0 códigos** (activos y totales) |
| `fact_cat_cabys` en desarrollo | 20 506 activos |
| Servicios sin CABYS en Medicavet | **197 de 197** |
| Lo mismo en la clínica de demostración | 197 de 197 |

Es decir: el campo «Código CABYS» de producción no solo no tenía buscador — **no tenía con qué
buscar**. Cargado con el comando que ya existía (`cargar-catalogos-fe`, idempotente y pensado para
esto), al cierre de este informe.

---

## 2. La búsqueda salió de la ruta de facturación

Vivía dentro de `GET /facturacion/cabys`, detrás de `requiereModulo("facturacion")`, y la usaba un
solo lugar: la emisión manual. El prompt pide que se pueda usar desde Inventario **con el módulo de
facturación apagado**, que es la situación real de Medicavet.

- La consulta está en **`backend/src/facturacion/buscarCabys.ts`**, un solo lugar.
- La usan **dos** rutas: la de facturación (como siempre, para la emisión) y
  **`GET /clinica/cabys`**, que no pide módulo porque clasificar el catálogo no es emitir un
  comprobante. Permiso: `catalogo.editar`.
- **No se abrió el resto de facturación de paso**, y hay una aserción que lo comprueba: con esa
  clínica, `GET /facturacion/cabys` sigue respondiendo **403**. Sin eso, «se puede buscar» se podría
  haber conseguido quitando el módulo de las rutas de facturación, que es justo lo que el prompt
  pide no hacer.

---

## 3. Varias palabras, y lo que eso arregla de verdad

Lo que había era un `ILIKE '%texto%'` con el texto entero: las palabras tenían que estar **pegadas y
en orden**. Medido contra los 20 506 códigos:

| consulta | antes | ahora |
|---|---|---|
| «radiografia» | 77 | 77 |
| «dental radiografia» | **0** | **1** — «Radiografía dental» |
| «ultrasonido abdomen» | **0** | **1** |
| «abdomen ultrasonido» | **0** | **1** — el mismo, al revés |

Cada palabra se exige por separado: la fila tiene que contener **todas**, en cualquier orden. Sin
tildes ni mayúsculas (`inmutable_unaccent`, la misma función que la búsqueda de pacientes). Y el
resultado se ordena por largo de descripción, así que «radiografia» muestra primero
**«Radiografía»** y no «Radiografía de pecho».

### El hallazgo que cambia la pantalla

Buscando ejemplos para medir apareció esto, y es lo que la clínica va a notar el primer día:

> **«castración» y «desparasitación» no existen** en ninguna de las 20 506 descripciones del
> catálogo del Banco Central.

No es un defecto de la búsqueda: el CABYS tiene su propio vocabulario. Lo que existe son **tres**
códigos de servicios veterinarios:

| código | descripción | tarifa |
|---|---|---|
| `8351000000000` | Servicios veterinarios para animales domésticos | 04 |
| `8352000000000` | Servicios veterinarios para ganado | 04 |
| `8359000000000` | Servicios veterinarios, n.c.p. | 04 |

Así que **cuando la búsqueda vuelve vacía, esos tres aparecen como atajo** — leídos del catálogo, no
escritos a mano en el código: si el BCCR los cambia, esto cambia con él. Sin ese atajo, la persona
se queda probando sinónimos de una palabra que no está.

---

## 4. Un solo buscador, en los cuatro lugares

**`BuscadorCabys`** (`frontend/src/components/catalogo/`), usado en:

1. el editor de **servicios** (Inventario › Servicios);
2. el editor de **productos**;
3. la cola **«Servicios sin CABYS»** de Calidad de datos;
4. la **emisión manual** de comprobantes, que tenía su propia copia.

**Un campo, no dos.** La emisión tenía el código y, debajo, otro campo que decía «buscar en
CABYS…». Ahora se escribe lo que se tenga en el mismo campo: palabras, el comienzo de un código, o
un código entero pegado. Al elegir uno se llena el código y **se sugiere la tarifa de impuesto**,
diciéndolo («tarifa sugerida: 04») en vez de cambiarla en silencio.

El campo libre con `maxLength={13}` **ya no existe** en los dos editores, y hay una aserción que lo
cuida: si vuelve, la pantalla volvería a dejar escribir un código a mano sin buscar nada, que es el
defecto original.

**Un código que no está en el catálogo avisa pero deja guardar** en la ficha de un servicio o un
producto —la planilla del BCCR se publica una vez al año y un código nuevo puede ser legítimo—, y
**se rechaza** cuando se clasifica en bloque, donde el mismo código se escribe en decenas de
servicios y limpiarlo cuesta mucho más que volver a buscar.

---

## 5. Los 197 de Medicavet, en bloque

La cola «Servicios sin CABYS» ofrecía **«Marcar como resuelto»**, que no clasifica nada: para
resolver uno había que ir al catálogo, buscar el servicio, abrir su ficha, escribir el código,
volver y marcar. Por 197 servicios.

Ahora se resuelve ahí mismo, con el mismo patrón que «vacunas por asignar»:

1. se busca el código **una vez**;
2. se **marcan** los servicios que van con él («Marcar todos» está, es un clic explícito);
3. se clasifica: el código **y la tarifa** quedan escritos, y las filas de la cola se cierran con el
   motivo («Clasificado como 8351000000000 (Servicios veterinarios para animales domésticos) desde
   la pantalla»).

**Nada viene marcado por omisión**, a diferencia de la cola de vacunas donde el vacío significa
«todas»: acá marcar todo por omisión sería escribir el mismo código fiscal en 197 servicios con un
clic distraído.

Y dos cosas que aparecieron al mirar el dato real:

- la cola **no muestra** los servicios que ya tienen código —el dato se puede arreglar por los dos
  caminos, y una cola que muestra trabajo hecho se deja de mirar—, los **cuenta aparte** y ofrece
  **cerrar esas filas** sin tocar el servicio;
- si el servicio ya no está en el catálogo (alguien lo borró después de importar), la fila lo dice en
  vez de quedar muda.

---

## 6. Las pruebas

**`verificar_cabys_en_catalogo.ts`, 24 aserciones, todas en verde.** En la cadena previa al
despliegue (ahora **39 pasos**). Corre **por HTTP con un usuario real de Keycloak** creado para esto
y borrado al terminar, sobre una clínica de prueba **con inventario y sin facturación** —la de
Medicavet hoy—, porque los dos candados que importan (el módulo y el permiso) viven en middlewares y
llamar a las funciones directamente los saltearía.

Las que no podían faltar:

- **se busca con el módulo de facturación apagado** (200, 30 resultados) **y las rutas de facturación
  siguen cerradas** (403);
- **clasificar en bloque con un código inventado se rechaza** (400) **y no escribe nada**: los tres
  servicios siguen pendientes. Las dos mitades, porque solo la primera pasaría igual con un rechazo
  que ya hubiera escrito;
- **el código Y la tarifa** quedan en los servicios marcados, y **solo** en los marcados;
- cerrar las filas ya hechas **no le cambia el código** al servicio que ya estaba clasificado.

Las demás: el orden de las palabras no cambia el resultado; con tildes y mayúsculas da lo mismo; el
primer resultado de una palabra sola es el término exacto; «8351» trae el código veterinario **con
su tarifa 04**; un código de 13 dígitos inexistente se informa, y un prefijo **no** afirma la
ausencia; «castracion» da cero y la respuesta trae los tres atajos; la consulta ya no está escrita
dentro de la ruta de facturación; y el componente está en los cuatro lugares.

**Una guarda vista fallando:** con `maxLength={13}` devuelto a mano al editor de servicios,
`[FALLO] ninguno de los dos editores tiene ya el campo libre de 13 dígitos —
pages/inventario/Servicios.tsx`. Quitado, pasa.

### Lo que NO se verificó

**No hubo prueba en navegador.** Todo lo de arriba es por HTTP y contra la base. Lo que solo se ve
ahí: que la lista flotante se dibuje donde corresponde dentro de la tabla de la emisión manual (el
componente usa `ListaFlotante`, que ya resolvió ese recorte en noviembre, pero este uso es nuevo), y
que la sugerencia de tarifa se note al elegir un código.

**La emisión manual de comprobantes no tiene verificador propio** y ahora usa el componente nuevo.
Ninguna clínica tiene hoy el módulo de facturación habilitado, así que un problema ahí no afecta al
piloto; pero queda dicho.

---

## 7. Qué mirar en el navegador

1. **Inventario › Servicios**, editar **«2 RX IMAGENES DIAGNOSTICAS»** de Medicavet: en Código CABYS
   escribir **«radiografia»** → la lista; elegir **«Radiografía»** → el código queda y la tarifa
   pasa a **04**.
2. En el mismo campo, escribir **«castracion»** → el mensaje de que el catálogo no usa esa palabra y
   los tres códigos veterinarios como atajo.
3. Pegar **9999999999999** → el aviso de que no está en el catálogo, **y que igual deja guardar**.
4. **Administración › Calidad de datos › Servicios sin CABYS**: buscar `8351`, **Marcar todos**,
   clasificar. El contador de la cola tiene que bajar, y el filtro «Sin CABYS» de Inventario ›
   Servicios tiene que quedar vacío para esos.
5. **Inventario › Productos**, cualquiera: el mismo campo, con el mismo comportamiento.

---

## 8. Un defecto de produccion que apareció al desplegar

Con el código ya desplegado (`95683ca`), correr el cargador en producción falló:

```
ATENCIÓN: `fact_cat_cabys` está VACÍA.
Motivo: No está la planilla en /app/catalogos/cabys/Catalogo_CABYS_2025.xlsx
```

**Las dos planillas están versionadas en el repositorio desde noviembre, y la imagen de producción
nunca las copiaba.** `Dockerfile.prod` copia `dist/`, las migraciones y el sembrado de plataforma;
`tsc` solo emite TypeScript, y para `backend/catalogos/` no había ningún `COPY`.

Es **el mismo defecto que el del compose que no llegaba al servidor**, una capa más abajo: un
archivo que está en el repositorio y no en lo que corre no está. Y el comando que lo necesita
(`cargar-catalogos-fe:prod`) existe desde el 25 de noviembre, así que nunca se pudo haber corrido en
producción.

Corregido con un `COPY catalogos ./catalogos` y su motivo escrito al lado (`7aeef98`).

## 9. El despliegue y la carga

| | |
|---|---|
| Respaldo verificado antes | `vetplatform-20261204-143223.dump`, restaurado entero en un Postgres limpio |
| Desplegado | **`95683ca`** y, con el arreglo de la imagen, **`7aeef98`** |
| Migraciones | ninguna por aplicar (este punto no necesitó) |
| `https://app.vetlineai.com` y `/api/health` | **200** los dos |
| `GET /api/clinica/cabys?q=radiografia` sin sesión | **401** — la ruta existe y la puerta está cerrada |
| `GET /api/migracion/servicios-sin-cabys` sin sesión | **401** |

**El catálogo, cargado en producción:**

```
fact_cat_cabys   20506 nuevo(s), 0 actualizado(s)
20506 código(s) CABYS leídos de la planilla del Banco Central.
3 de ellos quedaron SIN tarifa sugerida; ahí hay que elegirla a mano.
```

Comprobado después contra la base de producción: **20 506 activos**, y los tres códigos de servicios
veterinarios (`8351`/`8352`/`8359`) con su **tarifa 04**.

**De paso se cargó la codificación de ubicación**, que viajaba en la misma planilla faltante y
también estaba vacía: 7 provincias, 84 cantones, 492 distritos y 7 087 barrios, con las dos llaves
foráneas de ubicación validadas. Sin eso, la provincia y el cantón del emisor y del receptor se
validaban solo por formato y el rechazo llegaba desde Hacienda. El cargador avisó de **16 códigos
donde la planilla oficial se contradice** consigo misma (acentos, artículos, una errata: «San
Franciso»); cargó el nombre más frecuente y los listó uno por uno.

### La cadena, sin adornos

**38 de los 39 pasos en verde**, corridos uno por uno porque la corrida completa se interrumpe por
el entorno. El que falla sigue siendo **`recordatorios-arranque`**, por la misma causa ajena a esta
rama que el punto 8: el índice único de cuatro columnas que `240_app_cliente_fase3.sql` —del
worktree `app-cliente/fase-1`, sobre la misma base de desarrollo— le dejó a `crm_consentimientos`.
Volví a comprobar que sigue ahí y **no lo toqué**: borrarlo le rompe el código a la otra rama
mientras está en curso. Producción tiene el de tres columnas.

`npm run build` del frontend: **en verde**.
