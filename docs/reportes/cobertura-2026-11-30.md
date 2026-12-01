# Matriz de cobertura — lo construido la noche del 2026-11-30

**Qué es esto.** Sección por sección de cada prompt ejecutado esta noche: **completo**, **parcial**
(con qué falta) o **no hecho**, y con qué se prueba.

**El criterio es estricto, y es el de la guía rectora §12:** *una pantalla a la que no se llega no
existe*. Entonces:

- **completo** = el backend está, **la pantalla existe y se llega a ella**, hay verificador y hay
  manual cuando el prompt lo pide;
- **parcial** = algo de eso falta, aunque el endpoint ande. Un módulo con ruta y sin pantalla es
  **parcial**, no completo;
- **no hecho** = no se construyó.

**Lo que vale para todo lo de abajo y no se repite en cada fila:** **ninguna pantalla de esta noche
se abrió en un navegador.** Lo que hay es verificadores corridos sin `--transpile-only`, el `build`
real del frontend (ESLint + seis verificadores de pantalla + `tsc -b` + `vite build`),
`antes-del-despliegue` del backend (rutas sin sesión + acceso por rol por HTTP con usuarios reales
de Keycloak + purga pendiente), llamadas al backend levantado y consultas a la base. Cuando una
fila dice «completo», dice completo **con esa evidencia**, no con una pasada visual.

---

## Resumen

| Prompt | Secciones | Completas | Parciales | No hechas |
|---|---|---|---|---|
| Paquete de la noche, puntos 5-7 | 3 | 3 | — | — |
| 07e · Laboratorio con IA | 2 | 2 | — | — |
| 13 · Análisis y correlaciones | 7 | 7 | — | — |
| 13b · Ventas y estacionalidad | 14 | 13 | **1** | — |
| 14 · CRM completo | 9 | 8 | **1** | — |
| 15a · Fidelización | 14 | 12 | **2** | — |
| 10b · Resultados y simulador | 7 | 7 | — | — |
| 16b · Asesor de gestión | 7 | 6 | **1** | — |
| 15b · Paquetes y referidos | 13 | 10 | **3** | — |
| 18 · Chat interno del equipo | 5 | 4 | **1** | — |
| **Total** | **81** | **72** | **9** | **—** |

**Un cuarto hallazgo, de Miguel sobre esta misma matriz (2026-11-30, corregido el mismo día):**
**el asesor de gestión no tenía ningún acceso visible.** Se abría con la tecla `d` o escribiéndolo
en la paleta de comandos, y nada más: ni opción de menú, ni botón, y el botón «Preguntarle al
asesor» del resumen de la mañana **no se dibujaba** porque `Inicio` montaba el componente sin su
manejador. Un atajo de teclado no es una entrada: es un acelerador para quien ya sabe que la
función existe. Ahora hay tres accesos —la opción **Inteligencia › Asesor de gestión**, el botón
**Asesor** de la barra superior con su `D` escrito al lado, y el botón del resumen, que además deja
la pregunta hecha—.

**Los tres hallazgos de esta revisión** (no estaban anotados en ningún informe de la noche):

1. ~~**El 14 §1 —la ficha 360— tiene backend y no tiene pantalla.**~~ **CERRADO el 2026-11-30.** `GET /crm/cliente/:id` devuelve
   indicadores, oportunidades y tareas del cliente, y **ningún componente lo llama**:
   `crmGestionApi.cliente()` tiene cero consumidores. Lo que la ficha del cliente muestra hoy es el
   panel del 12 (`metricasApi.cliente()`), que no trae nada de eso.
2. ~~**El 13b §3.1 —el calendario de eventos— no se puede editar desde ninguna pantalla.**~~ **CERRADO el 2026-11-30.** La tabla,
   la semilla de Costa Rica y los endpoints están; `guardarEvento` y `borrarEvento` existen en el
   cliente del frontend y **nadie los invoca**. El prompt pide «editable en Administración».
3. ~~**El 13b §6 —los usos en el resto del sistema— está hecho a medias**.~~ **CERRADO el 2026-11-30**: el inventario ajusta la compra sugerida por el mes que el pedido cubre, la agenda avisa de las semanas que se van a saturar, el CRM ve el calendario de picos y el presupuesto se puede repartir por estación.

---

## Paquete de la noche del 27 — puntos 5, 6 y 7

| § | Qué pedía | Estado | Qué falta / con qué se prueba |
|---|---|---|---|
| 5 | Categoría del equipo como catálogo, en Salas y equipos | **completo** | Migración 179, modal, catálogo heredado, manual `salas-y-equipos.md`. Prueba: `verificar_equipos_en_la_cita.ts` (19) y el build. |
| 6 | Equipos en la cita, con disponibilidad | **completo** | Tipo de cita que exige equipos, aviso de ocupado con el próximo hueco, filtro por equipo, equipos en el detalle. Misma prueba. |
| 7 | Modal de Nueva cita (encabezado y pie fijos, fecha pasada) | **completo** | `CapaModal` con ranuras, regla del pasado con `agenda.sobrecarga`, hora inicial del próximo hueco. Misma prueba. |

Además: el defecto de los **ocho catálogos clínicos que se veían vacíos** (filtraban
`tenant_id = $1` y no mostraban los de plataforma) quedó corregido.

> Los puntos **1, 2 y 4** del mismo paquete ya estaban cerrados en noches anteriores; el **3** está
> en espera por decisión del plan.

---

## 07e · Lectura y análisis con IA del laboratorio

| § | Qué pedía | Estado | Qué falta / con qué se prueba |
|---|---|---|---|
| 1 | Leer el informe (PDF o CSV) sin persistir nada | **completo** | `labLectura.ts`, pantalla `LecturaDeInformeLab`, el rango del informe gana sobre el del catálogo, el PDF escaneado se detecta y no llama al modelo. `verificar_lab_ia_07e.ts` (40). |
| 2 | Interpretación con IA, revisión y publicación | **completo** | `labInterpretacion.ts` + `labModelo.ts` con compuerta de crédito, panel de revisión, explicación para el dueño, correo al dueño. Manual `laboratorio-lectura-y-analisis.md`. |

**Salvedades declaradas:** la interpretación automática al confirmar viene **apagada** (decisión, no
olvido) y **el costo real de una lectura y de un análisis no está medido** —el verificador no llama
al modelo a propósito—.

---

## 13 · Análisis y correlaciones

| § | Qué pedía | Estado | Qué falta / con qué se prueba |
|---|---|---|---|
| 1 | Base: uso de líneas por cliente | **completo** | `analisis_uso_linea`. `verificar_analisis_13.ts` (56). |
| 2 | Afinidad por cliente | **completo** | Matriz con lift e IC, celdas sin muestra sin número. |
| 3 | Efecto posterior | **completo** | Gasto asociado a 30/60/90 días. |
| 4 | Correlación temporal | **completo** | Control por volumen **y** por índice estacional (13b). Prueba sembrada: cruda 0,97 → controlada −0,23. |
| 5 | Diagnóstico de ingresos por línea | **completo** | Descomposición precio/volumen/mezcla; identidad verificada (450 000 = 450 000). |
| 6 | Reglas estadísticas obligatorias | **completo** | Mínimos de muestra, «datos insuficientes» con cuántos faltan, el backend **no manda** la cifra sin muestra. |
| 7 | Pantalla | **completo** | Reportes › Análisis, cuatro pestañas, aviso de causalidad siempre visible, exportación **por el backend** (lleva el aviso y la marca). Manual `analisis-y-correlaciones.md`. |

---

## 13b · Ventas, estacionalidad y proyección

| § | Qué pedía | Estado | Qué falta / con qué se prueba |
|---|---|---|---|
| 1 | Serie de ventas única | **completo** | `verificar_estacionalidad_13b.ts` (94) sobre 4 años sembrados. |
| 2 | Volumen y detalle | **completo** | Resumen por eje con exportación. |
| **3.1** | Calendario de eventos, **editable en Administración** | **completo** *(2026-11-30)* | **Administración › Calendario de eventos**: lista por año, los feriados de Vetline marcados como heredados, el aviso de «N por revisar», y el formulario para cargar lo de la clínica —con la casilla «la clínica estuvo cerrada», que el cálculo trata distinto—. Detrás de `calendario_eventos.editar` para escribir y `ventas.analisis_ver` para leer. |
| 3.2 | Índices estacionales | **completo** | Mediana + MAD, `n`, dispersión y confianza por índice; atípicos propuestos y no excluidos. Medido: diciembre de grooming 1,48 contra 1,59 sembrado. |
| 3.3 | Tendencia separada de la estacionalidad | **completo** | Serie desestacionalizada y pendiente por línea. |
| 4 | Proyección con rango | **completo** | Cobertura del rango del 80 % medida en **0,7998** sobre 93 orígenes. |
| 5 | Reglas estadísticas | **completo** | Confianza baja no entra al calendario de compras. |
| **6** | Usos en el resto del sistema | **completo** *(2026-11-30)* | **10b** (flujo y simulador) y **13** (segundo control) ya lo usaban. Lo que se cerró hoy: **inventario** — `sugerenciasDeCompra` multiplica el consumo por el índice del **mes que el pedido va a cubrir** (hoy + plazo de entrega), no el de hoy, y la confianza baja no ajusta nada; **agenda** — `semanasQueSeSaturan` y su aviso arriba del calendario, con la capacidad declarada como teórica; **CRM** — el calendario de picos y valles en la pestaña de campañas, con «la campaña que sirve sale un mes antes»; **presupuesto estacionalizado** — «repartir una meta anual por la estación» en el modal de carga del presupuesto del 10b. |
| 7 | Diagnósticos para el asesor | **completo** | Los siete, consumidos por el 16b (`herramientas.ts`). |
| 8 | Pantallas | **completo** | Reportes › Ventas y estacionalidad, con sus pestañas; supuestos editables con el hook de cambios sin guardar. |
| 9 | Rendimiento | **completo** | Job de recálculo; 48 meses × 11 series en una pasada. |
| 10 | Datos de demostración | **completo** *(2026-12-01)* | El historial de 48 meses ya estaba. Lo que faltaba era **medir el efecto de los eventos**, y ahora se mide con un salto sembrado a propósito: `pet_shop` vende 2,5 veces dentro de la ventana del aguinaldo (1 al 20 de diciembre) y normal el 26 —mismo mes, fuera de la ventana—, así el efecto es del EVENTO y no del mes. Medido: **aguinaldo 1,2663** contra un **control de 0,9936** en un tramo donde no se sembró nada. Sin esa segunda mitad, un 1,2 no distingue «hay efecto» de «el método infla todo». 100 aserciones. |
| 11 | Permisos | **completo** | Dos rutas nuevas en la matriz, verificadas por HTTP: contador y admin 200, los otros seis 403. |
| 12 | Manual | **completo** | `ventas-estacionalidad-proyeccion.md`. |

---

## 14 · CRM completo

| § | Qué pedía | Estado | Qué falta / con qué se prueba |
|---|---|---|---|
| 0 | Relevamiento y reuso | **completo** | Tabla en la bitácora; no se creó segunda línea de tiempo, ni tabla de clientes, ni segundo punto de envío. |
| **1** | **Ficha 360 del cliente** (el dashboard del 12 extendido con oportunidades, tareas, indicadores y acciones rápidas) | **completo** *(2026-11-30)* | **Ficha del cliente › «Oportunidades e indicadores»**: los tres indicadores con su lectura y su supuesto, la propensión declarada como «de los parecidos, no de esta persona», las oportunidades abiertas con «ya lo contacté», las tareas con su responsable y una para crear, y las acciones rápidas (agendar, venderle, mensaje al equipo, registrar llamada o visita). Fila nueva en la matriz de acceso por rol: `crm.ver` → recepción y dirección 200, los otros seis 403. |
| 2 | Segmentos dinámicos | **completo** | Regla guardada (no lista), foto al aprobar, cliente unificado una sola vez. `verificar_crm_14.ts` (75). |
| 3 | Motor de oportunidades | **aceptado por decisión de Miguel** *(2026-12-01)* | Siete de los ocho detectores. **`capacidad_ociosa` no genera oportunidades por cliente** y así queda: una oportunidad nace de un cliente con un motivo, y un hueco en la agenda no es el motivo de nadie en particular. Sigue existiendo como sugerencia de la agenda, que es donde el hueco se resuelve. |
| 4 | Campañas | **completo** | Cuatro ojos como CHECK de la base, grupo de control determinista, medición por promedio por cliente, excluidos con su motivo. |
| 5 | Mensajería simulada, sin Converza | **completo** | Un único punto de envío; Converza no se conecta por decisión. |
| 6 | Indicadores por cliente | **completo** *(2026-11-30)* | Se muestran en la ficha 360, cada uno con su explicación: el valor proyectado con su supuesto debajo del número, el riesgo con los días sin venir contra su intervalo habitual, y la propensión con su salvedad. |
| 7 | Bandeja del día | **completo** | CRM › Hoy, con tareas y respuestas. Manual `crm-bandeja-del-dia.md`. |
| 8 | Permisos | **completo** | `crm.ver`; el médico queda afuera a propósito (el prompt no lo nombra). |

**Defecto real cerrado:** una promoción salía al dueño de una mascota que acababa de morir —
`puedeEnviar()` solo chequeaba la baja cuando se le pasaba un paciente, y una campaña va al cliente.

---

## 15a · Fidelización: retención

| § | Qué pedía | Estado | Qué falta / con qué se prueba |
|---|---|---|---|
| 1 | Reglas comunes | **completo** | Programas apagados por omisión; un solo punto de envío. `verificar_fidelizacion_15a.ts` (88). |
| 2 | Modelo de datos | **completo** | Migraciones 187 y 188, RLS forzada. |
| 3 | Recuperación de clientes en riesgo | **completo** | Secuencia con pasos, corte con motivo de lista y bloqueo por 12 meses. |
| 4 | Bienvenida de los 30 días | **completo** | Con su respuesta «peor» y la tarea urgente al médico tratante. |
| 5 | Cumpleaños, aniversario, etapa de vida | **completo** | — |
| 6 | Protocolo de fallecimiento | **completo** | Cancela todo lo pendiente y bloquea los avisos. |
| 7 | Encuesta posvisita (NPS) y reseñas | **completo** | Clasificación, enlace de reseñas para promotores. |
| 8 | Página pública de respuestas | **completo** | `/r/:tipo/:token`, con la marca de la clínica, un solo uso. |
| 8b | Calificación de cada visita | **completo** | — |
| **8c** | Voz del cliente, **con el cruce** contra ocupación real y ticket | **completo** *(2026-12-01)* | El cruce está, en **Reportes › Voz del cliente › «Lo que dicen los datos»**: espera contra la **ocupación real** de la agenda (reusa `capacidadPorFranja` del 13b), precio contra el **ticket promedio** del período anterior, y las quejas de un médico contra **su volumen de atenciones** —una queja cada diez atenciones es la línea entre patrón y volumen—. `apoya` tiene tres valores y el falso es el que más sirve: saber que la agenda **no** estuvo saturada ahorra la semana que alguien iba a pasar moviendo horarios. Un tema de una sola mención no se cruza. No llama al modelo: es aritmética sobre datos que ya existen. |
| 9 | Tablero de fidelización | **completo** *(2026-11-30, tarde)* | Está, con sus salvedades visibles, y **`costoBeneficios` ya se mide**: la §5 de la revisión de la tarde conectó la caja con `costoDeBeneficios`, que separa el **otorgado** —una promesa que puede vencer sin que el cliente vuelva— del **aplicado**, que es plata que la clínica resignó. El tablero muestra el aplicado por programa. `null` sigue significando «este programa no otorga beneficio», no cero. |
| 10 | Configuración | **completo** | Programas con sus parámetros. |
| 11 | Datos de demostración | **completo** | `npm run demo:fidelizacion`: clientes en cada paso, un recuperado, un cortado, un fallecimiento, encuestas y ~40 comentarios. |
| 12 | Manual | **completo** | `fidelizacion-retencion.md`. |

---

## 10b · Resultados, rentabilidad y simulador

| § | Qué pedía | Estado | Qué falta / con qué se prueba |
|---|---|---|---|
| 1 | Estado de resultados por línea | **completo** | Con reparto de gastos encendido/apagado y drill-down a los cargos. `verificar_resultados_10b.ts` (103). |
| 2 | Rentabilidad y márgenes | **completo** | Matriz volumen/margen con cortes por mediana, ABC, top y peores, exige los dos permisos. |
| 3 | Flujo de caja proyectado | **completo** | Con el índice estacional del 13b. **Acá vivía el defecto que devolvía cero** (estado `'cobrado'` inexistente), corregido durante el 15b. |
| 4 | Presupuesto contra real | **completo** | Carga por pantalla y semáforo. (El reparto **estacionalizado** del 13b sigue sin pantalla: ver 13b §6.) |
| 5 | IVA del período | **completo** | Confirmado contra la fuente oficial; la **proporcionalidad no se calcula**, declarado y deliberado. |
| 6 | Diagnósticos para el agente | **completo** | Consumidos por el 16b. |
| 7 | Simulador de escenarios | **completo** | Función pura, orden de palancas fijo, tornado, pregunta inversa, capacidad. Manuales `resultados-y-rentabilidad.md`, `flujo-presupuesto-y-iva.md`, `simulador-de-escenarios.md`. |

**Dato que falta, no defecto:** el sistema no guarda el saldo bancario, así que la posición de caja
arranca de un saldo escrito a mano. Decidir si entra un libro de tesorería es de Miguel.

---

## 16b · Asesor de gestión

| § | Qué pedía | Estado | Qué falta / con qué se prueba |
|---|---|---|---|
| 1 | Diagnósticos que el agente ejecuta, no inventa | **completo** | 36 herramientas, cada una a una función existente con su permiso. `verificar_asesor_16b.ts` (64). |
| 2 | Forma de cada recomendación | **completo** | Cinco partes; las cifras del modelo se verifican contra los datos (`cifrasNoVerificadas`). |
| 3 | Simulador | **completo** | Es el del 10b §7, llamado como herramienta. |
| 4 | Iniciativas y seguimiento | **completo** | 13 métricas, línea base congelada, medición al vencer. **`controles_agendados` devuelve `null`**: falta el vínculo recomendación→cita. |
| 5 | Resumen de la mañana y autonomía | **aceptado por decisión de Miguel** *(2026-12-01)* | Ocho reglas en código y el modelo solo ordena y redacta. Los dos pendientes se aceptan como están: la autonomía `cita` queda en el CHECK **esperando al 05** —proponer un hueco es su alcance, no el del asesor—, y el resumen por WhatsApp **no se conecta** mientras Converza esté fuera del alcance de la sesión. |
| 6 | Calidad | **completo** | Defensa de inyección probada con datos de clínica hostiles; el 16a sigue 55/55. |
| 7 | Preguntas predefinidas | **completo** | **30 de 30** desde la migración 194 (la 30 esperaba al 15b). Manuales `asesor-de-gestion.md` e `inventario-que-pedir-y-que-esta-parado.md`. |

---

## 15b · Paquetes prepagados y referidos

| § | Qué pedía | Estado | Qué falta / con qué se prueba |
|---|---|---|---|
| A1 | Plantillas con su economía y versionado | **completo** | Constructor con lista/ahorro/costo/margen, autorización bajo el mínimo, versión nueva al editar. `verificar_paquetes_y_referidos_15b.ts` (76). |
| A2 | Venta en caja y **desde la atención** | **completo** *(2026-12-01)* | En caja ya estaba. Desde la atención: acción **«Vender un paquete»** en la consulta, con las plantillas que la clínica habilitó para esto (`venderEnAtencion`), las **restricciones consultadas al backend** —la misma función que usa la caja, no un segundo criterio— y el motivo escrito en frases para leérselas al dueño con el animal delante. Es el momento en que más sentido tiene ofrecerlo, y antes había que mandar al cliente al mostrador. Detrás del permiso `paquetes.vender`. |
| A3 | Consumo automático | **completo** *(2026-11-30)* | En caja y **en la atención**: migración 197, el médico marca el ítem y el consumo pasa **en el cierre**, cuando el cargo existe —marcarlo no descuenta nada, porque una atención que se descarta no puede quitarle una sesión al cliente—. Verificado: §22 del verificador, y la sesión sale del paquete que vence antes. |
| A4 | Visibilidad (ficha, cabecera, agenda, caja, vendidos) | **completo** *(2026-12-01)* | Faltaba la agenda, y la causa era puntual: **`reservaDeLaCita` estaba construida y no tenía un solo lector**. La reserva se anunciaba al agendar, en un aviso que se va, y al día siguiente nadie podía contestar «¿esta cita me la cubre el paquete?» sin entrar a la ficha del cliente. Ahora el **panel de la cita** lo muestra con su frase —cuántas quedan, cuántas están reservadas, de qué total— y dice que la sesión vuelve al paquete si la cita se cancela. Endpoint propio y no columna del listado: son cuatro joins por cita y una semana trae más de cien. |
| A5 | Operaciones con motivo | **completo** *(2026-12-01)* | Las seis desde la pantalla. **Transferir** con el buscador tolerante del sistema —nombre, cédula, teléfono o mascota—, excluyendo al dueño actual, y el botón **no existe** cuando la plantilla no lo permite, en vez de existir y contestar que no se puede. **Corregir el saldo** con el componente y cuántas usó en realidad, diciendo que no borra el consumo sino que deja un asiento con el antes, el después y el motivo. El detalle del paquete pasó a traer sus saldos por componente (`saldosDe`), que es lo que faltaba para poder operar desde ahí. |
| A6 | Avisos | **completo** | Los cuatro, uno por paquete, respetando duelo y fallecimiento. |
| A7 | Contabilidad y finanzas | **completo** | Pasivo, ingreso reconocido y rentabilidad por plantilla con su tasa de consumo; identidad cobrado − pasivo = reconocido. |
| B1 | Configuración del programa | **completo** | Con el tope de descuento de la clínica rigiendo acá. |
| B2 | Código y enlace público | **completo** | Código derivado del id (estable), página `/r/referido/:codigo` sin sesión, que no escribe nada. |
| B3 | Registro del referido | **completo** | Cinco rechazos con su motivo. |
| B4 | Otorgamiento del beneficio | **completo** | Al calificar, los dos beneficios; el crédito como `vta_anticipos` que la caja ya sabe aplicar. |
| B5 | Reportes | **completo** | Conversión, costo otorgado contra usado, ingreso generado, alertas de abuso y embajadores. |
| D-E | Demostración y manual | **completo** | `npm run demo:paquetes` (3 plantillas, 5 estados, crédito usado en caja, 2 premiados + 1 pendiente); `paquetes-prepagados.md` y `referidos.md`. |

**Pendiente del propio prompt (§G):** el momento de facturación queda configurable y **marcado para
validar con el contador**.

---

## Lo que esta matriz deja como trabajo, en orden de lo que más duele

1. **La ficha 360 del CRM (14 §1 y §6)** — es la pantalla que el prompt pone primero y hoy no
   existe; el backend está listo y sin consumidor. Es media jornada de frontend.
2. **El calendario de eventos del 13b (§3.1)** — sin pantalla, una clínica no puede cargar su
   propia remodelación, y los índices por evento quedan con la semilla.
3. **El consumo y la venta de paquetes desde la atención (15b A2-A3)** — hoy el médico no puede
   usar el paquete sin pasar por caja.
4. **El cruce de la §8c del 15a** — ya tiene sus dos piezas.
5. **La estacionalidad en el inventario y en la agenda (13b §6)** — hoy solo la ve quien le
   pregunta al asesor.
6. **Las tres métricas que viajan en `null` a propósito** —`costoBeneficios`,
   `controles_agendados`, `sobreTopePct`— cada una esperando un dato que el sistema todavía no
   registra.
7. **La pasada visual de todo**, que es la única verificación que este entorno no puede dar.

---

## 18 · Chat interno del equipo

| § | Qué pedía | Estado | Qué falta / con qué se prueba |
|---|---|---|---|
| 1 | Conversaciones: directa, grupo y canal, con su privacidad | **completo** | El canal se sincroniza con el personal activo; el administrador NO entra a un hilo ajeno. `verificar_chat_18.ts` (46). |
| 2 | Mensajes: texto, adjuntos, menciones, contexto ligado, rápidos, editar y eliminar | **completo** | Adjuntos con su propia RLS (migración 196, la más estricta de las tres de `archivos`); el contexto resuelve con los permisos de quien lee. |
| **3** | Interfaz: ícono con contador, panel lateral, `/chat`, silenciar, tiempo real, avisos | **aceptado por decisión de Miguel** *(2026-12-01)* | Todo lo visual está, y desde el 2026-12-01 también el **aviso sonoro** con preferencia por persona. El **push** no se construye: queda para la app del cliente (17). La **medición con 10 usuarios** no se hace en este entorno —hace falta gente usando el chat, no un verificador—. |
| 4 | Integración con la atención y la caja | **completo** | «Avisarle al médico» desde Inicio con el enlace; `atencion.cargar_items` apagado por omisión; **receta transcrita que bloquea el cierre** hasta que el médico confirma. |
| 5 | Retención y auditoría | **completo** | Política `chat.retencion_dias` creada sin plazo (0 = se conservan), y el contenido de los mensajes **no** se copia a la auditoría. |

---

## Ajustes de la revisión del 30/11 (mañana) · `docs/prompts/vetline-clinic-ajustes-2026-11-30.md`

| § | Qué pedía | Estado | Qué falta / con qué se prueba |
|---|---|---|---|
| 1 | Predisposiciones raciales: solo la sección del documento, acortada y plegable | **completo** | Golden Retriever 2537 → 533 caracteres; `soloPredisposiciones()` corta en el rótulo siguiente y distingue «no hay sección» de «la sección no tiene predisposiciones». `TextoMarkdown` extraído a un solo lugar. |
| 2 | Tarjetas de indicadores sin texto cortado; ficha del propietario más ancha; identificación editable | **completo** | `min-w-0` en la etiqueta (la causa real del corte), modal a `max-w-5xl`, y `PATCH /propietarios` valida el formato del país, detecta duplicados nombrando al otro cliente y pide confirmación cuando ya hay comprobantes emitidos. |
| 3 | CABYS completo en el selector, detalle de 200, moneda y tipo de cambio en el XML | **completo** | `ListaFlotante` (portal, se abre hacia arriba si no cabe) resuelve el recorte —que era `overflow`, no `z-index`—; `verificar_emision_facturacion` §8b emite en USD y afirma `<CodigoMoneda>USD</CodigoMoneda>` y `<TipoCambio>515.75000</TipoCambio>`. |
| 4 | Catálogos: bodegas, insumos por servicio, catálogo de razas único | **completo** | **El prompt se equivocaba en dos de tres**: bodegas e insumos ya existían (faltaban sede/responsable y la pantalla), y el catálogo de razas ya era uno. El defecto real eran **cuatro lectores de la columna de texto vieja** —dictado, PDF de receta, consentimiento y segmento del CRM—. `verificar_raza_unica.ts` (5) y las tres reglas de bodega en `verificar_inventario_movimientos.ts` (15). |
| 5 | Propietarios: filtros sobre el motor de segmentos, guardar como segmento, exportar | **completo** | Cuatro condiciones nuevas del motor del 14 + `predicado()`; el riesgo sale de `sqlNivelDeRiesgo`, una sola cuenta para los tres consumidores. `verificar_fichero_clientes.ts` (20), con la igualdad fichero = `evaluar()` como aserción central. |
| 6 | Caja: servicios y paquetes en el buscador, líneas editables, total abajo, cobro en modal | **completo** | **Defecto de fondo cerrado**: `precioUnitario` se aceptaba sin control mientras el descuento tenía tope, motivo y código. Ahora bajar el precio ES un descuento. `verificar_lineas_en_caja.ts` (23), que prueba el precio de cuatro formas. |
| — | Entrega: tests, capturas, manuales, un commit por sección | **parcial** | Los siete tests pedidos existen y están en verde; los cuatro manuales actualizados (`caja-arqueo-vales-y-datafono`, `comprobantes-electronicos`, `catalogos-y-clasificacion`, `clientes-datos-y-contacto`); un commit por sección. **Faltan las capturas de pantalla**: este entorno no abre un navegador, y es el mismo pendiente que arrastra toda la noche. |

**Defecto previo encontrado y abierto:** **D-008** — `verificar_ventas_caja` se corta en su sección
13; comprobado previo con `git stash -u`.
