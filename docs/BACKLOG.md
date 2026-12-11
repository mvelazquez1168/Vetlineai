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
| 9 | Recientes (menú, Ctrl+K, «Atendidos hoy») | **CERRADO 2026-12-09** |
| 10 | Caja: aviso de cambio de día, «Cerrar sin contar», «Cobrado hoy» aparte | **CERRADO 2026-12-09** |
| 11 | Duplicados de propietarios: «No son la misma persona» + criterio estricto + un solo mecanismo | **CERRADO 2026-12-09** |
| 12 | Kárdex del producto: filtros, saldo por línea, orden, costo, exportación, traslados | **CERRADO 2026-12-09**, en local — commit `90c6b01`, sin desplegar |
| 13 | Mínimos por bodega y sugerencia de reposición en vez de compra | **CERRADO 2026-12-09** |
| 14 | **Listas de precio: elegir ítems y aplicar porcentaje solo a esos** | **CERRADO 2026-12-09**, en local — commit `58e528f`, sin desplegar |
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
