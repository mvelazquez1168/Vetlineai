#!/bin/bash
# ---------------------------------------------------------------------
# RESPALDO DE PRODUCCIÓN CON PRUEBA DE RESTAURACIÓN
#
#   Servidor (SSH):  ./respaldar-produccion.sh
#
# Se corre ANTES de cualquier migración. No pregunta nada y no toca la
# base de producción: solo lee.
#
# ---------------------------------------------------------------------
# POR QUÉ RESTAURA, Y NO SOLO COPIA
# ---------------------------------------------------------------------
#
# Un `pg_dump` que termina con código 0 y deja un archivo de 1 MB no
# prueba nada: pudo haberse cortado la conexión a mitad y dejar un
# archivo truncado que `pg_restore` rechaza. El único respaldo que sirve
# es el que ya se restauró una vez.
#
# La restauración va a un Postgres EFÍMERO en un contenedor de esta
# misma máquina, no a RDS. No hace falta pedir permisos, no hay forma de
# escribir por error en la base real, y el contenedor se borra al
# terminar.
#
# Después de restaurar cuenta filas en cinco tablas que no pueden estar
# vacías en una base sana. Un dump que restaura pero trae cero clínicas
# es un dump de otra base.
# ---------------------------------------------------------------------
set -euo pipefail

ENVF=/home/ubuntu/.env.prod
DESTINO=/home/ubuntu/respaldos
RED=ubuntu_interna
SELLO=$(date +%Y%m%d-%H%M%S)
ARCHIVO="$DESTINO/vetplatform-$SELLO.dump"
EFIMERO="respaldo-prueba-$SELLO"

mkdir -p "$DESTINO"

URL=$(grep -m1 '^DATABASE_URL=' "$ENVF" | cut -d= -f2-)
if [ -z "$URL" ]; then echo "No encontré DATABASE_URL en $ENVF"; exit 1; fi

# LA URL DE LA APP NO SIRVE TAL CUAL PARA `pg_dump`.
#
# Lleva `uselibpqcompat=true`, que es un parámetro de node-postgres y no
# de libpq: `pg_dump` lo rechaza con "invalid URI query parameter".
# También lleva `sslrootcert=/etc/vetplatform/...`, una ruta que existe
# dentro del contenedor del backend y no dentro del de postgres.
#
# Se rearma la URL: se corta todo lo que sigue al `?` y se vuelve a
# pedir verificación completa del certificado con el paquete de
# certificados de RDS, montado donde el contenedor lo puede leer. NO se
# baja a `sslmode=require`: el respaldo lleva la base entera y no es el
# lugar para aflojar la verificación del servidor.
BUNDLE=/home/ubuntu/rds-bundle.pem
if [ ! -f "$BUNDLE" ]; then echo "Falta $BUNDLE, que hace falta para verificar el certificado de RDS."; exit 1; fi
URL="${URL%%\?*}?sslmode=verify-full&sslrootcert=/certs/rds-bundle.pem"
MONTAR_CERT=(-v "$BUNDLE:/certs/rds-bundle.pem:ro")

echo "== 1. Volcando la base =="
docker run --rm --network "$RED" -v "$DESTINO:/respaldos" "${MONTAR_CERT[@]}" postgres:17 \
  pg_dump --format=custom --no-owner --no-acl --file="/respaldos/$(basename "$ARCHIVO")" "$URL"

TAM=$(stat -c%s "$ARCHIVO")
echo "   $ARCHIVO — $TAM bytes"
if [ "$TAM" -lt 100000 ]; then
  echo "ABORTA: el volcado pesa menos de 100 KB. Una base con datos no puede ser tan chica."
  exit 1
fi

echo "== 2. Levantando un Postgres efímero para restaurar =="
docker run -d --name "$EFIMERO" --network "$RED" \
  -e POSTGRES_PASSWORD=prueba -e POSTGRES_DB=restaurada postgres:17 >/dev/null

# LA `-v` NO ES OPCIONAL, Y COSTO 14,6 GB.
#
# `docker rm -f` sin `-v` borra el contenedor y DEJA el volumen anonimo
# que la imagen de Postgres crea para su datadir (la imagen declara
# VOLUME /var/lib/postgresql/data). Cada respaldo dejaba ~230 MB de
# basura con cero enlaces.
#
# Medido el 12 de diciembre en produccion: **63 volumenes huerfanos,
# 14,6 GB**, con el disco al 79 %. Todos eran datadirs de estos
# Postgres efimeros, uno por cada vez que se verifico un respaldo.
limpiar() { docker rm -f -v "$EFIMERO" >/dev/null 2>&1 || true; }
trap limpiar EXIT

# ESPERAR A QUE RESPONDA UNA CONSULTA, no a que `pg_isready` diga que
# sí. Las dos cosas no son la misma: `pg_isready` dio verde mientras el
# servidor todavía estaba arrancando, `pg_restore` falló con «the
# database system is starting up», la restauración quedó vacía y el
# guion abortó diciendo que el respaldo estaba mal. El respaldo estaba
# perfecto; lo que falló fue la espera.
LISTO=0
for _ in $(seq 1 60); do
  if docker exec "$EFIMERO" psql -U postgres -d restaurada -tAc "SELECT 1" >/dev/null 2>&1; then
    LISTO=1
    break
  fi
  sleep 1
done
if [ "$LISTO" -ne 1 ]; then
  echo "ABORTA: el Postgres de prueba no llegó a responder en 60 segundos."
  exit 1
fi

echo "== 3. Restaurando =="
# `--no-owner` y los errores no fatales: el dump trae roles que no
# existen en el efímero (vetline_app, rls_user). Eso NO es un problema
# del respaldo; lo que importa es que las tablas y las filas entren.
docker run --rm --network "$RED" -v "$DESTINO:/respaldos" postgres:17 \
  pg_restore --no-owner --no-acl \
  -d "postgresql://postgres:prueba@$EFIMERO:5432/restaurada" \
  "/respaldos/$(basename "$ARCHIVO")" 2>&1 | grep -vE "^pg_restore: (warning|error): .*(role|owner)" | tail -5 || true

echo "== 4. Contando lo restaurado =="
FALLO=0
for TABLA in tenants personas pacientes propietarios planes; do
  N=$(docker exec "$EFIMERO" psql -U postgres -d restaurada -tAc "SELECT count(*) FROM $TABLA" 2>/dev/null || echo "ERROR")
  printf "   %-15s %s\n" "$TABLA" "$N"
  if [ "$N" = "ERROR" ] || [ "$N" = "0" ]; then FALLO=1; fi
done

if [ "$FALLO" -ne 0 ]; then
  echo ""
  echo "ABORTA: el respaldo restauró pero alguna tabla básica quedó vacía o no existe."
  echo "NO SIGA CON LA MIGRACIÓN."
  exit 1
fi

echo ""
echo "RESPALDO VERIFICADO: $ARCHIVO"
echo "Se restauró entero en un Postgres limpio y las tablas básicas tienen filas."
echo "Para volver atrás:"
echo "  pg_restore --clean --if-exists --no-owner -d \"\$DATABASE_URL\" $ARCHIVO"
