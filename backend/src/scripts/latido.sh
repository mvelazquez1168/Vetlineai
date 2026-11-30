#!/usr/bin/env bash
# Deja una línea en docs/bitacora/latido.md con la hora de Costa Rica, la
# tarea en curso y el último commit.
#
#   bash backend/src/scripts/latido.sh "lo que estoy haciendo"
#
# Existe como script y no como un comando a mano para que la línea salga
# SIEMPRE igual: la hora de la misma fuente, el commit del repo y no de
# la memoria, y el formato de la tabla sin variaciones. Una bitácora cuyo
# formato cambia cada línea no se puede leer de un vistazo, que es lo
# único que se le pide a esta.
set -euo pipefail

cd "$(dirname "$0")/../../.."
TAREA="${1:-sin indicar}"
HORA="$(TZ=America/Costa_Rica date '+%Y-%m-%d %H:%M')"
COMMIT="$(git log --format=%h -1)"
printf '| %s | %s | `%s` |\n' "$HORA" "$TAREA" "$COMMIT" >> docs/bitacora/latido.md
echo "latido: $HORA · $TAREA · $COMMIT"
