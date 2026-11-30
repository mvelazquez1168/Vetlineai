#!/usr/bin/env bash
# Deja una línea de latido con la hora de Costa Rica, la tarea en curso y
# el último commit.
#
#   bash backend/src/scripts/latido.sh "lo que estoy haciendo"
#
# Escribe en `docs/bitacora/<fecha CR>-latido.md`, y la línea nueva va
# ARRIBA (plan de ejecución, §3): lo último hecho se lee primero.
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
ARCHIVO="docs/bitacora/$(TZ=America/Costa_Rica date '+%Y-%m-%d')-latido.md"
LINEA="| $HORA | $TAREA | \`$COMMIT\` |"

if [ -f "$ARCHIVO" ]; then
  # Se inserta justo después de la línea separadora de la tabla, que es
  # el único lugar donde una fila nueva sigue siendo una fila válida.
  TMP="$ARCHIVO.tmp"
  awk -v linea="$LINEA" '
    { print }
    !hecho && index($0, "|---|---|---|") == 1 { print linea; hecho = 1 }
  ' "$ARCHIVO" > "$TMP"
  if ! grep -qF "$LINEA" "$TMP"; then
    echo "latido: no se encontró la cabecera de la tabla en $ARCHIVO" >&2
    rm -f "$TMP"
    exit 1
  fi
  mv "$TMP" "$ARCHIVO"
else
  {
    echo "# Latido"
    echo
    echo "Una línea por hora, en **hora de Costa Rica**, con la tarea en curso y el último"
    echo "commit. Las líneas nuevas van arriba: lo último hecho se lee primero. Si faltan horas"
    echo "entre dos líneas, ahí estuvo la pausa."
    echo
    echo "| Hora (CR) | Tarea en curso | Último commit |"
    echo "|---|---|---|"
    echo "$LINEA"
  } > "$ARCHIVO"
fi

echo "latido: $HORA · $TAREA · $COMMIT"
