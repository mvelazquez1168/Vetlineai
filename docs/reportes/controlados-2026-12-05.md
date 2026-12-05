# Medicamentos controlados: el libro conectado — punto 23

**Fecha:** 2026-12-05 · **Rama:** `integracion/2026-11-28` · **Migraciones:** 249 a 253

---

## De qué se partía

La migración **224** (noviembre) dejó el modelo entero construido —`ctl_sustancias`,
`ctl_configuracion`, `ctl_envases`, `ctl_libro` con sus triggers de inmutabilidad, saldo y cadena de
hash, `ctl_arqueos`, `ctl_desechos_pendientes`, los nueve permisos— y `controlados/libro.ts` con sus
funciones. **Nada de eso tenía un solo llamador**: cero asientos en el libro, cero productos con
sustancia, ninguna ruta, ninguna pantalla.

Lo que faltaba era todo lo que toca al resto del sistema. Eso es lo que se hizo.

## 1. Lo que ahora existe

| Qué | Dónde |
|---|---|
| **El libro se escribe solo** con cada movimiento de inventario, en la misma transacción | `inventario/movimientos.ts`, en el único punto que inserta en `inv_movimientos` |
| **Frascos abiertos**: abrir, administrar por dosis, cerrar | `controlados/envases.ts` |
| **Desechos con testigo**, pedir y confirmar | `controlados/envases.ts` |
| **Arqueos**: abrir, contar, justificar, cerrar con ajuste y aviso | `controlados/arqueos.ts` |
| **Seis alertas** deterministas con su detalle | `controlados/alertas.ts` |
| **Sustancias y configuración** del resguardo | `controlados/sustancias.ts` |
| **Receta y entrega** con formulario oficial y tope por sustancia | `expediente/receta.ts`, `controlados/dispensa.ts` |
| **Reporte** PDF y Excel con plantilla por país | `controlados/reporte.ts` (reusa `exportacion/tabla.ts`) |
| **La API**, 22 rutas con sus nueve permisos | `routes/controlados.routes.ts` |
| **La pantalla**, cinco pestañas | `pages/inventario/Controlados.tsx` |
| **El verificador**, 62 aserciones | `verificar_controlados_19.ts`, paso `controlados-19` de la cadena |
| **Datos de demostración** | `sembrar_controlados_demostracion.ts` |
| **El manual** | `docs/ayuda/medicamentos-controlados.md` |

**CORRECCIÓN del 2026-12-05, medida después de desplegar.** Acá decía que «inventario sigue apagado
en Medicavet». **No es así**: leído de `tenant_modulos` en producción, Medicavet tiene
`inventario=habilitado` y `ventas=habilitado`; la única apagada es `facturacion`. La que los tiene
apagados es la **clínica de demostración**. Era un supuesto que venía del texto de la cola y que no
medí antes de escribirlo.

Lo que sí es cierto, y es lo que importa: para Medicavet **no cambia nada en la práctica**, porque su
catálogo de inventario tiene **cero productos** y por lo tanto ninguno con sustancia controlada. La
pantalla de controlados se puede abrir y está vacía, y el libro no tiene ni un asiento. El despliegue
no le cambió ningún dato.

## 2. La decisión de fondo: cómo se cuenta un frasco

Un frasco de ketamina de 10 mL a 50 mg/mL son 500 mg. Hay tres momentos y solo dos mueven el libro:

- **abrir el frasco NO escribe asiento.** La sustancia sigue entera en la clínica: lo único que
  cambió es que el vidrio está destapado. Si la apertura escribiera una salida, el saldo diría que no
  hay ketamina mientras el frasco está sobre la mesa;
- **cada administración sí**: esos 72 mg se fueron al paciente, y salen del libro y del stock;
- **el sobrante se va con el desecho**, no con el cierre: cerrar es el acto administrativo,
  desechar es el que mueve la sustancia.

Por cada frasco: 500 mg entraron, y administraciones + desecho = 500 mg. Nada se cuenta dos veces y
nada se pierde. Verificado paso por paso: 500 → 428 → 368 → 284 → 0, y el stock del lote bajó 4,32 mL
—los 216 mg administrados— ni un mililitro más.

**Sin testigo no se desecha.** El desecho queda pendiente, el frasco sigue abierto y la alerta lo
muestra; **el saldo del libro NO baja**. Mientras nadie vio tirar el sobrante, esa sustancia sigue
estando, y el libro tiene que decir que está. Un desecho anotado sin testigo sería un saldo que baja
porque alguien lo escribió solo, que es justo lo que un libro de control existe para impedir.

## 3. Seis defectos reales, todos encontrados verificando

### 3.1 El libro se ordenaba por una hora que no cambia — **el más grave**

El trigger buscaba el asiento anterior con `ORDER BY creado_en DESC, id DESC`, y `creado_en` tiene
`DEFAULT now()`. **`now()` es constante dentro de una transacción**: devuelve la hora en que la
transacción empezó, no la del INSERT. Así que dos asientos escritos en la misma transacción —el caso
**normal**: una salida repartida en dos lotes, un arqueo con su ajuste, un desecho con su merma—
tenían el mismo `creado_en`, y el desempate quedaba en un **UUID aleatorio**.

Dos consecuencias, las dos graves: **el saldo se calculaba contra un predecesor elegido al azar**
—y entonces el control de «no puede quedar negativo» deja pasar una salida que sí lo deja— y **la
cadena de hash quedaba mal encadenada**, con lo que la verificación reportaba un libro roto que
nadie rompió.

**Se vio fallar**: el verificador intentó sacar 10 mg de un saldo de 0 y el trigger lo aceptó.

Corregido en la **migración 253**: `ctl_libro.secuencia` (un folio, `BIGINT GENERATED BY DEFAULT AS
IDENTITY`) y el trigger y las tres lecturas ordenando por ella. No `clock_timestamp()`: una
secuencia es monótona por construcción y no depende del reloj del servidor, que es lo que un libro
foliado necesita.

### 3.2 `42P08` en `notificaciones.ts`: el correo sale y después la transacción se cae

```sql
SET estado = $2, enviada_en = CASE WHEN $2 = 'enviada' THEN now() ELSE enviada_en END
```

Postgres deduce `character varying` por el SET y `text` por la comparación, y **rechaza la consulta
entera**: `42P08 inconsistent types deduced for parameter $2`. Está así **desde el 27 de noviembre**
(commit `c9832d2`), y el síntoma es el peor posible: **el correo SALE** y después esta actualización
falla, con lo que la transacción se va atrás y el aviso queda sin registro de haberse enviado —o se
reintenta y el cliente recibe el mismo correo otra vez—.

**Medido en producción** (solo lectura): de 206 notificaciones fallidas desde el 27 de noviembre,
**204 son el freno del arranque** —correcto, los envíos están apagados hasta el 16— y **2 son
exactamente este error**. Las dos que de verdad intentaron salir, fallaron. **Desde el 16, cuando se
levante el freno, habría fallado cada una.**

Corregido con `$2::varchar` en los dos lugares. No es un defecto de controlados: lo encontró este
verificador porque es el primero que manda un aviso al personal y mira qué queda registrado.

### 3.3 `tipoDeAsientoPara` mapeaba dos tipos de movimiento que no existen

Esperaba `uso_atencion` y `entrada_inicial`; los códigos reales de `inv_tipos_movimiento` son
**`atencion`** e **`inventario_inicial`**. Las dos entradas más comunes al libro —lo que se usa en
una consulta y el inventario con el que arranca la clínica— caían en el `default` y se anotaban como
**ajuste**. No se había visto porque la función no tenía llamadores. Corregido, y se agregaron
`premio` y `devolucion_proveedor`, que tampoco estaban. El verificador ahora **recorre los tipos de
la base** y exige que todos tengan su asiento: un tipo nuevo no puede volver a quedar afuera.

### 3.4 «Cuánta sustancia hay por unidad base» no cabía en `concentracion`

La 224 escribió `ADD COLUMN IF NOT EXISTS concentracion NUMERIC(14,4)` y **la columna ya existía**,
como `VARCHAR`, con el texto que se imprime en el catálogo y en la receta: «500 mg», «50 mg». El
`IF NOT EXISTS` no avisó y no hizo nada. `libro.ts` leía ese campo con `Number(...)` para convertir
mL a mg, y `Number('500 mg')` es **NaN** — un número inventado en el libro de una autoridad, o un
asiento que no se puede guardar.

Corregido en la **migración 249** con `sustancia_por_unidad_base NUMERIC`, y los dos comentarios de
columna que dicen cuál es cuál.

### 3.5 Dos fuentes para «es controlado», y dos libros

`inv_productos.es_controlado` era un **booleano editable** que el resto del sistema usaba —el
catálogo, la ficha, el filtro de la toma física— mientras la 224 escribía en su comentario que «no
hay una bandera aparte porque dos datos para lo mismo se desincronizan». Había exactamente ese
problema: un producto podía tener sustancia y no estar marcado, o estar marcado sin sustancia —y
entonces el libro no sabría en qué unidad llevarlo—.

Ahora `es_controlado` es una **columna generada** de `sustancia_controlada_id IS NOT NULL`: los ocho
lectores que ya existían siguen funcionando sin tocarlos y la divergencia es imposible. **La guarda
se vio fallar**: escribirla a mano ahora devuelve error. Y la casilla «Es controlado» de la ficha del
producto se reemplazó por el selector de sustancia con su unidad y su conversión.

Lo mismo con los permisos: para la misma pantalla del libro convivían `controlados.registrar` (del
prompt 11) y `controlados.ver_libro` (del 19). Gana el que dice lo que hace; el reparto viejo
—incluida farmacia, que no tenía `ver_libro`— se copió antes de borrarlo.

**Queda un residuo declarado**: `clinica/cumplimiento.ts::libroDeControlados` sigue siendo una vista
sobre `inv_movimientos`, y hoy lee la bandera derivada, así que **ya no puede divergir en qué
productos mira**. Pero son dos libros con dos diseños: uno recalcula de los movimientos y el otro es
inmutable con cadena de hash. El que vale legalmente es `ctl_libro`. Unificarlos —que la pantalla de
Administración lea el libro, y que `cmp_controlados_cierres` firme sobre él— no estaba en el alcance
de este punto y queda anotado.

### 3.6 Seis correos por un arqueo

El aviso de diferencia iba al responsable **y** a todos los administradores: en la clínica de
demostración fueron **seis correos** por un solo arqueo, y se vio al sembrar los datos. Ahora va al
responsable cuando está configurado, y a los administradores solo si no hay ninguno: un aviso que le
llega a seis personas es un aviso que nadie siente suyo.

## 4. Dos cosas que la base ya hacía bien, y que ahora están afirmadas

- **No existe un médico sin colegiatura.** El CHECK `colegiatura_medico_obligatoria` (de agosto) lo
  impide, así que «sin colegiado no se prescribe» se reduce a «quien no es médico no prescribe un
  controlado» — y eso ahora lo comprueba `exigirColegiatura`, en el backend y no en la pantalla.
- **El rol de la aplicación no puede desactivar el trigger de inmutabilidad.** Se descubrió al
  escribir la prueba: dentro de `conAlcanceTenant`, `ALTER TABLE … DISABLE TRIGGER` falla con «must
  be owner of table ctl_libro». Ni con una inyección de SQL se apaga el libro desde la aplicación.
  Quedó como aserción.

## 5. Lo que el verificador sostiene — 62 aserciones

Los siete tests del §12, cada uno con su número:

1. **el libro rechaza UPDATE y DELETE**, con el mensaje que dice qué hacer en su lugar;
2. **movimiento y asiento en la misma transacción** — la entrada de un frasco deja su movimiento y
   su asiento de 500 mg juntos;
3. **no hay saldo negativo**: sacar 10 mg de 0 se rechaza **en la base**;
4. **sin colegiado no se administra**, y no queda ningún asiento suyo en el libro;
5. **el desecho sin testigo queda pendiente y no baja el saldo**; nadie puede atestiguar el suyo;
6. **la cadena detecta una alteración** hecha con el dueño de la tabla, y dice cuál asiento es;
7. **no hay fuga entre clínicas**: ni asientos, ni saldos, ni frascos, ni sustancias propias.

Y el recorrido del §13.2 completo, la receta con formulario y su tope, el arqueo con sus cuatro
negativas (a medias, sin justificar, mismo testigo, ya cerrado), el aviso a la dirección, las alertas
con su detalle y el reporte en PDF y Excel con la plantilla marcada **sin validar**.

## 6. Lo que NO se hizo

- **No hubo pasada por navegador.** La pantalla y el selector de sustancia del producto se
  verificaron por `tsc`, por los verificadores y por los datos de demostración, **no mirándolos**.
  `pantallas-prometidas` sí comprueba que el nombre de la pantalla coincida con su opción del menú
  —falló cuando no coincidía y se corrigió—.
- **No se sembraron datos de demostración en producción.** El guion se corrió en una clínica de
  desarrollo con módulos encendidos, y ahí dejó el ejemplo del manual: 500 mg, tres dosis, desecho
  con testigo, arqueo con una diferencia justificada, libro íntegro con nueve asientos.
- **No se validó la plantilla del reporte** con la Junta de Vigilancia de Drogas, ni la lista de
  sustancias con el Colegio. Las dos cosas están marcadas como pendientes **en la base, en la
  pantalla y en el PDF impreso**, que es lo máximo que el sistema puede hacer sin que alguien las
  revise.
- **No se unificó la vista vieja del libro** (§3.5).
- **El resguardo sigue colgando de una bodega**, no de una sede: no hay tabla de sedes. Es lo que
  recomendó el relevamiento de sucursales, y mover `ctl_configuracion.bodega_resguardo_id` el día que
  exista es un cambio de una columna.
