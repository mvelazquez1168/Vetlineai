# Despliegue a producción — 3 de diciembre de 2026

**Servidor:** EC2 de Vetline Ai (`44.197.21.104`, us-east-1) · **URL:** https://app.vetlineai.com
**Versión desplegada:** `eab18e6` (backend y frontend)

---

## 1. Qué quedó desplegado

| Pieza | Antes | Ahora |
|---|---|---|
| Backend | `3c6392e` (6 de septiembre) | `eab18e6`, **healthy** |
| Frontend | `3c6392e`, **unhealthy** desde hacía semanas | `eab18e6`, **healthy** |
| Esquema de la base | migración **084** | migración **227** (143 aplicadas) |
| Clínicas | 3 de prueba | las 3 + **Medicavet**, en modo de arranque |

Sin cambios de DNS, sin tocar el grupo de seguridad, sin llaves nuevas en el servidor
(`authorized_keys` sigue con las 2 que ya tenía).

## 2. El respaldo

- **Snapshot de RDS** `vetline-antes-deploy-clinic-2026-12-02`, hecho por Miguel y confirmado
  `available` antes de correr una sola migración.
- Además, **un `pg_dump` completo con prueba de restauración**: se restauró en una base aparte
  (`prueba_restauracion`, creada y borrada) y los totales coincidieron exactamente —71 tablas,
  3 clínicas, 3 personas, 84 migraciones—. El archivo queda en
  `/home/ubuntu/respaldos/vetplatform-20261203-031224.dump`.
- **Vuelta atrás:** restaurar el snapshot y volver el compose a
  `/home/ubuntu/docker-compose.prod.yml.bak-20261203`, que apunta a `3c6392e`.

## 3. Medicavet, en modo de arranque

- **Clínica:** `0a1815b7-9b00-47f3-89b9-e8dc5e649f85`, Costa Rica, `America/Costa_Rica`,
  correo de respuesta `vamzz@hotmail.com`.
- **Módulos encendidos:** expediente, CRM, finanzas. **Apagados:** ventas (caja), facturación e
  inventario.
- **Emisión a Hacienda BLOQUEADA EN DURO**, con su motivo escrito. El freno vive dentro de
  `emitir()` y de `intentarEnviar()` —los dos únicos puntos de salida—, así que tampoco puede
  emitir el job de la cola, que corre sin sesión. Además, el proveedor de Hacienda del servidor
  está en **simulado**: son dos capas independientes.
- **Avisos encendidos (5):** confirmación de cita, recordatorio de cita, vacunación,
  desparasitación e informe disponible. Los otros 9 apagados.
- **Fecha de corte de envíos:** 2026-12-02. Nada anterior sale, aunque después se importe
  historial.

## 4. Los correos están apagados

Dos interruptores de ambiente, puestos en `.env.prod`:

- `CORREOS_APAGADOS=1` — **no sale nada** hacia Resend. El correo se registra con su motivo.
- `CORREOS_SOLO_A=vamzz2026@gmail.com` — cuando se levante el apagado, todo irá **solo** a esa
  casilla, con el destinatario original en el asunto, hasta que se quite la variable.

Esto hacía falta: `enviosRealesHabilitados()` solo mira si el ambiente es local, así que
**producción habría enviado correos reales** apenas hubiera un aviso que mandar.

## 5. Lo que apareció en el camino

1. **El frontend llevaba semanas `unhealthy`** con el servicio sano: dentro del contenedor
   `localhost` resuelve a `::1` y nginx escucha en IPv4. Corregido (`d3165b6`) y verificado:
   ahora el registro dice «Connecting to 127.0.0.1 … remote file exists».
2. **El entrypoint del frontend llegó al servidor con finales de línea de Windows** y el
   contenedor arrancaba y moría en bucle. El archivo del repositorio **siempre estuvo bien**: lo
   rompió exportarlo con `git archive` y `core.autocrlf=true`. Se blindó con `*.sh text eol=lf`
   en `.gitattributes`, que gana sobre `autocrlf`. **La pantalla estuvo caída unos minutos.**
3. **El script de arranque no entraba en la imagen**: `tsconfig.build.json` excluye `src/scripts`
   del build de producción. Se movió a `src/operacion`, que sí se compila.
4. **Los estados de `tenant_modulos` son `habilitado`/`deshabilitado`**, no `activo`/`inactivo`.
5. **Dos interruptores de aviso no existían con el nombre que yo suponía** (`vacuna_proxima_activo`,
   `desparasitacion_proxima_activo`): son `vacunacion_activo` y `desparasitacion_activo`. El
   script lo **dijo** en vez de encender dos de cuatro y seguir, que es la única razón por la que
   se notó.
6. **El rol de la instancia (`vetline-ec2-ecr`) no puede subir a ECR ni consultar RDS.** Las
   imágenes se construyeron en el propio servidor que las corre, así que **no están en ECR**.

## 6. Lo que falta para el piloto del 9 de diciembre

| Qué | Quién | Bloquea el piloto |
|---|---|---|
| **Subir las imágenes a ECR** o agregar `ecr:Put*` al rol | Miguel (AWS) | No, pero un servidor nuevo no podría descargarlas |
| **Usuarios del equipo** con nombre, correo, rol y colegiatura | falta el `.xlsx` | **Sí** |
| **Doctora del piloto** en el filtro (`piloto_medicos`) | hace falta su id, que nace al crear su usuario | **Sí** |
| **Destinatario de las alertas** de monitoreo | Miguel | No |
| **Encender los correos** (quitar `CORREOS_APAGADOS`) | decisión de Miguel | **Sí** |
| **Carga de datos reales** (21 y 21b) | paso aparte, con su confirmación | **Sí** |
| Respaldo automático **diario** | RDS ya tiene retención de 7 días; falta confirmarlo sin permisos de lectura | No |
| Monitoreo y alertas | pendiente | No |
| Guía de una página y plan de contingencia | pendiente, en la lista de salida | No |

**Nada de esto toca datos reales todavía.** La carga sigue siendo un paso aparte que confirmás vos.
