-- =====================================================================
-- 229 — EL PLAN INTERNO: clínicas que no vencen, no se cobran y no se
--       suspenden (ajustes de las pruebas en producción, punto 8)
-- =====================================================================
--
-- Medicavet es la clínica piloto y no se le cobra. La clínica de
-- demostración del 21c tampoco. Las dos necesitan exactamente lo mismo:
-- existir con una suscripción —porque medio sistema hace
-- `JOIN suscripciones`— y que **ningún proceso automático las toque**.
--
-- ---------------------------------------------------------------------
-- POR QUÉ LA MARCA VA EN EL PLAN Y NO EN LA CLÍNICA
-- ---------------------------------------------------------------------
--
-- Se pensó en `tenants.exenta_de_cobro`. Se descartó: la razón por la
-- que una clínica no vence es **su plan**, igual que la razón por la que
-- otra tiene tres médicos incluidos es su plan. Con la marca en el plan,
-- asignar el plan es la única acción necesaria y no hay forma de que una
-- clínica quede medio exenta —con la marca puesta y un plan que cobra—.
--
-- Y SOBRE TODO: no es el id de Medicavet escrito en el código. El día
-- que entre la segunda clínica interna, se le asigna el plan y listo.
--
-- ---------------------------------------------------------------------
-- QUÉ NO HACE ESTA MIGRACIÓN
-- ---------------------------------------------------------------------
--
-- **No le asigna el plan a nadie.** Crear el plan es un cambio de
-- esquema; decidir qué clínica es interna es una decisión operativa, y
-- va por `src/operacion/planInterno.ts`, que pide el tenant y escribe
-- quién lo hizo. Una migración que mueva a Medicavet de plan sería una
-- migración que hay que leer con cuidado antes de correrla en otra base.
-- =====================================================================

ALTER TABLE planes
  ADD COLUMN IF NOT EXISTS interno BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN planes.interno IS
  'Punto 8 del 2026-12-03: la clínica con este plan NO vence, NO se cobra, NO se suspende y NO se bloquea. Es la marca que consultan ciclo.job, cicloCobro, tarjetaPorVencer, purga y suspensionBloqueo. No aparece en los listados comerciales ni cuenta como cliente que paga en la rentabilidad.';

-- ---------------------------------------------------------------------
-- EL PLAN
-- ---------------------------------------------------------------------
--
-- Precio y crédito en cero: no es que «salga gratis», es que no hay
-- cobro. El crédito de IA lo carga la plataforma a mano cuando
-- corresponda; el consumo SÍ se registra, porque saber cuánto cuesta
-- Medicavet es justamente lo que interesa.
--
-- `activo = false`: no se ofrece en ninguna pantalla de contratación.
-- Se asigna a mano con el guion. Los listados comerciales ya filtran por
-- `activo = true`, así que con esto quedan limpios sin tocarlos.
INSERT INTO planes (
  nombre, codigo, orden, cupos_agente_medico, presupuesto_usd_incluido,
  precio_mensual_usd, precio_cupo_extra_usd, agentes_incluidos, medicos_incluidos,
  credito_ia_usd, es_plan_prueba, activo, interno
)
SELECT
  'Interno · sin vencimiento', 'interno', 999, 99, 0,
  0, 0, NULL, 99,
  0, false, false, true
WHERE NOT EXISTS (SELECT 1 FROM planes WHERE codigo = 'interno');

-- `agentes_incluidos = NULL` significa «sin tope» en el resto del
-- sistema (ver `cambios.ts`), que es lo que corresponde acá.

-- ---------------------------------------------------------------------
-- EL LISTADO PÚBLICO DE PLANES
-- ---------------------------------------------------------------------
--
-- `planes.routes.ts` filtra solo por `es_plan_prueba = false` y mostraría
-- el plan interno en la pantalla de contratación. No se arregla con un
-- filtro más en la consulta —eso serían dos listas con criterios
-- distintos— sino con el que ya existe: el plan nace `activo = false` y
-- esa consulta pasa a respetarlo, igual que la de `admin.routes.ts`.
-- El cambio está en el código, no acá.
