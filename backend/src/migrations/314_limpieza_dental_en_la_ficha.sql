-- =====================================================================
-- Migración 314 — LA LIMPIEZA DENTAL SE VE EN LA FICHA
-- =====================================================================
--
-- Miguel, 16/12: «¿dónde se ve la limpieza dental en la ficha del
-- paciente? Si hoy no se muestra, que aparezca junto a las vacunas y
-- desparasitaciones, con su fecha, la próxima y la marca "probable"».
--
-- NO SE MOSTRABA EN NINGÚN LADO, y la razón no era la limpieza: la ficha
-- arma sus pestañas desde `crm_interacciones` —la línea de tiempo del
-- CRM, no la tabla de preventivos— y la asignación del punto 27 escribió
-- los 84 cuidados sin su evento. Un cuidado sin evento existe en la base
-- y no existe en la pantalla.
--
-- Acá va lo único que hace falta en la base: el tipo de evento. La clave
-- foránea `crm_interacciones.tipo → crm_tipos_evento.codigo` es lo que
-- obliga a declararlo, y está bien que obligue.
-- =====================================================================

INSERT INTO crm_tipos_evento (codigo, etiqueta, modulo, clinico, orden)
VALUES (
  'limpieza_dental',
  'Limpieza dental',
  'expediente',
  -- CLÍNICO: es un procedimiento con anestesia, no una gestión
  -- comercial. `clinico = true` es lo que hace que aparezca en el
  -- expediente y no solo en la vista de CRM.
  true,
  -- Después de la vacuna (41) y la desparasitación: el orden de la
  -- línea de tiempo cuando dos eventos caen el mismo día.
  43
)
ON CONFLICT (codigo) DO NOTHING;

-- ---------------------------------------------------------------------
-- LOS 84 QUE YA SE ASIGNARON, CON SU EVENTO
-- ---------------------------------------------------------------------
--
-- Se asignaron a las 09:08 de hoy, antes de que esta migración existiera,
-- así que están en `cuidados_preventivos` y no en la línea de tiempo.
-- Esto los pone donde se ven, sin volver a correr la asignación —que no
-- los duplicaría, pero tampoco los arreglaría: `asignarLimpiezas` saltea
-- los que ya están—.
--
-- ES IDEMPOTENTE por el `NOT EXISTS`: correr la migración dos veces no
-- crea dos eventos del mismo cuidado.
--
-- `ocurrido_en` ES LA FECHA DE LA LIMPIEZA, no la de hoy. Si fuera hoy,
-- las 84 aparecerían amontonadas en el 16 de diciembre y la línea de
-- tiempo diría que a 84 mascotas les limpiaron los dientes el mismo día.
INSERT INTO crm_interacciones
  (tenant_id, propietario_id, paciente_id, tipo, ocurrido_en, origen_tabla, origen_id, resumen)
SELECT cp.tenant_id, pa.propietario_id, cp.paciente_id, 'limpieza_dental',
       cp.fecha_aplicacion::timestamptz,
       'cuidados_preventivos', cp.id,
       'Limpieza dental'
  FROM cuidados_preventivos cp
  JOIN pacientes pa ON pa.id = cp.paciente_id
 WHERE cp.tipo = 'limpieza_dental'
   AND pa.propietario_id IS NOT NULL
   AND NOT EXISTS (
     SELECT 1 FROM crm_interacciones i
      WHERE i.origen_tabla = 'cuidados_preventivos' AND i.origen_id = cp.id
   );

-- ---------------------------------------------------------------------
-- UN SOLO LUGAR PARA «CADA CUÁNTO SE REPITE»
-- ---------------------------------------------------------------------
--
-- La migración 313 puso ese número en una política
-- (`recordatorios.meses_entre_limpiezas_dentales`). Al conectar el
-- registro desde la atención apareció que el sistema YA TIENE ese dato en
-- otro lado: `exp_protocolos_preventivos`, que es de donde
-- `proximaSugerida` saca la próxima fecha de toda vacuna y toda
-- desparasitación, es editable por la clínica desde la pantalla de
-- protocolos, y admite un valor POR ESPECIE —que es justamente el caso de
-- los 6 meses en razas pequeñas, el que motivó el mínimo de 3—.
--
-- Dos lugares con el mismo número es un defecto aunque hoy coincidan: el
-- día que alguien cambie el protocolo a 6 y la política siga en 12, la
-- limpieza registrada desde la atención vencería a los 6 y la asignada
-- desde las ventas a los 12, sin que nada falle. Así que la política se
-- borra y queda el protocolo.
--
-- Se puede borrar sin perder nada: `tenant_politicas` no tiene ninguna
-- fila con esa clave —se comprobó antes de escribir esto—, así que
-- ninguna clínica llegó a fijarle un valor propio en las dos horas que
-- la política existió.
DELETE FROM politicas_historial WHERE clave = 'recordatorios.meses_entre_limpiezas_dentales';
DELETE FROM tenant_politicas    WHERE clave = 'recordatorios.meses_entre_limpiezas_dentales';
DELETE FROM politicas           WHERE clave = 'recordatorios.meses_entre_limpiezas_dentales';

-- El CHECK del tipo, con el patrón de siempre.
ALTER TABLE exp_protocolos_preventivos DROP CONSTRAINT IF EXISTS exp_protocolos_preventivos_tipo_check;
DO $$
DECLARE tipos text[];
BEGIN
  SELECT array_agg(DISTINCT t) INTO tipos
    FROM (
      SELECT unnest(ARRAY['limpieza_dental']) AS t
      UNION SELECT DISTINCT tipo::text FROM exp_protocolos_preventivos
      UNION SELECT unnest(ARRAY['vacunacion','desparasitacion'])
    ) x;
  EXECUTE format(
    'ALTER TABLE exp_protocolos_preventivos ADD CONSTRAINT exp_protocolos_preventivos_tipo_check '
    'CHECK (tipo::text = ANY (%L))', tipos);
END $$;

-- EL PROTOCOLO DE FÁBRICA: 12 meses, sin especie, para todas las
-- clínicas. Una clínica que quiera 6 meses en gatos agrega el suyo por
-- especie desde la pantalla de protocolos y ese le gana, que es como ya
-- funciona con las vacunas.
INSERT INTO exp_protocolos_preventivos (tenant_id, tipo, especie, nombre, meses_hasta_proxima)
SELECT NULL, 'limpieza_dental', NULL, 'Limpieza dental', 12
 WHERE NOT EXISTS (
   SELECT 1 FROM exp_protocolos_preventivos
    WHERE tipo = 'limpieza_dental' AND tenant_id IS NULL AND especie IS NULL
 );
