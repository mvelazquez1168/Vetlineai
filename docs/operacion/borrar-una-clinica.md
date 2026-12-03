# Borrar una clínica de producción

> Reemplaza al archivo suelto `Borrar clinica.txt`, que estaba en la raíz del repo con la IP del
> servidor y el endpoint de la base escritos a mano. **El procedimiento que tenía estaba
> desactualizado y era peligroso**: borraba cinco tablas con `DELETE` directo, y desde la
> migración 092 sabemos que una clínica cuelga de **42 claves foráneas**. Ese script fallaría a
> mitad de camino y dejaría la clínica rota en vez de borrada.

## Lo primero: casi nunca hay que borrar a mano

El sistema tiene un camino propio y probado —`ejecutarPurgas()`, que corre dentro de
`jobs/ciclo.job.ts`—. Hace, en una transacción y en el orden correcto:

1. respeta la **ventana de purga** (la clínica tuvo su aviso y su plazo para exportar);
2. genera el **paquete de exportación** si hace falta (`generarPaqueteExportacion`);
3. borra en el orden que las FK diferidas permiten (migración 092);
4. borra a mano `restablecimientos_contrasena`, que no está cubierto por la cascada;
5. deja la fila de auditoría en `clinicas_purgadas_auditoria` con el consumo agregado.

**Un `DELETE FROM tenants` a mano no hace nada de eso.** Lo que sigue es para el caso en que haya
que forzar la purga de una clínica concreta.

## Antes de tocar nada

- **Respaldo de la base.** En RDS: *Acciones → Tomar instantánea*, con nombre fechado. Esperá a
  que diga `available`.
- **Confirmación por escrito** de que esa clínica se borra. No hay deshacer.

## Cómo forzar la purga de una clínica

Los datos de conexión —IP del servidor, endpoint de RDS, usuario maestro— **no están en el repo a
propósito**: viven en el archivo de credenciales fuera del repositorio y en la consola de AWS. El
procedimiento es:

```powershell
# PowerShell (local Windows) — conectarse al servidor
$PEM = "<ruta de la llave .pem, fuera del repo>"
ssh -i $PEM ubuntu@<IP elástica del servidor>
```

```bash
# Servidor (SSH) — ver qué clínicas hay, sin dejar la contraseña en el historial
read -s -p "Contrasena maestra: " PGPW; echo

docker run --rm -e PGPASSWORD="$PGPW" postgres:17 psql \
  -h <endpoint de RDS> -U postgres -d vetplatform -c "
SELECT t.id, t.nombre, t.creado_en::date, t.estado_suscripcion,
       (SELECT string_agg(p.email, ', ') FROM personas p WHERE p.tenant_id = t.id) AS correos
  FROM tenants t ORDER BY t.creado_en DESC;"
```

Con el id en la mano, se marca la clínica para purga y se deja que el camino del sistema la borre:

```bash
# Servidor (SSH) — programar la purga para ya
docker run --rm -e PGPASSWORD="$PGPW" postgres:17 psql \
  -h <endpoint de RDS> -U postgres -d vetplatform -c "
UPDATE tenants
   SET purga_programada_para = now() - interval '1 day',
       ventana_purga_origen = 'decision_manual'
 WHERE id = '<ID>';"

# Y correr el ciclo, que ejecuta ejecutarPurgas() con todo su orden
docker compose -f /home/ubuntu/docker-compose.prod.yml exec backend \
  node -e "require('./dist/jobs/ciclo.job').correrCicloAhora?.()"
```

Si el último comando no existe en la versión desplegada, lo que hay que esperar es la corrida
programada del job: **no reemplazarla por `DELETE`s a mano**.

## Cómo comprobar que quedó borrada

```bash
docker run --rm -e PGPASSWORD="$PGPW" postgres:17 psql \
  -h <endpoint de RDS> -U postgres -d vetplatform -c "
SELECT (SELECT count(*) FROM tenants WHERE id = '<ID>') AS tenant,
       (SELECT count(*) FROM personas WHERE tenant_id = '<ID>') AS personas,
       (SELECT count(*) FROM clinicas_purgadas_auditoria WHERE tenant_id = '<ID>') AS auditoria;"
```

Lo correcto es `0, 0, 1`: la clínica no está y la auditoría sí.

## Si la purga falla con una violación de FK

Es el defecto **D-006** y tiene un guardián: `jobs/auditoriaRls.job.ts` avisa en los registros
cuando aparece una FK nueva que trabe la purga, con el `ALTER TABLE … ALTER CONSTRAINT …
DEFERRABLE INITIALLY DEFERRED` que hace falta. Revisá los registros del backend antes de pelearte
con el error: lo más probable es que el aviso ya esté ahí, con el nombre exacto de la restricción.
