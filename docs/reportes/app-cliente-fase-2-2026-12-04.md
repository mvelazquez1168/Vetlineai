# App del cliente — fase 2: después de la visita

**Rama** `app-cliente/fase-1` (worktree `vetplatform-app-cliente`), sobre `488f22e`.
**Prompt** `docs/prompts/vetline-clinic-app-cliente-fase-2-despues-de-la-visita.md`.
**No se desplegó nada.**

| | |
|---|---|
| Commits de la fase | 9 (`d5794f8` … `fa03238`) |
| Migración | `239_app_cliente_fase2.sql` |
| Pantallas del cliente | 6 Informe, 7 Visitas, 8 Receta y dosis, 9 Seguimiento, 10 Resultados, 11 Evolución, 12 Documentos |
| Pantalla de la clínica | «Para la app del cliente», en el expediente y en la atención |
| Verificador | `verificar_app_cliente_fase2.ts` — **72 aserciones, todas en verde**, en `antes-del-despliegue` |
| Verificador extra | `verificar_permisos_declarados.ts` — **294 usos, 72 códigos, todos existen** |
| Cadena completa | 33 verificadores, sin fallos |
| `npm run build` | construye las dos entradas (`index.html` y `app-cliente.html`) |
| Pasada visual | sí, en Chrome headless a 390 px, con el cliente de prueba y con una médica de prueba |

---

## 1. Qué quedó construido

### La decisión que ordena todo: una tabla de publicaciones

Nada del expediente llega al cliente por existir. Llega **porque alguien lo
publicó**, y eso vive en `app_cli_publicaciones`: una fila por pieza
(`informe`, `documento`, `resultado`) con su estado (`borrador`, `publicado`,
`retenido`), quién la publicó, cuándo se retiró, la nota interna de la clínica
y cuándo el cliente la vio.

Se eligió **una tabla** y no una columna `publicado_en` en cada tabla de origen
por dos razones: el panel de la clínica necesita una sola consulta para
mostrarlo todo junto, y el día que entre un cuarto tipo de pieza no hay que
tocar ninguna tabla clínica. La columna que el laboratorio ya tenía
(`explicacion_publicada_en`) **no se tocó**: significa «se le mandó el correo
con la explicación», que no es lo mismo que «se ve en la app».

Y todos los módulos del cliente arrancan de esa tabla, nunca de la tabla de
origen filtrando después. Si alguien se olvida de un filtro, el resultado es
una lista vacía y no el expediente entero.

### Las siete pantallas

| # | Pantalla | Qué hace |
|---|---|---|
| 6 | **Informe de la visita** | Los cuatro bloques en el idioma del dueño: qué encontramos, qué vamos a hacer, llame si…, próximo control. Enlace a la receta de esa visita. Dice quién lo revisó. |
| 7 | **Visitas** | La lista de informes publicados de esa mascota, con «Nuevo» hasta que se abre. |
| 8 | **Receta y dosis** | Cada línea con su pauta, los horarios propuestos (editables por el dueño), el día del tratamiento («Día 3 de 5») y la lista de «Hoy» con sus casillas. Interruptor de recordatorios por correo. |
| 9 | **Seguimiento** | «¿Cómo sigue Toby?» con Mejor / Igual / Peor y una nota opcional. |
| 10 | **Resultados** | El comentario de la clínica **arriba de la tabla**, y los valores con su rango y su estado. |
| 11 | **Evolución** | El gráfico de un analito en el tiempo, solo con dos puntos o más. |
| 12 | **Documentos** | Lo que la clínica compartió, con su descripción, descargable. |

### El informe: cómo se escribe

`cerrarAtencion` deja una **fila vacía** de `app_cli_informes` y nada más. El
borrador de IA se pide aparte, desde el panel, con su propio botón: meter una
llamada al modelo (≈30 s) dentro de la transacción del cierre habría sido
exactamente el problema de `idle in transaction` otra vez.

**Guardar ES revisar**: no hay un botón «marcar como revisado» además del de
guardar. Quien escribe o corrige el texto y lo guarda, lo revisó; pedir dos
clics para la misma decisión es pedir que el segundo se vuelva automático.

### El recordatorio de dosis y la pregunta de seguimiento

Un trabajo diario (`appCliente.job.ts`): las dosis a las 7:00 —un correo por
cliente con todo el día, no uno por dosis— y la pregunta de seguimiento a las
10:00. Los dos pasan por `emitirNotificacion`, así que respetan el
consentimiento, la franja horaria, el modo de arranque de la clínica y el
bloqueo de las clínicas de demostración. El interruptor de la receta
(`recetas.recordar_dosis`) **nace apagado**.

Un «Peor» abre una tarea de alta prioridad en la bandeja de la clínica
(«URGENTE: Toby está peor»), asignada al médico que atendió, con lo que el
cliente escribió, y lo deja en la línea de tiempo del paciente. Todo en la
misma transacción que la respuesta.

---

## 2. Defectos encontrados y corregidos

Nueve, en tres grupos según qué los encontró.

### 2.1 Los que encontró el verificador

**a) `notificaciones.ts` abortaba la transacción DESPUÉS de mandar el correo
—código compartido, desde el 2026-11-27.**

El `UPDATE` que marca una notificación como enviada hacía
`SET estado = $2` y, en el mismo enunciado, `CASE WHEN $2 = 'enviada'`.
`estado` es `varchar` y la comparación deducía `text`: Postgres rechazaba la
consulta entera con `42P08 inconsistent types deduced for parameter $2`.

El momento en que lo hacía era el peor posible. El correo **ya había salido**,
y la transacción abortaba justo después, de modo que se perdían las dos cosas
que ese bloque acababa de escribir: el `estado = 'enviada'` y la fila de
`correos_enviados`. Desde el 27 de noviembre, **ninguna notificación que
despachara un correo de verdad quedaba registrada como enviada.** Reproducido
a mano contra la base antes de tocar nada. Corregido con un cast explícito en
los dos usos.

**b) El verificador de la fase 1 tenía los campos de la ficha copiados.**
Los tres campos extra de la ficha estaban escritos a mano en el verificador en
vez de importarse de `CAMPOS_EXTRA_DE_LA_FICHA`. La fase 2 les sumó tres más y
el verificador falló por su propia copia vieja. Ahora los importa.

### 2.2 Los que encontró mirar la pantalla del cliente

**c) «9 dic 2026 · ya está agendado» sobre una cita que no existía.** La
pantalla 6 lo sacaba de `atenciones.control_fecha`, que es la fecha que el
médico **recomendó** al cerrar la consulta. El cliente se iba a quedar
esperando un día en que la clínica no lo esperaba. Ahora sale de la agenda: la
cita más cercana del paciente, de hoy en adelante, que no esté cancelada ni
marcada como ausente. Sin cita, el bloque muestra el texto del control y nada
más. Dos aserciones nuevas, una por cada lado.

**d) «5 dias», «10 dias» en la receta.** `duracion_unidad` guarda el *código*
del catálogo —sin tilde, porque es un identificador— y la frase lo pegaba tal
cual. El verificador de ortografía no lo ve: el texto no está en el código,
sale de la base. Ahora se traduce, y en singular cuando corresponde.

**e) «6.9000 M/µL», «312.0000 K/µL», «Normal: 0.5 – 1.8».** El valor llega como
el `numeric` de Postgres pasado a texto, así que arrastra la escala de la
columna y trae punto decimal, cuando el resto de la app usa coma («3,2 ml»,
«32,4 kg»). Los ceros de relleno le daban al dueño una precisión que el
laboratorio no midió. `numeroCorto()`; lo que no es un número —«Positivo»— se
devuelve tal cual.

**f) El hemograma del año pasado salía encima del de esta semana.** Los dos se
publicaron en la misma instrucción, así que comparten `publicado_en`, y
`publicadas` ordena por esa columna: el desempate quedaba a criterio del
planificador. Ahora el orden es por la fecha del estudio, con desempates
estables. Lo mismo en los documentos.

### 2.3 Los que encontró mirar la pantalla de la clínica

Los tres eran invisibles para cualquier verificador de API: la API contestaba
bien y lo que fallaba era la pantalla.

**g) El permiso no existía.** El panel pedía `expediente.editar` y el catálogo
tiene `expediente.escribir`. Nadie tiene un permiso que no existe: las cinco
rutas de publicación respondían **403 a todo el mundo** —con un mensaje que
suena a problema de configuración de la clínica— y el botón de publicar no se
dibujaba nunca. Como los dos lados estaban mal igual, eran coherentes entre sí
y nada lo notó.

Y para cerrar la clase, no el caso: **`verificar_permisos_declarados.ts`** junta
cada `exigirPermiso("…")`, `tienePermiso(…)` y `puede("…")` del backend y del
frontend y los compara contra la tabla `permisos`. Hoy: 294 usos, 72 códigos,
todos existen. Probado al revés —reintroduciendo el typo— para no dejar un
verificador que nunca falla.

**h) El panel se quedaba cargando para siempre.** El efecto que lo carga tenía
`tieneModulo` en sus dependencias, y `useModulos()` devuelve un objeto nuevo en
cada render: el efecto se disparaba en cada render, volvía a poner
`cargando = true` y el componente se quedaba en su `return null` mientras le
pegaba a la API en un bucle. Ahora depende del booleano.

**i) «Informe de la visita del 2026-12-02».** El título traía la fecha pegada y
en ISO —y el comentario de al lado decía «el informe del 2 de diciembre»—. La
fecha ya viajaba aparte: ahora el título no la lleva y la pantalla la escribe
con el formateador de la casa.

### 2.4 De paso, en la cadena

**j) El aviso de salida no cubría el informe.** El resumen para el cliente no
se guarda solo —es un texto aparte, con su botón— y el aviso de salida de la
atención se decide por el estado del autoguardado, que no sabe nada de él.
Quien escribiera el resumen y tocara otra opción del menú lo perdía sin que
nadie le preguntara. El panel ahora avisa hacia arriba con
`onInformeSinGuardar`; no llama al hook él mismo porque el router admite **un**
bloqueo por ruta y las dos pantallas donde se dibuja ya tienen el suyo.

---

## 3. Cambios en código compartido

Para revisar al unir las ramas. La otra sesión trabaja en paralelo sobre la
receta de la consulta y la agenda.

### 3.1 Lo que se revirtió a pedido

Las dos cosas que el pedido nombra ya **no están en la rama**:

| Cambio | Estado |
|---|---|
| Renombre de `expediente/labModelo.ts` → `modeloDelExpediente.ts` (y `llamarModeloLab` → `llamarModeloDelExpediente`) | **Revertido.** El archivo se llama `labModelo.ts` y la función `llamarModeloLab`, igual que en `488f22e`. |
| Cambio de firma de `firmarRecetaDeAtencion` (devolvía `{firmada, lineas, recetaId}`) | **Revertido** a `{firmada, lineas}`. El llamador de `atencion.ts` ahora busca la receta por `atencion_id`. |

`expediente/receta.ts` y `routes/expediente.routes.ts` quedaron **byte a byte
idénticos** a `488f22e`.

### 3.2 Lo que sí se tocó, archivo por archivo

Todo aditivo salvo donde se indica.

| Archivo | Función / punto | Qué cambió | Riesgo al unir |
|---|---|---|---|
| `backend/src/notificaciones.ts` | `despacharNotificacion` | **Corrección de defecto** (2.1a): dos casts `::varchar` en un `UPDATE`. +13 −2 | Bajo. Si la otra rama toca ese `UPDATE`, conservar los casts. |
| `backend/src/expediente/atencion.ts` | final de `cerrarAtencion` | +52 líneas, todas dentro de un `try` best-effort y detrás del módulo `app_cliente`: crea la fila vacía del informe, registra las piezas en borrador y programa el seguimiento. No cambia nada de lo que ya hacía. | Bajo, pero es el archivo donde la otra sesión trabaja la receta: **revisar el conflicto a mano**. |
| `backend/src/expediente/labModelo.ts` | tipo `funcion` | +1 miembro de la unión (`"informe_para_el_cliente"`) y un comentario que explica por qué el renombre NO se hizo. +25 −5 | Bajo. |
| `backend/src/crm/interacciones.ts` | tipo de interacción | +1 miembro (`"seguimiento_respondido"`). +5 −1 | Bajo. |
| `backend/src/correos.ts` | `TipoCorreo`, plantillas | +3 tipos (`recordatorio_dosis`, `seguimiento_app`, `documento_compartido`) con sus plantillas, y el bloqueo de las clínicas de demostración al tope de `enviarCorreoTransaccional` (fase 1). +194 −1 | Medio **solo por tamaño**: son bloques nuevos, no ediciones. |
| `backend/src/marcaCorreo.ts` | lista de correos al consumidor | +3 entradas. | Bajo. |
| `backend/src/tenantModulos.ts` | `MODULOS`, `SE_ALIMENTA_DE` | +`"app_cliente"`. | Bajo. |
| `backend/src/pantallas.ts` | catálogo de pantallas | +1 entrada. | Bajo. |
| `backend/src/guardaDeRutas.ts`, `scripts/verificar_rutas_sin_sesion.ts` | listas | +1 excepción documentada (`/api/app-cliente/publico`). | Bajo. |
| `backend/src/routes/pacientes.routes.ts` | foto y carné | +rutas nuevas, +`foto_url` en la ficha. | Bajo. |
| `backend/src/expediente/certificadoVacunas.ts` | consulta | +`revocado_en IS NULL`. | Bajo. |
| `backend/src/index.ts` | arranque | +`iniciarJobAppCliente()`. | Bajo. |
| `backend/src/scripts/usuario_para_navegador.ts` | guion de pruebas | +bandera `--medico`. | Bajo. |
| `backend/package.json` | scripts | +3 entradas y 3 eslabones en `antes-del-despliegue`. | **Conflicto casi seguro** si la otra rama agrega verificadores: se resuelve a mano juntando las dos listas. |
| `frontend/src/components/expediente/AtencionActual.tsx` | `useCambiosSinGuardar`, render | +`informeSinGuardar` en el bloqueo de salida y el montaje del panel. | **Medio**: es el archivo de la consulta. Revisar a mano. |
| `frontend/src/components/expediente/PestanasExpediente.tsx` | render de las pestañas de evento | +1 línea: el montaje del panel. | Bajo. |
| `frontend/scripts/verificar_cambios_sin_guardar.mjs` | `EXCEPCIONES` | +1 entrada con su motivo. | Bajo. |
| `frontend/src/{App.tsx, hooks/useAuth.tsx, lib/clinicaApi.ts, components/AppShell.tsx}` | fase 1 | entrada de menú y la pantalla de configuración. | Bajo. |
| `frontend/{vite.config.ts, tailwind.config.js, nginx.conf}` | fase 1 | segunda entrada de build y su ruta. | Bajo. |

**Archivos nuevos** (sin riesgo de conflicto): los nueve de
`backend/src/appCliente/`, `backend/src/jobs/appCliente.job.ts`, los tres
verificadores, `backend/src/operacion/clienteDePruebaApp.ts`,
`backend/src/clinicaDemostracion.ts`, `backend/src/expediente/estadoPreventivo.ts`,
las dos migraciones, todo `frontend/src/cliente/`,
`frontend/src/components/expediente/PanelAppDelCliente.tsx`,
`frontend/src/lib/appClienteApi.ts` y `frontend/src/pages/crm/AppCliente.tsx`.

---

## 4. Lo que el verificador prueba

`verificar_app_cliente_fase2.ts`, 72 aserciones por HTTP con dos clínicas —una
normal y una de demostración— y dos clientes en la primera. Los datos se arman
y se borran ahí.

1. **Nada en borrador llega al cliente**: ni la visita, ni el informe por su id,
   ni el documento, ni los resultados, ni la evolución, ni la receta (que se
   esconde con el informe de su atención), ni la dosis de hoy, ni «lo próximo».
2. **Publicado sí se ve**, las siete cosas.
3. **Retener oculta y retirar también** — y retirar el informe vuelve a esconder
   la receta que dependía de él.
4. **Ninguna nota interna sale** por ninguno de los nueve endpoints del cliente,
   ni la evaluación clínica de la atención, que viaja en la misma fila.
5. **«Peor» crea la tarea urgente** con el nombre de la mascota, la nota del
   cliente y el médico que atendió; contestar dos veces no abre una segunda; un
   «Mejor» no abre ninguna.
6. **Los recordatorios de dosis** respetan el consentimiento (declarado por
   canal) y el bloqueo de demostración, con el motivo correcto en cada caso.
7. **Un cliente no ve ni toca nada de otro**: siete lecturas y cinco escrituras
   —marcar la dosis, moverle la hora, apagarle el recordatorio, contestarle el
   seguimiento, marcarle un resultado como visto— y lo suyo sigue funcionando.

Y el lado de la clínica se ejerce llamando a `appCliente/publicaciones.ts`, no
por su ruta: esa ruta está detrás de Keycloak y lo que se prueba acá no es
quién puede publicar, es qué ve el cliente después de que alguien publicó.

---

## 5. Lo que NO se hizo, y por qué

- **La clínica de prueba.** En esta base **no hay ningún tenant llamado
  «Clinica Demo Vetline»**: el único con `es_demostracion = true` es
  «Clínica All Pets» (slug `clinica-all-pets`). El guion de la semilla elige
  *la clínica de demostración*, no un nombre, así que donde exista una llamada
  así va a caer ahí sola. Queda anotado por si el nombre importa.
- **«5 dias» en el panel de la clínica.** El mismo defecto que el (d) está
  también en `backend/src/expediente/resumen.ts:262`, en la tarjeta «Medicación
  activa» — pero ahí el texto concatenado lo vuelve a *parsear*
  `diasDeDuracion()`, así que cambiarlo toca dos cosas a la vez en un archivo
  compartido. **No se tocó**: va como hallazgo.
- **El panel se dibuja en las seis pestañas de evento** (Visitas, Vacunas,
  Desparasitaciones, Prescripciones, Casos…). Es el mismo panel en todas: lista
  todo lo publicable del paciente. Se dejó así a propósito —está donde el
  médico ya mira— pero es una decisión discutible y se señala.
- **Ninguna prueba con un cliente de correo real.** Los correos nuevos se
  verificaron con el proveedor simulado y con el registro de `correos_enviados`;
  no se abrió ninguno en Gmail ni en Outlook.
- **Nada se desplegó.**

---

## 6. Datos de prueba

`npm run cliente-prueba-app -- --aplicar` deja, sobre Toby:

- una atención cerrada del 2 de diciembre (otitis) con su informe publicado;
- una receta vigente en el día 3, con horarios de dosis (meloxicam de 5 días,
  gotas de 10) y el recordatorio encendido;
- un documento compartido y publicado;
- dos hemogramas publicados (ALT 95 → 108, para que la evolución tenga dos
  puntos);
- un seguimiento pendiente de contestar.

Luna queda **sin nada publicado**, a propósito: también hay que poder mirar una
mascota vacía.

Para el navegador: `npx ts-node --transpile-only src/scripts/usuario_para_navegador.ts --medico`
crea una médica desechable con su propia dirección, y `--borrar` la saca.
