# App del cliente — fase 3: citas y cuenta

**Rama** `app-cliente/fase-1` (worktree `vetplatform-app-cliente`), sobre `488f22e`.
**Prompt** `docs/prompts/vetline-clinic-app-cliente-fase-3-citas-y-cuenta.md`.
**No se desplegó nada.**

| | |
|---|---|
| Commits de la fase | 10 (`bd3dd81` … `f777b44`) |
| Migración | `244_app_cliente_fase3.sql` |
| Pantallas del cliente | 12 Mis citas, 13 Pedir una cita, 14 Mi cuenta |
| Pantalla de la clínica | reservas en línea + bandeja de solicitudes, dentro de «App del cliente» |
| Verificador | `verificar_app_cliente_fase3.ts` — **51 aserciones, todas en verde** |
| Cadena completa | 35 verificadores, **1 053 OK, 0 fallos** |
| `npm run build` | las dos entradas |
| Pasada visual | sí, Chrome headless a 390 px con el cliente de prueba |

---

## 1. La decisión que ordena todo: no hay agenda nueva

El prompt lo pide con todas las letras y acá se cumple así: **una cita pedida
desde la app es una fila de `citas`**, igual que cualquier otra.

- la crea `agenda/citas.ts: crearCita()`, que valida disponibilidad, hereda los
  equipos del tipo de cita, deja la interacción en el CRM, manda el correo de
  confirmación y encola la sincronización con el calendario externo;
- la disponibilidad la calcula `agenda/disponibilidad.ts`, que ya sabe de
  horarios de clínica y de médico, turnos, feriados, vacaciones, bloqueos,
  citas con su margen, salas, equipos con su cantidad y **los eventos del
  Google Calendar del profesional**;
- lo único que la distingue es una bandera: `citas.pedida_desde_app`.

Y lo reservable en línea no es un catálogo nuevo: es un subconjunto de
`tipos_cita`, con el nombre que el cliente ve y sus indicaciones.

Lo que este módulo aporta es **qué parte de esa disponibilidad se le muestra a
un cliente desde su teléfono**, y son cuatro puertas en orden: ¿la clínica
encendió las reservas? ¿este tipo está abierto y con quién? ¿la hora cae en una
franja que la clínica abrió? ¿la agenda la tiene libre?

### Las tres decisiones de esquema

**1. Una solicitud no es una cita.** En modo «solicitud» la hora queda retenida
mientras recepción decide, y eso vive en `app_cli_solicitudes_cita`. Meterla en
`citas` con un estado `solicitada` habría obligado a que **todo** el resto del
sistema —el calendario del día, la sincronización, los reportes, el check-in—
aprendiera a ignorar un estado nuevo, y cada lugar que se olvidara mostraría una
cita que todavía no existe.

Pero la hora **sí** queda ocupada: lo resuelve `ocupacionDelDia`, que mira esta
tabla además de `citas`. Es **un lugar más que el motor mira**, no un estado más
que todos tienen que ignorar.

**2. Sin franjas no se ofrece ninguna hora.** Si «sin franjas» significara «todo
el horario», encender el módulo abriría la agenda entera de la clínica sin que
nadie lo decidiera. La pantalla de la clínica dice qué falta, servicio por
servicio, en vez de dejar que lo descubran mirando una app vacía.

**3. Los cuatro interruptores son el consentimiento del CRM, no una copia.** El
prompt lo exige: «lo que el cliente apaga aquí la clínica lo ve apagado y
`puedeEnviar()` lo respeta». El problema era que el CRM tenía **dos** finalidades
—`salud` y `promociones`— y los tres primeros interruptores caen todos dentro de
`salud`: apagar «dosis» apagaba también la vacuna.

Una tabla propia del módulo habría sido exactamente la copia que el prompt
prohíbe. Así que `crm_consentimientos` ganó una dimensión, `grupo`, en su propia
tabla: `NULL` es lo que había y sigue mandando. La regla, en `puedeEnviar()`:
primero la finalidad, después el grupo. **Lo general manda sobre lo particular** —
quien apagó `salud` entero no recibe nada aunque tenga «citas» encendido.

---

## 2. Qué quedó construido

| # | Pantalla | Qué hace |
|---|---|---|
| 12 | **Mis citas** | Próximas (con su estado, Cambiar hora, Cancelar y Cómo llegar), las pedidas sin contestar, las sugeridas por la clínica sin hora, y las anteriores con enlace a su informe cuando está publicado. |
| 13 | **Pedir una cita** | Para quién · qué necesita (con las indicaciones del servicio) · qué día · qué hora. Las horas se le preguntan al servidor cada vez. |
| 14 | **Mi cuenta** | Sus datos (teléfono y dirección directo, el correo con código), sus mascotas —activas y, aparte, las que ya no están—, los cuatro interruptores, los términos y cerrar sesión (acá y en todos los dispositivos). |

**Del lado de la clínica**, dentro de «App del cliente»: la bandeja de
solicitudes —**arriba**, porque es lo único que hay que mirar todos los días— y
debajo la configuración de reservas (modo, antelación, días a futuro, ventana de
cancelación, retención, tope por cliente) con sus servicios, profesionales y
franjas.

**Tres botones y los tres avisan**: Confirmar, Proponer otra hora y Rechazar.
Una solicitud contestada sin aviso es una solicitud que el cliente sigue
esperando.

Proponer **no mueve nada**: la hora original le sigue guardada hasta que
conteste. Si proponer la soltara, quien abre el correo cinco minutos después se
queda sin ninguna de las dos. Y la hora propuesta no se retiene: nadie dijo
todavía que la quiere.

**El trabajo diario** suelta las retenciones vencidas **cada quince minutos** y
no una vez al día —una retención de cuatro horas que vence a las 9:05 tiene que
soltarse a las 9:15—, y a las 6:30 sugiere citas leyendo `preventivos_vigentes`,
la vista que **ya** define cuál es el preventivo que cuenta.

---

## 3. Defectos encontrados y corregidos

Siete. Los tres primeros son los serios.

**a) Un código de «cambiar correo» abría sesión.** `validarCodigo` buscaba por
correo y no filtraba `proposito`, así que el código que se manda a la dirección
**nueva** —una que todavía no es de nadie: ese es el punto de confirmarla—
servía para entrar a la cuenta del cliente. El comentario de la migración
prometía que no. Ahora lo cumple, y el verificador lo comprueba.

**b) Solo se registraba el primer cambio de datos.** `registrarInteraccion`
deduplica por `(tipo, origen_tabla, origen_id)` cuando hay origen, y yo pasaba el
id del cliente: el primer cambio quedaba en la línea de tiempo y **todos los
siguientes se descartaban en silencio**. Va con origen en nulo: esto no viene de
una fila que pueda repetirse, es un hecho con su fecha.

**c) La hora retenida se bloqueaba a sí misma.** Confirmar contestaba «esa hora
se ocupó mientras la solicitud estaba pendiente»: su propia retención la contaba
`ocupacionDelDia`. Ahora la solicitud se cierra antes de crear la cita y se
restituye si `crearCita` falla; no abre ninguna ventana porque el cambio vive en
la misma transacción.

**d) El correo decía «confirmada» y la app «pendiente de confirmar».**
`crearCita` deja la cita en `programada`, que es correcto para una que la clínica
agenda por teléfono —falta que el dueño diga que viene—. Acá es al revés.

**e) La semilla le creaba la cita a la atención equivocada** (`LIMIT 1` sobre las
atenciones del paciente), así que la visita con informe no aparecía en
«Anteriores».

**f) El interruptor se veía como una píldora.** Un `input` con `appearance-none`:
encendido y apagado se distinguían solo por el tono, sin la bolita. Con cuatro
seguidos, eso es adivinar.

**g) «Mi cuenta» perdía lo escrito sin avisar.** Ver la limitación en el punto 5.

---

## 4. Cambios en código compartido

Para revisar al unir las ramas. Sigue vigente lo de la fase 2: el renombre de
`labModelo.ts` y el cambio de firma de `firmarRecetaDeAtencion` **están
revertidos** y `receta.ts` / `expediente.routes.ts` quedaron byte a byte
idénticos a `488f22e`.

### Lo nuevo de esta fase

| Archivo | Qué cambió | Riesgo al unir |
|---|---|---|
| **`backend/src/agenda/disponibilidad.ts`** | +1 valor en `NivelQueFreno` (`"solicitud"`) y **+1 consulta en `ocupacionDelDia`**: las horas retenidas por solicitudes de la app ocupan. Nada de lo que ya hacía cambia. | **ALTO — la otra sesión trabaja en la agenda.** Si hay conflicto, conservar el bloque nuevo al final de `ocupacionDelDia`. Sin él, dos clientes toman la misma hora. |
| **`backend/src/agenda/citas.ts`** | **Cambio de firma**: `moverCita(..., quien: string)` → `quien: string | null`. Es una ampliación: todo el que ya llamaba pasaba un `string` y sigue compilando. Hizo falta porque quien mueve la cita desde la app es el **dueño**, que no es una `persona` y no tiene id que poner ahí. | **ALTO**, mismo motivo. El cambio es una línea. |
| **`backend/src/crm/consentimientos.ts`** | +`type Grupo`, +`GRUPO_DEL_AVISO`, +`ETIQUETA_DEL_GRUPO`; `registrarConsentimiento` acepta `grupo` y su `ON CONFLICT` lleva las cuatro columnas; `evaluarCanal` consulta el grupo **después** de la finalidad; `consentimientosDe` devuelve `grupo`. | **ALTO — la otra sesión está en el CRM (punto 6 de su cola).** Todo es aditivo salvo el `ON CONFLICT`, que tiene que ir con las cuatro columnas o falla. |
| **`backend/src/correos.ts`** | +6 tipos con sus plantillas. Un comentario corregido: decía «no hay portal del propietario» y lo hay desde la fase 1. | Medio solo por tamaño: son bloques nuevos. |
| **`backend/src/marcaCorreo.ts`** | +5 entradas (los que van al cliente). `cita_solicitada` NO: ese va a la clínica. | Bajo. |
| **`backend/src/appCliente/sesion.ts`** | `validarCodigo` filtra `proposito = 'entrar'` — defecto (a). | Bajo (archivo del módulo). |
| **`backend/src/scripts/verificar_app_cliente_fase2.ts`** | Su UPSERT de consentimientos usa el índice nuevo. | Bajo. |
| **`backend/src/scripts/verificar_marca_correos.ts`** | +6 muestras (el tipo las exige todas). | Bajo. |
| **`backend/package.json`** | +2 scripts y 2 eslabones en `antes-del-despliegue`. | **Conflicto casi seguro**: se resuelve juntando las dos listas. |
| **`frontend/src/pages/crm/AppCliente.tsx`** | +1 línea: monta `<AppClienteReservas />`. | Bajo. |
| **`frontend/scripts/verificar_cambios_sin_guardar.mjs`** | +2 excepciones con su motivo. | Bajo. |

### La migración toca una tabla del CRM

`244_app_cliente_fase3.sql` reemplaza el índice único de `crm_consentimientos`:
sale `(propietario_id, canal, finalidad)` y entra
`(propietario_id, canal, finalidad, grupo) NULLS NOT DISTINCT`. **Cualquier
`ON CONFLICT` sobre esa tabla tiene que llevar las cuatro columnas.** En esta
rama hay dos y los dos están actualizados.

---

## 5. Lo que NO se hizo, y por qué

- **Dos ramas comparten la base de desarrollo y los números de migración
  chocan.** En `schema_migrations` conviven `243_app_cliente_fase2.sql` y
  `239_borrador_documento_legal.sql`, y `244_app_cliente_fase3.sql` y
  `240_busqueda_distancia_edicion.sql`. Peor: **a mitad del trabajo el índice
  único viejo de `crm_consentimientos` reapareció** —con su nombre pero sin su
  restricción— y el único síntoma fue un 500 opaco al tocar un interruptor. No
  pude determinar qué lo recreó. Dos defensas quedaron puestas: la migración
  cubre ahora las dos formas en que ese nombre puede existir, y el verificador
  **comprueba el esquema antes que nada** y falla con un mensaje que lo nombra.
  **Al unir las ramas hay que renumerar.**
- **`huecosLibres` y `sePuedeAgendar` filtran distinto las excepciones.** El
  primero exige `estado = 'aprobada'` y el segundo no: una ausencia *pendiente*
  con `bloquea = true` frena el veredicto pero no desaparece de los huecos
  ofrecidos. Es de la agenda, preexistente y de la otra sesión. **No se tocó**:
  va como hallazgo (`agenda/disponibilidad.ts:496` vs `clinica/horarios.ts:88`).
- **Las rutas de `citas.routes.ts` no exigen ningún permiso.** `agenda.ver` y
  `agenda.editar` existen en el catálogo y **no están exigidos**: el único
  control es `soloPersonalDeLaClinica`. Las rutas nuevas de esta fase sí los
  exigen. Preexistente, no se tocó.
- **«Mi cuenta» no tiene aviso de salida al navegar dentro de la app.**
  `useCambiosSinGuardar` depende de `useBlocker`, que solo existe con el router
  de datos, y la app del cliente monta `BrowserRouter` a propósito. Cambiar el
  router entero por tres campos cortos con su botón de guardar sería al revés.
  Lo que sí funciona sin él está hecho: el aviso del navegador al cerrar o
  recargar. La limitación quedó escrita en la excepción del verificador.
- **«Cómo llegar» no aparece en la clínica de prueba** porque no tiene dirección
  cargada. El botón sale cuando la hay; el mapa se arma con la dirección escrita
  y no con coordenadas, que nadie cargó.
- **Modo `automatica` sin probar en el navegador.** El verificador lo cubre por
  API; la pasada visual se hizo en modo `solicitud`, que es el del punto 6.
- **Ningún correo abierto en un cliente real.** Los seis nuevos pasaron el
  verificador de marca (89/0) y salieron por el proveedor simulado.
- **Nada se desplegó.**

---

## 6. Para que Miguel la pruebe

`npm run cliente-prueba-app -- --aplicar` deja, además de lo de las fases 1 y 2:

- **reservas en línea encendidas en modo solicitud**, con cuatro servicios
  —Consulta, Vacuna, Baño y corte y Gastroenterología y endoscopia, esta última
  con sus indicaciones— de lunes a viernes, 08:00–12:00 y 14:00–17:00;
- **una cita próxima** confirmada, lejos de la ventana de cancelación para que
  los botones se puedan tocar;
- **una sugerida sin hora** (vacuna antirrábica vencida), con «Elegir hora»;
- **una anterior con su informe**, que abre la pantalla 6.

### Qué mirar

1. **Citas → Pedir cita.** Elija Toby y «Gastroenterología y endoscopia»: debajo
   aparecen las indicaciones. Elija un lunes: solo salen horas de 8 a 12 y de 14
   a 17, y ninguna a menos de 2 horas de ahora.
2. **Confirme.** Como la clínica está en modo solicitud, la pantalla dice «le
   avisamos a la clínica» y la cita aparece en «Pedidas» con la hora guardada.
3. **Vuelva a Pedir cita, mismo día.** Esa hora ya no está en la lista: se la
   están guardando a usted.
4. **Entre como clínica** a CRM → App del cliente. Arriba está la solicitud con
   lo que el cliente escribió y cuánto falta para que la hora se suelte.
   Confírmela: la cita nace en la agenda, confirmada, y al cliente le llega el
   correo.
5. **Cuenta → Recordatorios.** Apague «Dosis de medicamentos». Después abra la
   ficha de ese cliente en la clínica, pestaña Consentimientos: el cambio está
   ahí, con fuente «respuesta del cliente».
6. **Cuenta → Actualizar mis datos.** Cambie el teléfono: se guarda directo y
   queda en la línea de tiempo del cliente. Intente cambiar el correo: pide un
   código que llega a la dirección nueva.
