---
id: cumplimiento
titulo: Catálogos, cumplimiento y auditoría
icono: cumplimiento
resumen: Las listas que alimentan todo el sistema, los permisos que exige la ley y el registro de quién hizo qué.
bajada: Un solo lugar para los catálogos, el tablero de permisos y vencimientos, el calendario de eventos del país y la auditoría.
origen: sistema
modulo: expediente
---

## Para qué sirve

**Administración › Catálogos y cumplimiento** junta cuatro cosas que no tienen mucho que ver
entre sí salvo en una: son de la clínica entera y se tocan poco.

| Pestaña | Qué hay |
|---|---|
| **Catálogos** | Las listas que alimentan al resto: familias, marcas, motivos de consulta, vías de administración… |
| **Calendario de eventos** | Feriados, temporadas y días de pago, para que la [estacionalidad](cap:estacionalidad) no se confunda |
| **Cumplimiento** | Los permisos y pólizas que exige la ley, con su vencimiento |
| **Auditoría** | Quién hizo qué |
| **Procedimientos** | Los manuales internos de la clínica |

Las otras dos pestañas —**Personal y turnos** y **Comisiones**— están en
[Personal, roles, turnos y comisiones](cap:personal).

**Quién lo usa.** Quien administra la clínica. Cada pestaña tiene su propio permiso.

## Antes de empezar

:::antes
- Nada para los catálogos: vienen con valores iniciales.
- Para **cumplimiento**, los documentos de la clínica a mano: número, vencimiento y responsable.
- Para el **calendario**, saber qué días cerró de verdad la clínica.
:::

## Catálogos

{{captura admin-catalogos | **Catálogos**: todos en un lugar, y los que ya tienen pantalla propia, enlazados.}}

{{partes
1. **La regla de la pantalla**, escrita arriba.
2. Un catálogo **que se edita acá**: **Abrir**.
3. Un catálogo **que vive en su módulo**: **Ir a su módulo**.
}}

:::importante
La regla que organiza toda la pantalla, tal como está escrita:

> «Un solo lugar para encontrarlos todos. Los que ya tienen su pantalla en su módulo **se enlazan
> desde acá y no se copian**: **dos lugares donde editar lo mismo es cómo una clínica termina con
> dos listas distintas de bodegas**.»
:::

Entonces hay dos clases de tarjeta: **Abrir** —se edita acá mismo— e **Ir a su módulo** —se edita
donde vive—.

Están agrupados por tema:

| Grupo | Algunos de los catálogos |
|---|---|
| **Inventario** | Familias y subfamilias, marcas, ubicaciones físicas, unidades de medida · y enlaces a bodegas, servicios, insumos por servicio, motivos de movimiento y categorías de gasto |
| **Veterinaria** | Motivos de consulta, tipos de corte, carácter, mantos y pelaje, hábitat, tipo de alimentación, motivos de baja · y enlaces a especies y razas y a protocolos de vacunación |
| **Recetas** | Vías de administración, frecuencias, duraciones, unidades de dosis |
| **Clientes** | Tipos de cliente, zonas · y «cómo nos conoció» |
| **Agenda** | Enlaces a tipos de cita, salas, categorías de equipo, feriados y bloqueos |
| **Documentos** | Plantillas de documentos clínicos · y enlaces a plantillas de atención y de mensajes |

:::importante
Dos catálogos **no son de la clínica**:

- **Especies y razas** es «el catálogo de la plataforma, **compartido por todas las clínicas**».
- Las **unidades de medida de Hacienda** «no se editan: son suyas y están en el catálogo
  oficial».
:::

## Calendario de eventos

{{captura admin-eventos | **Calendario de eventos**: los feriados del país y los de la clínica.}}

Para qué está, en una frase de la pantalla:

> «Lo que pasó en la clínica y en el país, **para que el cálculo de estacionalidad no confunda un
> cierre por remodelación con un mayo flojo**.»

Los **feriados de Costa Rica vienen cargados**. Lo que agrega la clínica es lo suyo: «una
remodelación, un cierre por vacaciones, una campaña, una feria del barrio. **Lo que haya movido la
demanda de esos días**».

### Los que hay que confirmar

:::importante
Arriba aparece **«N evento(s) de este año están por revisar»**, y son los que **cambian de fecha
cada año**: Semana Santa se calcula por fórmula, las vacaciones escolares las fija el Ministerio,
y varios feriados «pueden estar trasladados al lunes más cercano» por la ley 9875.

Cada uno dice por qué hay que revisarlo —«Confirme el día que la clínica cerró»— y se arregla con
**Ajustar las fechas**.
:::

### Tipos de evento, y el detalle que importa

| Tipo | Ejemplo |
|---|---|
| **Feriado** | Año Nuevo, Independencia |
| **Temporada** | Época lluviosa, Navidad y fin de año |
| **Día de pago** | Pago del aguinaldo, del 1 al 20 de diciembre |
| **De la clínica** | Lo que agregue usted |

Y una casilla que cambia el cálculo:

> **La clínica estuvo cerrada esos días** — «no es lo mismo que vender poco: **con la clínica
> cerrada no había nada que vender, y el cálculo lo trata distinto**».

## Cumplimiento

{{captura admin-cumplimiento | **Cumplimiento**: los permisos sugeridos y el libro de controlados.}}

{{partes
1. **La advertencia**: la lista viene sugerida, no confirmada.
2. **Un permiso** con su ente emisor, su número, su vencimiento y su responsable.
3. **El libro de medicamentos controlados**, que se arma solo.
}}

Un tablero de los permisos y las pólizas de la clínica: **certificado veterinario de operación**
(SENASA), **permiso sanitario de funcionamiento** (Ministerio de Salud), **patente municipal**,
**regencia veterinaria** (Colegio de Médicos Veterinarios), **póliza de riesgos del trabajo**
(INS), **contrato con gestor de desechos bioinfecciosos**, **revisión del equipo de rayos X** y
**calibración de equipos de laboratorio**.

:::importante
La advertencia que encabeza la pestaña, y que conviene tomar en serio:

> «La lista de permisos **viene sugerida, no confirmada**: **no se presenta como obligación legal
> lo que nadie verificó contra la fuente oficial**. Confirme cuáles le aplican a su clínica y
> desactive los demás.»

El sistema le ahorra la lista en blanco, **sin decirle que eso es lo que la ley le exige**. Lo que
le aplica a su clínica lo confirma usted —o su abogado—.
:::

Cada fila se completa con **Editar**: el número del documento, su vencimiento y quién responde.

### El libro de medicamentos controlados

Abajo, el mismo libro que vive en [Medicamentos controlados](cap:controlados), con sus saldos por
[[lote]] y cada movimiento con su motivo, su cantidad, su paciente y quién lo indicó.

> «**Se arma con los movimientos de inventario: no hay un segundo registro que pueda no
> coincidir.**»

## Auditoría

{{captura admin-auditoria | **Auditoría**: cuándo, quién, módulo, qué pasó, sobre qué y el cambio.}}

Para qué está, según la pantalla: «Lo que pasó en el sistema, de todas las fuentes: anulaciones y
descuentos autorizados, cambios de política y de precio, ajustes de inventario, fusiones de
clientes, cambios de roles y exportaciones».

Se filtra por **Desde / Hasta** y por **Qué pasó**, y se **Exporta** a una hoja de cálculo. Las
columnas: **Cuándo**, **Quién**, **Módulo**, **Qué pasó**, **Sobre** y **Cambio** —con el valor
anterior y el nuevo cuando los hay—.

:::importante
**Hoy la columna «Qué pasó» trae direcciones internas del sistema** —`POST /api/asesor/preguntar`,
`PUT /api/citas/agenda/preferencias`— en vez de nombres de acciones, y el desplegable del filtro
ofrece esas mismas cadenas. Entre ellas aparece el **latido** de una atención abierta, que no es
una acción de nadie: es el aviso automático que manda la pantalla mientras está abierta.

Mientras tanto, **lo que sí sirve es filtrar por fecha y buscar por persona**, o **Exportar** y
revisar la hoja. Los eventos con nombre propio —un módulo habilitado, un administrador que abrió
el caso de otro médico— se leen bien.
:::

:::consejo
**El contenido de los mensajes del [chat](cap:chat) no se copia a la auditoría.** Quedan las
acciones administrativas —crear o borrar un grupo, cambiar participantes—, no lo que se dijo.
:::

## Procedimientos

«Los manuales de la clínica: limpieza del quirófano, emergencias, [[cierre de caja]], manejo de
controlados.» Se cargan con **Agregar un procedimiento**.

:::consejo
«**El agente de ayuda los va a poder citar.**» Un procedimiento cargado acá deja de ser un papel
en una carpeta: pasa a ser algo que el sistema puede contestarle a quien pregunte.
:::

## Errores y mensajes frecuentes

| El mensaje | Por qué aparece | Cómo se resuelve |
|---|---|---|
| «sugerido por el sistema» en un permiso | Nadie confirmó que le aplique | Confírmelo o desactívelo |
| «— sin cargar —» en un permiso | Falta el número o el vencimiento | **Editar** |
| «N evento(s) de este año están por revisar» | Son los que cambian de fecha cada año | **Ajustar las fechas** |
| «Ir a su módulo» en vez de editar acá | Ese catálogo vive en su módulo | Es a propósito: evita dos listas distintas |
| «Las de Hacienda no se editan» | Son del catálogo oficial | No es un error |
| La auditoría muestra `POST /api/…` | La columna trae la dirección interna | Filtre por fecha y persona, o **Exporte** |
| «Todavía no hay procedimientos cargados» | Nadie cargó ninguno | **Agregar un procedimiento** |

## Preguntas frecuentes

**¿La lista de permisos es la que exige la ley?**
No, y el sistema lo dice: **viene sugerida, no confirmada**. Confirme la suya.

**¿Puedo agregar un permiso que no está?**
Sí, y desactivar los que no le aplican.

**¿Por qué algunos catálogos no se editan acá?**
Porque viven en su módulo. Editarlos en dos lugares es como una clínica termina con dos listas de
bodegas.

**¿Puedo cambiar una raza?**
No: especies y razas son de la plataforma, compartidas por todas las clínicas.

**Cerramos una semana por remodelación.**
Cárguelo como **evento de la clínica** y marque **la clínica estuvo cerrada**: el cálculo de
estacionalidad lo trata distinto que una semana floja.

**¿La auditoría guarda lo que escribimos en el chat?**
No. Solo las acciones administrativas.

**¿Se puede borrar algo de la auditoría?**
No.

:::sedes
Los catálogos y el calendario de eventos son **de la clínica**. Los **permisos de cumplimiento** y
el **libro de controlados** son **de cada sede**: es lo que se inspecciona en el local. Ver
[Varias sucursales](cap:sucursales).
:::

## Relacionado

- [Configuración de la clínica](cap:configuracion)
- [Personal, roles, turnos y comisiones](cap:personal)
- [Medicamentos controlados](cap:controlados)
- [Ventas y estacionalidad](cap:estacionalidad)
- [Inventario](cap:inventario)
- [Puesta en marcha](cap:puesta-en-marcha)
