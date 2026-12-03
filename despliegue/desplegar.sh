#!/bin/bash
# ---------------------------------------------------------------------
# DESPLIEGUE A PRODUCCIÓN
#
#   PowerShell (local Windows):
#     bash despliegue/desplegar.sh <commit-corto>
#
# Hace, en orden: exportar la fuente, subirla, construir las dos
# imágenes EN EL SERVIDOR, apuntar el compose a ellas, levantar, correr
# migraciones y comprobar que la app responde.
#
# ---------------------------------------------------------------------
# LAS TRES COSAS QUE YA SALIERON MAL Y POR ESO ESTÁN ACÁ
# ---------------------------------------------------------------------
#
# 1. **`git archive` en Windows convierte LF a CRLF.** Con
#    `core.autocrlf=true`, el `docker-entrypoint.sh` del frontend salió
#    con CRLF, el shebang quedó `#!/bin/sh\r` y el contenedor no
#    arrancaba: `exec /docker-entrypoint.sh: no such file or directory`.
#    **El sitio estuvo caído unos minutos.** Por eso el `-c
#    core.autocrlf=false` del export, además del `.gitattributes`.
#
# 2. **El rol de la instancia no puede subir a ECR.** Las imágenes se
#    construyen en el propio servidor que las corre; el `docker-compose`
#    las referencia por el nombre de ECR pero nunca las baja de ahí.
#
# 3. **Las etiquetas del compose están escritas a mano**, no con
#    `${IMAGE_TAG}`. Este guion las reemplaza con `sed` y deja una copia
#    del compose anterior: la vuelta atrás es restaurar esa copia.
# ---------------------------------------------------------------------
set -euo pipefail

LLAVE="${LLAVE:-C:/Users/Miguel/.ssh/vetline-prod}"
SERVIDOR="${SERVIDOR:-ubuntu@44.197.21.104}"
ECR=344872152822.dkr.ecr.us-east-1.amazonaws.com
SSH="ssh -i $LLAVE -o StrictHostKeyChecking=no $SERVIDOR"

TAG="${1:-}"
if [ -z "$TAG" ]; then
  TAG=$(git rev-parse --short HEAD)
fi
echo "== Desplegando $TAG =="

if [ -n "$(git status --porcelain)" ]; then
  echo "ABORTA: hay cambios sin commitear. Lo que se despliega tiene que estar en un commit."
  exit 1
fi

echo "== 1. Exportando la fuente (sin conversión de fin de línea) =="
TMP=$(mktemp -d)
git -c core.autocrlf=false archive --format=tar.gz -o "$TMP/fuente-$TAG.tar.gz" HEAD
echo "   $(stat -c%s "$TMP/fuente-$TAG.tar.gz") bytes"

echo "== 2. Subiéndola =="
scp -i "$LLAVE" -o StrictHostKeyChecking=no "$TMP/fuente-$TAG.tar.gz" "$SERVIDOR:/home/ubuntu/"
rm -rf "$TMP"

echo "== 3. Construyendo en el servidor =="
$SSH "set -e
  rm -rf /home/ubuntu/build-$TAG && mkdir -p /home/ubuntu/build-$TAG
  tar xzf /home/ubuntu/fuente-$TAG.tar.gz -C /home/ubuntu/build-$TAG
  cd /home/ubuntu/build-$TAG
  docker build -q -f backend/Dockerfile.prod -t $ECR/vetplatform-backend:$TAG backend
  docker build -q -f frontend/Dockerfile.prod -t $ECR/vetplatform-frontend:$TAG frontend
  echo '   imágenes listas'
"

echo "== 4. Apuntando el compose y levantando =="
$SSH "set -e
  cp /home/ubuntu/docker-compose.prod.yml /home/ubuntu/docker-compose.prod.yml.bak-$TAG
  sed -i -E 's#(vetplatform-(backend|frontend)):[A-Za-z0-9._-]+#\\1:$TAG#g' /home/ubuntu/docker-compose.prod.yml
  grep -n 'vetplatform-' /home/ubuntu/docker-compose.prod.yml | grep image
  cd /home/ubuntu && docker compose -f docker-compose.prod.yml up -d backend frontend
"

echo "== 5. Migraciones =="
$SSH "cd /home/ubuntu && docker compose -f docker-compose.prod.yml exec -T backend node dist/migrate.js 2>&1 | tail -15"

echo "== 6. ¿Responde? =="
sleep 5
$SSH "cd /home/ubuntu && docker compose -f docker-compose.prod.yml ps --format '{{.Service}} {{.State}} {{.Status}}' | grep -E 'backend|frontend'"
CODIGO=$(curl -s -o /dev/null -w "%{http_code}" https://app.vetlineai.com)
echo "   https://app.vetlineai.com -> $CODIGO"
if [ "$CODIGO" != "200" ]; then
  echo ""
  echo "LA APP NO RESPONDE 200. Para volver atrás:"
  echo "  cp /home/ubuntu/docker-compose.prod.yml.bak-$TAG /home/ubuntu/docker-compose.prod.yml"
  echo "  cd /home/ubuntu && docker compose -f docker-compose.prod.yml up -d backend frontend"
  exit 1
fi

echo ""
echo "DESPLEGADO: $TAG"
