# Vacíos encontrados al escribir el manual

Lo que apareció mientras se recorría el sistema para documentarlo: pantallas incompletas, textos
confusos, controles que no hacen lo que prometen. **Nada de esto se corrige en esta sesión** —es
trabajo de documentación—, pero queda anotado con lo que se esperaba, lo que pasa y cómo se
comprobó.

Cada entrada dice **cómo se verificó**. Ninguna está acá por sospecha: todas se reprodujeron en el
ambiente de esta sesión (ver `docs/manual/ambiente/README.md`).

---

## Los 22, de un vistazo

| # | Qué | Dónde | Qué clase de vacío |
|---|---|---|---|
| **V-001** | «Recordar sesión» no hace nada | Ingreso | Control que no hace lo que promete |
| **V-002** | Se mezclan el «usted», el «vos» y el «tú» | Ingreso | Lenguaje |
| **V-003** | Los términos traen el preámbulo de un borrador | Legal | Contenido sin terminar |
| **V-004** | Las imágenes de los banners dan error | App del cliente | Falla |
| **V-005** | Avisos técnicos en la consola | Inventario › Precios | Falla sin efecto visible |
| **V-006** | `g` + `a` no lleva a la agenda | Todo el sistema | Atajo roto |
| **V-007** | El ingreso se presenta como «Vetline Ai» | Ingreso | Nombre equivocado |
| **V-008** | Las invitaciones quedaron en «fallido» | Personas | Del ambiente, no del producto |
| **V-009** | Se muestra el nombre interno de un aviso | Plan | Etiqueta técnica a la vista |
| **V-010** | Solo quien administra ve el nombre y el logo | Todo el sistema | Permiso de más |
| **V-011** | «Hoy» es el día del servidor | Inicio | Zona horaria |
| **V-012** | «Dia» sin tilde | Agenda | Ortografía |
| **V-013** | No hay hoja de hospitalización | Estancia | **Función que falta** |
| **V-014** | La ficha del propietario no se abre desde donde parece | Propietarios | Zona clickeable |
| ~~**V-015**~~ | ~~Se puede llegar al cobro sin sesión de caja~~ | Caja | **CORREGIDO el 2026-12-07** |
| **V-016** | El «Visto» de las directas no se dibuja | Chat | Dato que viaja y no se pinta |
| **V-017** | «Avisar al médico» no llama a su ruta | Inicio y caja | **Mecanismo entero sin usar** |
| **V-018** | El pedido «cárgale esto» no tiene pantalla | Chat y atención | **Función solo en el servidor** |
| **V-019** | Mensajes rápidos, solo por la API | Chat | Función sin pantalla · **la mitad de los participantes se corrigió** |
| **V-020** | El botón de mencionar muestra la primera palabra | Chat | Etiqueta ambigua |
| **V-021** | La auditoría muestra direcciones de la API | Auditoría | **Etiqueta técnica a la vista** |
| **V-022** | Tres pantallas tutean o vosean | Línea de tiempo, Grooming, Laboratorio | Lenguaje |

Los cuatro en negrita son los que más cambian lo que el manual puede prometer: tres son funciones
que existen en el servidor y no tienen pantalla, y uno es una pantalla que no cumple lo que dice
su propio encabezado. El quinto —el camino de la caja que no cobraba— **ya se corrigió**.

---
## V-001 · «Recordar sesión» no hace nada

**Pantalla:** la de ingreso (`/login`).

**Qué se esperaba:** que marcarla o desmarcarla cambie cuánto dura la sesión.

**Qué pasa:** la casilla viene marcada, se puede desmarcar y no cambia nada. En
`frontend/src/pages/Login.tsx` su valor vive en el estado `recordar`, que no se le pasa a nadie: el
envío llama a `login(email, password)`, y la firma de `login` en `useAuth` tiene exactamente esos
dos argumentos.

**Cómo se comprobó:** leyendo las dos fuentes —el único uso de `recordar` es la casilla misma— y
confirmando la firma de `login` en `frontend/src/hooks/useAuth.tsx`.

**Efecto en el manual:** la lista de partes de la pantalla la nombra y no le atribuye ningún
comportamiento. Es lo único que se puede escribir sin inventar.

---

## V-002 · La pantalla de ingreso mezcla el «usted» con el «vos» y el «tú»

**Pantallas:** la de ingreso y la de restablecer la contraseña.

**Qué se esperaba:** un solo trato, el de usted, que es el del resto del sistema («Ingrese sus
credenciales…», «Haga clic en…»).

**Qué pasa:** en la misma tarjeta conviven los tres:

| Texto | Trato |
|---|---|
| «Ingrese sus credenciales de veterinario para continuar.» | usted |
| «¿Olvidaste tu contraseña?» | tú |
| «¿No tiene cuenta todavía? **Registrá tu clínica**» | usted + vos, en la misma frase |
| «Ingrese tu correo electrónico y te mandamos un enlace…» | usted + tú, en la misma frase |
| «Si esa dirección está registrada, te enviamos las instrucciones para restablecer tu contraseña.» | tú |

**Cómo se comprobó:** leído en pantalla, con el navegador, en `/login` y `/restablecer-contrasena`.

**Efecto en el manual:** el manual cita los nombres de los botones **tal como están**, porque es lo
que la persona ve. La inconsistencia se nota al leer.

---

## V-003 · Los Términos y Condiciones traen el preámbulo de un borrador

**Pantalla:** `/legal`, pestaña **Términos y Condiciones**, versión 1.1, «última actualización 30
jul 2026».

**Qué se esperaba:** un texto legal.

**Qué pasa:** el documento empieza con: «Puedo ayudarte a redactar un borrador sólido, con pleno
conocimiento del sistema real que construimos — pero quiero ser directo sobre algo antes de
dártelo:». Es la respuesta de un asistente al pedido de redactar los términos, guardada como si
fuera el documento.

**Cómo se comprobó:** abierto en el navegador, sin sesión, en el ambiente de esta sesión.

**Efecto en el manual:** el manual no transcribe los términos. Queda anotado porque esa pantalla la
ven los clientes.

---

## V-004 · Las imágenes de los banners de la app del cliente dan error 500

**Pantalla:** **Comercial › App del cliente** (`/crm/app-cliente`).

**Qué se esperaba:** que se vean las imágenes de los banners cargados.

**Qué pasa:** dos peticiones a `/api/app-cliente/publico/imagen/banners/…` devuelven **500**, una
por un `.webp` y otra por un `.png`. La pantalla abre, pero esos banners quedan sin imagen.

**Cómo se comprobó:** recorrido automático de las 62 pantallas con el administrador
(`npm run inventario`), que anota cada respuesta 4xx/5xx. Está en
`docs/manual/inventario-del-sistema.md`.

**Salvedad:** es un ambiente con los objetos copiados de la base de desarrollo y buckets propios de
MinIO. Puede ser que los archivos de esos dos banners no existan en el bucket de esta sesión. Hay
que confirmarlo contra un ambiente con su propio almacenamiento antes de darlo por defecto del
sistema.

---

## V-005 · Inventario › Precios repite claves de React

**Pantalla:** **Inventario › Precios** (`/inventario/precios`).

**Qué pasa:** la consola del navegador repite cuatro veces «Encountered two children with the same
key». Dos filas distintas de la lista se están dibujando con la misma clave, así que React puede
duplicarlas o perder cuál es cuál al actualizar.

**Cómo se comprobó:** el mismo recorrido automático; es el único aviso de React que aparece en las
62 pantallas.

---

## V-006 · La secuencia `g` + `a` no lleva a la Agenda

**Dónde:** en cualquier pantalla de la clínica.

**Qué se esperaba:** que `g` y después `a` abran la **Agenda**. Es lo que declara el catálogo de
comandos: el comando «Agenda» tiene `atajo: "a"`, igual que «Pacientes» tiene `p` y «Casos» tiene
`c`, y los demás funcionan.

**Qué pasa:** se abre el panel **Preguntar** y no se navega a ningún lado. El manejador de teclado
atiende la tecla `a` suelta —que abre «Preguntar»— **antes** de mirar si se está en medio de una
secuencia `g`, así que la `a` de la secuencia nunca llega a usarse.

**Cómo se comprobó:** en el navegador, con dos personas distintas (la médica y la administradora),
probando las seis secuencias declaradas. `g p`, `g t`, `g c` y `g n` funcionan; `g w` funciona con
la médica —es un comando de su rol— y `g a` falla con las dos.

**Efecto en el manual:** la lista de atajos **no incluye `g a`**, porque no funciona.

---

## V-007 · La pantalla de ingreso se presenta como «Vetline Ai»

**Pantalla:** la de ingreso.

**Qué pasa:** el encabezado dice «Vetline Ai» y el texto grande es «Inteligencia artificial al
servicio de la medicina veterinaria». Una recepcionista que solo usa Vetline Clinic entra todos los
días por una pantalla que anuncia otro producto. La pantalla de **Acceso suspendido** dice lo mismo:
«El ingreso a tu clínica de Vetline Ai ha sido temporalmente inhabilitado».

**Cómo se comprobó:** en el navegador, sin sesión.

**Puede ser a propósito** —es la marca de la casa y el ingreso es compartido—, así que queda como
observación y no como defecto. El manual lo describe tal cual para que nadie crea que se equivocó
de dirección.

---

## V-008 · Los correos de invitación quedaron en «fallido» en este ambiente

**Dónde:** al crear el equipo del manual con el camino real de la invitación.

**Qué pasa:** las ocho filas de `correos_enviados` del tipo `invitacion_medico` quedaron con
resultado **fallido**, mientras que el de restablecer la contraseña, disparado minutos después,
quedó en **simulado** (que es lo correcto en un ambiente local: no sale nada hacia el proveedor).

**Cómo se comprobó:** consultando `correos_enviados` en la base de esta sesión después de crear las
ocho personas.

**Salvedad:** es casi seguro una diferencia de ambiente y no del sistema —hay dos caminos de envío y
solo uno reconoce que el ambiente es local—, pero conviene mirarlo porque la invitación es el único
modo que tiene una persona nueva de entrar.

---

## V-009 · Los avisos del plan muestran el nombre interno del aviso

**Dónde:** la campana de la barra superior, sección **Del plan y el consumo**. Solo la ve quien
administra la clínica.

**Qué se esperaba:** un título en castellano, como el del resto de los avisos («Arqueo de
controlados con 1 diferencia(s)»).

**Qué pasa:** salen `SUSCRIPCION_SUSPENDIDA` y `COBRO_FALLIDO`, en mayúsculas. En
`frontend/src/components/NotificacionesPersonalesBell.tsx` la tabla `UMBRAL_LABEL` traduce tres
umbrales —`80_plan`, `100_plan` y `limite_propio`— y los demás caen en el `?? n.umbral`, que es el
código tal como está en la base. Hoy el backend emite al menos cuatro más
(`suscripcion_suspendida`, `cobro_fallido`, `autorecarga_fallida` y el de la tarjeta por vencer).

**Cómo se comprobó:** visto en el navegador con la administradora, y leído en las dos fuentes.

**Efecto en el manual:** el capítulo de Inicio lo dice, para que nadie crea que su pantalla está
rota.

---

## V-010 · Solo quien administra ve el nombre y el logo de la clínica

**Dónde:** arriba del menú lateral, en todas las pantallas.

**Qué se esperaba:** que todo el equipo vea el nombre de su clínica y su logo. Lo dice el propio
código, en el comentario que está justo arriba del endpoint: «La LECTURA es para cualquiera con
sesión: el tema lo necesita toda pantalla para pintarse, no solo el administrador».

**Qué pasa:** `GET /api/admin/apariencia` cuelga de `adminRouter`, y ese router tiene un guardián
que corta **antes** de llegar a la ruta: si la persona no es administradora de clínica, devuelve
403. Así que la médica, la recepcionista, la cajera y el resto ven «Vetline» en vez del nombre de
su clínica, y el ícono genérico en vez del logo. El título de Inicio también cambia: la
administración lee «Clinica Demo Vetline» y los demás, «Inicio».

**Cómo se comprobó:** tres capturas del mismo Inicio —administradora, médica y recepción— tomadas
una detrás de otra en el mismo ambiente, más el 403 que el recorrido automático anotó en
`/mi-perfil/calendario` con la médica. El guardián está en
`backend/src/routes/admin.routes.ts`, pocas líneas después del `adminRouter.use(authenticate…)`.

**No es la única ruta que cae por el mismo guardián.** Con recepción también devuelven 403
`GET /api/admin/mi-correo` y `GET /api/admin/estado-suscripcion`. El segundo puede ser deliberado
—el estado de la suscripción es de la administración—, pero el primero es, por su nombre, «mi
correo»: es el que alimenta la banda de «Verifique su correo», así que hoy **una persona que no
administra nunca ve ese aviso aunque su dirección esté sin confirmar**. Conviene revisar los tres
juntos cuando se toque el guardián.

**Efecto en el manual:** las capturas del manual se toman con el rol al que le corresponde cada
pantalla, así que algunas muestran el nombre de la clínica y otras no. El capítulo de Inicio lo
advierte.

---

## V-011 · «Hoy» en Inicio es el día del servidor, no el de la clínica

**Pantallas:** Inicio (las tarjetas **Citas de hoy**, **En sala de espera** y **Cobrado hoy**) y,
por el mismo motivo, cualquier otra que cuente «hoy» en SQL.

**Qué se esperaba:** que «hoy» sea el día de la clínica. Es una regla que el repositorio ya tiene
escrita y con verificador propio (D-010, `verificar_dia_de_la_clinica.ts`), porque entre las 18:00
y la medianoche de Costa Rica el servidor —que corre en UTC— ya está en el día siguiente.

**Qué pasa:** la misma pantalla se contradice. A las 20:42 del sábado 5 de diciembre, Inicio
mostraba en su encabezado **«Sábado, 5 de diciembre»** y, debajo, **«CITAS DE HOY: 1»**. Esa cita
es la del **domingo 6 a las 09:00**, y es la única que hay: el 5 no hay ninguna. **Agenda › Centro
de comando**, que sí usa el día de la clínica, mostraba **0 citas hoy** al mismo tiempo.

**Dónde está:** `backend/src/routes/inicio.routes.ts`, líneas 49, 51, 56 y 85-87: `WHERE fecha =
CURRENT_DATE`. `CURRENT_DATE` lo evalúa Postgres con la zona de la sesión, y la sesión no fija
ninguna: el contenedor de la base reporta `TimeZone = Etc/UTC`.

**Cómo se comprobó:** las dos pantallas abiertas una detrás de otra en el navegador; la consulta
`SELECT fecha, hora_inicio FROM citas` sobre la base de esta sesión, que devuelve una sola cita, la
del 6; y `SHOW timezone` más `SELECT current_date` contra la misma base, que a las 02:42 UTC
devolvían `Etc/UTC` y `2026-12-06`.

**El alcance puede ser mayor y vale la pena medirlo:** el backend usa `CURRENT_DATE` en **140**
lugares fuera de los guiones. No todos están mal —muchos comparan rangos, donde un día de
corrimiento no cambia el resultado—, pero el arreglo del D-010 fue sobre
`new Date().toISOString()` en TypeScript, y esta es la misma idea del lado del SQL. El frontend
tiene al menos un caso equivalente: la fecha por omisión de **Nueva Cita** se calcula con
`new Date().toISOString().slice(0, 10)` en `NuevaCitaModal.tsx`.

**Efecto en el manual:** el capítulo de Inicio describe qué cuenta cada tarjeta y no promete en qué
huso. El de la agenda describe el centro de comando como la pantalla del día.

---

## V-012 · «Dia» sin tilde en el selector de la agenda

**Pantalla:** **Agenda › Calendario**.

**Qué pasa:** el primer botón del selector de período dice **«Dia»**, sin tilde, mientras que el
botón **«Día»** del selector de al lado —**Ver por: Día / Médico / Sala**— sí la lleva. Dos
palabras iguales, una al lado de la otra, escritas distinto.

**Cómo se comprobó:** leído en la captura de la pantalla, con recepción.

**Un tercer caso, y este es una frase entera:** la pestaña **Laboratorio** del paciente dice
«Registre un estudio ya realizado con su archivo, o **dejelo** pendiente si el resultado
**todavia** no **llego**. **Tambien** entra lo que el cliente trae de otra **clinica**». Cinco
palabras sin tilde en una sola oración. Está en
`frontend/src/components/expediente/PestanasExpediente.tsx`, líneas 979-980.

**Un segundo caso, en otra pantalla:** la **Ficha del propietario** (se abre al hacer clic en el
nombre, en **Clínica › Propietarios**) tiene una pestaña **«Linea de tiempo»**, sin tilde, mientras
que la ficha del paciente la escribe **«Línea de tiempo»**, con tilde. Las dos pestañas son la
misma idea y están a un clic de distancia.

---

## V-013 · No hay hoja de hospitalización ni tablero de internados

**Dónde:** el expediente, para un paciente que se queda varios días.

**Qué se esperaba:** al escribir el capítulo de hospitalización y cirugía, una hoja de
internamiento por turnos —constantes, fluidoterapia, medicación horaria, quién hizo cada cosa— y
una pantalla que liste los internados del día.

**Qué hay:** la [[atención]] abierta con la marca de **estancia** (`es_estancia`,
`estancia_motivo`, `ingreso_en`, `salida_en`), el reloj corriendo en el encabezado, y la lista **En
la clínica ahora** de Inicio, que muestra a todos los que entraron y todavía no salieron —
internados y de paso mezclados, distinguidos por la marca de estancia—. Lo que se le va haciendo
al paciente se carga en **Lo realizado**, sin turnos ni horas.

**Cómo se comprobó:** recorrido en el navegador sobre una atención abierta, más una búsqueda en el
código (`estancia.ts`, `IngresoYSalida.tsx`, `EnLaClinicaAhora.tsx`) y en las especificaciones.
«Hospitalización» aparece en los prompts como **línea de negocio** y como **plantilla de
consentimiento**, nunca como un módulo con pantallas propias.

**Efecto en el manual:** el capítulo describe lo que hay y dice explícitamente lo que no hay, en
vez de inventar una hoja de internamiento. No es un defecto del sistema: es una función que no
está ni construida ni especificada, y conviene decidir si hace falta antes de que una clínica con
internados la pida.

---

## V-014 · La ficha del propietario no se abre desde donde parece

**Pantalla:** **Clínica › Propietarios**.

**Qué pasa:** la fila entera de la tabla se ve pulsable —cambia de color al pasar el cursor— pero
**solo el nombre abre la ficha**. Hacer clic en el teléfono, el correo o la columna de mascotas no
hace nada. El nombre tampoco es un enlace: es un `<button>` sin `href`, así que no se puede abrir
en otra pestaña ni copiar la dirección.

**Cómo se comprobó:** en el navegador, haciendo clic en varias celdas de la primera fila; y en
`frontend/src/pages/admin/Propietarios.tsx`, donde el `onClick` que abre la ficha está en el
nombre y el resaltado del `hover` está en el `<tr>`.

**Efecto en el manual:** el capítulo dice «al hacer clic en el **nombre**», con el nombre en
negrita, para que nadie pierda tiempo probando en el resto de la fila.

---

## V-015 · A la pantalla de cobro se puede llegar sin la sesión de caja, y entonces no cobra — **CORREGIDO**

**Pantalla:** **Caja › Cobro** (`/ventas/cobro`).

**Qué se esperaba:** que, con la caja abierta, la pantalla de cobro cobre, se llegue por donde se
llegue.

**Qué pasa:** la pantalla toma la sesión **de la dirección** (`?sesion=…`), no de la sesión abierta
de la clínica. Si se llega sin ese parámetro, muestra «Sin sesión de caja: abra una para poder
cobrar» y el botón **Cobrar (F4)** queda deshabilitado — **con una cuenta cargada y con la caja
abierta**.

**Dos caminos reales llevan ahí sin el parámetro**, y el segundo es el que más duele:

1. el buscador {{Ctrl+K}} → **«Cobrar»** (grupo *Crear*), que navega a `/ventas/cobro`
   (`frontend/src/lib/comandos.ts`, línea 157);
2. el botón **«Nueva venta»** de la pantalla del tiquete ya impreso, que hace lo mismo
   (`frontend/src/pages/ventas/TiqueteTermico.tsx`, línea 82) — y es justo lo que un cajero
   presiona después de cada venta.

**Cómo se comprobó**, en el navegador y con la caja de la clínica abierta:

| Camino | Dirección | Aviso de «sin sesión» | Cobrar (F4) |
|---|---|---|---|
| Desde **Caja del día › Cobrar** | `/ventas/cobro?sesion=…` | no | habilitado al cargar la cuenta |
| Entrando a `/ventas/cobro` | sin parámetro | **sí** | **deshabilitado** |

Con la segunda, se cargó una línea de verdad —«Consulta general», Neto ₡25 000,00— y el botón
**siguió deshabilitado**. En el código, `disabled={!sesionId || !totales || totales.saldo <= 0}`:
sin `sesionId` no se habilita nunca, no importa lo que tenga la cuenta.

**Efecto en el manual:** el capítulo de caja dice que se entre siempre desde **Caja del día**, y
advierte los dos caminos que no funcionan. Un manual que no lo dijera dejaría al cajero probando.


**Corregido el 2026-12-07**, en integración. Comprobado de nuevo en el navegador: entrando directo a `/ventas/cobro`, sin el parámetro de la sesión, la pantalla abre la cuenta y **Cobrar (F4)** queda habilitado — la sesión la toma de la clínica, no de la dirección. El capítulo de caja ya no advierte nada y su captura del aviso se borró.

---

## V-016 · El «Visto» de las conversaciones directas no se dibuja

**Pantalla:** **Chat del equipo** (`/chat` y el panel lateral), una conversación directa.

**Qué se esperaba:** que, en una directa, el autor vea si el otro ya leyó. Es lo que pide el
prompt 18 («En las directas se ve "Visto"») y lo que el propio backend da por hecho: el comentario
de `backend/src/chat/mensajes.ts` dice «…que es lo que hace el "Visto"».

**Qué pasa:** no aparece en ninguna parte. El dato **sí viaja**: `GET /chat/conversaciones/:id`
devuelve `participantes[].ultimoLeidoEn`, y el frontend lo recibe tipado
(`DetalleDeConversacion` en `frontend/src/lib/chatApi.ts`). Lo que no existe es el lugar donde se
pinte: en `HiloChat.tsx` la palabra «Visto» no aparece, y `detalle` solo se usa para la lista de
participantes a mencionar.

**Cómo se comprobó:** en el navegador, con dos sesiones a la vez —Karla en recepción y la Dra.
Ramírez—. Karla mandó dos mensajes, la médica abrió el hilo (el contador bajó de 2 a 0 de su
lado) y del lado de Karla la burbuja siguió igual: hora, «Corregir» y «Eliminar», nada más.

**Efecto en el manual:** el capítulo dice que **abrir la conversación es leerla** y que el
contador del otro se apaga, que es lo que de verdad pasa. No promete un acuse de lectura.

---

## V-017 · «Avisar al médico» existe en el servidor, pero ningún botón lo usa

**Pantallas:** **Inicio** y **Caja**, el bloque «En la clínica ahora».

**Qué se esperaba:** que el aviso que manda la caja con el cliente delante sea **otra clase de
mensaje**: marca ámbar en la bandeja, sonido propio y, si pasan quince minutos sin leerse, un
recordatorio. Todo eso está construido —`es_aviso` en `chat_mensajes`, `aviso_pendiente` y
`aviso_desde` en `chat_participantes`, el conteo `avisoEsperandoMinutos`, el aviso repetido de
`IconoChat.tsx` y las dos notas que suben de `avisoSonoro.ts`—.

**Qué pasa:** la única puerta de entrada a todo eso es `POST /chat/avisar-al-medico`
(`backend/src/routes/chat.routes.ts`, línea 291), y **nadie la llama**. El cliente la tiene
escrita (`chatApi.avisarAlMedico`) y no la usa ningún componente. El botón **«Avisarle al
médico»** de «En la clínica ahora» abre el chat con el texto y el enlace puestos
(`abrirChat({ contextoTipo: "atencion", … })`), y el mensaje sale como cualquier otro: sin
`esAviso`, sin marca ámbar, sin insistencia.

**Cómo se comprobó:** buscando `avisarAlMedico` en todo `frontend/src` —una sola aparición, la
declaración— y leyendo el `onClick` del botón en
`frontend/src/components/expediente/EnLaClinicaAhora.tsx`, línea 155.

**Efecto en el manual:** el capítulo describe el botón por lo que hace —abre el chat con el
médico de esa atención, con el mensaje y el enlace escritos— y **no menciona** la marca ámbar ni
el recordatorio a los quince minutos, que hoy no se disparan desde ninguna pantalla.

---

## V-018 · El pedido «cárgale esto» no tiene pantalla

**Pantallas:** el chat y la atención abierta.

**Qué se esperaba:** lo que pide el §4 del prompt 18: que un mensaje ligado a una atención le
ofrezca a recepción el botón **«Cargar en la atención»**, que quien no es médico pueda
**transcribir la receta como borrador**, que cada línea quede marcada «transcrita por [nombre],
pendiente de confirmación del médico» y que el médico la **confirme con un clic**.

**Qué pasa:** el mecanismo está entero **en el servidor** y no tiene ni un control en pantalla:

| Lo que existe | Dónde | Pantalla |
|---|---|---|
| Las cuatro columnas de la línea transcrita | migración 195 (`receta_items`) | — |
| Transcribir una línea como borrador | `receta.ts`, parámetro `transcrita` | **no hay** |
| Confirmar una o todas | `confirmarLineasTranscritas()` | **no hay** |
| El bloqueo del cierre | `atencion.ts`, línea 946 | el mensaje sale al cerrar |
| El permiso `atencion.cargar_items` | migración 195, apagado por omisión | está en la matriz |

La palabra «transcrita» no aparece **en ningún archivo** de `frontend/src`.

**Cómo se comprobó:** buscando `transcrita`, `cargar_items` y «Cargar en la atención» en todo
`frontend/src` —cero resultados— contra los quince usos del backend.

**Efecto en el manual:** el capítulo explica la **regla** —una receta que dictó el médico y
escribió otra persona no se emite sin su confirmación, y la atención no cierra hasta entonces— y
cita el mensaje real del cierre. No describe botones que no están.

---

## V-019 · Dos cosas del chat se pueden hacer por la API y no desde la pantalla

**Pantalla:** **Chat del equipo**.

**Qué se esperaba:** poder mantener el catálogo de mensajes rápidos de la clínica (hay un permiso
dedicado, `chat.rapidos_editar`, encendido para el administrador) y poder **agregar o sacar gente
de un grupo** después de crearlo.

**Qué pasa:** las dos rutas existen —`POST /chat/rapidos` y
`PATCH /chat/conversaciones/:id/participantes`— y ninguna pantalla las llama. Los cinco mensajes
rápidos que se ven son los que siembra la migración 195, iguales para todas las clínicas, y un
grupo queda con las personas que tenía al crearse.

**Cómo se comprobó:** las dos rutas en `backend/src/routes/chat.routes.ts` (líneas 100 y 149)
contra `frontend/src`, donde `rapidos` solo aparece dentro de `HiloChat.tsx` —para dibujar los
botones— y `participantes` solo para contar y para listar a quién mencionar.

**Efecto en el manual:** el capítulo nombra los cinco mensajes rápidos tal como vienen y dice que
un grupo se arma al crearlo. No manda a nadie a buscar una pantalla de configuración que no está.


**Corregido a medias el 2026-12-14**: los participantes de un grupo **ya se administran desde la pantalla** —agregar, sacar y salir—, y entrar y salir queda escrito en el hilo. Lo que sigue sin pantalla es **el catálogo de mensajes rápidos**: los cinco que se ven siguen siendo los que siembra la migración 195, iguales para todas las clínicas.

---

## V-020 · El botón de mencionar muestra la primera palabra del nombre

**Pantalla:** **Chat del equipo**, un grupo o el canal «General».

**Qué se esperaba:** poder distinguir a quién se está mencionando.

**Qué pasa:** el botón y el texto que se inserta usan `nombre.split(" ")[0]`
(`HiloChat.tsx`). Con los nombres reales de la clínica eso da botones que dicen **«Dra.»** —dos
veces, uno por cada médica— y **«QA»** tres veces, y al pulsarlos el cuadro queda con `@Dra. `.
La mención **sí llega a quien corresponde** —viaja el identificador de la persona, no el texto—,
pero en pantalla no se sabe a cuál de las dos se eligió.

**Cómo se comprobó:** en el navegador, en el canal «General» de la clínica del manual: la fila de
mencionar mostró `Demo · Diego · Dra. · Dra. · Esteban · Juanita · Karla · Marcela · Natalia ·
Paola · Pepe · QA · QA · QA · Rodolfo`. Al pulsar el primero, el cuadro quedó con `@Dra. `.

**Efecto en el manual:** el capítulo explica que se menciona **pulsando a la persona en la fila de
"Mencionar"**, y advierte que el botón muestra solo la primera palabra del nombre, así que
conviene fijarse en el orden —la lista va alfabética— antes de pulsar.

---

## V-021 · La auditoría muestra direcciones de la API en la columna «Qué pasó»

**Pantalla:** **Administración › Catálogos y cumplimiento › Auditoría**.

**Qué se esperaba:** lo que la propia pantalla promete arriba — «Lo que pasó en el sistema, de
todas las fuentes: **anulaciones y descuentos autorizados, cambios de política y de precio,
ajustes de inventario, fusiones de clientes, cambios de roles y exportaciones**».

**Qué pasa:** la mayoría de las filas dice cosas como `POST /api/asesor/preguntar`,
`PUT /api/citas/agenda/preferencias` o
`POST /api/expediente/atenciones/ec928664-…/latido`, con el módulo en «sistema». El desplegable
**Qué pasó** —que debería ser la lista de acciones auditables— ofrece esas mismas cadenas con su
conteo: «POST /api/expediente/atenciones/ec928664-…/latido (184)».

Las filas con nombre propio existen y se ven bien —`modulo_habilitado`,
`admin_vio_caso_de_otro_medico`—, pero quedan sepultadas entre cientos de llamadas técnicas, y
entre ellas el **latido** de la atención, que no es una acción de nadie: es el aviso automático
que manda la pantalla abierta.

**Por qué pasa:** la columna y el filtro pintan `e.tipo` tal cual
(`frontend/src/pages/admin/AdministracionCompleta.tsx`, líneas 1509 y 1539), y para la fuente
genérica ese campo es `MÉTODO /ruta`. No hay traducción ni filtro previo.

**Cómo se comprobó:** en el navegador, con la clínica del manual; la captura
`admin-auditoria.webp` del propio manual lo muestra. El desplegable se leyó entero.

**Efecto en el manual:** el capítulo describe **para qué sirve** la auditoría y qué columnas
tiene, dice que se exporta, y **advierte que hoy la columna «Qué pasó» trae direcciones internas
del sistema** en vez de nombres de acciones, con la indicación de buscar por fecha y por persona
—que sí funcionan— mientras eso no se corrija. Es la tercera vez que aparece el mismo patrón que
está anotado en la memoria del proyecto: una etiqueta que promete algo que el contenido no
cumple.

---

## Cómo se usó esta lista al escribir

Cada vacío tiene una línea «**Efecto en el manual**», y no es decorativa: es la regla con la que
se escribió el capítulo correspondiente. En resumen, tres maneras de tratarlos:

| Cuando el vacío es… | El manual… |
|---|---|
| Un control que no hace nada | **Lo nombra y no le atribuye comportamiento.** Es lo único que se puede escribir sin inventar |
| Una función que existe solo en el servidor | **Explica la regla** —que la atención no cierra con receta sin confirmar— y **no describe botones que no están** |
| Una pantalla que muestra algo técnico o confuso | **Lo advierte** y dice qué sí sirve mientras tanto |

> **Nada de esto se corrigió en esta sesión**, que era de documentación. Las correcciones las
> decide quien lleva el código, y esta lista está escrita para que las pueda tomar sin volver a
> investigar: cada entrada trae el archivo, la línea y cómo reproducirlo.

## Defectos del propio manual

Por simetría, los que aparecieron en el manual mismo y **sí se corrigieron**, porque eran míos:

| Qué pasaba | Cómo se encontró | Qué se hizo |
|---|---|---|
| 15 celdas de tabla rotas: la barra de `[[clave\|texto]]` partía la fila | Al marcar los términos del glosario | El renderizador acepta la barra escapada y **avisa** cuando una fila tiene más celdas que su encabezado |
| La portada de impresión no salía | El verificador del HTML, al emular la impresión | La regla que la escondía en pantalla ganaba por orden; ahora lleva `!important` con el motivo escrito |
| Marcas numeradas fuera del recorte | El guion de capturas | Avisa y salta la marca, en vez de dibujar un rectángulo de alto negativo |

Están contados acá porque el criterio es el mismo: **lo que se encuentra se escribe, aunque sea
propio**.


---

## V-022 · Tres pantallas tutean o vosean, y el resto trata de usted

**Pantallas:** la **línea de tiempo** del paciente, el **reporte de Grooming** y el panel de
**laboratorio**.

**Qué se esperaba:** el trato de usted, que es el del resto del sistema y el que el manual usa.

**Qué pasa:** tres textos en segunda persona del voseo, y uno sin tildes:

| Dónde | Lo que dice |
|---|---|
| Línea de tiempo | «**Elegí** un evento para leerlo completo al lado» |
| Reporte de Grooming | «**Marcala** en Catálogo de servicios» |
| Laboratorio | «Registre un estudio ya realizado con su archivo, o **dejelo** pendiente si el resultado **todavia** no **llego**. **Tambien** entra lo que el cliente trae de otra **clinica**» |

El tercero además **mezcla el usted con la falta de tildes**: «Registre» está bien y las cuatro
palabras siguientes no.

**Cómo se comprobó:** en el navegador, y en el código —
`frontend/src/components/expediente/PestanasExpediente.tsx` líneas 1308 y 1554, y
`frontend/src/pages/admin/ReporteGrooming.tsx` línea 353—.

**Efecto en el manual:** las tres frases se **citan tal cual** cuando el capítulo las cita, porque
es lo que la persona va a leer en pantalla; el texto propio del manual sigue tratando de usted.
Es la misma familia del **V-002**, que ya anotaba la mezcla de tratos en la pantalla de ingreso.
---

## V-023 · Un certificado de vacunas emitido con un error no se puede dar de baja

**Dónde:** pestaña **Vacunas** del paciente, y la página pública de verificación.

**Qué se esperaba:** que un certificado emitido por error pudiera revocarse, como se puede con el
carné de la app. Un certificado es un documento que sale de la clínica con su firma: si lleva un
dato mal, hace falta poder decir «ese ya no vale».

**Qué pasa:** el único botón que corta enlaces es **Dar de baja el carné de la app**, y en el
código corta exclusivamente las filas cuyo `contenido->>'documento'` es `'carne'`
(`backend/src/appCliente/carne.ts`, `revocarCarnesDeMascota`). El certificado que emite el médico
—el del botón **Certificado de vacunas**— **no tiene ninguna pantalla que lo revoque**, aunque la
columna `revocado_en` de `exp_certificados_vacunas` exista desde la migración 249 y la página
pública ya sepa tratar un enlace cortado.

**Cómo se comprobó:** leyendo `revocarCarnesDeMascota` y `carnesVivos`, que filtran por
`documento = 'carne'`, y recorriendo la pestaña **Vacunas** en el navegador: los tres botones son
**Certificado de vacunas**, **Enviárselo al cliente** y **Dar de baja el carné de la app**.

**Efecto en el manual:** el capítulo de certificados **decía que un certificado se podía revocar**,
y no es así. Se corrigió el 15 de diciembre: la sección pasó a llamarse «Dar de baja el carné de la
app» y dice con todas las letras que el certificado del médico no se da de baja desde ninguna
pantalla, y qué hacer en su lugar.

---

## V-024 · El cierre del día no deja ver si ya se cerró

**Dónde:** **Finanzas › Cierre del día**.

**Qué se esperaba:** que la pantalla dijera si el día **ya está cerrado**, quién lo cerró y
cuándo. Es la misma necesidad que resuelve el arqueo de caja, que sí lo muestra.

**Qué pasa:** el botón **Cerrar el día** está siempre disponible y la pantalla no muestra ningún
estado de cierre: abriendo el mismo día dos veces se ve lo mismo antes y después.

**Cómo se comprobó:** en el navegador, con el usuario **contador**, sobre el 30 de noviembre —el
día con más cobros de la clínica de demostración— y sobre el día de hoy sin ventas.

**Efecto en el manual:** el capítulo describe el botón y qué hace, y **no promete** un estado de
cierre que la pantalla no tiene.

---

## V-025 · Las capturas del expediente dejaron de encontrarse por rol

**Dónde:** las pestañas del expediente (`PestanasExpediente.tsx`).

**Qué se esperaba:** que `getByRole("button", { name: "Vacunas", exact: true })` encontrara la
pestaña, como hacía hasta la entrega del 6 de diciembre.

**Qué pasa:** el localizador por rol **ya no las encuentra** —el mismo síntoma que tuvieron las
capturas de laboratorio cuando la barra se volvió pegajosa—, aunque el texto del botón sigue siendo
exactamente «Vacunas». Con un localizador por texto se encuentran sin problema.

**Cómo se comprobó:** tres capturas del guion 10 fallaron por tiempo agotado esperando el
localizador, y un volcado de `document.querySelectorAll("button")` en la misma página mostró el
botón con su texto exacto. Con `locator("button").filter({ hasText: /^Vacunas$/ })` anda.

**Efecto en el manual:** ninguno sobre el contenido. Es un aviso para quien toque los guiones: en
el expediente hay que localizar **por texto**, no por rol. Puede ser síntoma de algo del árbol de
accesibilidad de esa barra, y por eso queda anotado y no sólo arreglado.

---

## V-026 · «Consultas por completar» sale siempre vacía

**Dónde:** **Clínica › Consultas por completar** (`/admin/consultas-por-completar`).

**Qué se esperaba:** la lista de las consultas que se cerraron con algo sin llenar. Es la
contraparte de que el cierre de la atención ya no se trabe: lo que antes era una pared se anota y se
revisa después. Sin esta pantalla, lo anotado no lo lee nadie.

**Qué pasa:** la pantalla contesta **siempre** «No hay consultas por completar en este rango»,
aunque haya consultas marcadas. La llamada devuelve **HTTP 500**.

**Cómo se comprobó:** en la clínica de demostración, por el camino real.

1. Se abrió una atención de Cleo y se cerró **sin evaluación y sin diagnóstico**. El resumen de
   cierre mostró la advertencia ámbar correcta y la atención se firmó.
2. En la base, la fila quedó bien: `cerrada_incompleta = true` y `faltantes_al_cerrar` con las dos
   frases.
3. La consulta que usa la pantalla, corrida a mano contra la base, **devuelve esa fila**.
4. La pantalla, sin embargo, sigue vacía. Llamando al endpoint desde la propia página:
   `GET /api/expediente/atenciones/incompletas` → **500**.
5. En la bitácora del servidor: `GET /expediente/atenciones/:id error: invalid input syntax for type
   uuid: "incompletas"`.

**La causa, medida:** en `backend/src/routes/expediente.routes.ts`, `/atenciones/:id` se registra en
la **línea 1438** y `/atenciones/incompletas` en la **2069**. Express toma la primera que coincide,
así que «incompletas» entra como si fuera el id de una atención. El comentario que está arriba del
endpoint dice justamente lo contrario —«Va ANTES de `/atenciones/:id` en este archivo por el orden
de rutas de Express»—, así que la intención estaba y el orden quedó al revés.

**Efecto en el manual:** el capítulo describe la pantalla y **avisa que hoy sale siempre vacía**,
con el rodeo mientras tanto: la consulta cerrada sin completar sí aparece en la línea de tiempo del
paciente. El aviso se quita cuando el defecto se corrija, igual que se hizo con el **V-015**.

---

## V-027 · Dos números con el mismo nombre en la caja del día

**Dónde:** **Caja › Caja del día**.

**Qué se esperaba:** una sola cifra de lo cobrado en la sesión. Es exactamente lo que el cambio del
19 de diciembre vino a arreglar: «la misma pantalla, dos verdades del mismo dinero».

**Qué pasa:** la pantalla tiene **dos** rótulos «Cobrado en esta sesión» y **no dicen lo mismo**:

| Dónde | Qué mostró |
|---|---|
| La **tarjeta** de arriba | ₡114 540 969,42 |
| El **título del bloque de cobros** de abajo | ₡114 648 769,42 |

La diferencia es de **₡107 800,00**.

**Cómo se comprobó:** en el navegador, con el usuario de caja, sobre la sesión abierta de la clínica
de demostración. En el código, `CajaDelDia.tsx`: la tarjeta suma `porMedio.monto_crc` —la vista nueva,
neta del vuelto— y el título del bloque vuelve a sumar `cobros.total`, que es el total del
comprobante. No se midió de dónde sale la diferencia exacta.

**Efecto en el manual:** el capítulo explica las tarjetas, que son las que se miran todo el día, y
**no cita el número del título del bloque**. Si los dos rótulos se dejan, al menos uno de los dos
tiene que cambiar de nombre — es la misma familia del hallazgo de que los nombres deben describir lo
real.

---

## V-028 · El botón de cerrar la atención dice «(F4)» y esa tecla ya no hace nada

**Dónde:** la atención en curso, botón **Cerrar la atención (F4)**.

**Qué se esperaba:** que la tecla del rótulo funcionara.

**Qué pasa:** el atajo real es **Alt+C**. La propia barra de atajos de la pantalla lo dice —«Alt+S
servicio · Alt+P producto · … · **Alt+C cerrar**»—, así que la pantalla se contradice a sí misma a
diez centímetros de distancia.

**Cómo se comprobó:** en `AtencionActual.tsx`, el manejador de teclado exige `e.altKey` y mapea
`s, p, v, d, l, r, e, c`; «F4» aparece una sola vez en todo el archivo, y es en el texto del botón.
En la caja, en cambio, **F4 sí funciona** (`Cobro.tsx`, `if (e.key === "F4")`), que es de donde viene
el rótulo.

**Efecto en el manual:** el capítulo ya no manda usar F4 para cerrar, y el capítulo de atajos lo
aclara en la misma fila: el botón todavía dice «(F4)» y la tecla que funciona es Alt+C.

---

## V-029 · «Lo que se enviaría» muestra un código del sistema al usuario

**Dónde:** **Clientes › Lo que se enviaría**, en el bloque «Lo que está pendiente y hoy no sale, y
por qué».

**Qué se esperaba:** los motivos en palabras, como el de al lado: «Ya recibió un aviso en los
últimos días».

**Qué pasa:** uno de los motivos sale como **`clinica_interna`**, tal cual, con guion bajo. La
explicación completa sí está escrita más abajo, en la fila de cada cliente: «Clínica interna o de
demostración: no sale ningún mensaje a clientes».

**Cómo se comprobó:** en el navegador, con el usuario de administración, en la clínica de
demostración: «3 Ya recibio un aviso en los ultimos dias · **2 clinica_interna**». De paso, el primer
motivo está **sin tildes** —«recibio», «ultimos»—.

**Efecto en el manual:** el capítulo cuenta el bloque y **no cita el código**: cita la explicación
larga, que es la que está bien escrita.
