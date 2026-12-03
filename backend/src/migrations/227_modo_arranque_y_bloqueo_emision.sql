-- =====================================================================
-- 227 — MODO DE ARRANQUE Y BLOQUEO DURO DE LA EMISIÓN (prompt 23 §1)
-- =====================================================================
--
-- Medicavet arranca en diciembre con expediente, agenda, CRM,
-- fidelización, reportes y asesor; con caja, facturación e inventario
-- APAGADOS; y con la facturación electrónica **bloqueada en duro**:
-- ningún camino del sistema puede mandarle un comprobante a Hacienda
-- hasta que alguien lo habilite a propósito.
--
-- ---------------------------------------------------------------------
-- POR QUÉ EL BLOQUEO ES UNA COSA APARTE DEL MÓDULO APAGADO
-- ---------------------------------------------------------------------
--
-- Tener el módulo de facturación apagado ya esconde las pantallas, y
-- con eso alcanzaría si el único camino a Hacienda fuera una pantalla.
-- No lo es: emiten también el cobro de caja, la contingencia, las notas
-- de crédito y el job de la cola. Y un módulo se puede volver a
-- encender por error —es una casilla en el Administrador de
-- plataforma—, mientras que este bloqueo exige escribir un motivo y
-- borrar una fila.
--
-- Son dos frenos para dos cosas distintas: uno decide qué se ve, el
-- otro decide qué sale. El segundo es el que importa cuando la clínica
-- factura en otro sistema y un comprobante duplicado le rompe la
-- declaración del mes.
--
-- ---------------------------------------------------------------------
-- LO QUE **NO** SE GUARDA ACÁ, a propósito
-- ---------------------------------------------------------------------
--
-- «Inventario sin movimientos» y «atención sin cobro» NO son banderas:
-- se DERIVAN de `tenant_modulos`. Si el inventario está apagado, no hay
-- movimientos; si la caja está apagada, la atención se cierra sin
-- cobro. Guardarlas aparte sería el mismo dato en dos lugares, y el día
-- que no coincidan nadie sabría cuál manda.
-- =====================================================================

CREATE TABLE IF NOT EXISTS fact_emision_bloqueada (
  tenant_id   UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  /* Por qué está bloqueada. Obligatorio: un bloqueo sin motivo es un
     bloqueo que alguien va a levantar sin saber qué estaba frenando. */
  motivo      TEXT NOT NULL,
  bloqueado_por UUID REFERENCES personas(id) ON DELETE SET NULL,
  bloqueado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE fact_emision_bloqueada IS
  'Bloqueo DURO de la emisión a Hacienda, por clínica (prompt 23 §1). Lo consulta `emitir()` e `intentarEnviar()`, que son los dos únicos puntos por donde sale un comprobante: así ninguna ruta puede saltárselo. Una fila acá = esta clínica no emite, aunque el módulo de facturación esté encendido.';

-- La RLS acá tiene un matiz: el bloqueo lo pone y lo levanta la
-- PLATAFORMA, no la clínica. Con la política estándar, un
-- `staff_plataforma` —que no tiene `app.tenant_id` puesto— no vería
-- ninguna fila y no podría levantarlo. Por eso la política deja ver la
-- fila propia a la clínica (para poder explicar en pantalla por qué no
-- emite) y la escritura va por el pool admin desde las rutas de
-- plataforma.
ALTER TABLE fact_emision_bloqueada ENABLE ROW LEVEL SECURITY;
ALTER TABLE fact_emision_bloqueada FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fact_emision_bloqueada_tenant ON fact_emision_bloqueada;
CREATE POLICY fact_emision_bloqueada_tenant ON fact_emision_bloqueada
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- LOS CORREOS, POR TIPO (prompt 23 §2)
-- ---------------------------------------------------------------------
--
-- `configuracion_notificaciones` ya existe y tiene interruptores por
-- aviso —`recordatorio_cita_activo`, `confirmacion_cita_activo`…—. Lo
-- que falta para el arranque es el MODO PILOTO: limitar los envíos a
-- los pacientes de ciertos médicos, y que no salga nada de antes de la
-- fecha en que se encendió.
ALTER TABLE configuracion_notificaciones
  /* Del 9 al 13 de diciembre, solo la doctora del piloto. Vacío = sin
     filtro, que es el comportamiento de siempre. */
  ADD COLUMN IF NOT EXISTS piloto_medicos UUID[] NOT NULL DEFAULT '{}',
  /* Nada anterior a esta fecha sale, aunque el historial importado
     tenga eventos viejos. NULL = sin corte.

     ES LA DIFERENCIA ENTRE UN ARRANQUE Y UN DESASTRE: la migración del
     21b trae años de vacunas y desparasitaciones, y sin este corte el
     primer job diario le escribiría a cientos de clientes sobre cosas
     que ya pasaron. */
  ADD COLUMN IF NOT EXISTS envios_desde DATE;

COMMENT ON COLUMN configuracion_notificaciones.piloto_medicos IS
  'Modo piloto (prompt 23 §2): si tiene médicos, solo salen avisos de pacientes atendidos o agendados con ellos. Vacío = sin filtro.';
COMMENT ON COLUMN configuracion_notificaciones.envios_desde IS
  'Nada anterior a esta fecha se envía. Protege el arranque de un historial importado: sin esto, el primer job diario avisaría sobre eventos de hace años.';

-- ---------------------------------------------------------------------
-- PAQUETES VENDIDOS FUERA DE VETLINE (prompt 23 §3)
-- ---------------------------------------------------------------------
--
-- Medicavet vendió paquetes de grooming en Digital Vet. Esos paquetes
-- tienen que poder descontarse en Vetline sin generar cobro ni
-- comprobante: la venta ya ocurrió en otro sistema.
ALTER TABLE fid_paquetes
  /* De dónde vino. `vetline` es lo normal; `externo` es el vendido
     afuera. No se usa un booleano `es_externo` porque mañana puede
     haber un tercer origen y un booleano no sabe decirlo. */
  ADD COLUMN IF NOT EXISTS origen VARCHAR(20) NOT NULL DEFAULT 'vetline'
    CHECK (origen IN ('vetline', 'externo')),
  /* El documento del otro sistema: número de factura o de recibo de
     Digital Vet. Es lo único que permite reconciliar después. */
  ADD COLUMN IF NOT EXISTS documento_externo VARCHAR(120),
  ADD COLUMN IF NOT EXISTS registrado_por UUID REFERENCES personas(id) ON DELETE SET NULL;

COMMENT ON COLUMN fid_paquetes.origen IS
  'Prompt 23 §3: `externo` = vendido en otro sistema (Digital Vet). No genera cobro ni comprobante; sus usos se descuentan igual.';

-- Un paquete externo no puede tener cargo: si lo tuviera, estaría
-- cobrado dos veces. Lo impide la base y no solo la pantalla.
ALTER TABLE fid_paquetes
  DROP CONSTRAINT IF EXISTS fid_paquetes_externo_sin_cargo;
ALTER TABLE fid_paquetes
  ADD CONSTRAINT fid_paquetes_externo_sin_cargo
  CHECK (origen <> 'externo' OR cargo_id IS NULL) NOT VALID;

-- `NOT VALID` para no pelear con filas viejas: lo que importa es que de
-- acá en adelante no se pueda crear uno externo con cargo. Las
-- existentes son todas `vetline` por el DEFAULT, así que en la práctica
-- ya cumplen; validarlo en caliente sobre una tabla con tráfico es un
-- bloqueo que no aporta nada.
