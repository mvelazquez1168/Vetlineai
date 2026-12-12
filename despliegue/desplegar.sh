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
#
# 7. **ESTE GUION DIJO «DESPLEGADO» CON UNA MIGRACIÓN FALLIDA.**
#    (2026-12-04, desplegando `ebfbc72`.) El paso 5 era:
#
#        $SSH "... node dist/migrate.js 2>&1 | tail -15"
#
#    La migración falló —«duplicate key value violates unique
#    constraint schema_migrations_pkey»—, se imprimió el error, y el
#    guion siguió hasta el final y anunció DESPLEGADO.
#
#    POR QUÉ `set -euo pipefail` NO LO ATAJÓ, que es lo que hay que
#    entender para no repetirlo: esa tubería **no corre en este
#    intérprete**. Corre en el shell del servidor, al que `ssh` le pasa
#    la cadena entera; el `pipefail` de la línea de abajo gobierna este
#    guion y no al de allá. Lo que `ssh` devuelve es el código del
#    último comando de la tubería remota, que es `tail`, y `tail`
#    siempre sale 0.
#
#    EL ARREGLO NO ES PONER `pipefail` DEL OTRO LADO. Se podría, pero
#    `pipefail` es de bash y el shell remoto es el de inicio de sesión
#    del usuario: el día que sea `dash` o `ash` el arreglo deja de
#    existir en silencio, que es la misma forma del defecto. Así que
#    cada tubería remota que importa **guarda su salida en un archivo,
#    se queda con `$?` y sale con ese código**, que funciona en
#    cualquier shell POSIX.
#
#    `verificar_guion_de_despliegue.ts` lo comprueba corriendo una
#    migración que falla de verdad por las dos formas: la vieja sale 0
#    y la nueva sale 1.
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
# LA TUBERÍA REMOTA SE QUEDA CON EL CÓDIGO DEL PRIMER COMANDO, no con el
# de `tr`. Si `df` falla, `tr` devuelve 0 y la cadena vacía, y el guion
# seguiría con un número que no existe. Ver el punto 7 del encabezado.
LIBRE=$($SSH "df --output=avail -BG / > /tmp/df-$TAG.txt 2>&1; CODIGO=\$?; \
  tail -1 /tmp/df-$TAG.txt | tr -dc '0-9'; rm -f /tmp/df-$TAG.txt; exit \$CODIGO")
echo "   ${LIBRE} GB libres"
if [ -z "$LIBRE" ]; then
  echo "ABORTA: no se pudo leer el espacio libre del servidor."
  exit 1
fi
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
    # EL MANUAL ENTRA AL CONTEXTO DEL BUILD. «docs/ayuda/» vive en la
    # raíz del repo y el contexto del backend es «backend/», así que
    #
    # SIN COMILLAS INVERTIDAS ACÁ ADENTRO, aunque en el resto del
    # archivo se usen: este comentario viaja dentro de la cadena
    # ENTRECOMILLADA que se le pasa a ssh, y ahí una comilla invertida
    # es sustitución de comando. El shell LOCAL ejecutaba «docs/ayuda/»
    # y «backend/» en cada despliegue y contestaba «Is a directory».
    # Hoy no rompió nada porque son carpetas; el día que entre comillas
    # quede algo ejecutable, se ejecuta en la máquina de quien despliega.
    # Docker no puede alcanzarlo desde el Dockerfile. Se copia acá, que
    # es el único lugar donde se ve que esto pasa.
    mkdir -p backend/docs-ayuda && cp docs/ayuda/*.md backend/docs-ayuda/
    # Y EL MANUAL DE USUARIO, por lo mismo. Va SIEMPRE el del commit
    # que se despliega: si faltara, GET /api/manual contesta 503 y lo
    # dice, en vez de servir el manual de otro despliegue.
    mkdir -p backend/docs-manual && cp docs/manual/manual-de-usuario-vetline-clinic.html backend/docs-manual/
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
  # EL CODIGO ES EL DE «config», NO EL DEL «grep». Un compose invalido
  # tiene que abortar aca y no dos pasos mas adelante. Ver el punto 7.
  # (Sin tildes ni comillas invertidas: este comentario viaja DENTRO de
  # una cadena entre comillas dobles, y una comilla invertida ahi seria
  # una sustitucion de comando que este guion ejecutaria.)
  IMAGE_TAG=$TAG docker compose $COMPOSE_ENV -f docker-compose.prod.yml config > /tmp/config-$TAG.txt 2>&1 \
    || { echo 'EL COMPOSE NO ES VÁLIDO:'; tail -20 /tmp/config-$TAG.txt; rm -f /tmp/config-$TAG.txt; exit 1; }
  grep -E 'image: .*vetplatform' /tmp/config-$TAG.txt
  rm -f /tmp/config-$TAG.txt
  IMAGE_TAG=$TAG docker compose $COMPOSE_ENV -f docker-compose.prod.yml up -d backend frontend
"

# ---------------------------------------------------------------------
# 5. MIGRACIONES — Y SI FALLAN, EL GUION SE DETIENE
# ---------------------------------------------------------------------
#
# Acá estaba el defecto del punto 7 del encabezado. La forma vieja era
# `… node dist/migrate.js 2>&1 | tail -15`, y el código que `ssh`
# devolvía era el de `tail`: siempre 0.
#
# Ahora la salida va a un archivo, se guarda `$?` ANTES de hacer
# cualquier otra cosa —el `tail` de abajo lo pisaría— y el shell remoto
# sale con ese código. El `tail` sigue estando porque el registro de una
# migración larga son cientos de líneas y lo que importa es el final.
#
# EL `|| true` NO VA ACÁ. Una migración que falla deja la base a mitad
# de camino con la aplicación nueva ya levantada: es el único paso de
# este guion donde seguir adelante es peor que cortar.
echo "== 5. Migraciones =="
$SSH "cd /home/ubuntu
  IMAGE_TAG=$TAG docker compose $COMPOSE_ENV -f docker-compose.prod.yml \
    exec -T backend node dist/migrate.js > /tmp/migrate-$TAG.log 2>&1
  CODIGO=\$?
  tail -15 /tmp/migrate-$TAG.log
  rm -f /tmp/migrate-$TAG.log
  exit \$CODIGO" || {
  echo ""
  echo "LA MIGRACIÓN FALLÓ. El guion se detiene acá: NO está desplegado."
  echo "La aplicación nueva ya está levantada contra una base a medio migrar."
  echo "Para volver atrás, con la versión anterior:"
  echo "  cp /home/ubuntu/docker-compose.prod.yml.bak-$TAG /home/ubuntu/docker-compose.prod.yml"
  echo "  cd /home/ubuntu && docker compose $COMPOSE_ENV -f docker-compose.prod.yml up -d backend frontend"
  echo ""
  echo "Y antes de volver a intentar, mirá el respaldo de antes de migrar:"
  echo "  ls -t /home/ubuntu/respaldos/ | head -3"
  exit 1
}

# ---------------------------------------------------------------------
# EL MANUAL, SIEMPRE DESPUÉS DE LAS MIGRACIONES
# ---------------------------------------------------------------------
#
# Lo que contesta «Preguntarle al sistema» no es el archivo en el repo:
# es `ayuda_paginas` en la base. Si el manual no se carga, el agente
# responde «eso todavía no está en el manual» con 80 páginas escritas.
#
# Pasó: el 2026-12-06 `ayuda_paginas` tenía **0 filas en producción**
# porque este paso no existía —y porque el comando apuntaba a un archivo
# que la imagen no traía—. Ahora corre siempre y dice cuánto cargó, para
# que un cero se vea en el resumen del despliegue en vez de descubrirse
# preguntándole al sistema.
#
# VA DESPUÉS DE LAS MIGRACIONES porque la tabla puede haber cambiado en
# la misma entrega, y ANTES del chequeo de respuesta porque es parte de
# lo que se despliega.
#
# LLEVA `|| true`: el manual vacío es malo, pero tirar abajo un
# despliegue que ya migró y ya levantó es peor. Si falla se ve en el
# resumen, en rojo, y se corre a mano.
echo "== 5b. El manual del sistema =="
# LA SALIDA VA A UN ARCHIVO Y EL CÓDIGO SE GUARDA ANTES DE IMPRIMIR,
# igual que en las migraciones: con una tubería, el código que vuelve
# sería el de `tail` y un fallo del cargador se vería como éxito. Lo
# encontró `verificar_guion_de_despliegue` al escribir este paso: la
# primera versión tenía justamente esa tubería.
$SSH "cd /home/ubuntu
  IMAGE_TAG=$TAG docker compose $COMPOSE_ENV -f docker-compose.prod.yml \
    exec -T backend node dist/cargarAyuda.js > /tmp/ayuda-$TAG.log 2>&1
  CODIGO=\$?
  tail -3 /tmp/ayuda-$TAG.log
  rm -f /tmp/ayuda-$TAG.log
  exit \$CODIGO" || \
  echo "   AVISO: el manual NO se cargó. «Preguntarle al sistema» va a responder que no sabe."

echo "== 6. ¿Responde? =="
sleep 5
# Informativo: el chequeo que decide está abajo, en `$CODIGO` y
# `$ESTADO_BACKEND`. Por eso este sí lleva `|| true`: que no se pueda
# listar los contenedores no es motivo para abortar antes de preguntarle
# a la app si contesta.
$SSH "cd /home/ubuntu && IMAGE_TAG=$TAG docker compose $COMPOSE_ENV -f docker-compose.prod.yml ps --format '{{.Service}} {{.State}} {{.Status}}' | grep -E 'backend|frontend'" || true
CODIGO=$(curl -s -o /dev/null -w "%{http_code}" https://app.vetlineai.com)
echo "   https://app.vetlineai.com -> $CODIGO"
# LA API, NO SOLO LA PÁGINA. El frontend es estático: contesta 200
# aunque el backend esté caído en bucle. Ese fue exactamente el falso
# verde de la primera corrida.
API=$(curl -s -o /dev/null -w "%{http_code}" https://app.vetlineai.com/api/health)
echo "   https://app.vetlineai.com/api/health -> $API"
# ACÁ LA TUBERÍA ESTÁ BIEN ASÍ, y conviene que se lea por qué: si algo
# de la cadena falla, `awk` no imprime nada, `ESTADO_BACKEND` queda vacío
# y la comparación de abajo lo trata como «no está corriendo», que es
# justo lo que hay que concluir cuando no se puede saber. El `|| true`
# existe para que el `set -e` no corte antes de llegar a esa conclusión.
ESTADO_BACKEND=$($SSH "cd /home/ubuntu && IMAGE_TAG=$TAG docker compose $COMPOSE_ENV -f docker-compose.prod.yml ps --format '{{.Service}} {{.State}}' 2>/dev/null | grep '^backend ' | awk '{print \$2}'" || true)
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
  # LOS VOLUMENES ANONIMOS HUERFANOS, y SOLO esos.
  #
  # `docker volume prune` a secas se lleva tambien los que tienen
  # nombre —caddy_data y caddy_config, que son los certificados—, asi
  # que el filtro es explicito: sin enlaces Y con nombre de 64 hex, que
  # es como Docker nombra los anonimos. Un volumen con nombre NUNCA se
  # toca desde aca.
  #
  # `length()` SIN ARGUMENTO, a proposito: este bloque viaja dentro de
  # un heredoc sin comillas y un $0 lo expande el shell de ACA antes de
  # llegar al servidor. Ya paso: la limpieza contesto «syntax error»
  # con el nombre de este archivo adentro del awk.
  docker volume ls -q -f dangling=true 2>/dev/null     | awk 'length() == 64'     | xargs -r docker volume rm > /dev/null 2>&1 || true
  ls -d /home/ubuntu/build-* 2>/dev/null | grep -v '$TAG' | xargs -r rm -rf
  ls -t /home/ubuntu/fuente-*.tar.gz 2>/dev/null | tail -n +3 | xargs -r rm -f
  echo \"   \$(df --output=avail -BG / | tail -1 | tr -d ' ') libres\"
" || echo "   (la limpieza falló; no afecta al despliegue)"

echo ""
echo "DESPLEGADO: $TAG"
