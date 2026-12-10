# El menú lateral: relevamiento y propuesta

**Fecha:** 2026-12-09 · **Estado:** propuesta, **nada cambiado todavía** · **Decide:** Miguel

Pedido: el menú creció mucho y tiene opciones que se superponen. Esto es, primero, lo que hay hoy
—cada opción con su ruta, lo que hace, quién la ve y con qué se superpone— y después una propuesta
de menú agrupado.

**No se tocó ni una línea del menú.** Cuando Miguel apruebe, el cambio se despliega junto con el
manual actualizado y un aviso de novedades que diga dónde quedó cada opción.

---

## 1. Lo que hay hoy, en números

| | |
|---|---|
| Opciones de primer nivel | **33**, en 5 grupos |
| El grupo más largo | «Administración», con **14** |
| Grupos plegables | sí, y el pliegue se recuerda por navegador |
| Pantallas que el menú **no nombra** | **11** (viven como pestañas y por URL vieja que redirige) |

Cuántas ve cada rol, con todos los módulos encendidos —contado contra `rol_permisos`, no estimado—:

| Rol | Opciones que ve |
|---|---|
| `admin_clinica` | **32** de 33 (todas menos «Área de trabajo», que es del médico) |
| `medico` | 17 |
| `farmacia` | 14 |
| `caja` | 13 |
| `contador` | 13 |
| `recepcion` | 12 |
| `asistente` | 9 |
| `estetica` | 8 |

Treinta y dos opciones a la vez es el problema, y es el caso de Miguel y el de la dueña de la
clínica.

La fuente es `frontend/src/components/AppShell.tsx` (`GRUPOS`), y los roles salen de la tabla
`rol_permisos` de la base, no de una lista escrita a mano.

Dos cosas a tener presentes al leer:

* **el permiso no es solo decoración**: una opción sin el permiso de su pantalla no se dibuja, y
  además cada ruta del backend lo vuelve a exigir;
* **el módulo manda**: `ventas`, `inventario`, `facturacion`, `crm`, `finanzas`, `app_cliente` y
  `expediente` se habilitan por clínica (`tenant_modulos`). En una clínica de Vetline Ai sin
  Vetline Clinic, buena parte de este menú no existe.

---

## 2. Relevamiento: las 33 opciones

Los roles son los que **ven** la opción. Donde dice «los 8», son los ocho roles de clínica:
`admin_clinica`, `medico`, `recepcion`, `caja`, `farmacia`, `asistente`, `estetica`, `contador`.

### Grupo sin título (2)

| Opción | Ruta | Qué hace | Quién la ve | Se superpone con |
|---|---|---|---|---|
| Inicio | `/inicio` | El tablero del día: lo de hoy, avisos, atendidos hoy, el asesor | todos | — |
| Chat del equipo | `/chat` | Mensajería interna, con contador de no leídos | todos | el ícono de chat de la barra superior, que abre el mismo panel (a propósito) |

### Grupo «Clínica» (3)

| Opción | Ruta | Qué hace | Quién la ve | Se superpone con |
|---|---|---|---|---|
| Agenda | `/agenda` | Calendario, lista de espera, horarios, salas; contador de citas de hoy | admin, asistente, caja, estética, médico, recepción | — |
| Pacientes | `/pacientes` | El fichero de mascotas y la ficha clínica | admin, asistente, caja, estética, farmacia, médico, recepción | — |
| Propietarios | `/admin/propietarios` | El fichero de clientes y su ficha | los mismos que Pacientes | **CRM**: los dos listan clientes y los dos abren la misma ficha |

### Grupo «Comercial» (9)

| Opción | Ruta | Qué hace | Quién la ve | Se superpone con |
|---|---|---|---|---|
| Caja | `/ventas` | Caja del día, cobro, cuentas, presupuestos, encargos, cuenta corriente | admin, caja, contador, farmacia, médico, recepción | — |
| CRM | `/crm` | Bandeja del día, oportunidades, segmentos, campañas, por recuperar | admin, recepción | **Propietarios** y **Fidelización** |
| App del cliente | `/crm/app-cliente` | Lo que ve el dueño en su app: banners, patrocinios, informes | admin | — |
| Facturación electrónica | `/facturacion` | Emitir, comprobantes, emisor, perfiles, contingencia | admin, caja, contador, farmacia, médico | — |
| Facturas de proveedores | `/facturacion/recibidos` | Lo recibido de Hacienda | los mismos | es una pestaña de la misma pantalla, puesta aparte en el menú |
| Inventario | `/inventario` | Catálogo, existencias, movimientos, kárdex, compras, conteos, precios | admin, asistente, caja, contador, farmacia, médico | — |
| Medicamentos controlados | `/inventario/controlados` | El libro de control y el resguardo | admin, farmacia, médico | es una sección de Inventario, puesta aparte por ser documento legal |
| Finanzas | `/finanzas` | Cuentas por pagar, gastos, por cobrar, cierre del día, para el contador | admin, contador | **Caja** (el cierre), **Resultados** |
| Resultados y rentabilidad | `/finanzas/gestion` | Estado de resultados, margen por línea, simulador | admin, contador | **Finanzas**, **Reportes**, **Análisis** |

### Grupo «Inteligencia» (5)

| Opción | Ruta | Qué hace | Quién la ve | Se superpone con |
|---|---|---|---|---|
| Asesor de gestión | *panel* | Abre el panel que responde preguntas sobre la pantalla | admin | el atajo `d`, la paleta y el botón de la barra superior |
| Casos clínicos | `/admin/casos` | Los casos de Vetline Ai, con contador de pendientes | admin | **Casos sin actividad**, **Área de trabajo** |
| Casos sin actividad | `/admin/casos-sin-actividad` | Los casos parados | admin | es un filtro de «Casos clínicos» |
| Agentes IA | `/admin/agentes` | Agentes, su asignación y su base de conocimiento | admin | — |
| Área de trabajo | `/workspace` | Donde el médico trabaja sus casos de IA | solo `medico` | **Casos clínicos**, visto desde el otro lado |

### Grupo «Administración» (14)

| Opción | Ruta | Qué hace | Quién la ve | Se superpone con |
|---|---|---|---|---|
| Reportes | `/reportes` | Catálogo de reportes, dashboards de clínica y de médicos, reportes básicos | admin, contador, médico | **Análisis**, **Ventas y estacionalidad**, **Resultados** |
| Iniciativas | `/admin/iniciativas` | Las iniciativas del asesor con su resultado medido | admin | **Asesor**, **Análisis** |
| Fidelización | `/admin/fidelizacion` | Retención, paquetes, referidos, encuestas | admin, recepción | **CRM** |
| Ventas y estacionalidad | `/reportes/ventas-estacionalidad` | Tendencia, estacionalidad, proyección | admin, contador | **Reportes** (es una ruta hija suya), **Análisis** |
| Análisis | `/reportes/analisis` | Correlaciones y salud del negocio | admin | **Reportes** (ruta hija), **Resultados**, **Ventas y estacionalidad** |
| Personas | `/admin/personas` | Personal, invitaciones, roles y permisos | **los 8** (ver es de todos; invitar y cambiar roles, no) | — |
| Clínica | `/admin/clinica` | Datos, apariencia, agenda, salas, notificaciones, políticas | admin | **Catálogos y cumplimiento** |
| Catálogos y cumplimiento | `/admin/administracion` | Catálogos, eventos, personal y turnos, comisiones, cumplimiento, auditoría, procedimientos | quien tenga **alguno** de 7 permisos | **Clínica**, **Personas** (personal y turnos) |
| Envíos a clientes | `/admin/envios` | El registro único de lo que se le mandó a cada cliente, y su purga | admin, asistente, caja, estética, farmacia, médico, recepción | **Migración y envíos**, por el nombre |
| Calidad de datos | `/admin/calidad-datos` | Duplicados, productos sin clasificar, fichas por completar, colas de la migración | los mismos que Envíos | **Migración y envíos**, **Importar ventas** |
| Importar ventas de Digital Vet | `/admin/importar-ventas` | Cargar el archivo de ventas del sistema viejo | admin, caja, contador, farmacia, médico, recepción | **Calidad de datos**, **Migración** |
| Migración y envíos | `/admin/migracion` | Estado de la migración y el **interruptor de los envíos** | admin | el nombre dice dos cosas y ninguna es «estado»; se cruza con **Envíos** y con **Calidad de datos** |
| Plan y suscripción | `/admin/plan` | Plan, consumo de IA, facturación de la suscripción, medio de pago | admin | — |
| Estado de Vetline Clinic | `/clinic` | Qué módulos están encendidos en esta clínica | admin, con módulo `expediente` | **Plan y suscripción** |

### Y el bloque de abajo, que no es navegación

Debajo de todo, separado por una línea: el rol, «Sesión activa», **«Al entrar, ir a»**, el aviso
sonoro del chat, **Mi calendario**, **Cambiar contraseña**, el tema claro/oscuro y **Cerrar
sesión**. Son ocho controles de la *persona*, no de la clínica, ocupando el lugar donde debería
haber navegación. Ya está pedido aparte: pasan al menú de usuario de arriba a la derecha.

---

## 3. Las superposiciones, ordenadas por cuánto estorban

### 3.1 Cinco opciones para «mirar números» (la peor)

**Reportes**, **Análisis**, **Ventas y estacionalidad**, **Finanzas** y **Resultados y
rentabilidad**. Dos de ellas —Análisis y Ventas y estacionalidad— **son rutas hijas de Reportes**
(`/reportes/analisis`, `/reportes/ventas-estacionalidad`): el menú las saca a primer nivel, así que
la misma pantalla se alcanza desde dos lugares con dos nombres. Y «Resultados y rentabilidad» es
una ruta hija de Finanzas.

Quien quiere saber cómo va la clínica tiene cinco puertas y ninguna dice «la plata está acá».

### 3.2 Tres opciones para «los datos viejos»

**Calidad de datos**, **Importar ventas de Digital Vet** y **Migración y envíos**. La tercera,
además, se llama como la cuarta cosa distinta: **Envíos a clientes**. Dos opciones del mismo menú
que dicen «envíos» y hacen cosas que no tienen nada que ver —una es el registro de lo que se mandó,
la otra el interruptor que lo enciende—.

### 3.3 Tres opciones para «los clientes»

**Propietarios**, **CRM** y **Fidelización**. Las tres trabajan sobre la misma persona y las tres
abren la misma ficha.

### 3.4 Dos opciones para «los casos de IA», más una tercera desde el otro lado

**Casos clínicos**, **Casos sin actividad** (que es un filtro del primero) y **Área de trabajo**.

### 3.5 Dos opciones para «cómo trabaja esta clínica»

**Clínica** y **Catálogos y cumplimiento**, con «Personal y turnos» adentro de la segunda mientras
**Personas** está aparte.

### 3.6 Una pestaña ascendida a opción

**Facturas de proveedores** es la pestaña «Recibidos» de Facturación electrónica.

---

## 4. Las 11 pantallas que el menú no nombra

No es un defecto: son pestañas y URL viejas que redirigen, y están así a propósito desde el punto 6
del 27 de noviembre. Se listan porque **la propuesta no puede dejarlas sin camino**.

| Ruta | Dónde vive hoy |
|---|---|
| `/admin/roles` | → pestaña «Roles» de Personas |
| `/admin/medicos` | → pestaña «Invitaciones» de Personas |
| `/admin/politicas` | → pestaña «Políticas» de Clínica |
| `/admin/configuracion-agenda` | → pestaña «Agenda» de Clínica |
| `/admin/notificaciones` | → pestaña «Notificaciones» de Clínica |
| `/admin/salas-y-equipos` | → pestaña «Salas y equipos» de Clínica |
| `/admin/duplicados` | → pestaña «Duplicados» de Calidad de datos |
| `/admin/facturacion` | → pestaña «Facturación» de Plan |
| `/admin/plan-consumo` | → pestaña «Plan» de Plan |
| `/admin/reporte-atenciones` | enlace desde el catálogo de Reportes |
| `/mi-perfil`, `/legal` | enlaces del bloque de abajo y del pie |

---

## 5. Propuesta

Siete grupos, **ninguno de más de seis opciones**, y los cinco «miradores de números» detrás de una
sola puerta. Entre paréntesis, lo que cambia de nombre o de lugar.

```
Recientes                      (arriba, solo fichas — ya hecho el 9/12)

Inicio
Chat del equipo

CLÍNICA
  Agenda
  Pacientes
  Clientes                     (era «Propietarios»)
  Atenciones                   (NUEVA pantalla, ya pedida: la lista de atenciones)

VENTAS
  Caja
  Inventario
  Controlados
  Facturación electrónica      (con «Recibidos» adentro, como pestaña)

CLIENTES
  CRM
  Fidelización
  App del cliente

ANÁLISIS
  Reportes                     (con Análisis y Estacionalidad como pestañas suyas)
  Finanzas                     (con Resultados y rentabilidad como pestaña suya)
  Asesor de gestión
  Iniciativas

VETLINE AI
  Casos                        (fusiona «Casos clínicos» y «Casos sin actividad»)
  Agentes IA
  Área de trabajo              (solo médicos)

CONFIGURACIÓN
  Personas
  Clínica
  Catálogos y cumplimiento
  Envíos a clientes
  Plan y suscripción
  Estado de los módulos        (era «Estado de Vetline Clinic»)

DATOS
  Calidad de datos             (con las colas de migración adentro)
  Importar y migrar            (fusiona «Importar ventas» y «Migración y envíos»)
```

**De 33 opciones de primer nivel a 28**, y de un grupo de 14 a siete grupos de 2 a 6. Y de esas 28,
una —«Atenciones»— es una pantalla nueva que hoy no existe: de las de hoy quedan **27**, porque seis
pasan a ser pestaña o filtro de otra (Facturas de proveedores, Análisis, Ventas y estacionalidad,
Resultados y rentabilidad, Casos sin actividad, Migración y envíos).

Lo que baja de verdad no es la cuenta: es la cantidad de decisiones. Para «ver cómo va la clínica»
hoy hay que elegir entre cinco opciones de dos grupos distintos; en la propuesta se entra a
**Análisis** y se elige una pestaña con el nombre delante. Para un administrador, el menú pasa de
32 opciones visibles a la vez a 27.

### Qué pasa con cada opción de hoy

| Hoy | En la propuesta |
|---|---|
| Inicio, Chat del equipo | igual, arriba |
| Agenda, Pacientes | igual, en Clínica |
| Propietarios | **Clientes**, en Clínica |
| — | **Atenciones**, nueva, en Clínica |
| Caja, Inventario | igual, en Ventas |
| Medicamentos controlados | **Controlados**, en Ventas |
| Facturación electrónica | igual, en Ventas |
| Facturas de proveedores | **pestaña** de Facturación electrónica |
| CRM, Fidelización, App del cliente | juntas en **Clientes** |
| Reportes | en Análisis, y absorbe las dos de abajo |
| Análisis | **pestaña** de Reportes |
| Ventas y estacionalidad | **pestaña** de Reportes |
| Finanzas | en Análisis |
| Resultados y rentabilidad | **pestaña** de Finanzas |
| Asesor de gestión, Iniciativas | en Análisis |
| Casos clínicos + Casos sin actividad | una sola, **Casos**, con filtro |
| Agentes IA, Área de trabajo | en Vetline Ai |
| Personas, Clínica, Catálogos y cumplimiento | en Configuración |
| Envíos a clientes, Plan y suscripción | en Configuración |
| Estado de Vetline Clinic | **Estado de los módulos**, en Configuración |
| Calidad de datos | en Datos |
| Importar ventas + Migración y envíos | una sola, **Importar y migrar**, en Datos |

**Nada se pierde.** Las cuatro que desaparecen del primer nivel pasan a ser pestaña o filtro de
otra, y las 11 pantallas sin nombre en el menú siguen llegando por donde llegan hoy.

### Tres decisiones que hay que tomar, no las tomo yo

1. **¿«Vetline Ai» se llama así en el menú?** Es el nombre del producto y es exacto, pero el resto
   del menú habla de tareas («Ventas», «Clientes») y no de productos. La alternativa es
   **«Asistencia clínica»**.
2. **¿«Atenciones» va en Clínica o es una pestaña de Pacientes?** La pantalla está pedida y todavía
   no existe; conviene decidirlo antes de construirla.
3. **¿«Envíos a clientes» es Configuración o Clientes?** Es un registro que se consulta más que
   configurarse. Lo puse en Configuración por cercanía con las políticas de envío.

### Lo que la propuesta NO cambia

* El pliegue por grupo, que ya existe y se recuerda.
* El filtro por permiso y por módulo: cada opción sigue apareciendo solo para quien puede entrar.
* La barra colapsada a 56 px.
* Las URL. **Ninguna ruta cambia**, así que ningún enlace guardado, correo o manual se rompe. Lo
  único que cambia es dónde se hace clic.

---

## 6. Si Miguel aprueba

Va en un solo despliegue, con tres cosas juntas:

1. el menú nuevo;
2. las páginas del manual de las pantallas que cambian de lugar, y la ayuda contextual (tecla `A`);
3. el aviso de **Novedades** al entrar, con una línea por grupo que diga dónde quedó cada opción
   —«Reportes, Análisis y Estacionalidad ahora están juntos en Análisis»—.

Y un verificador que recorra `GRUPOS` contra las rutas de `App.tsx` y falle si alguna pantalla de
clínica queda sin camino desde el menú o desde una pestaña.
