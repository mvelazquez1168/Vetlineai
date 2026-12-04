# Avisos del calendario al instante — punto 14, parte 1

Rama `integracion/2026-11-28`. Migración **238**. `docs/prompts/vetline-clinic-google-verificacion-y-avisos-calendario.md`, **parte 1**. La parte 2 (verificación de la app en Google) va aparte.

---

## 1. El prompt pedía una variable. El problema era otro

Faltaba `BACKEND_URL_PUBLICA`, sí. Pero **ponerla no habría encendido nada**, y es lo primero que
encontré:

| Archivo | Dirección que usaba |
|---|---|
| `index.ts` (dónde está montado el router del aviso) | `/api/avisos-calendario` |
| `calendario.job.ts` (qué dirección se le da a Google) | `/api/calendario/avisos` |

**Dos cadenas escritas a mano, en archivos distintos, que no coincidían.** Mientras la variable no
estuvo puesta esto no se notó: sin HTTPS, `abrirCanal` devuelve `null` y el canal nunca se abría.
El día que la variable llegara, Google habría abierto el canal **contra una dirección que no
existe**: los avisos habrían dado 404, Google habría desactivado el canal tras unos reintentos, y
la clínica se habría quedado con los dos minutos de la corrida periódica **creyendo que tenía
avisos al instante**.

Es el patrón que ya conocemos: un dato en dos lugares es un defecto aunque hoy coincidan. Acá no
coincidían, y lo caro era que la divergencia no rompía nada visible.

**La ruta vive ahora en un solo archivo** (`backend/src/calendario/rutaDeAvisos.ts`) y la usan los
cuatro lugares que la necesitan: el montaje, el job, la lista de rutas sin sesión y su verificador.
Y `urlDeAvisosCalendario()` devuelve `null` cuando no hay URL pública, en vez de armar una ruta
relativa que «funcionaba» solo porque `abrirCanal` la descartaba después.

---

## 2. Lo demás que cambió

- **`BACKEND_URL_PUBLICA` en el compose**, derivada de `APP_URL` y con override
  (`${BACKEND_URL_PUBLICA:-${APP_URL}}`), y puesta además en el `.env.prod` del servidor (respaldo
  del archivo anterior en `/home/ubuntu/.env.prod.bak-20261204`). Sale de la lista de excepciones de
  `verificar_variables_del_compose.ts`, donde estaba declarada como «alias histórico» — **y era
  falso**: es la variable que enciende los avisos.
- **Los canales se abren al arrancar**, no solo en la renovación de las 4:17. Antes, al desplegar o
  reiniciar, las conexiones existentes se quedaban sin canal hasta la madrugada siguiente. Con 15
  segundos de margen, porque Google **valida la dirección en el acto**: al recibir el `watch` manda
  un POST y si nadie contesta, el canal no sirve.
- **`renovarCanales` ya no se traga el motivo del fallo.** Era un `catch {}` vacío, con el argumento
  —correcto— de que la reconciliación cubre el hueco. El argumento es correcto y la conclusión no:
  el motivo más probable es que Google rechace el dominio, y eso no se arregla desde el código. Sin
  el motivo escrito, el síntoma es «los avisos no llegan» y no hay por dónde empezar. Ahora devuelve
  abiertos, fallidos y motivos, y escribe `cal_bitacora`.
  **Y no toca el estado de la conexión:** Google contesta 401 a un webhook no autorizado, el mismo
  código que a un token vencido; marcarla perdida ahí desconectaría al médico por un problema de
  configuración del dominio.
- **Migración 238 y la pantalla: «cuándo entró el último aviso».** `ultima_sync_en` no servía para
  saber si los avisos funcionan: la corrida de dos minutos la refresca igual, así que se vería
  fresca aunque Google no hubiera llamado nunca. Alguien podía mirar «sincronizado hace 40
  segundos» y concluir que todo andaba. Ahora son dos líneas distintas en **Administración › Agenda
  › Estado de los calendarios**: si el canal está abierto, y cuándo entró el último aviso.

---

## 3. Google **no** pidió verificar el dominio

Era la duda del prompt, y la respuesta medida es que no. Al desplegar, en el registro del backend:

```
[calendario] arranque: 1 canal(es) de avisos abiertos sobre https://app.vetlineai.com/api/avisos-calendario
```

Y en la base, la conexión quedó con su canal:

| | |
|---|---|
| `canal_id` | `vetline-fc436af7-…-1796369958606` |
| `canal_recurso` | presente |
| `canal_expira` | **2026-12-11 07:39 UTC** (7 días, lo normal del modo de prueba) |
| Bitácora de la clínica | «Avisos al instante sobre https://app.vetlineai.com/api/avisos-calendario.» |

`watch` solo devuelve `resourceId` si Google aceptó la dirección. **No hay nada que hacer en Search
Console para esto.** La verificación del dominio sigue haciendo falta para *otra* cosa —pedir la
revisión de la app, que es la parte 2— pero no para el webhook.

---

## 4. Lo que se comprobó en producción, y lo que no

### Comprobado

| Qué | Cómo | Resultado |
|---|---|---|
| Google acepta la dirección y abre el canal | el `watch` real al desplegar | canal con recurso y vencimiento al 11/12 |
| La dirección es la del router | la constante única + el registro | `https://app.vetlineai.com/api/avisos-calendario` |
| Un aviso a esa dirección **entra y sincroniza** | POST desde fuera del servidor con las cabeceras de Google (`X-Goog-Channel-ID`, `X-Goog-Resource-State: exists`) | **200**, y `ultima_sync_en` se movió a **13 segundos antes** de la consulta — a las 07:47:45, que no es minuto de la corrida (corre en minutos pares) |
| El canal se abre solo al desplegar | reinicio del contenedor | 1 canal abierto a los 15 s |

El tramo «aviso → sincronización real contra Google» está medido: **menos de un segundo**.

### No comprobado: que Google **envíe** el aviso ante un cambio

Y es honesto decir por qué. El calendario conectado en producción es **`vamzz2026@gmail.com`**, de
Medicavet; la cuenta de Google a la que yo tengo acceso desde esta sesión es otra
(`mvelazquez@solutechit.com`). **No puedo tocar ese calendario**, así que no puedo provocar el
cambio que dispare el aviso. No lo inventé ni lo di por hecho.

**Queda a un gesto suyo, y ahora se ve en pantalla:**

1. Abra Google Calendar de `vamzz2026@gmail.com` y **mueva cualquier evento**.
2. Vaya a **Administración › Agenda › Estado de los calendarios**.
3. La línea «Avisos instantáneos» tiene que decir **«el último entró el …»** con la hora de hace
   unos segundos.

Si en cambio dice «canal abierto, todavía sin recibir ninguno» después de mover un evento y esperar
medio minuto, el aviso no está llegando y el registro del backend lo dirá:
`docker logs … | grep 'aviso push'`.

---

## 5. Las pruebas automáticas

`verificar_calendario_05.ts` pasó de 40 a **50 aserciones**. Las diez nuevas son la sección 10, y
cubren justo el defecto:

- **nadie escribe `/api/calendario/avisos`** —la ruta que no existe— en ningún `.ts` del backend;
- el montaje usa la constante, no una cadena suelta;
- **la cadena del prefijo vive en un solo archivo** (y ahí se vio fallar: `guardaDeRutas.ts` y
  `verificar_rutas_sin_sesion.ts` la tenían copiada, y pasaron a importarla);
- sin `BACKEND_URL_PUBLICA` no se intenta abrir ningún canal; con `http` tampoco; con `https` la URL
  es exactamente la del router; y una barra de más al final no produce una doble barra;
- al arrancar se abren los canales, y la renovación diaria sigue manteniéndolos.

Cadena completa (34 verificadores) y `npm run build` en verde.

---

## 6. El despliegue

*(se completa al desplegar)*

---

## 7. Una nota de proceso

Cuatro archivos de este punto —`rutaDeAvisos.ts`, `sincronizar.ts`, `index.ts` y
`calendario.job.ts`— se me fueron dentro del commit **`64ef35a`**, cuyo mensaje solo habla del
informe del punto 4. Fue un `git add -A` de más mientras este trabajo estaba a medias. Ya estaba
empujado y no reescribo historia: queda dicho acá y en el mensaje del commit siguiente, porque un
commit cuyo mensaje no describe su contenido es exactamente lo que hace inútil un historial.
