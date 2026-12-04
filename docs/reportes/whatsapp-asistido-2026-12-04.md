# Canal WhatsApp asistido — punto 12 de la cola

Rama **`vetline-clinic/20-whatsapp-asistido`**, creada desde `integracion/2026-11-28` al cerrar el
punto 11. Migración **243**.
`docs/prompts/vetline-clinic-20-whatsapp-asistido.md`.

> **NO SE UNIÓ NI SE DESPLEGÓ**, como pide la cola: toca el mecanismo de avisos que se enciende el
> 16 de diciembre. La lista de archivos de ese mecanismo que toqué está en la §9, para revisar la
> unión.

---

## 1. El relevamiento, que cambió una decisión

| Lo que ya existía | Qué hace |
|---|---|
| `emitirNotificacion` | el punto único: registra el aviso, pasa por el freno del arranque y por `puedeEnviar()`, y despacha |
| `despacharNotificacion` | el despacho por canal — correo o WhatsApp—, separado para que la cola de encolados reenvíe sin duplicar la fila (cierre de D-009) |
| `puedeEnviar()` | consentimiento, tope de frecuencia, franja horaria, exclusiones, **y el canal preferido del cliente** |
| `crm/mensajeria.ts` | el proveedor de WhatsApp, simulado, que se niega a usar uno real sin `ENVIOS_REALES=1` |
| `notificaciones` | el registro del aviso, con `canal` y `estado` |
| Administración › Notificaciones | los interruptores y los días de cada aviso |

**Lo que cambió una decisión:** el prompt dice que el valor por omisión de los tipos de servicio es
«WhatsApp asistido **con respaldo por correo** cuando el cliente no tiene teléfono válido». Eso no es
«ambos» —que es mandar las dos cosas—: es un canal con una salida de emergencia. Así que el respaldo
quedó **dentro** de `whatsapp_asistido`, y `ambos` existe para quien de verdad quiera duplicar. La
semilla de los tipos de servicio quedó en `whatsapp_asistido`, no en `ambos`.

---

## 2. No es un segundo mecanismo de envío

Es el contrato C4 y es la decisión central. Un envío asistido:

- **nace de `emitirNotificacion`**, el mismo punto que el correo. Quien emite un aviso no sabe nada
  de WhatsApp;
- **pasa por `puedeEnviar()`** igual que cualquier envío;
- **queda en `notificaciones`** con su canal y su estado;
- **deja su evento en la línea de tiempo** al confirmarse.

Lo único que cambia es **quién lo despacha**. Por eso `wa_envios.proveedor` existe desde hoy
(`asistido` | `api`): cuando llegue Converza, un envío por API es la misma fila sin pasar por
«abierto», y encenderlo es configuración, no un cambio de modelo.

**Un estado nuevo en `notificaciones`: `asistida`.** El aviso está creado, pasó el consentimiento y
el tope, tiene su mensaje armado — y espera a una persona. Eso no es `simulada`, no es `enviada` y
no es `encolada` (que espera una hora, no a alguien). Sin ese estado habría que elegir uno que
miente, y las métricas de envío dirían cualquier cosa.

---

## 3. Los cinco estados, y los dos que no son obvios

`pendiente → abierto → enviado | omitido | vencido`

**«abierto» es un candado, no un adorno.** Se toma con un `UPDATE` condicionado al estado —no un
`SELECT` y después un `UPDATE`, porque entre los dos la otra persona ya lo tomó—. El segundo que
intenta abrirlo recibe *«Recepción de prueba lo está despachando ahora»*. Y se suelta solo a los
**10 minutos**: un envío trabado por una pestaña cerrada es un mensaje que nadie va a mandar.

**«enviado» lo afirma una persona.** WhatsApp no le contesta al sistema. Por eso se puede corregir
con «No se envió» —el mismo día y mientras no haya vencido—, y por eso `marcarEnviado` también cierra
la notificación: **una sola verdad** sobre el mismo aviso.

---

## 4. Se vuelve a preguntar antes de abrir WhatsApp

Entre que el job crea el envío (de madrugada) y que recepción lo despacha (a las nueve) pueden pasar
cosas: el cliente retira el consentimiento, la mascota fallece, el cliente ya agendó. Así que
**`puedeEnviar()` corre dos veces**: al crear y al abrir.

La segunda es la que importa, y es la que evita mandarle un recordatorio de vacuna al dueño de un
paciente que murió. Si bloquea, el envío pasa a **omitido con el motivo escrito** y **no se abre
WhatsApp** — el mensaje nunca llega a la pantalla del cliente.

**La guarda se vio fallar:** desactivada a propósito, dos aserciones se ponen en rojo
(`con el consentimiento retirado NO tendría que abrirse` y
`el envío queda omitido con el motivo escrito — { estado: 'abierto', nota: null }`).

---

## 5. Los teléfonos, medidos contra los datos reales

La normalización a E.164 sale de **cómo vienen los teléfonos en la base de Medicavet**, no de un
formato ideal:

| Lo que hay en la base | Queda |
|---|---|
| `8812-3456` | `50688123456` |
| `(506) 8812 3456` | `50688123456` |
| `+506 8812-3456` | `50688123456` |
| `88123456` | `50688123456` |
| `8812 3456 / 2222 1111` (dos números en un campo) | el **primero** |
| `2222` | **nada** — cuatro dígitos no son un teléfono |

Y el código de país sale del **país de la clínica**, no de una constante: `55 1234 5678` en una
clínica de México queda `525512345678`. La columna `whatsapp_codigo_pais` es la excepción, para una
clínica fronteriza.

**Sin teléfono válido no se inventa nada:** el envío no se crea, el aviso **sale por correo** y el
cliente aparece en Calidad de datos.

**El enlace** se arma con `encodeURIComponent`. Está verificado con un texto que lleva acentos,
signos de interrogación de apertura, un salto de línea y un `&` —`Clínica & Co.`—: sin codificar, el
mensaje se cortaría en el `&` y nadie se enteraría hasta que el cliente recibiera media frase.

---

## 6. La bandeja

**CRM › WhatsApp**, pegada a «Hoy»: despachar los mensajes es lo primero que hace recepción al abrir
la mañana. (El prompt la pedía como pantalla de recepción «y sección dentro de la bandeja del día
cuando exista» — existe, así que fue una pestaña y no una pantalla suelta.)

- ordenada por **prioridad** y después por hora programada, con las prioridades del prompt en su
  orden (seguimiento 10, confirmación 25, preventivos 30, control 40, comercial 60+);
- **contador por tipo** arriba: «Hoy: 12 mensajes · 5 vacunación próxima · 3 confirmación de cita…»;
- cada fila con cliente, mascota, teléfono y **el texto completo**, sin recortar;
- **editar el texto** de un envío puntual, y queda marcado que se editó (se guarda el original);
- **no enviar** con motivo, y `número equivocado` manda al cliente a Calidad de datos;
- los **resultados** de la conversación, y **«Agendó» abre la agenda** con el cliente y la mascota
  cargados;
- **lo vencido no se ofrece**, y se marca al leer la bandeja y no en un job: si dependiera de un job,
  recepción mandaría la confirmación de una cita que ya pasó.

---

## 7. Las pruebas

**`verificar_whatsapp_asistido.ts`, 43 aserciones, todas en verde.**

**No entra todavía en `antes-del-despliegue`**, y es a propósito: esta rama no se une hasta después
del 16. Al unirla hay que agregar `npm run whatsapp-asistido` a la cadena — queda dicho acá y en la
cabecera del verificador.

Las que no podían faltar:

- **un aviso con canal asistido crea un envío y NO manda nada**: `notificaciones` queda `asistida`
  con canal `whatsapp_asistido`, y el conteo de `correos_enviados` **no cambia**;
- **el enlace** con el teléfono normalizado y el texto que vuelve **idéntico** al decodificarlo;
- **el consentimiento retirado en el medio** bloquea el envío al abrirlo, y lo deja omitido;
- **dos personas no abren el mismo envío**, y al segundo se le dice quién lo tiene; **el mismo sí
  puede volver** (cerró la pestaña);
- **«No se envió»** devuelve a pendiente y borra la hora de envío;
- **el tope diario** frena el segundo del día y **el vencimiento** saca de la bandeja lo que ya no
  sirve;
- **un número equivocado** aparece en Calidad de datos **con el número** en el detalle;
- **sin teléfono no se crea el envío** (el aviso cae al correo);
- **lo que sale por correo sigue saliendo por correo**: los promocionales no se tocaron;
- **aislamiento**: la otra clínica no ve ni un envío, y pedir uno ajeno por su id da «no existe».

### Un defecto propio, encontrado corriendo esto

`registrarResultado` guardaba `origen_id` como `${envioId}:${resultado}` para que el evento del
resultado no chocara con el del envío. Esa columna es **UUID**: el INSERT fallaba con *invalid input
syntax for type uuid* y —lo serio— **dejaba la transacción abortada**, porque
`registrarInteraccion` atrapa el error y sigue. No hacía falta el sufijo: la deduplicación es por
**tipo** y origen, y los dos eventos tienen tipos distintos. Corregido con el motivo escrito al lado.

### Lo que NO se verificó

**No hubo prueba en navegador.** Ni la bandeja, ni la configuración, ni el clic que abre WhatsApp.
Esto último solo se puede probar ahí, y el prompt lo pide: en desarrollo el enlace `wa.me` se puede
abrir para ver el texto armado sin enviarle nada a nadie.

**No hay capturas.** El prompt las pide; no hubo navegador, así que no hay.

**Los datos de demostración se sembraron en una clínica de prueba, no en la de demostración**, porque
**la clínica de demostración no existe en esta base de desarrollo** (vive en producción, y esta rama
no se despliega). El guion (`sembrar_whatsapp_demostracion.ts`) es re-corrible y acepta
`TENANT=<nombre>`; corrido contra una clínica de desarrollo con 68 clientes dejó exactamente la
bandeja que el prompt describe —7 pendientes de varios tipos, 3 enviados con su resultado, 1 omitido
por número equivocado, 1 vencido— y después se borró. **Hay que correrlo contra la clínica de
demostración al unir la rama.**

**El 15a y el 14 todavía no cortan sus secuencias con estos resultados.** El punto de extensión está
—los resultados quedan guardados y en la línea de tiempo—, pero el enganche con la secuencia de
recuperación y con la oportunidad lo tiene que hacer quien toque esos módulos. El prompt lo preveía
(«cuando existan; si no, el punto de extensión queda probado»).

---

## 8. Qué mirar en el navegador

1. **Administración › Notificaciones**, al final: «WhatsApp asistido». Poner el número de la clínica
   y abrir un tipo —«Vacunación próxima»—: canal, prioridad, tope, vencimiento y plantilla.
2. **Ver cómo queda**: la vista previa con datos de ejemplo y el conteo de caracteres.
3. **CRM › WhatsApp**: la bandeja, ordenada por urgencia, con el contador por tipo.
4. **Enviar por WhatsApp** en un envío: tiene que abrir una pestaña con el chat y el texto escrito.
   En desarrollo se puede abrir sin enviar nada.
5. Con la pestaña abierta, **pedirle a otra persona que abra el mismo envío**: tiene que decirle
   quién lo está despachando.
6. **Ya lo envié** → los botones de resultado. **Agendó** tiene que llevar a la agenda con el
   cliente y la mascota cargados.
7. **No enviar › El número está equivocado** → el cliente tiene que aparecer en **Calidad de
   datos**.

---

## 9. Lo que toqué del mecanismo de avisos, para revisar la unión

Es la lista que la cola pide. Los dos primeros son los que importan:

| Archivo | Qué cambió |
|---|---|
| **`backend/src/notificaciones.ts`** | la rama `canal === "whatsapp"` de `despacharNotificacion`: ahora consulta la configuración del tipo y, si es asistido, **crea el envío en vez de enviar**; con el tope encola para mañana; sin teléfono **sigue al correo**. El camino del correo **no se tocó**, y el de WhatsApp por proveedor queda igual en el `else` |
| **`backend/src/migrations/243_whatsapp_asistido.sql`** | `notificaciones.canal` admite `whatsapp_asistido` y `notificaciones.estado` admite `asistida`; dos tablas nuevas (`wa_envios`, `wa_configuracion_tipo`); dos columnas en `configuracion_notificaciones`; dos permisos; la semilla de los doce tipos |
| `backend/src/crm/interacciones.ts` | nada del envío: solo el tipo `receta_validada` del punto 11, que viene de la rama de integración |
| `backend/src/crm/whatsappAsistido.ts` | **nuevo**: todo el canal |
| `backend/src/routes/whatsapp.routes.ts` | **nuevo**: la bandeja y la configuración, bajo `requiereModulo("crm")` |
| `backend/src/index.ts` | monta `/api/whatsapp` |
| `frontend/src/pages/crm/BandejaWhatsApp.tsx`, `components/crm/ConfiguracionWhatsApp.tsx`, `lib/whatsappApi.ts` | **nuevos** |
| `frontend/src/pages/crm/Crm.tsx` | la pestaña «WhatsApp» |
| `frontend/src/pages/admin/Notificaciones.tsx` | la sección de configuración del canal |
| `frontend/src/lib/etiquetas.ts` y `pages/agenda/Notificaciones.tsx` | los nombres de los tipos de aviso, que estaban en una pantalla con **nueve de los doce**, pasaron a `etiquetas.ts` |

**Al unir la rama hay que hacer tres cosas:** agregar `npm run whatsapp-asistido` a la cadena, correr
el guion de datos de demostración contra la clínica de demostración, y **revisar que la migración 243
no choque de número** con lo que se haya agregado mientras tanto en la rama de integración.

---

## 10. Y una cosa del ambiente, otra vez

Para correr el verificador hubo que **devolver el índice único de `crm_consentimientos` a las tres
columnas que dicen las migraciones de esta rama**. Lo había reemplazado por uno de cuatro
(`+ grupo`, `NULLS NOT DISTINCT`) la migración `240_app_cliente_fase3.sql`, del worktree
`app-cliente/fase-1`, que comparte esta base de desarrollo. Con el de cuatro columnas,
`registrarConsentimiento` falla —*there is no unique or exclusion constraint matching the ON CONFLICT
specification*— y **ningún consentimiento se puede registrar**, así que no había forma de probar el
canal.

Es la tercera vez que lo reporto (3 y 4 de diciembre). Producción tiene el de tres columnas y no
está afectada. Esto no se resuelve desde esta rama: hay que decidir qué índice queda, y la otra
sesión tiene que adaptar su `ON CONFLICT` o su migración.
