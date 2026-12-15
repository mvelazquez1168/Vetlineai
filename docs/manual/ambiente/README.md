# Ambiente de la sesión del manual

Esta sesión escribe documentación. **No cambia el código de la aplicación, no despliega y no une
su rama a `integracion/*`.** Lo único que ejecuta es la aplicación tal como está, para capturar sus
pantallas y recorrer los pasos antes de escribirlos.

## Base de datos propia

`vetplatform_manual`, copia de `vetplatform` hecha con `pg_dump`/`pg_restore` el **2026-12-05**
sobre el contenedor `postgres17`. Las 375 tablas quedaron con el mismo conteo de filas que el
origen, comprobado tabla por tabla.

Dos cosas no entraron solas en la copia y se cargaron aparte:

- `invitaciones_medico` (5 filas) y `invitacion_enlace_copiado` (2) quedaron vacías porque
  `invitaciones_medico` tiene un `CHECK` que llama a la función `roles_existen(roles)`, y esa
  función consulta la tabla `roles` sin calificar el esquema. `pg_restore` carga los datos con
  `search_path` vacío, así que la función no encuentra `roles` y el `COPY` falla. Se cargaron con
  `pg_dump --data-only --inserts` y `SET search_path = public`.
- La llave externa `invitacion_enlace_copiado_invitacion_id_fkey`, que no se podía crear mientras
  la tabla padre estuviera vacía. Se creó después.

## Puertos propios

| Qué | Puerto | Por qué |
|---|---|---|
| Backend | **4300** | 4000 es la sesión 1, 4100 la 2, 4200 la 3 |
| Frontend | **5191** | el prompt proponía 5190, pero lo tiene tomado `gestor-web-1`, de otro proyecto de esta máquina |
| Reenvío a Keycloak | **8091** | 8090 es el de la sesión 3 |

El compose de esta sesión es `docker-compose.yml` en la raíz del worktree. **Está en `.gitignore`**
—como los de las otras sesiones— y por eso no se commitea.

## Dos cosas del ambiente que hubo que resolver

**1. `ts-node-dev` no arranca en un contenedor nuevo.** El comando del `Dockerfile`
(`ts-node-dev --respawn --transpile-only --poll --interval 1000`) se quedó más de nueve minutos al
96% de CPU sin llegar a abrir el puerto. El vigilante de archivos con `--poll` sobre un montaje de
Windows compite con la compilación en vez de esperarla. El compose de esta sesión lo reemplaza por
`npx ts-node --transpile-only src/index.ts`, que arranca en **168 segundos**. Lo que se pierde es la
recarga automática; acá no cuesta nada, porque no se toca el backend. Es el mismo cambio que tuvo
que hacer la sesión 3.

**2. Keycloak no conocía el origen 5191.** El client público `vetplatform-web` del realm
`Vetplatform` lista sus `redirectUris` y `webOrigins` uno por uno, y sin el 5191 el navegador
recibía `blocked by CORS policy` al pedir el token: la pantalla de ingreso decía «No pudimos
conectar con el servidor de autenticación». Se **agregaron** `http://localhost:5191` y
`http://localhost:5191/*` a las dos listas, sin quitar ninguno de los que ya estaban (5174, 5175,
5180 y la IP de la red local siguen funcionando). Keycloak es un contenedor compartido entre las
cuatro sesiones, así que el cambio es aditivo a propósito.

El reenvío del 8091 existe porque en esta máquina un Apache le gana el puerto 8080 al proxy de
Docker: desde el navegador, `localhost:8080` nunca llega a Keycloak. Keycloak no tiene
`KC_HOSTNAME` fijo y estampa el `iss` según el host por el que entró la solicitud, así que con el
reenvío los tokens salen con `http://localhost:8091/realms/Vetplatform` y ese es el valor que va en
`KEYCLOAK_ISSUER` y en `VITE_KEYCLOAK_ISSUER`.

## La clínica de las capturas

**Clinica Demo Vetline** — es la clínica que ya estaba marcada con `tenants.es_demostracion`
(se llamaba «Clínica  All Pets») y que `npm run demo:historial` llenó con cuatro años de historial
**inventado**: 70 dueños, 104 pacientes, 3 209 citas, 2 738 atenciones, 2 682 comprobantes, 899
productos, 332 lotes y 3 789 movimientos de inventario. Ningún dato sale de Medicavet ni de ningún
cliente.

Su suscripción venía en `suspendida` y con cinco cupos de médico, los cinco ocupados. Se pasó al
plan **Interno · sin vencimiento** (99 médicos), en estado `activa` y con un período que no se vence
mientras se escribe el manual. Los siete módulos quedan habilitados: `expediente`, `inventario`,
`ventas`, `facturacion`, `crm`, `finanzas` y `app_cliente`.

## El equipo del manual

Una persona por rol, creada por el **camino real del sistema** —la invitación por correo y su
aceptación—, para que el usuario de Keycloak, la persona, sus roles y sus agentes queden como
quedan los de una clínica de verdad. Los nombres son costarricenses inventados y los correos van al
dominio de demostración. **Ninguna credencial de un usuario que ya existía se tocó.**

| Rol | Correo | Nombre |
|---|---|---|
| Administrador | `manual.admin@demo.vetlineai.com` | Marcela Soto Quesada |
| Médico | `manual.medico@demo.vetlineai.com` | Dra. Lucia Ramirez Mora |
| Recepción | `manual.recepcion@demo.vetlineai.com` | Karla Jimenez Alfaro |
| Caja | `manual.caja@demo.vetlineai.com` | Esteban Vargas Leon |
| Farmacia | `manual.farmacia@demo.vetlineai.com` | Natalia Brenes Umana |
| Asistente técnico | `manual.asistente@demo.vetlineai.com` | Diego Chaves Rojas |
| Estética | `manual.estetica@demo.vetlineai.com` | Paola Mendez Solis |
| Contador | `manual.contador@demo.vetlineai.com` | Rodolfo Arias Castro |

Clave de todos: `ManualDemo2026!`. A la médica se le asignaron los tres agentes clínicos que la
clínica tiene habilitados (Medicina General / Triage, Cardiología y Gastroenterología); un médico
nace sin agentes y sin ellos su área de trabajo solo muestra el aviso de que no tiene ninguno.

## Cómo se vuelve a armar

```sh
# 1. La copia de la base
docker exec postgres17 bash -lc "dropdb -U postgres --if-exists vetplatform_manual \
  && createdb -U postgres -O postgres vetplatform_manual \
  && pg_dump -U postgres -Fc -f /tmp/vp_manual.dump vetplatform \
  && pg_restore -U postgres -d vetplatform_manual --no-owner --role=postgres /tmp/vp_manual.dump"

# 2. Los contenedores de esta sesión
docker compose up -d --build

# 3. La clínica de demostración, su suscripción, sus módulos y su equipo
docker exec -i vetplatform-manual-backend-1 sh -c 'cat > /tmp/preparar-demo.ts' \
  < docs/manual/ambiente/preparar-demo.ts
MSYS_NO_PATHCONV=1 docker exec -w /app vetplatform-manual-backend-1 \
  npx ts-node --transpile-only -P /app/tsconfig.json /tmp/preparar-demo.ts
```

`preparar-demo.ts` es **re-corrible**: correrlo dos veces deja la base igual que correrlo una. Se
copia a `/tmp` del contenedor y no a `/app` porque `/app` es el repositorio montado, y un `.ts` ahí
adentro sería un archivo nuevo en `backend/`.


## El canal de WhatsApp de la clínica demo

Encendido el 15 de diciembre, por decisión de Miguel, **solo en esta base local**, para poder
capturar la bandeja con mensajes. Se dejó así:

- `configuracion_notificaciones.whatsapp_asistido_activo = true`, número `8812-3456`,
  puesto desde la pantalla (**Clínica › Notificaciones › WhatsApp asistido**);
- la bandeja se siembra con
  `docker compose exec backend npx ts-node --transpile-only src/scripts/sembrar_whatsapp_demostracion.ts`,
  que es re-corrible;
- **la franja horaria quedó en 00:00–23:59** (`crm_politicas` de la clínica demo). Con la
  franja normal de 08:00–20:00, pulsar «Enviar por WhatsApp» de madrugada **omite** el envío
  en vez de abrirlo, así que las capturas solo se podían tomar en horario de oficina.

**Nada sale a ningún teléfono**: la clínica de demostración tiene el envío frenado, los
nombres son generados y los números son de la serie +506 6100 00xx, que no existe.