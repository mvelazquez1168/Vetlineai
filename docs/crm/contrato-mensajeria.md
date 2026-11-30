# Contrato del proveedor de mensajería

Este documento es lo que hace falta para conectar un proveedor real —Converza— **sin tocar el CRM**.
Lo escribe el prompt 03; la conexión real va en un prompt aparte.

Hoy hay una sola implementación, `MensajeriaSimulada`, en
`backend/src/crm/mensajeria.ts`. Es la que usan los verificadores y la demostración.

---

## 1. La interfaz de salida

```ts
export interface MensajeAEnviar {
  canal: "correo" | "whatsapp";
  /** El teléfono o el correo del destinatario, ya validado por el CRM. */
  destino: string;
  texto: string;
  /** Opcional: para que el proveedor pueda correlacionar la respuesta. */
  referencia?: string;
}

export interface ResultadoProveedor {
  entregado: boolean;
  /** El identificador del proveedor. Se guarda en `crm_mensajes`. */
  proveedorMensajeId?: string;
  /** Si no se entregó: por qué, en una frase que una persona pueda leer. */
  error?: string;
}

export interface ProveedorMensajeria {
  nombre: string;
  enviar(m: MensajeAEnviar): Promise<ResultadoProveedor>;
}
```

Para conectar el proveedor real:

```ts
import { usarProveedorMensajeria } from "./crm/mensajeria";
usarProveedorMensajeria(new MensajeriaConverza(/* credenciales */));
```

No hay nada más que cambiar. El CRM ya resolvió, antes de llamar a `enviar`, **todo** lo que no es
del proveedor:

- el consentimiento para ese canal y esa finalidad;
- que la mascota no esté fallecida;
- que el dato de contacto exista y tenga forma válida;
- la franja horaria (y si está fuera, reprograma en vez de descartar);
- el tope de mensajes promocionales del mes;
- la ventana de duplicados.

**El proveedor no decide nada de eso.** Su única responsabilidad es entregar el texto y decir si
pudo.

### Qué NO debe hacer el proveedor

- **No reintentar solo.** Un reintento que el CRM no ve es un mensaje que no se cuenta para el tope
  ni para la ventana de duplicados. Si hace falta reintentar, se resuelve en el CRM.
- **No armar el texto.** El contenido lo decide quien manda el mensaje; el proveedor transporta.
- **No consultar la base.** La interfaz recibe todo lo que necesita por parámetro.

---

## 2. La entrada de respuestas

Las respuestas del cliente entran por una sola puerta:

```
POST /api/crm/respuestas
{ "canal": "whatsapp", "remitente": "+50688887777", "texto": "BAJA" }
```

o, desde el backend, por `recibirRespuesta(db, tenantId, { canal, remitente, texto })`.

Lo que hace el CRM con eso:

1. **Identifica al cliente** por el teléfono (comparando solo los dígitos) o por el correo. Si no lo
   reconoce, **la respuesta se guarda igual**: un mensaje de alguien que no está en la base es
   justamente lo que hay que poder ver.
2. **Si el texto es una palabra de baja** —`baja`, `stop`, `cancelar`, `no mas`, `salir`, más las
   que agregue la clínica en `crm_palabras_baja`— retira el consentimiento de **promociones** de ese
   canal, lo deja en el historial con fuente `respuesta_cliente` y le confirma al cliente.
   El consentimiento de **salud** no se toca: nadie que escribe «baja» está renunciando a que le
   avisen de la vacuna de su perro.
3. **Registra la respuesta en la línea de tiempo** (`mensaje_respondido`).

Cuando Converza se conecte, su webhook tiene que:

- autenticarse (la forma queda para el prompt de la conexión: firma HMAC o token de servicio);
- resolver el `tenantId` —un webhook no trae sesión de usuario—;
- llamar a este mismo punto. **No** debe escribir en las tablas del CRM por su cuenta.

---

## 3. Lo que el CRM guarda de cada mensaje

En `crm_mensajes`, una fila por intento, salga o no:

| Columna | Qué guarda |
| --- | --- |
| `canal`, `finalidad`, `tipo` | Por dónde, para qué y qué clase de mensaje |
| `estado` | `enviado`, `fallido`, `bloqueado` o `reprogramado` |
| `motivo` | Por qué no salió, en lenguaje de persona |
| `reprogramado_para` | Cuándo se puede volver a intentar, si fue por la franja horaria |
| `proveedor_mensaje_id` | El identificador del proveedor |
| `correo_enviado_id` | El correo, cuando el canal fue correo: **el contenido vive ahí** |

**Un mensaje bloqueado también se guarda.** El día que alguien pregunte «¿por qué no le avisaron?»,
la respuesta tiene que estar en algún lado.

---

## 4. El simulado, y por qué decide por el destino

`MensajeriaSimulada` no es aleatoria: un destino que contiene `falla` falla, y cualquier otro se
entrega con un identificador reproducible (`sim-wa-1`, `sim-mail-2`…).

Un proveedor de prueba que decidiera al azar haría que un verificador pase hoy y falle mañana sin
que nada haya cambiado, que es la peor clase de verificador.

---

## 5. Lo que queda para el prompt de la conexión real

- Las credenciales por clínica y dónde se guardan (el repo ya tiene el patrón de
  `fact_credenciales` y de las credenciales de pasarela por país).
- La autenticación del webhook entrante.
- Las plantillas aprobadas de WhatsApp: el canal exige plantilla preaprobada para iniciar una
  conversación, y eso cambia **qué** se puede mandar, no **si** se puede. El punto único del CRM
  seguirá contestando lo mismo.
- El reintento y la cola, si el proveedor los necesita.

---

## 6. Lo que el CRM completo (prompt 14) necesita del proveedor real

Actualizado el 30 de noviembre de 2026, al cerrar el prompt 14. **Converza sigue sin conectarse**:
es la decisión de Miguel del 27 de noviembre, y todo el CRM —campañas, oportunidades y bandeja del
día— funciona hoy contra `MensajeriaSimulada`. Lo de abajo es lo que falta del lado del proveedor
para que la misma interfaz empiece a mandar mensajes de verdad.

### 6.1 Los dos estados que hoy NO existen

`crm_mensajes.estado` admite `enviado`, `fallido`, `bloqueado` y `reprogramado`. **No hay
`entregado` ni `leido`**, y eso no es un olvido: los dos los informa el proveedor por webhook,
después del envío, y con el simulado no hay quién los informe.

Consecuencia concreta, y está así en el código: la medición de una campaña devuelve
`entregados: null` y `leidos: null` mientras el proveedor sea el simulado. **No devuelve cero.** Un
cero se lee como «nadie lo abrió», que es una afirmación falsa; `null` dice «no se sabe», que es la
verdadera, y la pantalla escribe «no se sabe» con su explicación.

Cuando Converza se conecte hacen falta:

1. **Dos valores nuevos en el CHECK de `crm_mensajes.estado`**: `entregado` y `leido`. Se agregan
   con el patrón de la migración 175 —leer el CHECK de `pg_constraint` y extenderlo—, nunca
   reescribiendo la lista a mano.
2. **El webhook firmado** que los trae, con su verificación de firma. Sin firma, cualquiera puede
   decir que un mensaje se leyó.
3. **El orden no garantizado**: un `leido` puede llegar antes que su `entregado`. El código que los
   aplique no puede asumir secuencia; lo que vale es el estado más avanzado recibido.

### 6.2 La ventana de 24 horas y las plantillas

WhatsApp solo deja mandar texto libre dentro de las 24 horas siguientes al último mensaje del
cliente. Fuera de esa ventana hace falta una **plantilla aprobada por Meta**.

Qué significa para el CRM, que ya está construido:

- **Las campañas siempre caen fuera de la ventana.** Una campaña le escribe a alguien que no
  escribió primero, así que cada campaña necesita su plantilla aprobada. El cuerpo con variables
  que hoy se escribe en la pantalla de campañas es exactamente lo que hay que registrar como
  plantilla: `{{cliente}}`, `{{mascota}}` y `{{clinica}}` son los tres parámetros.
- **Los tres recordatorios comerciales también**: `recompra_sugerida`,
  `preventivo_por_vencer` y `control_no_agendado`. Cada uno es una plantilla.
- **Las respuestas a un cliente sí van dentro de la ventana**, así que la bandeja del día puede
  contestar con texto libre.

Lo que NO cambia: el punto único (`puedeEnviar`) sigue decidiendo lo mismo. La plantilla cambia
**qué** se puede escribir, no **si** se puede escribir.

Lo que hace falta del lado del modelo: una tabla de plantillas aprobadas por clínica, con el
identificador que Meta devuelve y el estado de aprobación. Una campaña con plantilla no aprobada no
se puede enviar, y la pantalla tiene que decirlo antes de aprobar, no al fallar el envío.

### 6.3 El enlace a la conversación

La ficha 360 del cliente muestra la conversación de WhatsApp **con un enlace para abrirla en
Converza**, y no copia los mensajes. Es deliberado: dos copias de una conversación divergen, y la
que vale es la del canal.

Lo que hace falta: una URL por conversación o por cliente, estable. Hoy `crm_mensajes` guarda
`proveedor_mensaje_id`, que alcanza para correlacionar pero no para construir un enlace.

### 6.4 El costo real

`crm.costo_whatsapp` es una política de la clínica, con 25 colones por omisión (migración 185). Es
un orden de magnitud, no el número de la factura. Al conectar, hay que poner el real: la pantalla de
campañas muestra el costo del envío **antes** de aprobar, y con un costo mal puesto esa pantalla
miente en la dirección más cara.

Meta cobra por **conversación iniciada** y no por mensaje, y el precio cambia por país y por
categoría (utilidad, marketing, autenticación, servicio). Si esa distinción importa para la
clínica, la política tiene que volverse una por categoría —y entonces el costo estimado de una
campaña depende de qué categoría declare su plantilla.

### 6.5 Lo que ya está y no hay que volver a hacer

- El punto único: `puedeEnviar()` con sus siete motivos de bloqueo, incluido el que se agregó el 30
  de noviembre —**una promoción no sale a un cliente sin ninguna mascota activa**—.
- El registro de todo mensaje, enviado o bloqueado, en `crm_mensajes`.
- La línea de tiempo: `crm_interacciones`, con `mensaje_enviado`, `mensaje_respondido` y
  `campana_enviada`.
- Las respuestas entrantes: `recibirRespuesta()`, con la detección de palabras de baja.
- El envío escalonado por lotes, con `puedeEnviar()` reevaluado en cada envío.
- La foto de destinatarios de cada campaña, con su grupo de control determinista.
