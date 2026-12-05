# «¿Olvidó su contraseña?» no mandaba el correo — punto 18

**Fecha:** 2026-12-04 · **Rama:** `integracion/2026-11-28` · **Urgente para el piloto del 9**

---

## La causa

**`CORREOS_APAGADOS=1`**, puesto en producción para el arranque de Medicavet del 16, **también
apagaba los correos del personal** — entre ellos el de restablecimiento de contraseña.

El recorrido real, medido en producción:

1. «¿Olvidó su contraseña?» **no usa la pantalla nativa de Keycloak**: pega en nuestro endpoint
   `POST /api/restablecer-contrasena`, que arma el correo y lo manda por Resend.
2. `enviarEmail` tiene una puerta: `const simular = !enviosRealesHabilitados() || correosApagados()`.
   En producción la primera parte es falsa —el ambiente no es local— y la segunda era **verdadera**.
   El correo se armó, se validó y **se simuló**: nunca salió del servidor.
3. Y el registro lo anotó como **`enviado`**. Los tres intentos de la demostración están en
   `correos_enviados` así:

   | Hora (UTC) | Tipo | Resultado registrado | ¿Salió? |
   |---|---|---|---|
   | 2026-12-04 18:35:32 | `restablecimiento_contrasena` | `enviado` | **no** |
   | 2026-12-04 18:36:42 | `restablecimiento_contrasena` | `enviado` | **no** |
   | 2026-12-04 18:39:38 | `restablecimiento_contrasena` | `enviado` | **no** |
   | 2026-12-03 05:37:56 | `verificacion_correo` | `enviado` | **sí** |

La última fila es la respuesta a «el 2 de diciembre el correo de verificación sí llegó»: llegó
porque en ese momento el apagado todavía no estaba puesto. **Y no vino de Keycloak: era nuestro
correo, por Resend.**

### Lo que NO era

Medido con el API de administración del realm en producción:

| Qué | Valor real |
|---|---|
| `smtpServer` del realm `Vetplatform` | **vacío** — Keycloak no tiene servidor de correo |
| `resetPasswordAllowed` | **false** — el flujo nativo de recuperación está apagado |
| `eventsEnabled` / `adminEventsEnabled` | **false** — Keycloak no guarda eventos, así que no hay eventos de ese usuario que mirar |
| El usuario `vamzz2026@gmail.com` | existe, `enabled: true`, `emailVerified: true`, sin acciones requeridas pendientes |

Las tres primeras **son así a propósito** desde que se construyó el restablecimiento: el realm no
manda correo, lo manda la aplicación, y por eso la pantalla nativa de Keycloak está deshabilitada.
No hubo ningún intento fallido de Keycloak: **Keycloak nunca intentó nada**, porque no es quien
manda ese correo.

Y `CORREOS_APAGADOS` **no afecta a Keycloak**: es una variable de nuestro backend. Lo que afectó es
que el correo del personal pasaba por la misma puerta que los avisos a los clientes.

## El arreglo

### 1. Los correos del personal no pasan por la puerta de los correos al cliente

`backend/src/correos.ts` declara la lista única:

```
CORREOS_AL_PERSONAL = { restablecimiento_contrasena, contrasena_cambiada,
                        verificacion_correo, invitacion_medico }
```

y `enviarCorreoTransaccional` le pasa esa marca al punto único de envío. Con ella:

- **`CORREOS_APAGADOS` no los frena**: apagar los avisos a los clientes no puede dejar al personal
  sin poder entrar al sistema;
- **`CORREOS_SOLO_A` no los redirige**: si el restablecimiento de la doctora fuera a la casilla de
  prueba, la doctora seguiría sin poder entrar. Esa variable existe para que no le llegue nada a un
  **cliente** real;
- **el ambiente local sigue frenando todo**, también estos: sin `ENVIOS_REALES=1` no sale nada hacia
  ningún proveedor, y eso no se negocia.

**La lista es estrecha a propósito.** El criterio es «sin este correo, alguien del equipo no puede
usar el sistema». No entran los que son para el personal pero solo informan —la agenda del día
siguiente, el saldo bajo del proveedor de IA, los de facturación de la suscripción—: si esos esperan
a que se enciendan los envíos, nadie queda afuera. Una lista más ancha convertiría
`CORREOS_APAGADOS` en un interruptor que no apaga casi nada.

### 2. El registro dejó de decir «enviado» cuando no salió nada

Migración **247**: `correos_enviados.resultado` admite `simulado` además de `enviado` y `fallido`, y
`enviarCorreoTransaccional` lo escribe según lo que de verdad pasó. `notificaciones` usa su estado
`simulada`, que ya existía, en vez de marcar «fallida» (no se rompió nada) o «enviada» (el cliente no
lo recibió).

Esto no es cosmético: **el registro afirmaba lo contrario de lo que había pasado**, y es lo que hizo
que este diagnóstico empezara buscando en Keycloak. Las filas viejas no se reescriben: no se puede
saber fila por fila cuál salió, porque la variable cambió de valor en el camino.

### 3. La decisión de simular es una función que se puede verificar

`seSimulaElEnvio(alPersonal)` en `email.ts`. Existe para que la regla se pueda probar **sin mandar
un correo**: la aserción pone las variables como están en producción y mira la decisión.

## Verificación

`verificar_modo_arranque.ts` (paso `modo-arranque` de `antes-del-despliegue`) pasó de 21 a **26
aserciones**. Las nuevas:

| Qué se vio | Resultado |
|---|---|
| Los cuatro correos que dan acceso están marcados como del personal | sí |
| `recordatorio_cita`, `resumen_preventivos`, `recompra_sugerida` **no** lo están | sí — si no, el apagado no apagaría nada |
| Con `CORREOS_APAGADOS=1` y ambiente de producción: aviso al **cliente** | se simula |
| Lo mismo, correo al **personal** | **sale** |
| Ambiente local sin `ENVIOS_REALES=1` | no sale nada, ni para el personal |

La guarda **se vio fallar**: la primera versión de la aserción pedía un envío real desde el ambiente
local y falló (`simulado: true`), que es exactamente lo que tiene que pasar ahí. Se reescribió contra
`seSimulaElEnvio`.

Más la cadena completa `antes-del-despliegue` y `tsc` del backend sin errores.

## La prueba en producción

Desplegado **`86ba25b`** (migración 247) y después **`904d1a4`** (el guion de prueba), con respaldo
verificado antes: `vetplatform-20261205-000131.dump`, restaurado entero en un Postgres limpio. La
aplicación responde 200 en `/` y en `/api/health`.

### Con la cuenta real, `vamzz2026@gmail.com`

| Qué | Resultado |
|---|---|
| `POST /api/restablecer-contrasena` | **200** |
| La fila nueva en `correos_enviados` (00:07:49 UTC) | `enviado`, con id del proveedor **`01a24387-…`** — no `sim-mail-N` |
| Las tres de la demostración (18:35–18:39) | su `proveedor_message_id` es **`sim-mail-1/2/3`**: la prueba de que se simularon |
| `GET /api/restablecer-contrasena/<token>` | **200 `{"ok":true}`** |
| Un token inventado | **400 «Enlace no válido»** |

**El enlace quedó sin usar a propósito**: cambiar la contraseña de una cuenta real la deja con una
credencial que su dueño no eligió. Eso lo hace Miguel desde su bandeja.

### Con un usuario desechable, el ciclo completo — **13 de 13**

Creado en la clínica de demostración y borrado al terminar (comprobado: cero personas de prueba en
la base y el usuario de Keycloak ya no existe).

| Qué se vio | Resultado |
|---|---|
| El pedido de restablecimiento por la API pública | 200, y el correo **sale** con id real del proveedor |
| El enlace del correo | válido |
| Confirmar con una contraseña nueva | 200 |
| Entrar con la nueva / con la vieja | **entra** / **no entra** |
| Usar el mismo enlace dos veces | rechazado, `token_usado` |
| «Mi perfil» con la contraseña actual equivocada | **401**, «La contraseña actual no es correcta» |
| «Mi perfil» con la correcta | 200, y se entra con la nueva |
| El aviso «su contraseña cambió» | **sale**, con el apagado puesto |

**Dos aserciones se vieron fallar antes de quedar bien**, y las dos eran de la prueba y no del
producto:

1. la primera versión envolvía `confirmarRestablecimiento` en `conAlcanceTenant`, y la ruta real lo
   llama con el `pool` —la tabla de restablecimientos no es de ninguna clínica—: estaba probando un
   camino que no existe. Se rehízo **por HTTP**, que es el camino de la pantalla;
2. la otra esperaba 400 o 403 donde el tipo del error dice 401. El 401 era lo correcto.

Y una tercera cosa que encontró la limpieza: `bitacora_auditoria` referencia a la persona, así que
borrar el usuario de prueba exige borrar antes su rastro de auditoría. Está en el guion.

## Lo que queda para vos

- **Confirmar que el correo llegó a tu bandeja** y, si querés, usar el enlace: es lo único que no
  puedo ver desde acá.
- **«Cambiar contraseña» de Mi perfil con tu propia cuenta**: hace falta tu contraseña actual, y no
  la tengo ni la voy a cambiar. El camino quedó probado de punta a punta con el usuario desechable;
  si querés que lo compruebe con la tuya, pasame la contraseña actual o probalo vos.
