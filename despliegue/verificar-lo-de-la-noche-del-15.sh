#!/usr/bin/env bash
# =====================================================================
# LO QUE HAY QUE CORRER APENAS VUELVA DOCKER — noche del 15 al 16/12
# =====================================================================
#
#   ./despliegue/verificar-lo-de-la-noche-del-15.sh
#
# POR QUÉ EXISTE ESTE GUION. La noche del 15 el entorno local se cayó a la
# mitad y quedaron **seis commits con el código escrito y los
# verificadores sin correr**. La regla de CLAUDE.md es clara —ningún
# despliegue sale sin correr los verificadores de lo que toca— y con seis
# commits y cuatro migraciones es fácil olvidarse de uno. Esto los corre
# en orden y se planta en el primero que falle.
#
# NO DESPLIEGA NADA. Deja todo verificado para que el despliegue sea una
# decisión y no un descuido.
#
# Si alguno falla: se corrige, se vuelve a correr esto, y recién entonces
# `./despliegue/desplegar.sh`.
set -uo pipefail

cd "$(dirname "$0")/.."

echo "=============================================================="
echo " 0. ¿Está el motor de Docker?"
echo "=============================================================="
if ! docker ps >/dev/null 2>&1; then
  echo "  NO. Arrancá Docker Desktop (su servicio de Windows pide permisos"
  echo "  de administrador; puede hacer falta reiniciar la máquina) y volvé"
  echo "  a correr esto. Sin motor no hay base: postgres17 también es un"
  echo "  contenedor."
  exit 1
fi
echo "  sí"

echo
echo "=============================================================="
echo " 1. Las migraciones nuevas: 306 a 312"
echo "=============================================================="
# La 306 y la 307 ya se aplicaron en dev antes de la caída; el runner las
# saltea solas. Las otras cuatro no se aplicaron en ningún lado.
docker compose exec -T backend sh -c "cd /app && ./node_modules/.bin/ts-node src/migrate.ts" || {
  echo "  LAS MIGRACIONES FALLARON. No sigas: todo lo de abajo depende de ellas."
  exit 1
}

# Los verificadores, en el orden en que se escribieron. SIN
# --transpile-only, que es la regla.
VERIFICADORES=(
  # 4f — preventivos duplicados
  verificar_preventivos_duplicados
  verificar_migracion_dv_etapa2
  verificar_vacunas_por_vencer
  verificar_aplicaciones_por_asignar
  # Unir clientes (el backend quedó completo; falta la pantalla)
  verificar_union_de_clientes
  # La factura de referencia: este NO necesita base, pero se corre igual
  # para que quede en el mismo informe
  verificar_factura_contra_digitalvet
  # La caja con la facturación fiscal apagada
  verificar_caja_sin_facturacion
  verificar_ventas_caja
  # El comprobante de proveedor digitado a mano
  verificar_comprobante_digitado
  # Y los que tocan lo que cambió de paso
  verificar_rutas_unicas
)

fallaron=()
for v in "${VERIFICADORES[@]}"; do
  echo
  echo "=============================================================="
  echo " $v"
  echo "=============================================================="
  if docker compose exec -T backend sh -c "cd /app && ./node_modules/.bin/ts-node src/scripts/$v.ts"; then
    echo "  ✔ $v"
  else
    echo "  ✘ $v"
    fallaron+=("$v")
  fi
done

echo
echo "=============================================================="
echo " tsc, sin el cual nada de lo anterior significa mucho"
echo "=============================================================="
docker compose exec -T backend sh -c "cd /app && ./node_modules/.bin/tsc --noEmit -p tsconfig.json" \
  && echo "  ✔ tsc limpio" || fallaron+=("tsc")

echo
echo "=============================================================="
echo " RESULTADO"
echo "=============================================================="
if [ ${#fallaron[@]} -eq 0 ]; then
  echo "  TODO EN VERDE. Falta todavía, antes de desplegar:"
  echo "   · la corrida en seco LOCAL del catálogo (la de producción ya está"
  echo "     en docs/reportes/carga-catalogo-digitalvet-2026-12-15.md);"
  echo "   · las pantallas del interruptor de envío y del tiquete interno;"
  echo "   · la pantalla de grupos de duplicados."
else
  echo "  FALLARON: ${fallaron[*]}"
  echo "  No se despliega hasta que estén en verde o hasta saber que el fallo"
  echo "  es anterior al cambio (y eso se prueba corriéndolo contra el commit"
  echo "  de producción, no suponiéndolo)."
fi
