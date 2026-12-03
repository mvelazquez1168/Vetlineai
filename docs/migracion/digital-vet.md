# Migrar desde Digital Vet

Guía de operación. **Los archivos con datos reales nunca entran al repositorio.**

## Antes de empezar

- Los archivos de origen viven **fuera del repo**. `.gitignore` cubre las carpetas de trabajo,
  pero la regla es no copiarlos adentro ni siquiera temporalmente.
- La carga real se hace **una sola vez, en el servidor**, después del despliegue y con la
  confirmación de Miguel. En local solo se prueba el guion con archivos sintéticos.

## Qué archivos hacen falta

| Archivo | Qué trae | Formato real |
|---|---|---|
| `Clientes.xlsx` | la lista completa de clientes | **tabla HTML**, no Excel |
| `Clientes.xls` | apellidos, género, fechas y dirección de un subconjunto | **tabla HTML** |
| `pacientes.xls` | las mascotas, con el nombre del dueño escrito a mano | **tabla HTML** |
| `ventasxservicio.xls` | el catálogo de servicios con su acumulado | **tabla HTML** |

**No los abra con Excel.** Dicen `.xls` pero son HTML; Excel convierte las identificaciones con
ceros a la izquierda en números y cambia el formato de las fechas. El guion los lee tal como
están.

## Paso 1 — Copiar los archivos al servidor

```powershell
# PowerShell (local Windows)
$PEM = "$env:USERPROFILE\.ssh\vetline-prod"
scp -i $PEM -r "C:\ai-vet\migracion-digitalvet" ubuntu@<IP>:/home/ubuntu/migracion
```

## Paso 2 — El ensayo en vacío

```bash
# Servidor (SSH)
cd /home/ubuntu
docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm --no-deps \
  -v /home/ubuntu/migracion:/datos:ro backend \
  node dist/operacion/migracionDigitalVet.js --carpeta /datos --tenant <uuid de la clínica>
```

**No escribe nada.** Imprime el informe completo: cuántos clientes, cuántos pacientes encuentran
a su dueño, cuántos quedan por asignar, qué razas no se pudieron mapear y qué habría que revisar.
Ese informe es el que se le manda a Miguel.

## Paso 3 — La aplicación

Solo con la confirmación de Miguel, y agregando `--aplicar` al comando anterior.

Lo primero que hace es **poner la marca de migración**, que apaga todo envío de la clínica. Esa
marca **no se levanta sola**: hay que ir a Administración y confirmarla a mano, con el aviso de a
cuántos clientes se les podría escribir.

## Paso 4 — Borrar los archivos del servidor

```bash
# Servidor (SSH)
rm -rf /home/ubuntu/migracion
```

No es opcional: son los datos personales de miles de personas y no tienen por qué quedar en el
disco de un servidor web.

## Si hay que volver a correrlo

Se puede, y no duplica nada: la clave es el id de origen de Digital Vet. Una segunda corrida
reconoce lo que ya cargó, carga lo nuevo y reporta lo que cambió en el origen sin pisar lo que
alguien editó en Vetline.

## Lo que queda para la clínica

En **Calidad de datos** quedan las colas que el guion no puede decidir solo:

- identificaciones con un largo que no corresponde a ningún tipo —el número **no** se guarda en la
  ficha, porque el sistema exige saber de qué tipo es; está en la cola para completarlo—;
- posibles duplicados, con los dos ids de origen;
- pacientes cuyo dueño no se pudo identificar por el nombre;
- servicios sin CABYS y precios por revisar (son promedios del período);
- razas que no están en el catálogo de Vetline.

**Nada se descarta.** Todo lo que no se pudo resolver está cargado y en una cola.
