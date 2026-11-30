-- ---------------------------------------------------------------------
-- 204 — La sesión del paquete se RESERVA al agendar, y el beneficio de
-- referido se puede aplicar a una línea.
-- Revisión de la tarde del 2026-11-30, §5.
--
-- ---------------------------------------------------------------------
-- 1. RESERVADO NO ES USADO
-- ---------------------------------------------------------------------
--
-- `fid_paquete_saldos` tiene `total` y `usado`, y la sesión se descuenta
-- al CERRAR la atención. Eso está bien: la sesión se gasta cuando el
-- servicio se hace.
--
-- Lo que falta es el medio: entre agendar y atender, el cliente ya
-- comprometió una sesión y nadie lo ve. Las consecuencias son dos, y
-- las dos se vieron en la demostración:
--
--   · La clínica le agenda cinco baños a un paquete de cinco y después
--     le agenda un sexto, porque el saldo todavía dice cinco.
--   · El cliente pregunta cuántas le quedan y la respuesta es la de
--     antes de las citas que él mismo pidió.
--
-- `reservado` es ese medio. El CHECK obliga a que usado + reservado no
-- pase del total: la base no deja sobregirar un paquete ni sumando lo
-- comprometido.
--
-- SE LIBERA SOLA si la cita se cancela o termina en ausencia. Eso no es
-- una columna: es el trigger de abajo, porque una reserva que haya que
-- liberar a mano se queda colgada el día que alguien cancele desde otra
-- pantalla.
-- ---------------------------------------------------------------------

ALTER TABLE fid_paquete_saldos
  ADD COLUMN IF NOT EXISTS reservado NUMERIC(10, 2) NOT NULL DEFAULT 0
    CHECK (reservado >= 0);

ALTER TABLE fid_paquete_saldos DROP CONSTRAINT IF EXISTS fid_saldo_no_sobregira;
ALTER TABLE fid_paquete_saldos
  ADD CONSTRAINT fid_saldo_no_sobregira CHECK (usado + reservado <= total);

COMMENT ON COLUMN fid_paquete_saldos.reservado IS
  'Sesiones comprometidas por una cita agendada y todavía no hechas. Revisión de la tarde del 2026-11-30, §5.';

-- ---------------------------------------------------------------------
-- LA RESERVA, UNA FILA POR CITA
-- ---------------------------------------------------------------------
--
-- Tabla propia y no un contador: hay que saber QUÉ cita reservó QUÉ
-- sesión para poder liberarla cuando esa cita se cae. Con solo el
-- contador, una cancelación tendría que adivinar cuánto restar.
--
-- `UNIQUE (cita_id)` es la garantía de que una cita no reserve dos
-- veces: el agendado puede guardarse dos veces desde la pantalla, y sin
-- esto la segunda comprometería otra sesión.
CREATE TABLE IF NOT EXISTS fid_paquete_reservas (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  paquete_id      UUID NOT NULL REFERENCES fid_paquetes(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  componente_id   UUID NOT NULL REFERENCES fid_paquete_componentes(id) ON DELETE RESTRICT
                    DEFERRABLE INITIALLY DEFERRED,
  cita_id         UUID NOT NULL REFERENCES citas(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  cantidad        NUMERIC(10, 2) NOT NULL DEFAULT 1 CHECK (cantidad > 0),
  estado          VARCHAR(16) NOT NULL DEFAULT 'reservada'
                    CHECK (estado IN ('reservada', 'consumida', 'liberada')),
  motivo_liberada VARCHAR(40),
  creada_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
  cerrada_en      TIMESTAMPTZ,
  UNIQUE (cita_id)
);

CREATE INDEX IF NOT EXISTS fid_reservas_paquete
  ON fid_paquete_reservas (paquete_id, estado);

ALTER TABLE fid_paquete_reservas ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_paquete_reservas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_paquete_reservas_tenant ON fid_paquete_reservas;
CREATE POLICY fid_paquete_reservas_tenant ON fid_paquete_reservas
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

-- ---------------------------------------------------------------------
-- SE LIBERA SOLA: UN TRIGGER, NO UNA LLAMADA
-- ---------------------------------------------------------------------
--
-- La cita se cancela desde la agenda, desde el centro de comando, desde
-- la lista de espera y desde el detalle de la cita. Poner la liberación
-- en cada uno de esos lugares es garantizar que el quinto se olvide y
-- deje la sesión comprometida para siempre.
--
-- Por eso vive en la base, enganchada al cambio de estado de la cita:
-- cualquiera que cancele —incluido un UPDATE a mano— libera la reserva.
CREATE OR REPLACE FUNCTION fid_liberar_reserva_de_cita() RETURNS TRIGGER AS $$
BEGIN
  -- 'no_show' Y NO 'no_presentado': el CHECK de `citas` admite
  -- ('programada','confirmada','registrada','en_consulta','completada',
  -- 'cancelada','no_show'). Seis filtros del backend excluian
  -- 'no_presentado', un estado que ninguna fila puede tener, asi que no
  -- excluian nada; se corrigieron junto con esto.
  IF NEW.estado IN ('cancelada', 'no_show')
     AND COALESCE(OLD.estado, '') <> NEW.estado THEN
    UPDATE fid_paquete_saldos s
       SET reservado = GREATEST(0, s.reservado - r.cantidad)
      FROM fid_paquete_reservas r
     WHERE r.cita_id = NEW.id
       AND r.estado = 'reservada'
       AND s.paquete_id = r.paquete_id
       AND s.componente_id = r.componente_id;

    UPDATE fid_paquete_reservas
       SET estado = 'liberada',
           motivo_liberada = CASE WHEN NEW.estado = 'cancelada'
                                  THEN 'cita_cancelada'
                                  ELSE 'cita_no_presentada' END,
           cerrada_en = now()
     WHERE cita_id = NEW.id AND estado = 'reservada';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_fid_liberar_reserva ON citas;
CREATE TRIGGER trg_fid_liberar_reserva
  AFTER UPDATE OF estado ON citas
  FOR EACH ROW EXECUTE FUNCTION fid_liberar_reserva_de_cita();

-- ---------------------------------------------------------------------
-- 2. EL MOTIVO DE DESCUENTO PARA UN BENEFICIO DE REFERIDO
-- ---------------------------------------------------------------------
--
-- Aplicar un beneficio de referido a una línea es cobrar menos, y en
-- este sistema cobrar menos SIEMPRE lleva su motivo y su código de
-- Hacienda (es la regla del §6 de la mañana: bajar el precio es un
-- descuento). El catálogo tenía ocho motivos y ninguno decía esto.
--
-- Código 06 («descuento por promoción»), que es lo que un programa de
-- referidos es ante Hacienda. No se usa el 99 «otros»: cuando hay un
-- código que describe el hecho, usar «otros» es perder la información a
-- cambio de nada.
INSERT INTO vta_motivos_descuento (tenant_id, etiqueta, codigo_hacienda, exige_autorizacion,
                                   activo, orden)
-- CON `tenant_id` NULL: es el catalogo DE LA PLATAFORMA, el mismo patron
-- de la semilla de la 131. Sembrarlo por tenant —como estaba— dejaba a
-- toda clinica creada despues de esta migracion sin el motivo, y el
-- beneficio se volvia imposible de aplicar en su caja.
SELECT NULL::uuid, 'Beneficio de referido', '06', false, true, 90
 WHERE NOT EXISTS (
   SELECT 1 FROM vta_motivos_descuento m
    WHERE m.tenant_id IS NULL AND m.etiqueta = 'Beneficio de referido'
 );
