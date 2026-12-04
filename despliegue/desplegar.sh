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
# 3. **Las etiquetas del compose estaban escritas a mano**, no con
#    `${IMAGE_TAG}`. Este guion las reemplazaba con `sed`. Ya no: ver 6.
#
# 6. **EL COMPOSE DEL REPOSITORIO NO LLEGABA AL SERVIDOR.** Este guion
#    subía la fuente y parcheaba las etiquetas del compose que YA ESTABA
#    allá —nunca lo reemplazaba—, así que el
#    `docker-compose.prod.yml` del repositorio era decorativo para todo
#    lo que no fuera una etiqueta de imagen.
#
#    Cómo se descubrió (2026-12-04, configurando Google Calendar): el
#    compose del repositorio declara `CALENDARIO_PROVEEDOR`,
#    `FE_CR_CLAVE_CIFRADO` y los cuatro proveedores intercambiables; el
#    del servidor, 50 líneas más corto, no. Esas cinco variables se
#    habían agregado al repositorio el 3 de diciembre para arreglar
#    justamente el defecto de `CORREOS_APAGADOS` —y en producción nunca
#    existieron—. `CORREOS_APAGADOS` sí funcionaba porque esa línea se
#    había agregado A MANO en el servidor.
#
#    Es el mismo defecto una capa más arriba: una variable declarada en
#    un archivo que no es el que corre no está declarada. Y el
#    verificador `variables-compose` no podía verlo, porque lee el
#    compose del repositorio.
#
#    Ahora el compose SE SUBE en cada despliegue y la etiqueta va por
#    `IMAGE_TAG`, que es para lo que el archivo ya estaba escrito. El
#    `sed` desapareció: con el compose del repositorio, `sed` no podía
#    funcionar —la etiqueta es `${IMAGE_TAG:-…}` y su expresión no
#    coincide—, y de haberlo dejado habría desplegado la imagen del
#    valor por omisión sin avisar.
# ---------------------------------------------------------------------
set -euo pipefail

LLAVE="${LLAVE:-C:/Users/Miguel/.ssh/vetline-prod}"
SERVIDOR="${SERVIDOR:-ubuntu@44.197.21.104}"
ECR=344872152822.dkr.ecr.us-east-1.amazonaws.com
# SIN ESTO EL BACKEND ARRANCA SIN NINGUNA VARIABLE Y SE CAE EN BUCLE.
# El compose referencia `${DATABASE_URL}` y compañía, y `docker compose`
# NO lee `.env.prod` por su cuenta: busca un archivo llamado `.env`, que
# no existe. La primera corrida de este guion dejó el backend en
# `Restarting (1)` con «Falta la variable de entorno DATABASE_URL»
# mientras el chequeo final daba 200, porque ese 200 lo contestaba el
# frontend. Por eso ahora el chequeo final también mira el backend.
COMPOSE_ENV="--env-file .env.prod"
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

# ---------------------------------------------------------------------
# 0. ¿HAY LUGAR EN EL DISCO?
# ---------------------------------------------------------------------
#
# QUINTA COSA QUE SALIÓ MAL (2026-12-03, 15:10): el disco del servidor
# llegó al 100 % —28 GB, 90 MB libres— y el `docker build` murió sin
# escribir una línea en su registro. El síntoma no se parecía en nada a
# la causa: primero un «Connection reset by peer» a mitad del SSH y
# después una construcción que terminaba en silencio sin dejar imagen.
#
# Lo que lo llenó: 80 imágenes de despliegues anteriores (20 GB), 2,9 GB
# de caché de construcción y veinticinco carpetas de fuente de 46 MB. Un
# despliegue que no limpia lo suyo llena el disco en un mes.
#
# Ahora se mira antes de empezar y se limpia al terminar.
echo "== 0. Espacio en el servidor =="
LIBRE=$($SSH "df --output=avail -BG / | tail -1 | tr -dc '0-9'")
echo "   ${LIBRE} GB libres"
if [ "${LIBRE:-0}" -lt 6 ]; then
  echo "ABORTA: hacen falta al menos 6 GB libres para construir las dos imágenes."
  echo "Para hacer lugar, sin tocar lo que está corriendo:"
  echo "  docker builder prune -af"
  echo "  docker images --format '{{.Repository}}:{{.Tag}}' | grep vetplatform | grep -v :\$TAG | xargs -r docker rmi -f"
  exit 1
fi

echo "== 1. Exportando la fuente (sin conversión de fin de línea) =="
TMP=$(mktemp -d)
git -c core.autocrlf=false archive --format=tar.gz -o "$TMP/fuente-$TAG.tar.gz" HEAD
echo "   $(stat -c%s "$TMP/fuente-$TAG.tar.gz") bytes"

echo "== 2. Subiéndola =="
scp -i "$LLAVE" -o StrictHostKeyChecking=no "$TMP/fuente-$TAG.tar.gz" "$SERVIDOR:/home/ubuntu/"
rm -rf "$TMP"

# ---------------------------------------------------------------------
# 3. LA CONSTRUCCIÓN VA SUELTA EN EL SERVIDOR, NO COLGADA DEL SSH
# ---------------------------------------------------------------------
#
# CUARTA COSA QUE SALIÓ MAL (2026-12-03, 15:00): a mitad de la
# construcción, el SSH se cortó —«Connection reset by peer»— y se llevó
# puesto el `docker build`. El despliegue quedó a medias: la fuente
# subida, ninguna imagen nueva y la aplicación todavía en la versión
# anterior. No hubo daño porque el guion no había tocado el compose,
# pero hubo que empezar de cero.
#
# Una construcción de seis minutos no puede depender de que una conexión
# aguante seis minutos. Ahora corre con `setsid nohup` —sobrevive a que
# el SSH se caiga— y este guion espera por su marca de terminado.
echo "== 3. Construyendo en el servidor =="
$SSH "rm -f /home/ubuntu/build-$TAG.fin /home/ubuntu/build-$TAG.log
  setsid nohup bash -c '
    set -e
    rm -rf /home/ubuntu/build-$TAG && mkdir -p /home/ubuntu/build-$TAG
    tar xzf /home/ubuntu/fuente-$TAG.tar.gz -C /home/ubuntu/build-$TAG
    cd /home/ubuntu/build-$TAG
    docker build -q -f backend/Dockerfile.prod -t $ECR/vetplatform-backend:$TAG backend
    docker build -q -f frontend/Dockerfile.prod -t $ECR/vetplatform-frontend:$TAG frontend
    echo OK > /home/ubuntu/build-$TAG.fin
  ' > /home/ubuntu/build-$TAG.log 2>&1 &
  echo '   construyendo en segundo plano…'"

# La espera: hasta 20 minutos, preguntando cada 15 segundos. Cada
# pregunta es una conexión nueva y corta, así que una caída de red no
# tira el despliegue: la siguiente vuelve a preguntar.
ESPERA=0
while [ "$ESPERA" -lt 80 ]; do
  sleep 15
  ESPERA=$((ESPERA + 1))
  if $SSH "test -f /home/ubuntu/build-$TAG.fin" 2>/dev/null; then
    echo "   imágenes listas"
    break
  fi
  # ¿Sigue viva? Si el proceso murió sin dejar la marca, falló.
  if ! $SSH "pgrep -f 'build-$TAG' > /dev/null" 2>/dev/null; then
    if ! $SSH "test -f /home/ubuntu/build-$TAG.fin" 2>/dev/null; then
      echo "LA CONSTRUCCIÓN FALLÓ. Lo último del registro:"
      $SSH "tail -30 /home/ubuntu/build-$TAG.log" || true
      exit 1
    fi
  fi
done
if ! $SSH "test -f /home/ubuntu/build-$TAG.fin" 2>/dev/null; then
  echo "LA CONSTRUCCIÓN NO TERMINÓ EN 20 MINUTOS. Lo último del registro:"
  $SSH "tail -30 /home/ubuntu/build-$TAG.log" || true
  exit 1
fi

# ---------------------------------------------------------------------
# 4. EL COMPOSE DEL REPOSITORIO ES EL QUE CORRE
# ---------------------------------------------------------------------
#
# Se guarda una copia del anterior ANTES de reemplazarlo: es la vuelta
# atrás si el compose nuevo no levanta.
echo "== 4. Subiendo el compose y levantando =="
$SSH "cp /home/ubuntu/docker-compose.prod.yml /home/ubuntu/docker-compose.prod.yml.bak-$TAG"
scp -i "$LLAVE" -o StrictHostKeyChecking=no docker-compose.prod.yml "$SERVIDOR:/home/ubuntu/docker-compose.prod.yml"
# LA ETIQUETA VIAJA COMO VARIABLE DE AMBIENTE, no editando el archivo.
# El ambiente del intérprete gana sobre `--env-file` en compose v2, así
# que esto manda sobre cualquier IMAGE_TAG que haya quedado escrito.
$SSH "set -e
  cd /home/ubuntu
  IMAGE_TAG=$TAG docker compose $COMPOSE_ENV -f docker-compose.prod.yml config | grep -E 'image: .*vetplatform'
  IMAGE_TAG=$TAG docker compose $COMPOSE_ENV -f docker-compose.prod.yml up -d backend frontend
"

echo "== 5. Migraciones =="
$SSH "cd /home/ubuntu && IMAGE_TAG=$TAG docker compose $COMPOSE_ENV -f docker-compose.prod.yml exec -T backend node dist/migrate.js 2>&1 | tail -15"

echo "== 6. ¿Responde? =="
sleep 5
$SSH "cd /home/ubuntu && IMAGE_TAG=$TAG docker compose $COMPOSE_ENV -f docker-compose.prod.yml ps --format '{{.Service}} {{.State}} {{.Status}}' | grep -E 'backend|frontend'"
CODIGO=$(curl -s -o /dev/null -w "%{http_code}" https://app.vetlineai.com)
echo "   https://app.vetlineai.com -> $CODIGO"
# LA API, NO SOLO LA PÁGINA. El frontend es estático: contesta 200
# aunque el backend esté caído en bucle. Ese fue exactamente el falso
# verde de la primera corrida.
API=$(curl -s -o /dev/null -w "%{http_code}" https://app.vetlineai.com/api/health)
echo "   https://app.vetlineai.com/api/health -> $API"
ESTADO_BACKEND=$($SSH "cd /home/ubuntu && IMAGE_TAG=$TAG docker compose $COMPOSE_ENV -f docker-compose.prod.yml ps --format '{{.Service}} {{.State}}' 2>/dev/null | grep '^backend ' | awk '{print \$2}'")
echo "   contenedor backend -> $ESTADO_BACKEND"
if [ "$CODIGO" != "200" ] || [ "$ESTADO_BACKEND" != "running" ]; then
  echo ""
  echo "LA APP NO RESPONDE 200. Para volver atrás, con la versión anterior:"
  echo "  cp /home/ubuntu/docker-compose.prod.yml.bak-$TAG /home/ubuntu/docker-compose.prod.yml"
  echo "  cd /home/ubuntu && docker compose $COMPOSE_ENV -f docker-compose.prod.yml up -d backend frontend"
  echo ""
  echo "O, si el compose nuevo está bien y lo que falla es la imagen:"
  echo "  cd /home/ubuntu && IMAGE_TAG=<etiqueta anterior> docker compose $COMPOSE_ENV -f docker-compose.prod.yml up -d backend frontend"
  exit 1
fi

# ---------------------------------------------------------------------
# 7. LIMPIAR LO QUE ESTE DESPLIEGUE DEJÓ
# ---------------------------------------------------------------------
#
# Se hace DESPUÉS de comprobar que la aplicación responde, nunca antes:
# si algo salió mal, la imagen anterior tiene que seguir ahí para volver
# atrás. Se conservan las imágenes de ESTA versión y las de la anterior
# —la vuelta atrás es a una sola versión— y las dos últimas fuentes.
echo "== 7. Limpieza =="
$SSH "
  ANTERIOR=\$(grep -oP 'vetplatform-backend:\K[A-Za-z0-9._-]+' /home/ubuntu/docker-compose.prod.yml.bak-$TAG 2>/dev/null | head -1)
  docker images --format '{{.Repository}}:{{.Tag}}' | grep vetplatform \
    | grep -v \":$TAG\$\" | grep -v \":\${ANTERIOR:-ninguna}\$\" \
    | xargs -r docker rmi -f > /dev/null 2>&1 || true
  docker builder prune -af > /dev/null 2>&1 || true
  ls -d /home/ubuntu/build-* 2>/dev/null | grep -v '$TAG' | xargs -r rm -rf
  ls -t /home/ubuntu/fuente-*.tar.gz 2>/dev/null | tail -n +3 | xargs -r rm -f
  echo \"   \$(df --output=avail -BG / | tail -1 | tr -d ' ') libres\"
" || echo "   (la limpieza falló; no afecta al despliegue)"

echo ""
echo "DESPLEGADO: $TAG"
