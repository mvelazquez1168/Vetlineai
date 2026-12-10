-- 285 — la revisión de la clínica antes de avisarle a nadie
--
-- ---------------------------------------------------------------------
-- QUÉ PROBLEMA RESUELVE
-- ---------------------------------------------------------------------
--
-- Medicavet enciende los recordatorios de vacunas el 16 de diciembre.
-- Tiene **925 vacunas por vencer** y el desglose medido en producción el
-- 9 de diciembre dice de dónde salen:
--
--     26  vencen en los próximos 30 días
--     55  vencidas hace 1 a 90 días
--    226  vencidas hace 91 a 365 días
--    618  vencidas hace más de un año
--
-- Las 618 vienen de seis años de historia importada de Digital Vet. Ahí
-- hay mascotas que murieron, clientes que se mudaron, vacunas que se
-- pusieron en otra clínica y filas duplicadas por la importación. Mandar
-- un correo a cada una es, en el mejor caso, un correo inútil, y en el
-- peor, escribirle a alguien por una mascota que ya no está.
--
-- No se puede resolver con una regla: nadie sabe desde la base cuál de
-- esas 618 es un cliente que vuelve y cuál no. Lo sabe la clínica. Así
-- que esto es el lugar donde la clínica lo dice, una vez, y queda.
--
-- ---------------------------------------------------------------------
-- POR QUÉ LA REVISIÓN CUELGA DE `cuidados_preventivos` Y NO DEL PACIENTE
-- ---------------------------------------------------------------------
--
-- Porque así se invalida sola, que es la propiedad que importa.
--
-- `preventivos_vigentes` (migración 234) deja la ÚLTIMA aplicación de
-- cada serie. El día que alguien registre una vacuna nueva, aparece otra
-- fila de `cuidados_preventivos`, la vista pasa a mostrar esa, y la
-- revisión de la anterior deja de aplicar **sin que nadie la borre**. Es
-- lo correcto: lo que se revisó era «este vencimiento», y ese
-- vencimiento ya se cerró.
--
-- Con la revisión colgada del paciente habría que acordarse de limpiarla,
-- y el día que alguien no se acuerde, una vacuna nueva nacería
-- «eliminada de la lista» por una decisión de hace un año.
-- ---------------------------------------------------------------------

CREATE TABLE preventivos_revision (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- EL VENCIMIENTO REVISADO. `ON DELETE CASCADE`: si la aplicación se
  -- borra, su revisión no tiene de qué hablar.
  cuidado_id     UUID NOT NULL REFERENCES cuidados_preventivos(id) ON DELETE CASCADE,
  -- Solo dos estados EXPLÍCITOS. «Por revisar» y «aceptada por omisión»
  -- NO son filas: son la ausencia de fila, leída con la antigüedad y el
  -- corte de la clínica. Guardarlos sería tener que escribir una fila
  -- por cada una de las 925 el día que alguien abre la pantalla, y
  -- volver a escribirlas cada vez que cambie el corte.
  estado         VARCHAR(20) NOT NULL CHECK (estado IN ('aceptada', 'eliminada')),
  -- ELIMINAR DE LA LISTA EXIGE DECIR POR QUÉ.
  --
  -- No es burocracia: «ya no es cliente» y «fallecido» son dos cosas
  -- distintas para quien después quiera entender por qué la lista bajó
  -- de 925 a 300, y «duplicado» es un dato sobre la migración que
  -- conviene poder contar.
  motivo         VARCHAR(30)
    CHECK (motivo IS NULL OR motivo IN (
      'ya_vacunado_en_otro_lugar',
      'fallecido',
      'ya_no_es_cliente',
      'no_aplica',
      'duplicado'
    )),
  -- La fecha de la vacuna puesta en otra clínica, cuando se sabe. Es
  -- opcional a propósito: el dueño suele decir «se la puse en marzo» sin
  -- el día. Si viene, la pantalla registra la aplicación y el
  -- vencimiento se cierra de verdad.
  motivo_fecha   DATE,
  nota           TEXT,
  revisado_por   UUID REFERENCES personas(id),
  revisado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- UNA REVISIÓN POR VENCIMIENTO. Revisar de nuevo REEMPLAZA: quien se
  -- equivocó al eliminar tiene que poder aceptar sin que queden dos
  -- verdades.
  UNIQUE (tenant_id, cuidado_id),
  -- Un motivo sin eliminación no quiere decir nada, y una eliminación
  -- sin motivo es lo que esta tabla existe para evitar.
  CONSTRAINT preventivos_revision_motivo_solo_al_eliminar
    CHECK ((estado = 'eliminada') = (motivo IS NOT NULL))
);

CREATE INDEX idx_preventivos_revision_tenant ON preventivos_revision (tenant_id, estado);

ALTER TABLE preventivos_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE preventivos_revision FORCE ROW LEVEL SECURITY;
CREATE POLICY preventivos_revision_tenant ON preventivos_revision
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE preventivos_revision IS
  'Lo que la clínica decidió sobre un vencimiento de preventivo antes de que salga '
  'un recordatorio: aceptarlo o sacarlo de la lista con un motivo. Cuelga de la '
  'aplicación (cuidados_preventivos) y no del paciente, para invalidarse sola cuando '
  'se registre una aplicación nueva.';

-- ---------------------------------------------------------------------
-- EL ESTADO DE REVISIÓN, EN UN SOLO LUGAR
-- ---------------------------------------------------------------------
--
-- Lo leen tres cosas: la lista de la pantalla, los contadores de arriba
-- de la lista y la compuerta del recordatorio. Si cada una lo calculara,
-- la pantalla diría «se le va a escribir» y el job no le escribiría, o
-- peor, al revés.
--
-- LA REGLA, que la puso Miguel el 9 de diciembre:
--
--   · lo que vence pronto o venció hace poco (hasta el corte) se da por
--     ACEPTADO sin que nadie lo toque. Son 81 de las 925: pedir que
--     alguien confirme una por una lo que es obviamente correcto es la
--     forma de que no se revise ninguna.
--   · lo vencido hace más que el corte queda POR REVISAR y **no se
--     notifica** hasta que alguien lo acepte. Son 844, y son las que
--     tienen seis años de historia importada atrás.
--
-- El corte vive en Políticas (`recordatorios.dias_para_revision`), así
-- que una clínica con historia limpia puede subirlo y revisar menos.
--
-- `p_hoy` ENTRA COMO PARÁMETRO y no se lee `CURRENT_DATE` adentro: es
-- D-010/D-011, la fecha del día es la de la zona de la clínica y la
-- resuelve quien llama (`hoyEnLaClinica`). Una función que mire
-- `CURRENT_DATE` cambiaría de día a las 18:00 de Costa Rica.
CREATE OR REPLACE FUNCTION preventivo_estado_revision(
  p_estado VARCHAR,
  p_fecha_proxima DATE,
  p_hoy DATE,
  p_dias_corte INT
) RETURNS VARCHAR
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    -- Lo decidido a mano manda sobre cualquier regla.
    WHEN p_estado IS NOT NULL THEN p_estado
    WHEN p_fecha_proxima IS NULL THEN 'por_revisar'
    -- Días vencida: positivo si ya pasó la fecha.
    WHEN (p_hoy - p_fecha_proxima) > p_dias_corte THEN 'por_revisar'
    ELSE 'aceptada_por_omision'
  END::varchar;
$$;

COMMENT ON FUNCTION preventivo_estado_revision(VARCHAR, DATE, DATE, INT) IS
  'El estado de revisión de un vencimiento de preventivo: lo que la clínica decidió '
  'si decidió algo, y si no, «aceptada_por_omision» cuando vence pronto o venció hace '
  'poco, o «por_revisar» cuando lleva vencida más que el corte de la clínica. Es la '
  'única definición: la usan la lista, los contadores y la compuerta del recordatorio.';

-- ---------------------------------------------------------------------
-- EL CORTE, EN POLÍTICAS
-- ---------------------------------------------------------------------
INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES (
  'recordatorios.dias_para_revision',
  'Desde cuándo un preventivo atrasado necesita revisión',
  'Cuántos días puede llevar vencido un preventivo y seguir avisando solo. Hasta este número se da por aceptado y el recordatorio sale; más viejo que esto queda «por revisar» en la pantalla de vacunas por vencer y NO sale hasta que alguien de la clínica lo acepte. Existe porque una clínica que importó años de historia tiene cientos de vencimientos viejos que ya no corresponden —mascotas que murieron, vacunas puestas en otro lugar— y escribirles a todos de golpe es peor que no escribir.',
  'numero',
  '90',
  '0',
  '3650',
  'recordatorios',
  40
)
ON CONFLICT (clave) DO NOTHING;
