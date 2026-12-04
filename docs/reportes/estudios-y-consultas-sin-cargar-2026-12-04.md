# Estudios de laboratorio por asignar y las consultas que no se pudieron cargar — punto 16

**Fecha:** 2026-12-04 · **Rama:** `integracion/2026-11-28`

---

## Lo que estaba mal

Dos colas de la migración vivían escondidas dentro de otras.

### 1. Los estudios de laboratorio estaban en la cola de las vacunas

`aplicacion_por_asignar` mostraba un número que no se podía trabajar. Medido en producción hoy:

| Clínica | Estudios | Vacunas y desparasitaciones | Total de la cola |
|---|---|---|---|
| Medicavet | **2 456** | 299 | 2 755 |
| Clínica Demo Vetline | **2 600** | 282 | 2 882 |

La pantalla decía «2 755 pendientes» y ofrecía 97 filas para resolver. Y el código separaba unos de
otros **leyendo el texto del detalle** (`detalle LIKE 'Estudio %'`), que es exactamente lo que se
rompe el día que alguien mejora una frase.

### 2. Las 168 consultas no eran «pacientes por asignar dueño»

Estaban en esa cola con este texto:

> La consulta del 2020-01-10 no trae nombre de mascota y su expediente «000989» no está entre los
> pacientes importados. No se cargó.

Son **168 por clínica** (336 en total entre Medicavet y la de demostración), de **37 expedientes
distintos**, **ninguno** de los cuales existe hoy como paciente, todas de consultas de 2020. No hay
mascota ni dueño que asignar: es historia clínica que no se pudo cargar.

## Lo que quedó construido

### Migración 245

- las dos colas nuevas en el `CHECK` de `mig_pendientes.cola`: `estudio_por_asignar` y
  `consulta_sin_cargar`;
- los estudios **se mudan** a la suya (el `LIKE` se usa **una sola vez**, en la mudanza; el código
  no lo usa más);
- las consultas se mudan a la suya y **nacen cerradas como «no aplica»**, con el motivo escrito:
  «expediente del sistema anterior sin paciente en Digital Vet; no volvió a aparecer». `resuelto_por`
  queda en NULL a propósito —no las cerró una persona— y la pantalla ya sabe mostrar eso como
  «automático».

**No se borra ninguna fila.** Lo que se conserva de cada consulta es el **número de expediente del
sistema anterior y la fecha**, que es lo que haría falta el día que la clínica quiera recuperarlas
creando esas 37 mascotas a mano.

### El código

| Archivo | Qué hace |
|---|---|
| `backend/src/migracion/escribirEstudio.ts` (nuevo) | **El único lugar que escribe un estudio importado.** Lo usan la carga y la pantalla: la clave de origen que impide duplicar en una reejecución del guion, y la observación que explica por qué no hay valores, tienen que ser las mismas desde los dos lados. |
| `backend/src/migracion/estudiosPorAsignar.ts` (nuevo) | La cola, asignar, descartar con motivo, el cierre en bloque de lo viejo y el conteo por cliente. |
| `backend/src/migracion/etapa2Clinico.ts` | `cargarEstudios` encola en la cola nueva y escribe por el módulo compartido (le saqué su `INSERT`). |
| `backend/src/migracion/aplicacionesPorAsignar.ts` | Sin la distinción por texto; `crearMascotaYAsignar` ahora sirve a las dos colas (`estudios` opcional). |
| `backend/src/migracion/estado.ts` | Las dos colas con su etiqueta y su explicación. |
| `backend/src/routes/migracion.routes.ts` | `GET /migracion/estudios`, `POST /migracion/estudios/asignar`, `.../descartar`, `.../cerrar-viejos`, y `crear-mascota` acepta `estudios`. |
| `frontend/src/components/migracion/EstudiosPorAsignar.tsx` (nuevo) | La pantalla, con el mismo flujo que las vacunas. |

**Cómo se llega:** Administración › **Calidad de datos** › **De la migración** › «Estudios de
laboratorio por asignar».

### El flujo, igual al de las vacunas

Una tarjeta por cliente, un botón por mascota con su especie y su edad, la asignación en bloque con
su casilla por fila, «Crear mascota…», «No aplica…» con motivo de un conjunto cerrado, y el filtro
de 18 meses. La pregunta es la misma —«¿de cuál mascota del cliente es esta muestra?»— así que se
contesta igual.

**Lo que esta pantalla advierte y la de vacunas no:**

1. el estudio queda **sin valores**, porque Digital Vet no los exporta (y la observación del
   estudio lo dice con esas palabras);
2. **no dispara ningún aviso**, y acá es más fuerte que en las vacunas: un estudio no vence, así que
   no entra en ninguna vista de preventivos ni en el envío diario;
3. **son miles**, y por eso hay un **cierre en bloque** de lo viejo que **cuenta antes de cerrar** y
   tiene un piso de **6 meses** — cerrar «lo de los últimos tres meses» no es limpiar la cola, es
   taparla.

## Verificación

`backend/src/scripts/verificar_estudios_por_asignar.ts`, **sin `--transpile-only`**, agregado a
`npm run antes-del-despliegue` como paso `estudios-por-asignar`. **37 de 37 aserciones en verde.**

| Qué se vio | Resultado |
|---|---|
| Un estudio sembrado en su cola | **no aparece** en la cola de las vacunas: lo separa la columna `cola` |
| El estudio de un cliente con dos mascotas | ofrece las dos, con especie y edad |
| «ALBEITAR HEMOGRAMA COMPLETO» | queda en el expediente como **«HEMOGRAMA COMPLETO»**, laboratorio **Albeitar** |
| Asignarlo | escribe **una** fila en `exp_estudios_lab`, con la fecha del hecho y colgada de la consulta de Max de ese mismo día |
| Y lo que **no** escribe | **ninguna fila nueva en `cuidados_preventivos`** — medido antes y después |
| El evento de la línea de tiempo | tipo `estudio_laboratorio` (el del catálogo) y la fecha del hecho |
| La mascota de otro cliente | rechazada, con el motivo |
| La misma fila dos veces | rechazada |
| «No aplica» con motivo «Otro» sin explicación | rechazado |
| «Crear mascota» desde la cola de estudios | crea la mascota y le asigna su estudio en un paso |
| Cierre en bloque a 3 meses | rechazado: el piso son 6 |
| Cierre en bloque, ensayo | dice **1** y **no escribe nada** |
| Cierre en bloque, de verdad | cierra ese 1 con el motivo, incluido el plazo usado |
| Las consultas, con **el `UPDATE` leído del archivo de la migración** | las dos se mudan y quedan cerradas con su motivo |
| Una fila de la misma cola que **sí** es un paciente sin dueño | **no se toca**: sigue pendiente |
| El resumen de colas | «Consultas que no se pudieron cargar» con 0 pendientes y 2 resueltas |

El `UPDATE` de la migración **se lee del archivo** y no se copia en el verificador: una copia diría
otra cosa el día que alguien ajuste la condición, y entonces la prueba estaría comprobando el
pasado. Es el mismo criterio que la limpieza de la cola de dueños.

Además: `tsc` del backend y del frontend sin errores, `verificar_aplicaciones_por_asignar.ts` al día
(67 aserciones, con la nueva que comprueba que el estudio **no** entra en esa cola) y la cadena
completa `antes-del-despliegue`.

**Lo que NO se verificó.** No hubo pasada por navegador: la pantalla nueva se probó por módulo, por
base y por verificador.

## Lo que quedó dicho y no hecho

- **Las 168 consultas no se recuperan.** Para eso habría que crear a mano las 37 mascotas con su
  número de expediente y volver a correr la carga de consultas, que las encontraría por el número.
  Es una decisión de la clínica: son de 2020 y ninguno de esos expedientes volvió a aparecer en seis
  años. Lo que el punto 16 pedía —y lo que quedó— es que estén en su cola, cerradas, con el dato
  conservado.
- **El cierre en bloque de los estudios no se corrió en producción.** La pantalla lo ofrece y dice
  cuántos son antes de cerrar; cuántos meses conviene cerrar es una decisión de Medicavet, no mía.
