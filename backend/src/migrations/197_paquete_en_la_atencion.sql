-- ---------------------------------------------------------------------
-- 197 — USAR EL PAQUETE DESDE LA ATENCIÓN (prompt 15b, §A2 y §A3)
--
-- El §A3 pide que el consumo del paquete se proponga «cuando en la
-- atención, en grooming o en caja aparece un ítem cubierto por un
-- paquete vigente». La caja ya lo hace. La atención, no, y esta
-- migración es lo que faltaba para que pudiera.
--
-- ---------------------------------------------------------------------
-- POR QUÉ HACE FALTA UNA COLUMNA, Y NO SE PUEDE RESOLVER AL VUELO
-- ---------------------------------------------------------------------
--
-- En la atención todavía NO HAY CARGO: mientras la consulta está en
-- borrador, lo que el médico elige vive en `exp_atencion_items` y no en
-- la cuenta de nadie —es la primera idea del módulo de atención y está
-- bien que sea así—. El consumo de un paquete, en cambio, necesita el
-- cargo: es el cargo el que baja a ₡0.
--
-- Entonces la decisión y el efecto pasan en momentos distintos:
--
--   · EN LA ATENCIÓN se DECIDE: «este baño sale del paquete de Nala».
--     Eso es lo que estas dos columnas guardan.
--   · AL CERRAR se EJECUTA: el cierre crea el cargo y, recién entonces,
--     consume la sesión contra ese cargo.
--
-- La alternativa —consumir al elegir— rompería la regla del módulo: una
-- sesión descontada de un paquete por una atención que después se
-- descarta es una sesión que el cliente perdió sin recibir nada.
--
-- SIN `NOT NULL` Y SIN DEFAULT: la enorme mayoría de los ítems no sale
-- de un paquete.
-- ---------------------------------------------------------------------

ALTER TABLE exp_atencion_items
  ADD COLUMN IF NOT EXISTS paquete_id UUID
    REFERENCES fid_paquetes(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS paquete_componente_id UUID
    REFERENCES fid_paquete_componentes(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED;

COMMENT ON COLUMN exp_atencion_items.paquete_id IS
  'El paquete del que va a salir este ítem al cerrar la atención (prompt 15b §A3). La decisión se '
  'toma en la atención y el consumo se ejecuta en el cierre, cuando el cargo existe.';

-- Las dos van juntas o ninguna: un paquete sin componente no dice QUÉ
-- sesión se usa.
ALTER TABLE exp_atencion_items DROP CONSTRAINT IF EXISTS exp_atencion_items_paquete_coherente;
ALTER TABLE exp_atencion_items ADD CONSTRAINT exp_atencion_items_paquete_coherente CHECK (
  (paquete_id IS NULL AND paquete_componente_id IS NULL) OR
  (paquete_id IS NOT NULL AND paquete_componente_id IS NOT NULL)
);
