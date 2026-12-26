# Backlog

Trabajo **decidido y no hecho**, con su fecha límite cuando la tiene. No es la lista de ideas: lo
que entra acá ya está aprobado y solo espera turno.

Los **defectos** van en `DEFECTOS_ABIERTOS.md`, que es otra cosa: ahí está lo que está mal, acá lo
que falta.

---

## ALTA · Antes del 1 de enero de 2027 · El comprobante electrónico ligado a su venta

**Decidido por Miguel el 2026-12-08.** Depende de esto que la facturación de Medicavet arranque
bien en enero.

### El problema

Hoy **`fact_comprobantes` no tiene ninguna columna que lo ligue a `vta_cuentas`** —se buscó
`%cuenta%`, `%vta%`, `%sesion%`, `%origen%`: ninguna—. Se verificó mientras se diagnosticaba
**D-022**.

Consecuencias, todas reales a partir de enero:

- **No se puede saber qué ventas están facturadas y cuáles no.** Es la pregunta que una clínica se
  hace el 2 de enero, y la que hace un contador en cada cierre de mes.
- **No se pueden sumar la venta y lo facturado sin contar doble**, porque no hay por dónde unirlas.
  Es justo lo que bloqueó el arreglo de D-022 y obligó a dejar las dos cifras separadas.
- **Una nota de crédito no sabe qué cuenta está corrigiendo.**

### Qué hay que hacer

1. `fact_comprobantes.vta_cuenta_id` (nulo permitido: los comprobantes de enero en adelante lo
   llevan, los importados no tienen a qué apuntar), con su índice.
2. Que el camino que emite un comprobante desde la caja lo escriba **en la misma transacción** que
   lo emite. Un comprobante sin cuenta después de esto es un defecto, no un caso.
3. Una pantalla —o una columna en la lista de cuentas— que diga **facturada / sin facturar**, con
   el consecutivo cuando la hay.
4. La nota de crédito hereda la cuenta del comprobante que corrige.
5. Un verificador: una venta cobrada en enero que no tenga comprobante aparece en «sin facturar», y
   una que lo tenga no aparece dos veces al sumar.

### Lo que NO hay que hacer

Cruzar las dos tablas por fecha y monto para adivinar el par. Con 21 313 cuentas y montos que se
repiten, eso produce pares equivocados que nadie va a poder auditar después.

---

## Pendiente sin fecha · Una persona en varias clínicas con una sola cuenta

Relevamiento, no construcción. Hoy una cuenta pertenece a una sola clínica, y eso ya produjo un
mensaje de error confuso (**D-021**) y bloquea darle a Melany el rol Administrador en dos lugares.

---

## La cola del 8-9 de diciembre, en orden

Pedidos de Miguel que están **aprobados y esperando turno**. El orden es el que acordamos; él lo
puede reordenar en cualquier momento.

| # | Qué | Estado |
|---|---|---|
| 1 | **Una sola fuente de ingresos** — los 7 lugares que leen `fact_comprobantes` (D-022) | **CERRADO 2026-12-09**, desplegado y medido |
| 2 | Atención cerrada en modo consulta (resumen, PDF, panel en la atención nueva) | **CERRADO 2026-12-09** |
| 3 | Buscar pacientes por propietario (nombre, teléfono, cédula) | **CERRADO 2026-12-09** — y el teléfono no se encontraba por el prefijo +506 |
| 4 | Segmento «Sin vacunas desde» en CRM | **CERRADO 2026-12-09**, desplegado |
| 5 | Selector universal con buscador + verificador (~20 selectores en 15 pantallas) | **CERRADO 2026-12-09** |
| 6 | Chat: administrar grupos y las menciones con el tratamiento | **CERRADO 2026-12-09** |
| 7 | Nombre por partes: el cableado de la UI (Personas, invitación, Mi perfil, «Falta colegiatura») | migraciones hechas, UI sin empezar |
| 8 | Agenda: color por médico, estados, superposiciones, la cita de las 00:36 | **CERRADO 2026-12-09** |
| 9 | ~~**Cuentas abiertas** con su aviso de duplicada, y los avisos que se quedan pegados~~ | **CERRADO 14/12**, sin desplegar. Las ocho secciones del prompt `ajustes-caja-lista-cuentas-2026-12-01`: §1 orden + hora de apertura + se recuerda · §2 cuatro filtros combinables con «Limpiar filtros» · §3 el aviso lleva a la cuenta, con «Ir a la #N» y «Cerrar la #N y usar esta» · §4 los avisos no se pegan (**ya estaba** del 3/12, medido) · §5 anular con motivo obligatorio en la BASE, los cargos de atencion se mudan a una cuenta nueva, y accion masiva con vista previa · §6 y §7 **ya estaban** · §8 las dos listas con su color y su estado en palabras. `verificar_cuentas_lista_y_aviso.ts` **35/35**. **Dos filtros no se construyeron porque el dato no existe**: «abierta por» (`vta_cuentas` no guarda quien la abrio) y «medico de la atencion» (vive en la atencion, no en la cuenta). ¿Se agregan las columnas o se quitan del pedido? |
| 10 | Caja: aviso de cambio de día, «Cerrar sin contar», «Cobrado hoy» aparte | **CERRADO 2026-12-09** |
| 11 | Duplicados de propietarios: «No son la misma persona» + criterio estricto + un solo mecanismo | **CERRADO 2026-12-09** |
| 12 | Kárdex del producto: filtros, saldo por línea, orden, costo, exportación, traslados | **CERRADO 2026-12-09**, en local — commit `90c6b01`, sin desplegar |
| 13 | Mínimos por bodega y sugerencia de reposición en vez de compra | **CERRADO 2026-12-09** |
| 15 | **Listas de precio: elegir ítems y aplicar porcentaje solo a esos** | **CERRADO 2026-12-09**, en local — commit `58e528f`, sin desplegar |
| 15 | Reportes básicos: relevamiento, marco común y solo los ★ | **CERRADO 2026-12-09** — el ★ 14 («clientes que no regresan») espera el criterio de Miguel |
| 16 | Importador de costos y proveedores en la demo (aparte de Medicavet) | sin empezar |

De la cola del 8-9 queda **uno**: el 7 (nombre por partes en la UI). El 16 (importador de costos y
proveedores en la demostración) tampoco está hecho.

Puse el 12 y el 14 como «sin empezar» el 9 de diciembre y era falso: los dos estaban hechos esa
misma mañana. Lo corrigió Miguel al leer el informe, porque la misma lista los daba por
desplegados arriba y por no empezados abajo.

**NINGUNO DE LOS CERRADOS HOY ESTÁ DESPLEGADO**, salvo los que salieron en el despliegue de las
06:14. Lo de después de las 07:00 está en local y espera la ventana de las 19:00.

**Decisiones que esperan a Miguel:**

- ~~Los recordatorios de Medicavet~~ → **DECIDIDO el 2026-12-09.** Ver abajo.
- **La demo de producción sigue teniendo 19 602 ventas y la historia clínica de Medicavet.** Los
  nombres de mascota ya NO (1 308 renombrados el 2026-12-09) y los dueños tampoco. La historia
  clínica sí. **El reemplazo está construido y verificado** (punto 29 de la cola C, commit
  `c3f27c7`): la demostración se puebla con pacientes GENERADOS —`npm run demo:pacientes`— y lo de
  origen Digital Vet se borra con `npm run demo:borrar-origen`, cuya guarda es
  `tenants.es_demostracion`. **El borrado en producción no se corrió todavía**: va con respaldo
  previo, fuera del horario de Medicavet.
- **CORIVET** y **VIRBAC**: confirmado el 2026-12-09 que cada par tiene la **misma cédula**, o sea
  que son el mismo proveedor. Sin unificar, como pidió Miguel.
- **553 pacientes de Medicavet con la especie vacía**: 548 de los activos ya aparecen en Calidad de
  datos → Fichas por completar. La clínica los completa.
- **212 filas de vacuna de Medicavet, en 173 pacientes, sin vacuna reconocible** —notas de consulta
  que cayeron en la columna al importar—. No se inventaron.

## DECIDIDO · Los recordatorios de Medicavet no se encienden todavía

**Decisión de Miguel, 2026-12-09, por la mañana.** Tres condiciones, en orden:

1. **Siguen frenados por el interruptor global.** `CORREOS_APAGADOS=1` en producción es lo que
   sostiene esto, y no se toca. Los flags de `configuracion_notificaciones` quedan como están
   —encendidos, listos para el 16— porque apagarlos los dejaría sin salir ese día sin que nadie lo
   note.
2. **No se encienden hasta que Miguel revise el arreglo de preventivos EN EL NAVEGADOR y lo
   apruebe.** La razón es directa: el arreglo bajó «Vacunas por vencer» de **1 226 a 925** en
   Medicavet, y de ese número salen los avisos. Encender antes de que alguien confirme en pantalla
   que los 925 son los correctos sería mandar 925 correos sobre una cifra que nadie miró.
3. **Cuando lo apruebe, se encienden SOLO POR CORREO.** No WhatsApp. Hoy
   `whatsapp_asistido_activo = false` en Medicavet y así se queda; encender el canal de WhatsApp es
   una decisión aparte que todavía no está tomada.

**Qué NO hay que hacer:** poner `CORREOS_APAGADOS=0`, ni tocar `vacunacion_activo` /
`desparasitacion_activo`, ni encender `whatsapp_asistido_activo`, hasta que las tres condiciones de
arriba se cumplan.

---

**Cerrado y ya no espera a nadie:**

- **Cargos fugados**: se resolvió con el interruptor «Esta clínica cobra fuera de Vetline»
  (migración 273), encendido en Medicavet, y no con la heurística. Probado en los dos sentidos.

**Pendientes técnicos que salieron de la noche del 8 al 9:**

- **Los días por importar y el horario de la clínica.** Hoy falta todo día sin importar, incluidos
  los domingos —y tiene que ser así, porque el 6 de diciembre es domingo y la recepcionista lo tiene
  que subir—. La regla buena es «un día que la clínica no abre no puede faltar», leída de
  `clinica_horario`.

---

## La línea de negocio de un cargo: una sola regla, y que valga para lo importado

**Pedido de Miguel, 10 de diciembre a la noche. No empezado.**

Miguel reclasificó a mano los 16 servicios de grooming de Medicavet a la línea «grooming». El
reporte de Grooming **sigue mostrando el aviso de que los reconoce por el nombre**, y Rentabilidad
y Ventas por línea siguen sin separar el grooming de las consultas.

**Lo que hay que entregar:**

1. El reporte de Grooming y los análisis por línea usan **la línea actual del catálogo**, también
   para las ventas importadas de antes del cambio.
2. El aviso «N de M se reconocieron por el nombre» **desaparece cuando ya no hace falta**.
3. **Rentabilidad** y **Ventas por línea** muestran el grooming separado de las consultas.
   Verificarlo en Medicavet, en pantalla.

**Lo medido hasta ahora (10 de diciembre, producción):**

- de los **48 977 cargos** de Medicavet, **0 tienen `vta_cargos.linea_negocio`** — la importación
  no la trae. Rentabilidad y Ventas por línea leen esa columna, así que hoy todo cae en una sola
  barra. Esto está confirmado;
- **0 tienen `paciente_id`** y **0 tienen `realizado_por`** (dato aparte, no es de este pedido).

**Hipótesis de por qué el aviso no se apagó — hay que confirmarla antes de tocar nada:** los cargos
importados probablemente **no tienen `servicio_id`**, así que no alcanzan la fila del catálogo que
Miguel reclasificó y `reporteGroomingDatos.ts` cae a la rama del nombre. Si es eso, reclasificar el
catálogo no puede arreglarlo solo: hay que ligar el cargo importado a su servicio, por nombre, con
la cola `item_sin_catalogo` que ya existe (918 filas).

**La forma, no el parche:** hoy la línea de negocio de un cargo se resuelve en tres lugares
distintos —`metricas/analisis.ts` usa `COALESCE(c.linea_negocio,'sin_linea')`, `finanzas/` lee la
suya y `reporteGroomingDatos.ts` tiene la cadena de tres criterios—. **Una sola función**, en la
base o en un módulo compartido, con el orden: la línea del cargo si la tiene (es el snapshot de la
venta), si no la del servicio hoy, y si no hay servicio, nada. Que la usen el reporte, Rentabilidad,
Ventas por línea y el job de análisis. Tres copias de esta regla son tres respuestas distintas a la
misma pregunta, y la divergencia no rompe nada visible: solo da números que no cuadran.

**Cuidado con el snapshot:** si mañana la clínica mueve un servicio de línea, los reportes
históricos cambian de forma retroactiva. Para lo importado eso es lo que se quiere —nunca tuvo
línea—; para lo vendido en Vetline hay que decidirlo con Miguel antes, no después.

---

## Cola del 10 al 11 de diciembre, en orden. Nada de esto está empezado.

Anotado tal como lo pidió Miguel. **Ninguno está relevado ni construido.**

1. **Menú lateral nuevo** (propuesta aprobada): 7 grupos y 28 opciones, menú de usuario arriba a
   la derecha, permisos por rol y módulos por clínica, grupos contraíbles que recuerdan su estado,
   aviso de Novedades la primera vez, y del manual solo las rutas que cambiaron. El menú ocupa el
   alto de la pantalla y queda fijo, con scroll interno propio; el encabezado siempre visible;
   «Cerrar sesión» accesible sin scroll. Probar con Recientes lleno, todos los grupos abiertos y
   una pantalla larga.
2. **Catálogo único de razas**: la fuente es la de Vetline Ai, la de las predisposiciones.
   Relevamiento de cuántas razas distintas hay en Medicavet y cuántas no coinciden; mapeo con
   mayúsculas, tildes y sinónimos; lo que no tenga equivalente queda como está y se marca. Corrida
   en seco con conteos antes de aplicar. El selector busca por texto y filtra por especie.
3. **Envío asistido por WhatsApp** (enlace `wa.me`), para el lunes 14 junto con los correos.
   Reusar lo que exista —el botón «Enviar mensaje sobre esto» de la ficha— antes de construir. Un
   mensaje por cliente con todas sus mascotas, plantilla editable, registro de «enviado por
   WhatsApp» con fecha y usuario, sin repetir, y un cliente no recibe correo y WhatsApp a la vez.
   Sin API de Meta. Desplegar a más tardar en la ventana del domingo al lunes; probar en la demo
   con Ana Prueba; NO activar en Medicavet hasta aprobación.
4. **Recordatorios de vacunas y desparasitaciones, lo que falta**: simulación final del tramo
   validado, correo de prueba con la plantilla real solo a vamzz2026@gmail.com, y el registro de
   envíos (los frenados no pueden quedar como «fallido»). Protecciones: un recordatorio por cliente
   y mascota agrupando varias vacunas, sin reenvío en días seguidos, envío en día hábil a media
   mañana hora de Costa Rica, nada a fallecidos o dados de baja.
5. **Comisión de tarjetas en el margen**: la configuración YA existe en el módulo de Caja — confirmar
   dónde está, qué guarda y si hoy calcula la comisión de cada cobro, sin crear otra. Esa comisión
   entra en Resultados como «Comisiones de medios de pago», costo variable antes del margen de
   contribución, con desglose, y también en el simulador. Para lo importado: si trae medio de pago,
   usarlo; si no, un porcentaje estimado del período, marcado.
6. **Estado de resultados con los costos variables detallados**: productos vendidos, insumos de
   servicios, comisiones del personal y comisiones de medios de pago, cada uno en su línea antes
   del margen de contribución, con lo estimado marcado, cada línea abrible, la misma estructura por
   línea de negocio, y el simulador y el asesor usando el mismo desglose.
7. **Costo de los servicios en el formulario** (Inventario → Catálogo → Servicios → Editar): sección
   «Costo» con cinco modos —receta de insumos, monto fijo, porcentaje del precio, sin costo directo
   confirmado, y sin definir—, precio/costo/margen en la misma sección, los avisos distinguiendo
   «sin definir» de «cero confirmado», lo estimado marcado en los reportes, precio con formato de
   moneda, y una pantalla o filtro por estado de costo empezando por los más vendidos.
8. **Modal «Receta de insumos»**: usar `ListaFlotante`, modal más ancho con Producto, Presentación,
   Cantidad y «Agregar» en una fila, tabla con costo unitario y total por línea, y abajo el costo
   total, el precio y el margen, con aviso si algún insumo no tiene costo.
9. **Pantalla «Editar producto»**: aprovechar la columna derecha, fija al hacer scroll, con el
   resumen (costo, precio, margen, IVA), existencias por bodega con mínimo y lotes, movimiento
   (30/90 días, última venta y compra) y accesos (kardex, compra, ajuste, servicios donde se usa).
   Mismo patrón en «Editar servicio». Y los textos de ayuda de los campos vacíos tienen que verse
   como ejemplo, no como dato.
10. **Gastos de Finanzas**: primero responder de dónde salen hoy los recurrentes y si hay pantalla
    para configurarlos. Si no la hay: casilla «Se repite cada mes» en el formulario, lista de
    recurrentes editables/pausables, generación del mes con resumen previo y sin duplicar, y los
    recurrentes alimentando las salidas comprometidas del flujo de caja. Más filtros (rango con
    «Mes en curso»/«Mes anterior», categoría, tipo, con o sin comprobante, buscador), tabla
    ordenable con origen, totales por categoría, editar o anular con registro de quién, y
    exportación a Excel y PDF con logo.
11. **Reporte «Preventivos vencidos y por vencer» que permita actuar**: filtros (tipo, antigüedad,
    especie, con o sin teléfono o correo, cliente que vino en 12 meses), por defecto sin lo vencido
    hace más de un año; casillas por fila y «seleccionar todo lo filtrado»; con los seleccionados,
    crear o ampliar un segmento del CRM deduplicando por cliente, mandarlos a la lista con revisión,
    o exportar solo los seleccionados. Y en CRM → Segmentos, «Crear desde archivo» con Excel o CSV,
    mostrando coincidencias, no encontrados y dudosos antes de crear, con plantilla descargable.
    Fechas en formato de la plataforma, «Días» como texto claro, paciente y cliente abren su ficha.
    **No relevar ni construir hasta aviso.**
12. **Línea de tiempo del paciente con más información** (caso Río): relevamiento primero. Cada
    atención muestra motivo, diagnóstico, resumen del tratamiento, peso y temperatura, médico y la
    etiqueta «Digital Vet», sin abrirla; íconos y colores por tipo de evento; separadores por año;
    lo que no tiene datos no ocupa espacio; el buscador también mira lo importado; carga por partes
    con 40 o más atenciones.
13. **Presupuesto aceptado visible en Caja**: confirmar primero si ya funciona así y, si funciona,
    solo decir dónde está.
14. **La línea de negocio de un cargo, una sola regla** (ya anotado arriba, sigue pendiente).

## Validar que el estudio corresponda al paciente

Pedido del 11 de diciembre. Al subir un estudio —PDF o imagen—, leerlo y extraer el nombre del
paciente, la especie, la raza y, si aparece, el nombre del dueño; **primero con el texto del PDF**,
y con IA o lectura de imagen solo si hace falta.

- Comparar con el paciente en el que se está cargando, tolerando tildes, mayúsculas, abreviaturas
  y razas equivalentes («Golden» = «Golden Retriever»).
- Si no coincide el nombre o la raza, **antes de guardar**: «Este estudio parece ser de Lulú
  (Chihuahua), pero lo estás cargando en Río (Golden Retriever). ¿Confirmas?», con «Cargar igual»
  o «Cancelar». Si confirma, **queda registrado quién lo hizo**.
- Si el documento no trae nombre o no se puede leer, carga normal con un aviso suave: «No pude
  verificar el paciente en el documento».
- Aplica también a los laboratorios que se suban **desde la atención** y a los que lleguen por la
  **app del cliente**.

## Línea de tiempo del propietario, en lista y detalle

Pedido del 11 de diciembre. **Reusar el mismo componente** de la línea de tiempo del paciente:
lista a la izquierda (~40 %) con separadores por año, detalle del evento a la derecha (la atención
completa, la vacuna, el estudio, la cita, la nota).

- Cada evento muestra **la mascota** a la que corresponde, con un color por mascota cuando el
  cliente tiene varias.
- Se conservan los filtros (módulo, tipo, fechas) y «Agregar una nota». **Se suma el filtro por
  mascota.**
- Fechas: «Fri Dec 11 11:22 - Atención sin cita previa» tiene que decir «11 dic 2026, 11:22 ·
  Atención sin cita previa». Revisar el resto de los textos de evento que armen la fecha a mano.
- **Antes de construir, confirmar qué hace hoy la pantalla** para no perder nada.

## «Lo realizado»: el atajo se sale del botón

En Atención actual, el botón «Desparasitación» muestra «Alt+D» fuera del borde. Que la etiqueta
quede siempre adentro: menos espacio, texto más chico o que el botón crezca. **Revisar los ocho
botones**, en escritorio y en pantalla angosta.

## «Registrar una compra ya hecha»: orden y foco de las líneas

- El último producto agregado **queda primero**, resaltado un momento, y el cursor va directo a
  **Cantidad**. Tab avanza a costo, lote y vencimiento; Enter vuelve al buscador.
- **«Vence» viene vacío**, nunca con la fecha de hoy. Si el producto maneja vencimiento y queda
  vacío o en una fecha pasada, aviso antes de registrar.
- El total (unidades y monto) **visible arriba o junto al botón**, sin bajar.
- Lo mismo en órdenes de compra, toma física, presupuestos y traslados.

## «Editar producto» y «Editar servicio»: la columna derecha

Pedido del 11 de diciembre. Hoy esa columna solo tiene «Guardar cambios». **Primero relevar qué
hace la pantalla**, para no perder nada. Después, en esa columna, **fija al hacer scroll**:

- **«Guardar cambios» arriba**, con aviso si hay cambios sin guardar.
- **Resumen**: costo de referencia, precio, margen en colones y en porcentaje (en rojo si es bajo
  o negativo) y la tarifa de IVA.
- **Existencias**: total y por bodega, el mínimo y si está por debajo, lotes y vencimientos.
- **Movimiento**: ventas de los últimos 30 y 90 días, la última venta, y la última compra con su
  proveedor y su costo.
- **Accesos**: kardex, registrar compra o ajuste, y en qué servicios se usa como insumo.
- El texto de ayuda de los campos vacíos se ve **como ejemplo** («p. ej. Amoxicilina», gris claro)
  o se quita.
- Lo mismo para **«Editar servicio»**: precio, costo, margen, veces vendido e insumos.

## «Enviar mensaje sobre esto» dice lo que no hace

En la ficha del paciente ese boton abre el **chat interno del equipo**, pero el nombre hace creer
que le escribe al dueno. Es el mismo defecto de siempre: el nombre no describe lo real.

- Renombrarlo **«Avisar al equipo»**, con el icono del chat.
- Cuando exista el WhatsApp asistido, un boton **distinto**: «Escribir al dueno», con el icono de
  WhatsApp.

## Oportunidades asignadas visibles para quien las recibe

Sale de «en espera» el 11 de diciembre. Hoy una oportunidad se puede asignar y **el asignado no se
entera**: el dato queda en la pantalla de quien asigna.

- Al asignar una o varias, la persona **recibe un aviso en la campana**, con el enlace.
- En CRM → Oportunidades, la vista por omision es **«Mis oportunidades»** —asignadas a mi,
  abiertas—, con la opcion de ver todas **segun el permiso**.
- Una **tarjeta en el Inicio** de cada persona con sus oportunidades pendientes.
- Desde la oportunidad se **registra el resultado** —contactado, agendo, ya lo hizo en otro lado,
  no le interesa— y se cierra.

**Antes de construir, confirmar que existe hoy** —campo responsable, filtros, avisos— para
reusarlo en vez de agregar un segundo mecanismo al lado del que ya hay.

## Reservas: el plazo de guardado tiene que correr en horario de atencion

**Verificado el 11 de diciembre, y el defecto es real.** `appCliente/reservas.ts:439` guarda

    retener_hasta = now() + ($10 || ' minutes')::interval

o sea **horas de reloj**. Con los 240 minutos de hoy, una solicitud de las 22:00 **vence a las
02:00**, de madrugada, sin que nadie la haya visto; a las 06:00 `reservas.ts:354` ya la paso a
`vencida` y `agenda/disponibilidad.ts:312` libero la hora. El cliente se entera de que le
cancelaron sola.

Lo que tiene que pasar:

- el plazo corre **solo dentro del horario de atencion** de la clinica —y de la sede, cuando haya
  varias—, saltando noches, domingos y feriados configurados;
- si la solicitud llega fuera de horario, el cliente recibe **al instante**: «Recibimos su
  solicitud; se la confirmamos a partir de [hora de apertura]»;
- al abrir, **las pendientes aparecen primero**, con aviso a recepcion;
- el texto de ayuda del campo explica que el tiempo se cuenta en horario de atencion.

**Lo que ya existe y hay que reusar, no rehacer**: `clinica/horarios.ts` tiene `sePuedeAgendar`,
`horarioDeLaClinica` y `excepcionesDeLaClinica` —los bloques por dia y los feriados—. Lo que falta
no es el horario: es una funcion que sume N minutos **habiles** sobre el, y que la use tanto el
calculo de `retener_hasta` como el aviso al cliente.

## Patrocinios: «Marca que aporta» lista proveedores, no marcas

**Confirmado el 11 de diciembre.** `AppClientePatrocinios.tsx:231` dibuja el campo «Marca que
aporta» y lo llena con `datos.proveedores`, o sea **`inv_proveedores`**: AgroVet del Valle y
BioLab son PROVEEDORES. El catalogo Marcas se ve vacio porque es otra tabla —`inv_marcas`— y
nadie escribe ahi.

Es otra vez el mismo defecto: **el nombre no describe lo real**. El campo dice «Marca» y guarda
un proveedor.

Medido en produccion:

| clinica | proveedores | marcas | productos con marca | productos |
|---|---|---|---|---|
| Medicavet | 51 | **0** | **0** | 1 409 |
| Clinica Demo Vetline | 6 | **0** | **0** | 136 |

O sea: `inv_marcas` esta vacia en las dos, y ningun producto tiene `marca_id`, **aunque la columna
existe**. El catalogo esta construido y sin usar.

Lo que tiene que pasar:

- el patrocinador se elige de una lista que **combina marcas y proveedores, diciendo cual es
  cual**, y el campo se llama **«Quien aporta»**;
- si no esta, se agrega **desde ahi mismo** («+ Agregar marca») y queda en el catalogo que
  corresponde;
- el catalogo Marcas es **el mismo que usan los productos** (`inv_productos.marca_id` →
  `inv_marcas`), para que el patrocinio se pueda ligar a los productos de esa marca.

**Antes de construir hay que decidir una cosa que no decide el codigo**: con `inv_marcas` vacia y
51 proveedores cargados, o alguien carga las marcas, o se deducen de los nombres de producto. No
inventar la segunda sin preguntar.

## Publicacion para la app del cliente: quien puede, y que se publica

**Quien puede publicar, verificado el 11 de diciembre.** No es «el medico tratante»: es el
**permiso `expediente.escribir`**. `PanelAppDelCliente.tsx:96` esconde los botones con
`puede("expediente.escribir")` y `appClienteAdmin.routes.ts` lo exige del lado del servidor. La
migracion 139 se lo da al rol **`medico`**; el administrador de clinica no lo tiene, y el
asistente tecnico tampoco —tiene `expediente.signos` a proposito—.

Por eso el AD ve «SIN PUBLICAR» y ningun boton: **es por permiso**, y la pantalla no lo dice.

**OJO CON LA REDACCION**: «Solo el medico tratante puede publicar» seria falso. Hoy puede
**cualquier medico de la clinica**, no solo el tratante —mismo criterio que para descargar
informes—. El texto tiene que decir lo real: «Para publicar hace falta poder escribir en el
expediente. Pedile a un medico de la clinica que lo publique.»

Lo que falta construir:

1. **Decir por que no se puede**, en vez de no mostrar nada. Es chico.
2. **Informe de la visita con contenido elegible**: al publicar, el medico ve una **vista previa de
   lo que va a recibir el cliente** y marca que incluir —diagnostico, recomendaciones, plan o
   indicaciones, receta con horarios, proximo control—. Por omision: recomendaciones, receta y
   control, en lenguaje simple. **El texto clinico interno —anamnesis, examen, notas— no sale
   nunca.**
3. **Laboratorio publicable**: en la pestana Laboratorio y en el detalle de cada estudio, «Publicar
   al cliente» con un campo para el comentario del medico («Los valores estan dentro de lo
   normal…»). El cliente ve el resultado con ese comentario.
4. Todo eso **tambien en el panel de detalle de la linea de tiempo**, para cada visita y cada
   estudio.

Probar en la demo **con el usuario medico y con el administrador**: son dos resultados distintos y
los dos tienen que ser legibles.

## Vista previa de los mensajes con variables, en todo el sistema

Pedido del 11 de diciembre. Hoy, quien escribe «Hola {{cliente}}, {{mascota}}…» **no ve nunca como
queda** hasta que el mensaje ya salio.

- Junto a cada texto con variables, **«Ver ejemplo»**: el mensaje con las variables reemplazadas
  —«Hola Ana, gracias por traer a Toby a Medicavet…»—.
- El ejemplo usa **un cliente y una mascota reales de la clinica**, al azar o desde un selector,
  para que se vea con nombres largos, sin correo, sin mascota. Y, opcionalmente, datos de ejemplo.
- Se ve **tal como llegaria por cada canal**: correo (con asunto y diseno) y WhatsApp.
- **Validacion**: una variable mal escrita o inexistente se marca en rojo y **no se puede
  guardar**.
- **Chips para insertar** las variables disponibles de ese mensaje, en vez de escribirlas a mano.
- **Un solo componente**, usado por todas las pantallas que editan mensajes: fidelizacion,
  recordatorios, campanas, envios, WhatsApp asistido y plantillas.

**Lo que ya existe y hay que reusar, no rehacer**: `crm/whatsappAsistido.ts:983` tiene
`rellenarPlantilla`, que es exactamente el reemplazo —y lo usan la ruta de WhatsApp y su
verificador—. La vista previa tiene que llamar **a esa funcion**, no a una copia: si la copia
rellena distinto de lo que despues se manda, la vista previa miente, que es peor que no tenerla.

Antes de construir, listar **que pantallas editan textos con variables hoy** —se ven al menos
`admin/Notificaciones.tsx`, `fidelizacion/Fidelizacion.tsx`, `crm/campanas.ts`,
`appCliente/retoAvisos.ts`— y **que variables acepta cada una**, porque hoy no hay un catalogo
unico: sin eso, la validacion en rojo marcaria como error una variable que ese mensaje si admite.

## Encender los tres programas de fidelizacion en Medicavet

Medicion previa completa en `docs/reportes/fidelizacion-medicavet-2026-12-11.md`. **Nada
encendido.** Lo que entraria hoy: bienvenida **0** (12 en 30 dias), aniversario **0** (80 en el
mes), recuperacion **269**.

Lo que hay que construir antes de encender:

1. **El aniversario se dispara en UTC.** `jobs/fidelizacion.job.ts:216` usa `CURRENT_DATE`: pasadas
   las 18:00 de Costa Rica inscribe los del dia siguiente. Se arregla con `hoyEnLaClinica`, que el
   mismo archivo ya usa en la linea 109.
2. **Recuperacion en tandas**, con tope diario configurable, para arrancar con 20 o 30 de los 269.
   Hoy el job toma hasta 200 de una vez y no hay tope.
3. **Tope de un mensaje por semana por cliente**, configurable, sobre TODOS los envios
   automaticos, con prioridad **salud > fidelizacion**. Hoy el corte de `motor.ts:159` solo mira
   campanas del CRM y solo cuando la finalidad es `promociones`: bienvenida y recuperacion pasan
   igual, asi que un cliente puede recibir el recordatorio de vacuna y la recuperacion el mismo
   dia.
4. **Simulacion por programa** en la misma vista previa de los recordatorios: a quien le llega, que
   mensaje y por que canal.
5. **Correo de prueba** de cada programa a `vamzz2026@gmail.com`.
6. Revisar los textos y el reemplazo de variables, con `rellenarPlantilla` —la que ya existe— y no
   con una copia.

## Las tarjetas de indicadores se descuadran con el asesor abierto

Pedido del 11 de diciembre. En Finanzas -> Simulador, con el panel del asesor abierto, las cuatro
tarjetas quedan en una fila angosta: los titulos se parten **letra por letra** y los montos se
salen de la tarjeta.

La causa esta a la vista: las filas se arman con `sm:grid-cols-4`, que mira el ancho de la
**ventana**. Abrir el asesor no cambia el ancho de la ventana, le quita ancho al contenido; la
grilla sigue creyendo que tiene lugar para cuatro. Son al menos **25 pantallas** las que usan
`KpiCard`, asi que esto se arregla **en el componente comun y en la fila**, no pantalla por
pantalla.

- Las filas se acomodan al **ancho real disponible**: cuatro, dos o una por fila.
- Los titulos **nunca se cortan a mitad de palabra**: si no caben, se achican o pasan a dos lineas
  enteras.
- Los montos se achican lo necesario para quedar adentro.
- Numeros con **separador de miles** («25 500», no «25500»).
- Revisar Inicio, Finanzas, Inventario, CRM y Reportes, **con el asesor abierto y cerrado**, en
  escritorio y en pantalla angosta.

**OJO CON LAS CONTAINER QUERIES**: `@container` es de **Safari 16**, y hoy mismo tuvimos un
usuario de Medicavet en un Mac con Safari **anterior a la 16.4** que no podia abrir el sistema;
por eso el objetivo de compilacion quedo en `safari14`. Una grilla con container queries se veria
rota justo en la maquina del incidente. Lo que resuelve el mismo problema **sin dejar a nadie
afuera** es `grid-template-columns: repeat(auto-fit, minmax(...))`, que mide el contenedor y no la
ventana, y funciona desde Safari 10.3.

## PRIORIDAD SEMANA DEL 14 — facturacion electronica de Medicavet

Plan y relevamiento completos en `docs/reportes/facturacion-cr-medicavet-plan-2026-12-11.md`.
Objetivo: emitir desde Vetline el **1 de enero** y cerrar Digital Vet.

**El motor esta construido** —34 tablas `fact_`, 31 modulos, 6 pantallas, firma, envio, notas de
credito, mensajes de receptor, correo y validacion XSD—. Lo que falta es ponerlo en marcha con los
datos de Medicavet:

- **CABYS por servicio: 3 de 197.** Es el camino critico y sube a prioridad; la propuesta se
  entrega para aprobar, no se aplica sola. Productos: 809 de 1 409.
- **Emisores, credenciales y comprobantes: 0.** La pantalla de configuracion del emisor **ya
  existe y ya carga la llave .p12 con su PIN por ambiente**; falta que Miguel cargue las reales.
- **Contingencia a medias**: hay `bloqueoEmision.ts` y su tabla, falta emitir en contingencia y
  regularizar. **Decision de producto**: si la clinica puede vivir sin eso las primeras semanas,
  no bloquea el corte.
- **El proveedor real esta apagado a proposito**: `FE_CR_PROVEEDOR=real` lo enciende; es una
  variable, no codigo. `FE_CR_CLAVE_CIFRADO` no se toca.
- Plan de pruebas de **12 casos** en el ambiente de Hacienda, con los dos que importan de verdad:
  el rechazo legible y Hacienda caida.
- Plan de corte dia por dia, con **el consecutivo como el riesgo principal**: el numero tiene que
  continuar exactamente donde quedo Digital Vet, y ese dato lo da la clinica el 31 por escrito.

## Pareto como tabla, no como grafico

**Donde esta hoy, confirmado el 11 de diciembre**: Finanzas -> Gestion, tarjeta «Pareto del
margen» (`Gestion.tsx:816`), alimentada por `finanzas/rentabilidad.ts:268`.

**Y hoy ya pierde cosas**, que es mas de lo que el pedido supone:

- calcula **solo por margen**, nunca por ingresos (`:269`);
- **descarta los de margen cero o negativo** antes de ordenar —o sea, los que mas urge mirar no
  aparecen—;
- **corta la lista apenas llega al 80 %** (`:277`): nunca se ve el resto del catalogo;
- y el grafico dibuja **solo los 15 primeros** (`Gestion.tsx:819`).

O sea: de 412 items se ven 15, elegidos por un criterio que no se puede cambiar. La tabla no es un
complemento del grafico; es lo que falta.

- Tabla con **todos** los productos y servicios del periodo, de mayor a menor: posicion, nombre,
  linea de negocio, cantidad, ingresos, % de contribucion, % acumulado, margen y % de margen.
- **Resaltado el 80 % del acumulado**, con el resumen arriba: «38 de 412 items (9 %) generan el
  80 % de los ingresos».
- Opcional: clasificacion **A / B / C** (80 / 15 / 5) con su color.
- **Selector por ingresos o por margen** —hoy no existe—.
- Filtros por periodo, linea de negocio y tipo, con buscador.
- Clic en un item abre su ficha o su detalle de ventas. Exportacion a Excel y PDF con logo.
- El grafico se queda **como complemento chico**, no como la vista principal.

## Matriz de volumen y margen: un color por cuadrante

Finanzas -> Rentabilidad. Los cuatro cuadrantes ya existen con su nombre en
`finanzas/rentabilidad.ts:342-356` —Estrella, Caballo de batalla, Enigma, Perro— pero **no tienen
color**.

- **Estrella verde, Caballo de batalla ambar, Enigma azul, Perro rojo suave o gris**: fondo tenue
  y borde o icono del mismo color, legibles en modo claro y oscuro, **con contraste AA medido**,
  no a ojo.
- **El mismo color en los cuatro lugares**: la matriz, la etiqueta del cuadrante en la tabla de
  Pareto, la ficha del producto o servicio y las respuestas del asesor. **Un solo mapa de cuadrante
  a color**, como se hizo con `coloresDeGrupo.ts`: dos mapas que hoy coinciden son dos respuestas
  el dia que alguien cambie uno.
- **El eje del grafico de barras se salta un nombre de cada dos.** Que se vean todos: inclinados,
  abreviados con el nombre completo al pasar el mouse, o barras horizontales —que para nombres
  largos suele ser la unica que se lee de verdad—.

## Tabla de rentabilidad por item, con el mismo formato Pareto

Finanzas -> Rentabilidad. **Va despues de la tabla Pareto de productos y usa su mismo
componente**: dos tablas que se ven y funcionan distinto para el mismo tipo de pregunta son dos
pantallas que hay que aprender por separado.

- **Todos** los items —servicios y productos—, ordenados por margen total de mayor a menor, con
  opcion de ordenar por ingresos o por cualquier columna.
- Columnas: posicion, item, tipo, linea, volumen, precio promedio, costo unitario, margen
  unitario, margen total, % de contribucion, % acumulado y **costo real con tiempo**.
- **Resaltado el 80 % del margen**, con el resumen arriba —«12 de 140 items generan el 80 % del
  margen»— y la **etiqueta de color del cuadrante** (Estrella, Caballo de batalla, Enigma, Perro),
  del mismo mapa unico que la matriz.
- **Sin textos largos dentro de la tabla.** Cuando un dato esta incompleto se muestra el valor con
  un icono o enlace **«incompleto»** que abre el detalle: que falta y donde configurarlo. Arriba,
  **un solo aviso** resume que falta en general.
- Filtros por periodo, linea y tipo, buscador, y exportacion a Excel y PDF con logo.

**Lo que ya existe y hay que reusar**: `finanzas/costos.ts:404-410` ya arma la lista de faltantes
por item —«no tiene receta de insumos cargada», «algun insumo de la receta no tiene costo», «no hay
costo por minuto del personal»— y `rentabilidad.ts:176` la expone como `faltantesDelCosto`. El
icono «incompleto» y el aviso de arriba se arman **de esa lista**, no de una nueva: hoy esos textos
se muestran enteros dentro de la tabla, y ese es justamente el texto largo que hay que sacar.

## Pestana «Clientes» con tabla Pareto

Finanzas -> Rentabilidad, junto a productos y servicios y **con el mismo componente**: tres
pestanas que contestan la misma clase de pregunta tienen que verse y funcionar igual.

- Todos los clientes del periodo, de mayor a menor por **ingresos**, con **selector para ordenar
  por margen**.
- Columnas: posicion, cliente, mascotas, visitas, ticket promedio, ingresos, margen; % de
  contribucion y % acumulado; **lineas que consume** (consulta, grooming, farmacia…); **ultima
  visita y riesgo**.
- Resaltado el **80 % de los ingresos**, con el resumen arriba: «58 de 640 clientes generan el
  80 %».
- **La alerta que vale la pantalla**: clientes del 80 % **con riesgo alto o sin visita reciente**.
  Son los que mas cuesta perder.
- Acciones con seleccion: **crear o agregar a un segmento** y **asignar una oportunidad del CRM**
  —«llamar a los mejores clientes que no vienen hace 4 meses»—.
- Clic en el cliente abre su ficha. Filtros por periodo y linea, buscador y exportacion con logo.

**El permiso ya existe y no hay que inventarlo**: la pantalla de Rentabilidad ya esta detras de
`finanzas.rentabilidad.ver` **mas** `catalogo.ver_costos` (`routes/resultados.routes.ts:80`). La
pestana de clientes va detras de los mismos: muestra cuanto gasta cada cliente, que es igual de
sensible que el costo de un servicio. **No usar `reportes.ver`**, que lo tienen el medico y el
contador.

**Y el riesgo se toma del que ya hay**, no de uno nuevo: `clientesEnRiesgo`
(`crm/indicadores.ts:554`) es el mismo que usan la bandeja del dia y el programa de recuperacion
—tres visitas minimo y 3x el intervalo propio del cliente—. Un segundo criterio de riesgo en esta
tabla seria un cliente «en riesgo» aca y «al dia» en el CRM.

## Etiquetas de color para clientes y pacientes

Referencia de diseno: las etiquetas de Converza.

**Que existe hoy, confirmado el 11 de diciembre:**

- **No hay etiquetas.** Ninguna tabla de etiquetas ni nada equivalente; lo unico parecido es
  `pacientes.alerta_manejo`, **un texto libre y uno solo por paciente**. «Agresivo / requiere
  bozal» hoy se escribe ahi, y por eso no se puede filtrar, ni contar, ni poner dos.
- **`crm_segmentos` si existe**, asi que el punto de usarlas como criterio de segmento se enchufa
  a lo que hay.
- **El riesgo ya existe** y es `clientesEnRiesgo` (`crm/indicadores.ts:554`), el mismo de la
  bandeja del dia, el programa de recuperacion y la pestana Clientes del Pareto. La etiqueta
  automatica «En riesgo» **lee de ahi**, no calcula lo suyo.
- **El 80 % del Pareto de ingresos** sale de la misma cuenta que la pestana Clientes: las dos
  tienen que dar la misma lista de VIP o el sistema se contradice solo.

**Lo que hay que construir:**

- **Catalogo de etiquetas**, que mantiene el administrador: nombre, color, si es de cliente o de
  paciente, y si es **interna** —nunca sale de la clinica: ni app, ni correos, ni PDF—. El resto
  del equipo solo asigna.
- **Manuales**: cliente («Criador», «Fundacion», «Requiere paciencia», «Pago pendiente
  frecuente») y paciente («Agresivo / requiere bozal», «Muy nervioso», «Donante de sangre»,
  «Paciente cronico»).
- **Automaticas**, recalculadas solas y **distinguibles de las manuales** a simple vista: **VIP**
  (el 80 % del Pareto de ingresos de 12 meses), **Frecuente** (visitas configurables) y **En
  riesgo**. Los criterios se ajustan.
- **Varias a la vez**, manuales y automaticas mezcladas, **todas juntas**; si no caben, las
  primeras y un **«+2»** que despliega el resto.
- **Donde se ven**: ficha del cliente y del paciente, listas de propietarios y pacientes, **agenda
  (un punto de color en la cita)**, al abrir la atencion —las del paciente, bien visibles—, caja
  (las de cobro) y CRM.
- **Filtros y segmentos**: por una o varias etiquetas con «y» / «o», en propietarios, pacientes y
  CRM, y como criterio de segmento («VIP y sin visita en 90 dias»).
- **Permisos**: las internas sensibles solo las ve quien tenga permiso, y **queda registro de
  quien puso o quito cada etiqueta**.

**Lo que hay que decidir antes, y no decide el codigo**: que pasa con `alerta_manejo`. O se
convierte en etiquetas y la columna se retira, o quedan los dos y la clinica tiene dos lugares
para decir que un perro muerde. Lo segundo es como se pierde un dato que existia.

## Las pantallas heredadas de Vetline Ai no toman el color de la clinica

Clinica -> Notificaciones y servicios de IA. Los interruptores y las etiquetas «A TUS CLIENTES»
se ven del azul de Vetline Ai y no del color de la clinica.

**La causa NO es un color escrito a mano, y esto cambia el arreglo.** Medido el 11 de diciembre:

- en todo `frontend/src` hay **8** colores fijos de Tailwind (`bg-blue-500`, `bg-indigo-500`,
  `text-blue-500` y cinco mas). No estan en esta pantalla;
- los interruptores usan `peer-checked:bg-accent` (`admin/Notificaciones.tsx:37`), que **sí es un
  token del tema**;
- el problema es que **`--color-accent` no se recalcula por clinica**. `index.css:49` lo fija en
  `74 144 217` y `calcularTema` —que sí deriva `primary`, `primary-suave`, `sobre-primary` y
  compania— **ni lo menciona**. Es un acento de plataforma, no de la clinica.

Asi que hay dos decisiones antes de tocar nada:

1. **o los interruptores y las etiquetas pasan a `primary`** —el color de la clinica— y `accent`
   queda para lo que de verdad es de la plataforma;
2. **o `calcularTema` empieza a derivar `accent` de la clinica**, con su contraste medido como ya
   hace con `sobre-primary`.

La segunda cambia el aspecto de **todo** el sistema, no solo de estas pantallas. No la tomo yo.

**Y el componente comun no existe**: el interruptor esta copiado al menos en
`admin/Notificaciones.tsx:37` y `admin/ConfigurarAutorecarga.tsx:126`, con el mismo markup
pegado. Antes de «arreglarlo en el componente comun» hay que **crear el componente comun**.

Lo demas del pedido:

- revisar las pantallas que vienen de Vetline Ai —agentes, casos clinicos, area de trabajo, plan y
  suscripcion, consumo de IA— con el mismo criterio;
- **un cliente con solo Vetline Ai conserva el aspecto actual** con el tema por omision;
- en esta pantalla, aprovechar el ancho: tarjetas en dos columnas o un resumen a la derecha
  —«5 de 8 avisos activos», ultimo envio, envios del mes—.

**Sobre el verificador pedido**: uno que falle ante un color fijo fuera del tema es util y sale
barato —hoy pasaria con 8 hallazgos—, **pero no habria encontrado este defecto**, porque acá no
hay ningun color fijo. El que haria falta de verdad es uno que compruebe que **todo token de color
usado en pantalla lo deriva `calcularTema`**; si no, seguimos teniendo acentos que no son de nadie.

## Un solo centro de mensajes automaticos (despues del lunes 14)

Hoy lo que recibe el cliente se configura en **cuatro lugares**, y ninguno sabe de los otros.

**Lo ya localizado, para que el relevamiento arranque con esto y no desde cero:**

| pantalla | que configura | donde vive |
|---|---|---|
| Clinica -> Notificaciones y servicios de IA | encender y apagar cada aviso, y sus dias de anticipacion | `configuracion_notificaciones`, una fila por clinica con `*_activo` y `dias_aviso_*` |
| Fidelizacion -> Programas | textos y pasos de cada programa | `fid_programas` (`activo` + un `configuracion` jsonb), `fid_programa_reglas`, `fid_programa_versiones` |
| Configuracion por tipo de aviso | canal, prioridad, vencimiento, tope | repartida entre `notificaciones` y el codigo de `emitirNotificacion` |
| Envios a clientes | el registro de lo enviado y su purga | `correos_enviados`, `envios_purga_corridas`, `wa_envios` |

**Donde ya se pisan, sin haber relevado todavia:**

- un aviso puede estar **encendido en `configuracion_notificaciones` y apagado por
  `CORREOS_APAGADOS`**, y la pantalla no lo dice;
- el **tope de frecuencia** vive en `fidelizacion/motor.ts` y solo corta las promociones, asi que
  no alcanza a los avisos de salud (ver la entrada de fidelizacion de Medicavet);
- **`fid_programas.activo`** y los interruptores de notificaciones son dos encendidos distintos
  para cosas que el cliente recibe igual.

**Resultado esperado**: un centro unico en «Envios a clientes», con todos los mensajes agrupados
—agenda, salud, fidelizacion— y **cada uno en una sola ficha**: encendido, texto con variables y
vista previa, canal y respaldo, momento de envio, prioridad, tope y estadisticas. Arriba, las
reglas generales: tope por cliente por semana, horario de envio y el freno general de correos.

Las pantallas actuales **remiten a esa misma ficha**. Una sola fuente de verdad.

**La condicion que hace que esto no termine en una quinta pantalla**: el centro no puede ser una
vista nueva encima de las cuatro. O se mueve la configuracion ahi y las otras quedan como
accesos, o vamos a tener cinco lugares en vez de cuatro.

## El buscador del manual pone primero la página equivocada

Encontrado el 12 de diciembre corriendo `verificar_ayuda_16a.ts`, y es **anterior a esa noche**:
el banco de preguntas pasa **54 de 59**, y las que fallan son todas de orden, no de cobertura —la
página correcta existe y aparece, pero detrás de otra—:

- «¿Cómo aplico un descuento?» trae **referidos.md** (2,6) antes que **descuentos.md** (1,8),
  porque los referidos premian con descuentos y la palabra pesa más ahí.
- «¿Cómo creo una familia de productos?» trae catalogo-de-productos.md antes que
  catalogos-y-clasificacion.md.
- «¿Por qué las cuentas por cobrar no cambian cuando cambio el período?» no trae
  reportes-dashboards.md en los primeros ocho.
- «¿Cómo cargo el historial que trajo el cliente de otra clínica?» no trae
  imagenes-y-documentos.md.

El puntaje es por palabras sueltas y no mira de qué habla la página. Lo que hay que decidir antes
de tocarlo: si se pesa el título por encima del cuerpo, si cada página declara las preguntas que
contesta, o las dos cosas.

Mientras tanto el agente contesta igual —busca ocho secciones y el modelo elige—, así que esto no
rompe nada visible. Es por eso que lleva meses sin notarse.

---

# Siete requerimientos de Medicavet — anotados el 2026-12-13, sin construir

Pedidos por Miguel la noche del 13 de diciembre. **Solo anotados**: ninguno se tocó.

## 1. Paquetes: editar duplica

Al editar un paquete y grabar, se crea un paquete **duplicado** en vez de actualizar el existente.
Es un defecto, no una mejora: cada edición deja basura en el catálogo y la clínica no tiene cómo
saber cuál es el bueno.

## 2. Paquetes: no se pueden eliminar

Que se pueda **eliminar** un paquete que nunca se usó ni se vendió. Uno que ya tiene ventas **se
desactiva, no se borra** —borrarlo dejaría ventas apuntando a un paquete que no existe—. La regla
es la misma que ya se aplicó al catálogo de servicios.

## 3. Caja: asignar CABYS sin salir del cobro — HECHO el 14/12 (`73f3a5e`)

Si un producto, servicio o paquete no tiene CABYS, la pantalla de cobro debe permitir asignárselo
**ahí mismo**, y el código queda guardado en el catálogo —no solo en esa factura—. Hoy hay que
abandonar el cobro, ir al catálogo y volver, con el cliente esperando.

## 4. Caja: la validación de CABYS en paquetes está en el lugar equivocado — HECHO el 14/12 (`19f24c7`)

Hoy la caja le pide un CABYS **al paquete**. Lo correcto es validar que **cada producto o servicio
incluido** tenga el suyo: un paquete puede traer ítems con CABYS e IVA distintos, y la factura los
desglosa por línea. Pedirle un código al paquete es pedirle un dato que no le corresponde tener.

Va junto con el 3: son la misma pantalla y el mismo momento.

## 5. Atención: el tipo y el motivo de consulta salen de catálogos distintos

Al abrir una atención, la lista de **tipos de consulta** y la de **motivos de consulta** no usan el
mismo catálogo. Deben salir de uno solo. Es el patrón de «una sola fuente, no copias que divergen».

## 6. Calidad de datos: filtrar por nombre del paciente

En la lista de pacientes sin dueño, que se pueda filtrar por **nombre del paciente**. Hoy hay que
recorrerla entera.

## 7. Resultados y rentabilidad: el IVA del período sale en cero

Las ventas se cargan a diario, así que el IVA no debería dar cero. **Revisar dos cosas antes de
tocar nada**: si las ventas importadas de Digital Vet traen el impuesto desglosado, y de dónde toma
el dato el reporte. Puede que el defecto sea del reporte, de la importación, o que el dato no
exista —y en ese último caso lo que corresponde es decirlo, no calcular un IVA inventado—.

---

# EL ORDEN DE LA COLA — fijado por Miguel el 13 de diciembre

Este bloque manda sobre el orden en que aparece todo lo de abajo.

**Salió de la cola:** el cuadre del Reporte de Grooming. Fiorela lo probó contra la importación del
11 y da exacto.

## Los nueve, en este orden, por delante de todo lo de caja y facturación

1. **Paquetes: editar duplica.** Al grabar se crea un paquete nuevo en vez de actualizar el que se
   estaba editando.
2. **Paquetes: eliminar.** El que nunca se usó ni se vendió se puede borrar; el que ya tiene ventas
   se desactiva.
3. **IVA del período en cero** en Resultados y rentabilidad. Arranca por medir si el dato existe en
   lo importado, no por calcular un IVA inventado.
4. **Motivo y tipo de consulta, del mismo catálogo.**
5. **Filtro por nombre** en la lista de pacientes sin dueño (Calidad de datos).
6. **Receta de insumos con una lista más ancha.**
7. ~~**Confirmar las 124 razas pendientes.**~~ **CONFIRMADAS el 14 de diciembre**, medidas contra
   el documento real de predisposiciones (byte-idéntico en producción y en local, mismo md5).
   De las 124 sin alias: **92 coinciden solas** —el documento tiene su sección con ese nombre y no
   hace falta nada—, **0 necesitan alias nuevo**, y **32 no están en la fuente**. Las dos únicas
   coincidencias que el cruce propuso se **rechazaron leyendo el documento**: «Pointer» solo
   aparece dentro de «Braco Alemán de Pelo Corto (German Shorthaired Pointer)», que es otra raza, y
   del «Skye Terrier» no hay sección —«Silky Terrier» tampoco es la misma—. Colgarles esa sección
   le daría al agente las predisposiciones de otra raza y se las presentaría como las del paciente.
   Las 32 quedan **sin contenido a propósito**: lo que la fuente no dice no se inventa. Se mide de
   nuevo cuando haya con qué, con `backend/src/scripts/confirmar_razas_del_documento.ts`.
8. ~~**Tarjetas descuadradas** —el simulador con el asesor abierto—.~~ **HECHO el 14 de
   diciembre.** La causa: las rejillas decían `sm:grid-cols-4`, y los `sm:`/`lg:` de Tailwind miran
   la **ventana**. Con el asesor abierto a un tercio, `AppShell` le mete `padding-right` al
   contenido: la ventana sigue midiendo 1920 —así que se dibujan cuatro columnas— pero el espacio
   real es ~1280 y cada tarjeta se queda 300 px corta. Ahora la cuenta de columnas sale del **ancho
   disponible** (`REJILLA_DE_TARJETAS`, con `auto-fit` y un mínimo **medido** de 240 px: 48 de
   relleno + 32 del ícono + 144 del valor en `text-2xl`). Aplicado a las 17 rejillas de tarjetas de
   Resultados, Fidelización, Paquetes, Referidos y CRM. Comprobado en el CSS construido, no
   supuesto: la regla `repeat(auto-fit,minmax(240px,1fr))` está en el bundle.
9. **Notificaciones y Fidelización con la apariencia de Vetline Clinic.** **PARCIAL.** Lo medible ya
   está: las rejillas de tarjetas de Fidelización, Paquetes, Referidos y CRM se acomodan igual que
   las del resto de Clinic (punto 8). Lo demás **está bloqueado por falta de criterio**: las dos
   pantallas ya usan `PageHeader`, `Card`, `Table` y `KpiCard`, y no tienen colores fuera del tema
   —se revisó archivo por archivo—, así que «la apariencia de Vetline Clinic» no se puede convertir
   en un cambio sin saber qué se ve distinto. **PENDIENTE P-6, con la pregunta en el informe.**

## EL ORDEN DE LA COLA — fijado por Miguel el 14 de diciembre

**De menor a mayor esfuerzo, para tener resultados rápidos.** Reemplaza el bloque «Después»
anterior y manda sobre el orden en que aparece todo lo demás en este documento.

**Cómo se trabaja desde el 14/12:** se construye en local siguiendo este orden, cada punto
commiteado y con sus verificadores en verde, y con push a GitHub. **Nada sale a producción hasta
que Miguel lo indique.** Cada informe dice qué quedó listo para desplegar y qué verificadores se
corrieron.

### Autorizado y pendiente de la ventana nocturna

Antes que la cola numerada, lo ya decidido para esta noche:

1. **Las 866 atenciones** de Digital Vet (idempotente por Id, ligadas por nombre de mascota dentro
   del cliente; lo que no se pueda ligar va a la lista de Fiorela).
2. **La lista para Fiorela**, con lo que no se pudo resolver solo.
3. ~~**Las aserciones del corte de 90 días**~~ — hechas el 14/12 (`8272259`): el corte se mantiene
   y las cuatro aserciones que pedían lo contrario pasaron a pedir esa regla.

### La cola, en orden

| # | Punto | Nota |
|---|---|---|
| 1 | ~~**Presupuesto aceptado en la caja**~~ | **YA FUNCIONA, confirmado el 14/12.** Caja › Presupuestos › abrir uno › botón **«Convertir en cargos»**. Cubierto por `verificar_complemento_08b_09b` con 7 aserciones en verde: el anticipo viaja con el presupuesto y se avisa para que nadie lo cobre dos veces, la cuenta queda con el neto, el presupuesto pasa a «convertido», la cuenta dice que nació de un presupuesto, y no se convierte dos veces. **Nada que construir.** |
| 2 | ~~El atajo **Alt+D** se sale del botón~~ | **HECHO 14/12** (`24b59f7`) — la etiqueta se recorta, la tecla no |
| 3 | ~~Renombrar **«Enviar mensaje sobre esto»**~~ | **HECHO 14/12** — ahora dice «Avisar al equipo», con el ícono del chat. De paso, **D-032**: el contexto del paciente no llega al mensaje |
| 4 | **Un color por cuadrante** en la matriz de volumen y margen | **HECHO 14/12**, sin desplegar. 11 aserciones de contraste medidas + 6 cruzadas en el 10b. De paso: el ambar del sistema estaba bajo AA con texto blanco en 5 pantallas y se oscurecio; el eje del grafico dejo de saltar nombres. Ni el catalogo ni el asesor muestran cuadrante hoy, asi que «los cuatro lugares» son dos. |
| 4b | **Frotis sanguíneo**: tipo nuevo de estudio | **Pedido del 14/12.** Al catálogo único de tipos de estudio, disponible para todas las clínicas, y que la lectura del PDF lo reconozca cuando el documento diga «frotis». **Chico**: va entre los primeros, como pidió Miguel. |
| 4c | **La edad de los cachorros en meses** | **Pedido del 14/12.** Hoy Ares (N.º 2098) muestra «0.5 años». Regla única en UNA sola función de formato, usada en todo el sistema —ficha, encabezado del paciente, listas, PDF, recetas, mensajes y app del cliente—: menos de 1 mes en semanas («3 semanas»); de 1 a 11 meses en meses («6 meses»); de 1 a 2 años, años y meses («1 año y 4 meses»); 2 años o más en años («5 años»). **Nunca decimales.** Chico: va entre los primeros. |
| 4d | **Íconos «?» en el encabezado del paciente** | **Pedido del 14/12.** En la ficha de Ares, con la ventana angosta, a la derecha del nombre salen dos íconos con signo de pregunta donde deberían estar los botones de acción. Averiguar si es un ícono que no carga o un botón sin etiqueta, y corregirlo para que se vea qué hace cada uno. Chico: va entre los primeros. |
| 4e | **La hora de los avisos, por clínica** | **Anotado el 14/12.** Hoy la hora de salida de los recordatorios es **código**: `CUANDO_SALEN_LOS_AVISOS` en `jobs/notificaciones.job.ts` («0 10 * * 1-5», **10:00** de lunes a viernes, hora de Costa Rica). Una sola hora para todas las clínicas, porque el trabajo recorre todas en una corrida. Falta poder cambiarla por clínica desde Administración, y **cuando se construya, Medicavet arranca con las 10:00**. (Eran las 09:05 hasta el 15/12: se cambió porque Fiorela entra a las 9:00 y no alcanzaba a revisar «Lo que se enviaría» antes de que la tanda saliera.) **El defecto que lo destapó**: estaba en las 06:00, fuera de la franja de silencio de 08:00–20:00, así que todo se encolaba y el reintento --que vive en el mismo trabajo-- volvía a caer a las 06:00; a los 2 reintentos las filas pasaban a `vencida`. Ningún aviso habría salido nunca. |
| 4f | **Limpiar los preventivos duplicados de la importación** | **Anotado el 14/12, con la aprobación de Fiorela pendiente.** 251 grupos, 270 filas de más, 233 mascotas: la importación de Digital Vet cargó la misma aplicación hasta cuatro veces. El **mensaje** ya no las repite (deduplicado por la frase, commit `4255985`), pero **las filas siguen en la ficha**. Borrarlas es borrar registros clínicos reales: va con el visto bueno de Fiorela sobre la lista de `docs/reportes/revision-fiorela-2026-12-14.md`. Incluye las **6 desparasitaciones sin subtipo**, que no cierran el esquema anterior y hacen que el recordatorio se vuelva a disparar. |
| 4g | **Los desplegables quedan tapados por los encabezados fijos** | **Pedido del 14/12, chico y prioritario.** En la ficha de un paciente (Taco N.º 3826 en la demo), al abrir el menú de perfil el encabezado fijo del paciente queda **encima** y corta las opciones: «Cambiar contraseña» sale a medias. Hay que fijar **una escala de capas (z-index) única en el sistema de diseño** y usarla en todas partes, en vez de un valor suelto por pantalla. Revisar lo mismo en las otras pantallas con encabezado fijo (ficha del propietario, atención, caja) y con los otros desplegables de la barra superior (notificaciones, chat, buscador). Con prueba visual que abra el menú de perfil sobre la ficha de un paciente. |
| 4h | **Catálogos editables por clínica (motivos y tipos de consulta)** | **Pedido del 14/12, prioridad alta, va después de 4c y del WhatsApp directo.** Hoy Administración → Catálogos y cumplimiento → Motivos de consulta es una lista **fija**: Miguel no puede agregar «Gastroenterología». Hace falta agregar, renombrar, desactivar/reactivar (nunca borrar si ya se usó) y ordenar, con los valores de hoy como punto de partida y **propios de cada clínica**. Al registrar una atención, si se escribe un motivo que no existe, ofrecer «Crear "Gastroenterología"» ahí mismo **solo a quien tenga el permiso de administrar catálogos** (configurable por rol; por omisión administrador y médico). **Revisar si los demás catálogos de esa pantalla** (carácter, mantos, hábitat, tipos de alimentación…) tienen el mismo problema y resolverlos **con el mismo componente**, no uno por uno. Y agregar en Medicavet el motivo «Gastroenterología». |
| 4i | **Pareto: las dos columnas de porcentaje y la marca del 80 %** | **Pedido del 14/12.** En las cuatro tablas (productos, servicios, ítems y clientes — usan el mismo `TablaPareto`): **% de contribución** (el margen o el ingreso de esa línea sobre el total del período, según el selector) y **% acumulado** con la **marca visual de dónde se cruza el 80 %**. Las dos a la derecha de «Margen», con **un decimal**, y se recalculan al cambiar el selector o el período. Los ítems de **margen negativo** muestran su porcentaje negativo y **no rompen el acumulado**. El backend ya devuelve `contribucionPct` y `acumuladoPct`; falta la marca del 80 %, el decimal fijo y revisar el caso negativo. *(El texto «el 80 % de el margen» ya quedó corregido a «del margen» / «de los ingresos» con `delCriterio()`.)* |
| 4j | **La matriz de volumen y margen, en 2 × 2 de verdad** | **Pedido del 14/12.** Hoy los cuatro cuadrantes van **en una sola fila**. Tienen que ir en cuadrícula: eje horizontal **volumen** (bajo izquierda → alto derecha), eje vertical **margen unitario** (alto arriba → bajo abajo), **con las etiquetas de los ejes visibles y los cortes escritos al lado** (la mediana de volumen y la de margen). Posiciones: arriba-izquierda **Enigma**, arriba-derecha **Estrella**, abajo-izquierda **Perro**, abajo-derecha **Caballo de batalla**. **Los cuatro cuadros del mismo tamaño y alineados** —hoy «Enigma» queda descuadrado—, con su color, su contador y su texto de qué hacer; tocar un cuadrante sigue mostrando sus ítems. En pantallas angostas pasan a **una columna, en el mismo orden**. |
| 27b | **IVA del período desde Digital Vet** | **Pedido del 14/12 — RELEVAMIENTO PRIMERO, sin construir.** El mensaje que explica por qué el IVA da cero es correcto pero no le sirve al contador: hace falta el IVA real de las ventas importadas. Hay que averiguar qué reporte usa hoy la importación diaria, qué columnas trae y **por qué no trae la tarifa ni el monto de IVA por línea**; y decirle a Miguel cuál de los tres reportes de Digital Vet descargar a `datos-locales/digitalvet/` («REPORTE VENTAS DETALLADO IVA», «Reporte de Ventas (Con Total Gravado y Total Exento)», «Reporte Contable de Ventas con IVA Devuelto»). Resultado buscado: la importación diaria guarda tarifa y monto por línea; las ventas desde el 1/12 se completan de forma **idempotente por número de factura**; la pestaña muestra IVA de ventas, gravado y exento **por tarifa** y el IVA devuelto, con la nota de que la declaración la hace el contador; y el cuadre contra el reporte del mismo período da exacto. **Decir también si cambia el procedimiento diario de Fiorela**, para avisarle. |
| 5 | **Patrocinios**: «Marca que aporta» lista marcas, no proveedores | **HECHO 14/12**, sin desplegar. Migracion 292: el aportante es una marca **o** un proveedor, nunca los dos (lo impone la base). Campo «Quien aporta» con las dos listas y su tipo en la etiqueta, «+ Agregar marca» desde la misma pantalla sobre `inv_marcas` --el catalogo que usan los productos--. 7 aserciones nuevas en `verificar_comparte_y_gana` (90/90). De paso, 2 lugares mas donde un patrocinio de marca habria desaparecido sin error: el reporte al patrocinador y el editor de retos. **PENDIENTE DE MIGUEL**: con `inv_marcas` vacia, quien carga las marcas. No se dedujeron de los nombres de producto, como pedia el punto. |
| 6 | **Registrar una compra**: la última línea arriba y el foco del cursor | **HECHO 14/12**, sin desplegar. La linea nueva entra arriba, resaltada, con el cursor en Cantidad y Enter de vuelta al buscador; el total (unidades y monto) arriba. Lo mismo en la orden de compra y en presupuestos. `verificar_total_de_lineas.mjs` 19/19 --la aritmetica se EJECUTA, transpilada con esbuild--. **Traslados** mueve un solo producto (no tiene lineas) y la **toma fisica** ya trae «X de Y lineas contadas» sin costos: en esas dos el total no aplica. **PENDIENTE DE MIGUEL**: el aviso «si el producto maneja vencimiento y queda vacio» no se puede hacer -- `inv_productos` no tiene ninguna columna que diga si lo maneja. Si se quiere, hay que agregarla; avisar en todas las lineas seria ruido. Lo que si avisa: una fecha anterior a la del documento. |
| 7 | El **buscador del manual** pone primero la página equivocada | **HECHO 14/12**, sin desplegar. Las dos cosas que el punto planteaba: pesos explicitos (el cuerpo baja de 0.2 a 0.1) **y** cada pagina puede declarar las preguntas que contesta (migracion 293, metadato `preguntas="..."`). Medido contra la linea base real: **aparecen 54→59/59**, **salen primeras 34→39/59**. El verificador ahora mide tambien el ORDEN, que era el defecto, con umbral 39 --donde esta la medicion, para que no baje--. Las 20 que siguen saliendo segundas quedan impresas en la corrida: son la lista de que pagina declarar despues. |
| 8 | **Reservas**: el plazo de guardado corre en horario de atención | **HECHO 14/12**, sin desplegar. `sumarMinutosHabiles` en `clinica/horarios.ts` --reusa el MISMO horario y las mismas excepciones que la agenda, no uno propio--; la solicitud de las 22:00 ya no vence a las 02:00. El cliente recibe «se la confirmamos a partir de las HH:MM» al instante, la bandeja ordena por lo que se vence antes (no por la fecha de la cita) y el campo explica como se cuenta. `verificar_plazo_en_horario.ts` 14/14, midiendo instantes contra la base con feriados reales. Sin horario cargado se cae a horas de reloj y lo dice. **El «aviso a recepcion al abrir» NO se construyo**: necesita disparar una notificacion y los avisos estan apagados por decision de Miguel. |
| 9 | **Cuentas abiertas** con su aviso de duplicada, y los avisos que se quedan pegados | **PARCIAL 14/12**, sin desplegar. Del prompt `ajustes-caja-lista-cuentas-2026-12-01`: §1 (orden, hora de apertura, se recuerda) **HECHO**; §3 (el aviso lleva a la cuenta, con «Ir a la #N» y «Cerrar la #N y usar esta») **HECHO**; §4 (los avisos no se pegan) **ya estaba hecho el 3/12** --medido, no supuesto--; §6 y §7 (no crear cuentas vacias, numeracion) **ya estaban**. `verificar_cuentas_lista_y_aviso.ts` 20/20. §5 (anular una cuenta, con motivo obligatorio en la BASE, cargos de atencion que se mudan y accion masiva) **HECHO 14/12** --29/29 aserciones--. **FALTAN**: §2 los filtros combinables y §8 el color de las dos listas. |
| 9b | **D-033 · El PDF del informe es del paciente** | **Pedido del 14/12, sube de prioridad: va justo después del 5, 6 y 9.** La lectura del informe extrae también el nombre del paciente y del dueño, los compara con la ficha y avisa ANTES de guardar si no coinciden. Hoy no existe ningún control: un PDF de otro animal se carga sin que nada lo frene. Ver D-033 en DEFECTOS_ABIERTOS. |
| 10 | ~~**Oportunidades asignadas** visibles para quien las recibe~~ | **HECHO 14/12**, sin desplegar. Aviso en la campana al asignar (reusa `notificaciones`, no un mecanismo nuevo: era la condicion del punto), «Mis oportunidades» como vista POR OMISION con «Todas» a un clic, y tarjeta en el Inicio que no ocupa lugar si no hay ninguna. Registrar el resultado y cerrar **ya existia** (`marcarContactada` y `descartar` con motivo obligatorio). `verificar_oportunidad_asignada.ts` 15/15. Hallazgo: `notificaciones.canal` era NOT NULL con un CHECK que decia `canal IS NULL OR ...` -- el CHECK contemplaba un caso imposible; migracion 296. |
| 11 | ~~**Pareto como tabla**~~ | **HECHO 14/12**, sin desplegar. El backend devolvia 15 de 412 items: cortaba en el 80 %, descartaba los de margen cero o negativo y calculaba solo por margen. Ahora devuelve **todo** con clase A/B/C, selector por margen o por ingresos, y los de cero al final. La tabla es la vista principal y el grafico queda como complemento chico. Componente `TablaPareto` compartido para los puntos 11, 12 y 13. `verificar_resultados_10b.ts` 130/130 --la asercion vieja PEDIA que cortara en el 80 %, que era el defecto. |
| 12 | ~~**Rentabilidad por ítem** con el mismo componente Pareto~~ | **HECHO 14/12**, sin desplegar. La tabla grande de items pasa a `TablaPareto` con cinco columnas extra (linea, precio promedio, costo unitario, margen unitario y costo real con tiempo). Mismo orden, mismas clases, mismo cuadrante que el Pareto de arriba. `FilaDePareto` se DERIVA del tipo de la API en vez de copiarse: la primera version era una copia a mano y no conocia las cinco columnas nuevas. |
| 13 | **Pestaña de clientes** con Pareto, mismo componente |  |
| 14 | **Línea de tiempo del propietario**, reusando la del paciente |  |
| 15 | **Pantallas heredadas sin el color de la clínica** | **bloqueado** hasta la captura de Miguel |
| 16 | **La línea de negocio de un cargo** con una sola regla |  |
| 17 | **Editar producto y editar servicio**: la columna derecha, relevando primero |  |
| 18 | **Costo de los servicios** en el formulario |  |
| 19 | **Comisión de tarjetas** en el margen |  |
| 20 | **Gastos de Finanzas** |  |
| 21 | **Vista previa de mensajes con variables** en todo el sistema | hoy solo existe para los preventivos — ver el informe del 14/12 |
| 22 | **Etiquetas de color** |  |
| 23 | **Publicación en la app del cliente** |  |
| 24 | **Estado de resultados** con costos variables detallados |  |
| 25 | **El comprobante electrónico ligado a su venta** | tenía fecha límite del 1 de enero; Miguel lo decide con la facturación |
| 26 | **Centro único de mensajes** |  |
| 27 | **Limpiezas dentales como preventivo** | **Pedido del 14/12, último de la cola por esfuerzo.** Regla de historial fijada por Miguel: asignar la última limpieza importada a la mascota **solo cuando el cliente tenga una única mascota activa**, y calcular la próxima a los **12 meses**. Si el cliente tiene varias, **no se asigna nada**: esos arrancan sin historial. Medido en producción: 842 cargos de limpieza, **los 842 sin `paciente_id`**, 654 limpiezas identificables por cliente sobre 174 clientes. **No se carga nada hasta que se construya y Miguel lo autorice**; antes de cargar hay que informar cuántas mascotas quedan con historial y cuántos clientes sin asignar. |

### Fuera de la cola numerada

- **Facturación electrónica con Hacienda**: va al final y se trabaja **solo cuando Miguel lo
  indique**. No se toca hasta su aviso.
- **Encender la fidelización**: decisión de Miguel.
- **Reporte de preventivos accionable**: en espera.

### Lo que NO aparece en la lista nueva, y sigue pendiente

El bloque «Después» que esto reemplaza terminaba con un punto que la lista del 14/12 no menciona, y
que no está hecho: **la lista de cuentas abiertas con su aviso de duplicada, y los avisos de caja
que se quedan pegados**. Lo dejo acá anotado en vez de dejarlo desaparecer con el bloque viejo.
**No sé dónde lo querés en el orden nuevo.**

### Lo que moví, y por qué

**«Presupuesto aceptado en la caja» del 6 al 1.** Es el único punto de la lista que puede costar
cero: el encargo es *confirmar* si ya funciona y, si funciona, solo decir dónde está. Si ya está
hecho, es el resultado más rápido de toda la cola y no tiene sentido que espere detrás de cinco
puntos que sí requieren tocar código. Si no está hecho, se sabe enseguida y vuelve a su lugar por
esfuerzo real.

### Dos cosas que hay que mirar de este orden

1. **El punto 24 tenía fecha.** «El comprobante electrónico ligado a su venta» figura en este mismo
   documento como **ALTA · antes del 1 de enero de 2027**, y en el orden nuevo queda anteúltimo.
   Puede ser deliberado —la facturación con Hacienda quedó fuera de la cola y a la espera de tu
   aviso, y este punto es parte de eso— pero si la fecha sigue en pie, entre el 24 y el 1 de enero
   quedan pocos días hábiles. **Lo dejo donde lo pusiste y lo señalo.**
2. **El punto 14 está bloqueado**, así que en la práctica la cola salta del 13 al 15 hasta que
   llegue la captura.

---


## Recorte por consumo de IA — 15/12/2026, 22:25 (y corrección de las 22:31)

Miguel recortó la cola hasta el domingo porque el uso de IA de la semana está alto. **Este orden
reemplaza a los anteriores.**

Del 15/12 al domingo, en este orden:

1. Lo del jueves 17 a las 10:00 — **hecho y desplegado** (hora de los recordatorios, los 2 fallos de
   `verificar_vacunas_por_vencer.ts`, Milo / Rodrigo Apuy y la lista de lo que sale).
2. Carga del catálogo de Digital Vet: construcción y corrida en seco.
3. Factura de referencia: actividad económica «7500.0» y el XML comparado con la factura 2377.
4. Corrección de la importación y los 5 875 cargos.
5. Devoluciones, anulaciones y notas de crédito desde la caja.
6. Limpieza de los preventivos duplicados (4f) — **construido y en seco; espera la decisión del
   alcance**, ver `docs/reportes/preventivos-duplicados-corrida-en-seco-2026-12-15.md`.
7. Comprobante recibido digitado a mano.
8. **27 — limpiezas dentales como preventivo.** Se mantiene esta semana porque genera demanda. Regla
   ya fijada: la última limpieza importada se asigna **solo cuando el cliente tiene una única mascota
   activa**.
9. Frotis sanguíneo (4b).
10. 4g, 4i, 15 y la pantalla del 13.

**Cómo se trabaja para gastar menos:** los puntos 1 a 5, el 7 y el 8 con el modelo de mayor
capacidad; el 6, el 9 y el 10 son mecánicos y van con uno más liviano si la sesión puede cambiarlo.
Solo los verificadores de los módulos que toca cada cambio, salvo antes de desplegar. Informes
cortos.

### PASA A LA SEMANA QUE VIENE

- La **unión de clientes duplicados** (el backend quedó hecho el 15/12 con su verificador en 29/29;
  falta la pantalla de Calidad de datos que muestra los grupos).
- **9b**, **4e**, **22**, **21**.
- Los **envíos frenados viejos** mostrados como «frenada» y la **confirmación única por cita**.
- El **aviso de días sin importar**.
- Todo el bloque de «después».

> El **27 salió de este bloque** por la corrección de las 22:31: se mantiene esta semana.

### Configuración de enero para la facturación de Medicavet

Medido sobre la configuración real de Digital Vet el 15/12 (`datos-locales/digitalvet/
configuracion-emisor-digitalvet-2026-12-15.md`) y sobre la factura 2377, aceptada por Hacienda:

- **Sucursal `002`** y **terminal `00001`**. La clave de la factura 2377 trae `00200001`, o sea
  sucursal 002 y terminal 00001; el emisor en Digital Vet dice «código de sucursal DGTD: 2».
- **Los consecutivos continúan desde el último de cada tipo emitido por Digital Vet**: factura
  electrónica **2403** y tiquete electrónico **950**, los dos del 14/12/2026. El primero que emita
  Vetline es el 2404 y el 951.
- **Actividad económica `7500.0`**, tal como está inscrita (seis caracteres, con punto).
- Advertencia **-37 de Hacienda en la factura 2377**: provincia, cantón y distrito del emisor no
  concuerdan con lo registrado en Tributación. El comprobante se acepta igual, pero conviene que
  Medicavet actualice sus datos o que la configuración del emisor en Vetline use los registrados.

### 4b · Frotis sanguíneo — hecho a medias, y el motivo es una contradicción

**16/12, 00:20.** De las dos partes del pedido, una está hecha y la otra **choca con una decisión ya
tomada en el código**:

- **Hecho:** la lectura del PDF ahora reconoce «frotis sanguíneo» como clase de estudio, y con una
  instrucción que distingue lo que de verdad lo separa de un hemograma: un informe que describe la
  **morfología** de las células —anisocitosis, policromasia, neutrófilos tóxicos, hemoparásitos— es
  un frotis aunque venga pegado a un hemograma. Son dos estudios distintos y el frotis es el que un
  médico busca por su nombre.
- **No hecho, a propósito: «al catálogo único de tipos de estudio» — ese catálogo no existe, y no
  por olvido.** `exp_estudios_lab.tipo_estudio` es **texto libre**, y la migración 268 lo dice con
  todas las letras: «es texto libre a propósito (ninguna lista cubre todo…)». No hay tabla de tipos,
  no hay CHECK y la pantalla usa un campo abierto.

**Entonces el pedido, como está escrito, pide agregar una fila a una lista que se decidió no tener.**
Hay tres salidas y la elección es de Miguel:

1. **Dejarlo así** (texto libre + el lector que ya reconoce «frotis»): cuesta cero y ya funciona.
   Lo que se pierde es que dos clínicas lo escriban distinto («frotis», «frotis sanguíneo», «FSP»).
2. **Sugerencias sin catálogo**: el campo sigue abierto pero ofrece los tipos ya usados en esa
   clínica, como hace el buscador de CABYS. Chico, y resuelve el 90 % de la variación.
3. **Crear el catálogo de verdad**, con su semilla de plataforma y su adopción por clínica, como los
   motivos de consulta. Es lo que el pedido dice, y es lo más caro — y revierte una decisión que
   está escrita y argumentada en la 268.

**Mi recomendación: la 2.** Da el nombre único sin convertir en obligatorio un campo que
deliberadamente se dejó abierto, que es lo que el 268 quería evitar.

## Campañas del CRM con beneficio paramétrico — requisito de Miguel del 16/12 a las 19:56

**NO EMPEZADO. Solo hay relevamiento**, en
`docs/reportes/campanas-relevamiento-2026-12-16.md`: qué reusar de lo que ya existe (segmento,
vista previa con motivos, aprobación con el CHECK de cuatro ojos, vigencia, variables, oferta) y las
**siete cosas que faltan**: los grupos A/B/C elegibles juntos, el beneficio con monto y tope y varios
servicios, la vigencia que cierre sola, el código de campaña, las variables nuevas, el motivo «ya
recibió el aviso» y la medición por código.

**Espera una decisión de Miguel**: si el beneficio de campaña usa el vocabulario de `fid_beneficios`
—y entonces crea filas ahí, que es donde la caja ya sabe aplicarlo— o lleva registro propio. Lo
primero evita dos lugares donde vive «este cliente tiene un descuento pendiente»; lo segundo no toca
fidelización. Va la primera salvo indicación contraria.

Entra **después** de los doce puntos chicos del 16/12 y de las pantallas de caja.

## Las 619 ventas importadas sin cliente (D-040)

**Anotado el 17/12/2026.** De «Estudios por asignar», 619 filas cuelgan de 486 ventas importadas
`cobrada` sin cliente enlazado. Todas tienen el nombre en texto. Hoy ninguna pantalla puede
enlazarlas: `asignarClienteDeCuenta` solo acepta cuentas `abierta`.

**Dos salidas, a decisión de Miguel:** correr `enlazar_cuentas_por_nombre` en seco y ver cuántas
cruzan exacto y único, o construir la pantalla que falta para una venta importada. No se empieza
hasta que lo decida.

## Rentabilidad por ítem: ancho, color de la clase y la matriz sin datos

**Anotado el 17/12/2026 por Miguel, mirándolo en producción.** Pantalla:
Finanzas → Resultados y rentabilidad → «Rentabilidad por ítem»
(`/finanzas/gestion?tab=rentabilidad&ver=items`). **No empezado.**

1. **La tabla no cabe a lo ancho.** La columna Margen queda cortada y aparece la barra horizontal.
   Tienen que entrar **todas las columnas sin desplazarse en una pantalla de 1920 px**: encabezados
   más compactos, la etiqueta «incompleto» más chica o debajo del nombre, y menos espacio en las
   columnas angostas. Es el mismo problema que la entrada «Tablas que se desbordan», pero acá el
   criterio es un número —1920 px sin barra— y no «se ve apretado».

2. **La columna Clase lleva color**, como una etiqueta: A, B y C con colores distintos de la
   paleta y **la A destacada**, por la regla de que tarjetas e indicadores llevan color. Hoy la
   clase es solo una letra y el único color está en el tinte de la fila.

3. **La matriz de volumen y margen, cuando casi no hay nada que clasificar.** Hoy, con **1 ítem
   clasificable de 118** —el resto no tiene costo cargado—, muestra los cuatro cuadrantes en 0, que
   parece un resultado y es la falta del dato. Tiene que decir que **todavía no hay datos
   suficientes y cuántos ítems faltan por costear**, con el camino para completarlos.

---

## Plantillas del examen por sistemas: verlas, editarlas y que ningún tipo quede sin una

**Anotado el 17/12/2026 por Miguel, después de la urgencia del cierre. No empezado.** Va junto a
**D-041**, que es el mismo tema visto desde el defecto.

### Por qué, con lo medido

Las plantillas viven en `exp_plantillas_atencion`, sembradas por la migración **105** (commit
`0dd9821`): **seis filas de plataforma y ninguna de clínica**. El catálogo de motivos lo sembró
otra migración, la **155**, con más entradas; y la **291** (commit `5662316`, 14/12) hizo que la
lista visible fuera el catálogo. Resultado: **seis tipos sin plantilla** —desparasitación,
enfermedad, herida, certificado, estética y «gastro», este último creado por Medicavet desde la
app el 12/12—.

Y no hay **ninguna pantalla** donde verlas: `GET /expediente/atenciones/plantillas` existe y no lo
consume un solo archivo del frontend. Una tabla que decide qué examina el médico, que nadie puede
mirar ni cambiar.

### Qué construir

1. **Pantalla en Configuración** para ver y editar las plantillas: qué sistemas tiene cada una, **en
   qué orden** (el orden es el orden en que se examina, no un detalle), y el texto sugerido de cada
   sección. Agregar, quitar y reordenar sistemas.
2. **Asignar una plantilla a cada tipo de atención**, desde la misma pantalla: hoy el vínculo es
   implícito —coincidencia del código— y no se ve en ningún lado.
3. **Al crear un tipo de atención nuevo, la plantilla no puede quedar vacía**: o se elige una, o se
   asigna la de consulta general **con un aviso que diga que se asignó esa y se puede cambiar**. Es
   la regla que habría evitado la consulta de Neron sin examen por sistemas.
4. Y una aserción que cuente los tipos activos sin plantilla, para que el número no vuelva a crecer
   en silencio (hoy sería 6, y con el punto 3 tiene que ser siempre 0).

### Lo que ya está resuelto y no hay que rehacer

Desde `a1138c3`, un tipo sin plantilla **ya no deja la atención sin examen**: cae a los sistemas de
consulta general. Esto no es para arreglar eso; es para que la clínica decida qué examina en cada
tipo, en vez de heredar trece sistemas generales en una gastroenterología.

---

## Condición corporal: la escala es de la clínica (1–5 o 1–9), y admite medios puntos

**Anotado el 17/12/2026 por Miguel, con el dato de Gabriela. No empezado.** Sale de la
investigación de D-043: el «3/5» que rompió el guardado de Paris no era un error de tecleo.

### Lo que la bitácora muestra

Gabriela usa la escala de **1 a 5**, y con **medios puntos**. Los valores que el sistema rechazó
entre el 15 y el 17/12:

| Lo que escribió | Veces |
|---|---:|
| `3/5` | 42 |
| `2.5/5` | 33 |
| `4.5` | 10 |
| `3/`, `3_` (tecleando) | 3 |

O sea: no es solo otra escala. Es **otra escala y con decimales**, y la columna
`atenciones.condicion_corporal` es `SMALLINT` —entera— con rango 1–9 en la validación de hoy.

### Qué pasa hoy

Desde el 17/12 el valor se rechaza solo, sin tumbar el resto del guardado, y el campo se marca en
rojo: «Condición corporal (1–9) va de 1 a 9». Para quien usa 1–5 eso es un campo que no acepta lo
que escribe, y la condición corporal **no se está registrando**.

### Qué hay que construir — y por qué no es chico

1. **La escala es una política de la clínica**: 1–5 o 1–9, con su valor por omisión.
2. **La columna tiene que admitir medios puntos** (`NUMERIC(2,1)`), lo que es una migración sobre
   una columna que ya tiene datos.
3. **El campo muestra la escala** —«__ / 5»— y valida contra ella, no contra una constante.
4. **Todo lo que lee ese dato** usa la misma escala: la ficha, el PDF del examen, las tendencias de
   signos y lo que el agente de IA recibe en el contexto.
5. **El dato histórico necesita saber con qué escala se escribió.** Un 3 en escala 1–5 no es el
   mismo 3 que un 3 en 1–9: sin esa marca, cambiar la política reinterpreta hacia atrás todo lo ya
   guardado, que es exactamente el defecto que la guía llama «renombrar en vez de reinterpretar».

El punto 5 es el que lo saca de «cambio chico»: hay que decidir si se guarda la escala junto al
valor o se normaliza todo a una sola escala interna mostrando la de la clínica.

---

## Medidores de salud preventiva por etapa de vida, configurables por la clínica

**Anotado el 18/12/2026 por Miguel. No empezado.**
**Diseño de referencia:** «Medidores de salud preventiva — app del cliente»
(https://claude.ai/code/artifact/e16fa85b-6e9d-4fda-87b9-2d869df9c2fb).

### Qué es

Por **especie** —y por **tamaño** donde aplique, porque un gigante no es senior a la misma edad que
un toy— la clínica define, para cada **etapa de vida** (cachorro, adulto, senior):

- qué **hitos** la componen: vacunas, desparasitaciones, refuerzos, limpiezas dentales, controles;
- **cuántos** de cada uno y **con qué frecuencia**;
- las **edades de cambio de etapa**.

El medidor avanza solo: se alimenta de los preventivos que ya se registran **al cerrar la
atención**, sin que nadie marque nada aparte.

### Sobre qué se construye

Sobre **`exp_protocolos_preventivos`**, que ya existe (migración 115) con
`tipo, especie, nombre, producto_id, meses_hasta_proxima, activo` y su par plataforma/clínica. Esa
tabla ya decide la próxima fecha de cada preventivo, o sea que **los recordatorios ya salen de
ahí**. El medidor tiene que salir de la misma definición: si el medidor dice que al cachorro le
faltan dos refuerzos y el recordatorio avisa de otra cosa, el cliente ve dos verdades distintas
sobre su mascota.

Lo que la tabla todavía no tiene y hay que agregarle: la etapa de vida, el tamaño, cuántas dosis
componen el hito y las edades de corte.

### La regla que no se puede romper

**Un cambio de protocolo no borra el progreso de las mascotas que están a mitad de etapa.** Si la
clínica agrega un refuerzo en marzo, el cachorro que ya completó el esquema viejo no amanece con el
medidor incompleto ni recibe un aviso de algo que ya se le puso. Esto implica que el progreso se
calcula contra **la versión del protocolo vigente cuando la mascota entró a la etapa**, o que el
protocolo se versiona: la decisión es parte del trabajo, no un detalle de implementación.

### Dónde se ve

En la app del cliente, según el diseño de referencia. Queda por decidir si también en la ficha del
paciente del lado de la clínica —probablemente sí: quien atiende necesita ver lo mismo que el dueño
está viendo.

---

## El costo de la venta se congela, como el precio — y el costo porcentual de un servicio

**Anotado el 18/12/2026 por Miguel, como regla de producto. No empezado.**

### La regla

> El costo de cada línea **se congela al momento de la venta**, igual que el precio, y los reportes
> de rentabilidad usan **ese** costo, nunca el costo actual del catálogo. Si un servicio tiene su
> costo configurado como **porcentaje del precio** —el 40 % del groomer en el grooming—, se congela
> **el monto resultante**.

### Qué hace hoy, medido en el código

`COSTO_DIRECTO` (`backend/src/finanzas/costos.ts:124`):

```sql
COALESCE(
  m.cantidad_base * m.costo_unitario,      -- el costo de ESA unidad, si hubo movimiento
  prod_ref.costo_referencia * c.cantidad,  -- si no, el costo de referencia de HOY
  0
) + COALESCE(cr.costo, 0) * c.cantidad + COALESCE(cc.comision, 0)
```

Tres cosas, y ninguna cumple la regla:

1. **`vta_cargos` no tiene ninguna columna de costo.** El costo no se guarda con la venta: se
   deduce al consultar.
2. **La segunda rama usa el catálogo de hoy.** Cargar un `costo_referencia` esta tarde cambia el
   margen de todas las ventas pasadas sin movimiento, incluidas las de meses cerrados, y no queda
   rastro de que cambió. En Medicavet eso es **todo**: 48 868 cargos importados y cero movimientos
   de inventario.
3. **`inv_servicios` no tiene costo, ni fijo ni porcentual.** Un servicio sin producto detrás cuesta
   cero. Lo único que se suma es la comisión ya liquidada y aprobada (`cc.comision`), que es otra
   cosa: sale de una liquidación real, no de un porcentaje configurado.

### Qué hay que construir

1. **Costo porcentual en el servicio**: un costo configurable como monto fijo **o** como porcentaje
   de su precio, por servicio.
2. **Congelar al vender**: `vta_cargos` guarda el costo de esa línea en el momento del cargo —el del
   movimiento si lo hay, el de referencia si no, o el monto que resulte del porcentaje— igual que ya
   congela el precio.
3. **Rentabilidad lee el costo congelado**, y el respaldo de hoy queda solo para los cargos viejos
   que no lo tengan, marcados como tales.
4. Y decidir qué pasa con **los 48 868 cargos importados**: se les escribe el costo que hoy se
   calcula (y el histórico queda fijo desde ya), o se dejan con su marca de «costeado al consultar».
   Es una decisión de negocio, no técnica.

### Lo histórico, y lo que no se toca

Las líneas sin costo --los 48 868 cargos importados de Digital Vet-- pueden recibir **una carga
única marcada como «costo estimado»**, y solo si Miguel lo pide. **Las líneas que ya tengan costo
no se tocan nunca.**

### La comisión NO sirve para esto, y el dato lo demuestra

**Primero dije que el caso del groomer ya se resolvía con una regla de comisión. Es falso, y Miguel
lo señaló:** la comisión se liquida **a una persona**, y para aplicarla hay que saber quién hizo ese
grooming.

El modelo tiene el vínculo —`vta_cargos.realizado_por` y `referido_por`, con
`com_reglas.rol_en_el_cargo IN ('realizado','referido')`— pero está vacío. Medido en Medicavet el
18/12:

| Línea de negocio | Cargos | Con `realizado_por` |
|---|---:|---:|
| farmacia | 25 322 | **0** |
| consulta | 9 858 | **0** |
| **grooming** | **8 651** | **0** |
| pet_shop | 5 306 | **0** |
| Reglas de comisión configuradas (todo el sistema) | | **0** |

Una regla «el groomer se lleva el 40 %» no tendría a quién aplicarse.

**Y aunque el dato estuviera, el camino sería el equivocado.** El costo de un grooming es un costo
**del servicio**: si el groomer falta y lo cubre otra persona, el servicio cuesta lo mismo. Hacerlo
depender de quién lo hizo —y de que alguien apruebe una liquidación, porque la comisión entra al
costo solo con `l.estado = 'aprobada'`— es atar el margen de un servicio a un trámite de nómina.

La comisión y el costo del servicio **conviven**: una es lo que se le paga a una persona, el otro es
lo que cuesta prestar el servicio. Hacen falta los dos, y el punto 2 de arriba **no se puede
reemplazar con comisiones**.

### Mientras esto no exista

**Nadie carga costos de referencia en Medicavet.** Cargarlos hoy reescribiría el margen de todos los
meses ya cerrados, hacia atrás y sin dejar rastro.

### Por qué importa

Hoy el margen de octubre puede cambiar porque alguien corrigió un costo en diciembre. Eso no es un
reporte: es una foto que se mueve.

---

## Rentabilidad → «Productos y servicios» en pestañas

**Anotado el 18/12/2026 por Miguel. No empezado.** Se junta con la entrada «Rentabilidad por ítem:
ancho, color de la clase y la matriz sin datos»: es la misma pantalla y conviene hacerlo de una vez.

### El problema

Hoy «Productos y servicios» es **una sola página muy larga**: el Pareto del margen, la matriz de
volumen y margen, la rentabilidad por ítem y el Pareto de clientes, uno debajo del otro. Para
mirar el tercero hay que pasar por los dos primeros, y no hay forma de enlazar a uno solo.

### Qué construir

Pestañas internas debajo de «Productos y servicios»:

1. **Pareto del margen**
2. **Matriz volumen y margen**
3. **Rentabilidad por ítem**
4. **Pareto de clientes** — o moverlo a «Clientes y equilibrio» si encaja mejor ahí; la decisión es
   de Miguel y conviene tomarla antes de construir, no después.

Con tres condiciones:

- **cada pestaña muestra un solo elemento**, no un elemento destacado y el resto abajo;
- **recuerda la última pestaña abierta** —igual que el resto del sistema—;
- **cada una tiene su propia URL**, para poder enlazarla y para que recargar no devuelva a la
  primera.

### Lo que ya estaba anotado para esta misma pantalla

- la tabla no cabe a lo ancho en 1920 px (la columna Margen queda cortada);
- la columna Clase lleva color, con la A destacada;
- la matriz, cuando casi no hay ítems clasificables, dice que faltan datos y cuántos ítems hay que
  costear, en vez de mostrar los cuadrantes en cero.

**Y una cuarta cosa que sale de D-045:** mientras el costo no se congele, los números de esta
pantalla se recalculan con el catálogo de hoy. Conviene resolver el costo antes de pulir la
presentación de un número que todavía se mueve.

## «Lo que se enviaría»: el número de los excluidos tiene que llevar a su lista

Anotado el 23 de diciembre de 2026, a pedido de Miguel.

En *Administración → Lo que se enviaría*, la tarjeta **«Lo que está pendiente y hoy no sale, y por
qué»** lista los motivos con su cuenta —por ejemplo **«117 Espera la revisión de la clínica»**—. Los
cinco números son **texto plano**: no hay enlace a ninguna parte
(`frontend/src/pages/admin/LoQueSeEnviaria.tsx`, la lista de `vp.resumen.fuera` se dibuja con un
`<span>` y nada más).

La lista que resuelve ese motivo **existe y está lejos**:

| | |
|---|---|
| URL | `/pacientes/vacunas-por-vencer?tipo=vacunacion&estado=por_revisar` |
| Camino | **Clínica → Pacientes → tarjeta «Vacunas por vencer» → tarjeta «Por revisar»** |
| También se llega | desde el **Inicio**, por la misma tarjeta |
| En el menú lateral | **no está**: solo se entra por una tarjeta |

### Qué hay que hacer

- Que cada número de la lista de excluidos sea un **enlace a su lista**, con el filtro ya puesto.
  Para `espera_revision`, a la URL de arriba.
- **Los dos tipos, no uno.** La pantalla de revisión es por tipo de preventivo
  (`?tipo=vacunacion` o `?tipo=desparasitacion`) y el número de «Lo que se enviaría» **suma los
  dos**. Un solo enlace a vacunación mostraría menos dosis que el número que se clicó, que es peor
  que no enlazar: hay que abrir el total o decir cuántas son de cada tipo.
- Los otros cuatro motivos —ya avisado, quitado por la clínica, sin contacto— necesitan la misma
  decisión: a qué lista lleva cada uno, o por qué no lleva a ninguna.

### Por qué importa

Es la tarea del arranque: la clínica abre esa pantalla para aprobar la lista antes de encender los
recordatorios, y el motivo más grande es justamente el que pide trabajo suyo. Un número que dice
«hay 117 cosas que hacer» y no se puede abrir obliga a buscar la pantalla a mano.

## El rastro de las líneas editadas en caja se escribe y no lo lee nadie

Anotado el 24 de diciembre de 2026, al dar el permiso `caja.precio_editar` a recepción.

La migración 200 agregó a `vta_cargos` tres columnas —`editado_en`, `editado_por` y
`editado_antes` (jsonb con cantidad, precio, descuento y descripción **anteriores**)— con este
motivo escrito en la propia migración:

> «Una línea que se editó después de cargarse no se puede distinguir de una que nació así, y en una
> caja eso importa: el arqueo de un día con diferencia se revisa línea por línea.»

**Se escriben correctamente** —`ventas/lineas.ts` las llena en los dos caminos de edición— y en
producción ya hay tres líneas editadas. Lo que no existe es quién las lea: **ninguna pantalla,
ningún endpoint y ningún reporte** consultan esas columnas (comprobado con `grep` sobre
`frontend/src`, `backend/src/routes` y `backend/src/finanzas`). Para ver quién cambió un precio hay
que entrar a la base.

Es decir: el control existe en los datos y no en el producto. Quien revisa el arqueo de un día con
diferencia sigue sin poder distinguir la línea editada de la que nació así, que era exactamente el
problema que las columnas venían a resolver.

### Qué hay que hacer

- Que la **línea editada se note** donde se la mira: en el cobro, en el tiquete reimpreso y en el
  detalle de la venta. Basta una marca —«editada»— con el antes y el después al pasar el puntero.
- Una **lista de líneas editadas del turno** en el cierre de caja, al lado de las anulaciones y los
  descuentos autorizados: es el momento en que alguien pregunta por qué no cuadra.
- Y decidir si entra en la **auditoría** general (`administracion/auditoria`), que es donde ya se
  miran los actos sensibles de otras pantallas.

### Por qué importa ahora

Hasta hoy solo el administrador podía cambiar un precio. Desde el 24 de diciembre lo puede hacer
también **recepción en Medicavet y en Medicavet Pruebas**, que es mucha más gente y muchas más
veces por día.

---

## Crear un producto desde la caja, sin perder la venta a medias

Anotado el 26 de diciembre de 2026, junto con el arreglo del buscador del catálogo en la caja.

Lo pidió Miguel al cerrar el caso de «CANIS FULL 11-25KG»: cuando Fiorela no encuentra algo en la
caja, hoy la única salida es **abandonar el cobro**, ir a *Inventario › Catálogo › Nuevo producto*,
llenar la ficha entera y volver a empezar la cuenta. Con el cliente enfrente, eso no se hace: se
cobra «otra cosa parecida» o se anota en un papel.

### Qué existe hoy, medido

- `POST /api/inventario/productos` **no pide ningún permiso propio**: lo puede llamar cualquier
  persona del personal de la clínica (`soloPersonalDeLaClinica`), recepción incluida. O sea que el
  permiso no es el obstáculo.
- La única entrada en pantalla es `/inventario/productos/nuevo`
  (`CatalogoProductos.tsx:256` y `:384`), que abre el editor completo: código, CABYS, unidad base,
  presentaciones, posología, sustancia controlada, mínimos.
- La caja no tiene ninguna entrada al catálogo. Desde el 26 de diciembre el buscador **sí avisa**
  cuando no hay coincidencias («no coincide ningún producto, servicio ni paquete»), pero el aviso
  termina ahí: no ofrece crearlo.

### Qué hay que construir

- Un **alta mínima desde el buscador de la caja**, en un modal, con el término ya escrito como
  nombre: nombre, precio de venta y poco más. Nada de CABYS ni de presentaciones en ese momento.
- Que el producto nazca **marcado como ficha por completar**, igual que el paciente del alta
  rápida, y que aparezca en una lista de pendientes del catálogo. Sin eso, el atajo deja mil fichas
  a medias y el problema cambia de lugar.
- Que **la cuenta no se pierda**: el modal se abre y se cierra sobre la misma cuenta, y la línea
  queda cargada al volver.
- Decidir si hace falta un permiso propio (`catalogo.alta_rapida`) o alcanza con el actual. Hoy el
  endpoint está abierto a todo el personal, que es más de lo que nadie decidió a propósito: eso se
  revisa en el mismo trabajo.

### Lo que NO va acá

Ni el CABYS ni la facturación electrónica: un producto creado al vuelo no puede quedar en una
factura v4.4 sin su código. Mientras el alta rápida no exija CABYS, la clínica con facturación
encendida tiene que completar la ficha antes de facturar, y la pantalla lo tiene que decir.
