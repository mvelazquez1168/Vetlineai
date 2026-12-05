# El canal de WhatsApp asistido, unido y apagado — punto 22

**Fecha:** 2026-12-04 · **Rama:** `integracion/2026-11-28` · **Migración:** 248

---

## Las tres condiciones del punto, y cómo se cumplen

| Condición | Cómo se cumple |
|---|---|
| El canal **apagado en todas las clínicas**, Medicavet incluida | Migración 248: `configuracion_notificaciones.whatsapp_asistido_activo`, `DEFAULT false`, y un `UPDATE` explícito que apaga las filas que ya existían |
| **Ningún aviso cambia de canal** por esta unión | `configuracionDeTipo` devuelve `canalEfectivo: 'correo'` para los doce tipos mientras el interruptor esté apagado, y es el único valor que `emitirNotificacion` mira |
| Los **recordatorios del 16 se comportan igual** | `recordatorios-arranque` corrido **antes y después** de la unión: mismos números —tanda diaria de 50 dueños, cola de 6—, las mismas 50 aserciones en verde |

## 1. Por qué un interruptor y no borrar lo sembrado

La migración 243 sembró `wa_configuracion_tipo` con el canal de cada tipo de aviso: **diez en
WhatsApp asistido** y los dos promocionales en correo, cada uno con su prioridad, su tope y su
vencimiento. Eso no es un valor por omisión: es la decisión del prompt 20, discutida tipo por tipo
—lo que sale de una visita primero, lo que tiene hora después, lo preventivo al final—.

Apagar el canal poniendo los diez en «correo» habría borrado esa decisión, y encenderlo después
sería volver a tomarla doce veces desde la pantalla. Con un interruptor por clínica, **apagar y
encender es un solo cambio** y lo sembrado sigue diciendo lo que la clínica quiere cuando encienda.

Eso deja una trampa que había que resolver: la pantalla mostraría «WhatsApp» en diez tipos y no
saldría ni un mensaje. Por eso `ConfiguracionDeTipo` tiene **dos** campos y no uno:

- `canal` — lo que la clínica eligió;
- `canalEfectivo` — por dónde sale **hoy**.

`emitirNotificacion` mira solo el segundo. Si mirara el primero y tuviera que acordarse de consultar
el interruptor aparte, el día que alguien se olvide sale un mensaje que nadie pidió.

## 2. Qué pasa exactamente mientras está apagado

- Un aviso de un cliente que **prefiere WhatsApp** vuelve al camino de antes de la unión: la
  mensajería del CRM, el mismo que existía desde la migración 153. Medido en el verificador: queda
  `enviada` por `whatsapp`, **no** `asistida`.
- **No se crea ni una fila en `wa_envios`.** Medido: antes 5, después 5.
- `crearEnvioAsistido` se niega con el motivo **`canal_apagado`**. La guarda se vio fallar: no está
  solo para el camino de hoy, sino para que una pantalla, un guion o un reintento nuevo no la
  saltee.
- La bandeja de **CRM › WhatsApp** devuelve `canalActivo: false` y lo dice en pantalla. Sin eso, una
  bandeja vacía porque el canal está apagado y una bandeja vacía porque hoy no hay avisos se ven
  igual, y recepción esperaría mensajes que no van a llegar nunca.

## 3. Cómo encenderlo para una clínica

**Administración › Notificaciones › WhatsApp asistido**:

1. escribir el **número de WhatsApp de la clínica**;
2. marcar **«Despachar avisos por WhatsApp»**;
3. **Guardar el número y el canal**.

**Sin número no se puede encender** —el backend responde 400 y la pantalla lo dice antes del clic—:
recepción tiene que saber desde qué cuenta está escribiendo, y el cliente tiene que recibir el
mensaje de un número que reconozca.

Desde ese momento, cada aviso que se genere para un cliente que consintió WhatsApp se arma en la
bandeja en vez de salir por correo. Lo que ya salió no se toca. Para apagarlo se desmarca: lo que
está en la bandeja se puede seguir despachando y los avisos nuevos vuelven al correo.

## 4. Qué verá recepción

En **CRM › WhatsApp**, hoy: el aviso **«El canal de WhatsApp está apagado»**, con que los avisos
están saliendo por correo y quién lo enciende. Nada más: la lista está vacía.

Con el canal encendido, lo que describe `docs/ayuda/whatsapp-asistido.md`: el resumen del día
(«Hoy: 12 mensajes por despachar»), la lista ordenada por urgencia, y por cada fila el cliente, la
mascota, el teléfono y el texto completo. **Enviar por WhatsApp** abre el chat del cliente con el
texto ya escrito; de vuelta en Vetline, **Ya lo envié** y qué contestó —Respondió, Agendó, No le
interesa, Número equivocado, Sin respuesta—. **Agendó** lleva a la agenda con el cliente y la
mascota cargados.

El manual se corrigió: empezaba describiendo un canal que funciona, y hoy lo primero que dice es
que está apagado y cómo encenderlo.

## 5. Tres defectos reales que esta unión destapó

### D-014 — la migración 253 de la app del cliente borra `whatsapp_asistido` del CHECK

`253_app_cliente_fase4.sql`, en `app-cliente/fase-1`, rehace `notificaciones_canal_check` y lo deja
en `('correo','whatsapp','push')`, **sin `whatsapp_asistido`** —que la 243 había agregado—. Tiene el
número más alto, así que corre última y gana.

Hoy no se nota porque el canal está apagado y nadie escribe ese valor. El día que la app se una, se
despliegue y alguien encienda WhatsApp, guardar el aviso falla con `23514`.

**Se vio de verdad**, no se dedujo: la base de desarrollo es compartida con la otra copia de trabajo
y ya tenía el CHECK de la 253; `verificar_whatsapp_asistido` falló con ese error exacto hasta que la
248 lo dejó completo otra vez. Queda abierto como **D-014** y anotado en el informe de la unión de la
app, que es quien tiene que cerrarlo dejando los cuatro valores.

### `GET /whatsapp/metricas` calculaba «hoy» en UTC

`new Date().toISOString().slice(0, 10)` para el día por omisión de las métricas: el patrón exacto
que cerró **D-010**. Con el servidor en UTC, a partir de las 18:00 de Costa Rica el día ya es el
siguiente, así que las métricas de la tarde se irían a mañana y el tablero del día se vería vacío
justo cuando recepción termina de despachar.

Lo encontró el verificador `dia-de-la-clinica`, que revisa los 384 archivos del backend buscando
ese patrón — la guarda que se puso al cerrar D-010 hizo su trabajo sobre código que no existía
cuando se escribió. Corregido con `fechaHoyEnZona(req.auth!.zonaHoraria)`.

### El verificador del canal solo pasaba de día

`verificar_whatsapp_asistido` pasaba entero cuando se escribió —de día— y falla a las 2 de la
madrugada, que es cuando se corrió al unirlo: el
cliente del fixture no tenía franja horaria propia, así que `puedeEnviar` aplicaba la de la clínica
—08:00 a 20:00— y **reprogramaba** el aviso en vez de mandarlo al canal. El aviso quedaba `encolada`
y dos aserciones fallaban.

No es un defecto del canal: es un verificador que dependía del reloj. El fixture ahora le pone al
cliente la franja `00:00–23:59`, con el motivo escrito al lado. Se encontró porque esta unión se
hizo de noche; corrido de día, habría entrado a la cadena con la bomba puesta.

## 6. Lo que se midió, con números

| Qué | Antes de la unión | Después |
|---|---|---|
| `recordatorios-arranque` | 50 aserciones OK, salida 0 | **igual** |
| La tanda diaria del arranque | 50 dueños | **50 dueños** |
| La cola del primer día | 6 dueños | **6 dueños** |
| Clínicas con el canal encendido | — | **0** (aserción en el verificador) |
| `verificar_whatsapp_asistido` | 43 aserciones (de la rama) | **52**, con las 9 del interruptor |

Las únicas tres diferencias entre las dos corridas del arranque son **el orden de dos listas sin
`ORDER BY`** (los mismos clientes, en otro orden) y **el token aleatorio del enlace de baja**, que es
distinto cada vez por diseño. Ninguna es un número.

## 7. Medido en producción, después de desplegar

`57eedc1` desplegado, migraciones 243 y 248 aplicadas, `app.vetlineai.com` y `/api/health` en 200.
Leído de la base de producción:

| Clínica | Canal | Número |
|---|---|---|
| Medicavet | **apagado** | — |
| Clínica Demo Vetline | **apagado** | — |
| VetGlobal | **apagado** | — |
| GastroCare Vet | **sin fila** en `configuracion_notificaciones` → apagado | — |

`wa_envios`: **0 filas**. `wa_configuracion_tipo`: 48 filas —cuatro clínicas por doce tipos—, 40 en
WhatsApp asistido y 8 en correo, que es la semilla intacta. Y el CHECK del canal quedó con
`whatsapp_asistido`, que es justo lo que D-014 va a volver a romper si la unión de la app no lo
cuida.

La clínica sin fila importa: `canalAsistidoActivo` devuelve `false` cuando no hay fila, así que
«nunca se configuró» y «apagado» son lo mismo. No hay un estado intermedio donde el canal esté
encendido por omisión.

## 8. Lo que NO se hizo

- **No se corrieron los datos de demostración del canal** (`sembrar_whatsapp_demostracion.ts`). El
  informe de la rama decía que había que correrlos al unir, y no corresponde: sembrarían una bandeja
  de mensajes por despachar en una clínica cuyo canal está apagado. El guion queda listo para cuando
  Miguel lo encienda.
- **No hubo pasada por navegador.** El interruptor, el aviso de la bandeja y el texto por tipo se
  verificaron por el verificador y por `tsc`, no mirándolos en pantalla.
- **No se encendió el canal en ninguna clínica**, ni en la de demostración.

## 9. De paso

**«Hoy: 12 mensaje(s) por despachar»** en la bandeja: el mismo «(s)» que se corrigió ayer en el
botón de clientes perdidos. Ahora dice «1 mensaje» o «12 mensajes». Se corrigió acá porque esta
unión toca esa pantalla; el resto de los «(s)» del sistema sigue siendo una pasada de redacción
aparte.
