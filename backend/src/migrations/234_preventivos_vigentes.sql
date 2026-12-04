-- =====================================================================
-- 234 — QUÉ PREVENTIVO CUENTA: UNA SOLA DEFINICIÓN
--
-- ---------------------------------------------------------------------
-- EL DEFECTO, CON EL CASO QUE LO ENCONTRÓ
-- ---------------------------------------------------------------------
--
-- 3 de diciembre de 2026: la ficha de Maylo (expediente 1015, Medicavet)
-- mostraba **49 avisos de vencido**, con desparasitaciones de 2021 que
-- ya se habían vuelto a aplicar seis veces. La consulta de la ficha
-- contaba TODA aplicación cuya fecha recomendada hubiera pasado, sin
-- mirar si había una posterior de lo mismo.
--
-- ---------------------------------------------------------------------
-- POR QUÉ UNA VISTA Y NO ARREGLAR LA CONSULTA DE LA FICHA
-- ---------------------------------------------------------------------
--
-- Porque la consulta de la ficha no era la única. «Vencido» se calculaba
-- en DIEZ lugares y con TRES criterios distintos:
--
--   · `expediente/resumen.ts` — sin ningún filtro: 2 760 en Medicavet;
--   · `asesor/iniciativas.ts` — solo pacientes activos: 2 760;
--   · `crm/segmentos.ts` y `crm/oportunidades.ts` — además la última de
--     cada tipo y vacuna: 1 552.
--
-- Tres números para la misma pregunta. El tablero decía una cosa, la
-- ficha otra y el CRM una tercera, y nadie podía saber cuál era la
-- buena. Arreglar la de la ficha habría dejado cuatro.
--
-- Así que la definición vive ACÁ, una vez, y las diez la consultan.
--
-- ---------------------------------------------------------------------
-- LA REGLA
-- ---------------------------------------------------------------------
--
--   1. **Solo la última aplicación de cada serie.** Las anteriores están
--      cumplidas: si la vacuna se volvió a poner, la de antes no está
--      vencida, está hecha.
--   2. **Solo pacientes activos.** A un paciente fallecido, transferido
--      o extraviado no se le debe ninguna vacuna.
--
-- QUÉ ES UNA «SERIE», y es la decisión que hay que leer con atención:
--
--   · en VACUNACIÓN, la serie es la vacuna: rabia y múltiple son dos
--     esquemas distintos y una no cubre a la otra;
--   · en DESPARASITACIÓN, la serie es el SUBTIPO (interna o externa),
--     **no el producto**. El producto es una marca —Simparica, Bravecto,
--     Drontal— y cambia en cada visita; lo que define cuándo toca la
--     siguiente es si es interna (3 meses) o externa (1 mes), que es
--     exactamente lo que usa `vencimientoDe()` para calcular la fecha.
--
--     Medido: agrupando por marca, Medicavet tiene 1 855 vencidos;
--     agrupando por subtipo, 1 634. Esos 221 de diferencia son
--     desparasitaciones ya cubiertas por una posterior de otra marca —el
--     mismo defecto de la ficha, más chico—.
--
-- ---------------------------------------------------------------------
-- `security_invoker = true` NO ES OPCIONAL
-- ---------------------------------------------------------------------
--
-- Es la primera vista del proyecto, y por omisión una vista de Postgres
-- lee las tablas de abajo CON LOS PERMISOS DE SU DUEÑO. Eso **saltearía
-- la RLS por tenant**: una clínica vería los preventivos de otra. Con
-- `security_invoker`, la vista lee como quien la consulta y las
-- políticas de `cuidados_preventivos` y `pacientes` se aplican igual
-- que si se leyeran directo.
--
-- `verificar_preventivos_vencidos.ts` lo comprueba con dos clínicas
-- reales, no con una lectura del catálogo: la aserción que importa es
-- que la clínica vecina no ve nada.
-- =====================================================================

CREATE OR REPLACE VIEW preventivos_vigentes
  WITH (security_invoker = true) AS
SELECT cp.id,
       cp.tenant_id,
       cp.paciente_id,
       cp.tipo,
       cp.fecha_aplicacion,
       cp.fecha_proxima_recomendada,
       cp.vacuna,
       cp.producto_desparasitacion,
       cp.subtipo_desparasitacion,
       cp.lote,
       cp.producto_id,
       cp.historico,
       cp.origen_sistema,
       cp.confianza,
       -- LA SERIE, también expuesta: quien agrupe o explique por qué una
       -- aplicación cuenta y otra no, usa este mismo valor y no se
       -- arma el suyo.
       CASE WHEN cp.tipo = 'vacunacion'
            THEN lower(trim(COALESCE(cp.vacuna, '')))
            ELSE COALESCE(cp.subtipo_desparasitacion, '')
       END AS serie
  FROM cuidados_preventivos cp
  JOIN pacientes pa ON pa.id = cp.paciente_id
 WHERE pa.estado = 'activo'
   AND cp.fecha_aplicacion = (
     SELECT max(c2.fecha_aplicacion)
       FROM cuidados_preventivos c2
      WHERE c2.paciente_id = cp.paciente_id
        AND c2.tipo = cp.tipo
        AND (CASE WHEN c2.tipo = 'vacunacion'
                  THEN lower(trim(COALESCE(c2.vacuna, '')))
                  ELSE COALESCE(c2.subtipo_desparasitacion, '')
             END)
          = (CASE WHEN cp.tipo = 'vacunacion'
                  THEN lower(trim(COALESCE(cp.vacuna, '')))
                  ELSE COALESCE(cp.subtipo_desparasitacion, '')
             END)
   );

COMMENT ON VIEW preventivos_vigentes IS
  'La ÚNICA definición de qué preventivo cuenta: la última aplicación de cada serie '
  '(vacuna, o subtipo de desparasitación) de un paciente activo. Todo lo que calcule '
  'vencidos o próximos a vencer lee de acá y no de cuidados_preventivos.';

-- EL ÍNDICE QUE LA HACE BARATA.
--
-- La vista busca, para cada fila, la última de su serie. Sin un índice
-- por (paciente, tipo, fecha), eso es un recorrido de la tabla por cada
-- fila: con 3 184 filas se nota poco y con treinta mil, mucho. El índice
-- lleva la fecha en DESC porque lo que se busca es el máximo.
CREATE INDEX IF NOT EXISTS idx_cuidados_serie
  ON cuidados_preventivos (paciente_id, tipo, fecha_aplicacion DESC);
