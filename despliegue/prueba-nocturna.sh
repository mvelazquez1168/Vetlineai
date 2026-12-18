#!/usr/bin/env bash
# =====================================================================
# LA PRUEBA NOCTURNA — puesta el 17/12
# =====================================================================
#
#   ./despliegue/prueba-nocturna.sh
#
# Corre el bloque de verificadores que cubre lo que un defecto puede
# dejar roto sin que nadie se entere hasta que una clínica llama. No
# despliega nada: deja un veredicto.
#
# ---------------------------------------------------------------------
# POR QUÉ CORRE ACÁ Y NO EN EL SERVIDOR
# ---------------------------------------------------------------------
#
# Porque no puede correr allá, y es a propósito:
#
#   · `tsconfig.build.json` EXCLUYE `src/scripts`, así que los
#     verificadores no viajan en la imagen de producción;
#   · `exigirEntornoDeDesarrollo()` es fail-closed: exige prueba positiva
#     de que el ambiente es local y se detiene si no la tiene.
#
# Las dos barreras existen porque un verificador SIEMBRA datos —clínicas,
# pacientes, cobros— y contra producción dejaría basura indistinguible de
# lo real. O sea: esto corre contra la base local, que es una copia con
# los mismos esquemas, y eso es lo correcto.
#
# PARA QUE CORRA SOLA cada noche, en Windows, sin que nadie se acuerde:
#
#   schtasks /create /tn "Vetline prueba nocturna" /sc daily /st 03:00 ^
#     /tr "C:\\Program Files\\Git\\bin\\bash.exe -lc \
#          'cd /c/AI-VET/vetplatform_1/vetplatform && \
#           ./despliegue/prueba-nocturna.sh >> datos-locales/nocturna.log 2>&1'"
#
# (`datos-locales/` está en .gitignore, así que el registro no se sube.)
# ---------------------------------------------------------------------
set -uo pipefail

cd "$(dirname "$0")/.."

echo "=============================================================="
echo " PRUEBA NOCTURNA — $(date '+%d/%m %H:%M') (hora de Costa Rica)"
echo "=============================================================="

if ! docker ps >/dev/null 2>&1; then
  echo "NO HAY MOTOR DE DOCKER. Sin base no hay prueba; esto no es un visto bueno."
  exit 2
fi

fallaron=()
corridos=0

# SIN --transpile-only, SIEMPRE. Esa bandera apaga el chequeo de tipos y
# ya tapó cuatro defectos reales (regla de CLAUDE.md).
correr() {
  local script="$1" titulo="$2"
  corridos=$((corridos + 1))
  echo ""
  echo "--------------------------------------------------------------"
  echo " $titulo"
  echo "--------------------------------------------------------------"
  if docker compose exec -T backend ./node_modules/.bin/ts-node "src/scripts/$script" 2>&1 | tail -4; then
    echo "  → bien"
  else
    echo "  → FALLÓ"
    fallaron+=("$script")
  fi
}

correr_front() {
  local script="$1" titulo="$2"
  corridos=$((corridos + 1))
  echo ""
  echo "--------------------------------------------------------------"
  echo " $titulo"
  echo "--------------------------------------------------------------"
  if docker compose exec -T frontend node "scripts/$script" 2>&1 | tail -3; then
    echo "  → bien"
  else
    echo "  → FALLÓ"
    fallaron+=("$script")
  fi
}

# LOS TIPOS PRIMERO: un error de tipos rompe todo lo de abajo y conviene
# verlo como lo que es, no como seis verificadores caídos.
echo ""
echo "--------------------------------------------------------------"
echo " 0. Tipos del backend y BUILD COMPLETO del frontend"
echo "--------------------------------------------------------------"
if docker compose exec -T backend ./node_modules/.bin/tsc --noEmit -p tsconfig.json; then
  echo "  → backend limpio"
else
  echo "  → FALLÓ el tsc del backend"
  fallaron+=("tsc backend")
fi
# EL BUILD ENTERO DEL FRONTEND, NO SOLO `tsc` — 18/12.
#
# POR QUE CAMBIO: la noche del 17 esta prueba dio verde con `tsc` y el
# despliegue se cayo igual, en `npm run build`. La razon es que el build
# corre DIECINUEVE verificadores propios del frontend --paleta, trato de
# usted, selectores con buscador, enlaces a fichas, grupos del menu-- que
# `tsc` no mira. Dos de ellos atraparon defectos reales de esa noche: un
# <select> que quedo sin su justificacion al mover el panel a un portal, y
# una opcion de menu nueva sin grupo declarado.
#
# Una prueba nocturna que da verde y despues el despliegue falla no es una
# prueba: es una promesa que no se cumple.
if docker compose exec -T frontend npm run build; then
  echo "  → frontend limpio (tsc, los 19 verificadores del build y vite)"
else
  echo "  → FALLÓ el build del frontend"
  fallaron+=("npm run build del frontend")
fi

# LO QUE SE ROMPIÓ ALGUNA VEZ EN PRODUCCIÓN. Cada entrada de esta lista
# existe porque una clínica llamó, no porque quedara prolijo.
correr verificar_cierre_sin_trabas.ts "1. El cierre no se traba, el examen siempre está, y un número no borra la evaluación (17/12)"
correr verificar_atencion_07c.ts      "2. Acciones de la atención y receta"
correr verificar_expediente_bloque_b.ts "3. Expediente: atención, cargos e inventario"
correr_front verificar_capas_de_pantalla.mjs "4. Ningún desplegable debajo de una cabecera fija"
correr_front verificar_campos_numericos.mjs  "5. Ningún campo numérico acepta letras (Paris, 17/12)"
correr verificar_ventas_caja.ts       "6. Caja y ventas"
correr verificar_caja_sin_facturacion_http.ts "7. Caja sin facturacion, por la ruta real (17/12)"
correr verificar_gastos_recurrentes.ts "8. El gasto que se repite: mensual, trimestral y anual (18/12)"
correr verificar_rutas_unicas.ts      "9. Ninguna ruta duplicada"

# ---------------------------------------------------------------------
# UN CHEQUEO SOBRE LA BASE, NO UN VERIFICADOR — prompt del 17/12
# ---------------------------------------------------------------------
#
# «Si aparece algún motivo sin plantilla, lo avisa de forma visible». No
# es una aserción sobre el código sino sobre los DATOS: la migración 321
# lo garantiza con un CHECK, y este chequeo existe para el día que
# alguien quite esa restricción o inserte por un camino que no previmos.
echo ""
echo "--------------------------------------------------------------"
echo " 10. ¿Algún motivo de consulta sin plantilla de examen?"
echo "--------------------------------------------------------------"
corridos=$((corridos + 1))
sueltos=$(docker compose exec -T backend ./node_modules/.bin/ts-node --transpile-only -e "
import { pool } from './src/db';
(async () => {
  const r = await pool.query(\`SELECT count(*)::text AS n FROM exp_catalogos_clinicos
     WHERE tipo = 'motivo_consulta' AND plantilla_id IS NULL\`);
  console.log(r.rows[0].n);
  await pool.end();
})();
" 2>/dev/null | tail -1 | tr -d '[:space:]')
if [ "$sueltos" = "0" ]; then
  echo "  → ninguno: todos los motivos tienen su examen"
else
  echo ""
  echo "  ##############################################################"
  echo "  #  HAY $sueltos MOTIVO(S) DE CONSULTA SIN PLANTILLA DE EXAMEN"
  echo "  #"
  echo "  #  Una consulta de ese tipo va a abrirse SIN examen por"
  echo "  #  sistemas. Es el defecto del 17/12 (Neron, «gastro»)."
  echo "  ##############################################################"
  echo ""
  fallaron+=("motivos sin plantilla: $sueltos")
fi

echo ""
echo "=============================================================="
if [ ${#fallaron[@]} -eq 0 ]; then
  echo " TODO BIEN — $corridos bloques corridos"
  exit 0
fi
echo " HAY FALLOS en ${#fallaron[@]} de $corridos:"
for x in "${fallaron[@]}"; do echo "   · $x"; done
echo ""
echo " Un fallo acá NO quiere decir que producción esté rota: puede ser"
echo " algo que se acaba de escribir y no se desplegó. Lo que sí quiere"
echo " decir es que no se despliega hasta saber cuál de las dos cosas es."
exit 1
