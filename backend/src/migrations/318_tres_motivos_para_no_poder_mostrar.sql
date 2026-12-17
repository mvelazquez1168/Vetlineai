-- =====================================================================
-- Migración 318 — el tercer motivo: la venta no tiene cliente
-- =====================================================================
--
-- MEDIDO EN PRODUCCIÓN JUSTO DESPUÉS DE APLICAR LA 317, que es como se
-- encontró. En Medicavet, cola «Estudios por asignar»:
--
--   2 456 pendientes
--     254  el número existe en más de un documento   (ambiguo)
--     619  el documento existe pero **no tiene cliente**
--   1 583  la pantalla puede abrir
--
-- La 317 dejó el contador diciendo «2 202 se pueden resolver» cuando la
-- lista muestra 1 583. Es **el mismo defecto que la 317 vino a cerrar**,
-- un tamaño más chico: un número que promete más de lo que la lista
-- entrega. Y la aserción que escribí para impedirlo —«pendientes menos lo
-- que no se puede mostrar ES lo que la lista muestra»— era falsa en
-- producción aunque pasara en la prueba.
--
-- POR QUÉ NO SE PUEDE RESOLVER UNA FILA SIN CLIENTE: la pregunta de la
-- cola es «¿de cuál mascota de este cliente es la muestra?». Sin cliente
-- no hay mascotas entre las que elegir. El camino de esas es otro
-- —asignarle el cliente a la venta, que es la cola «cliente de la cuenta»
-- de Caja— y por eso se cuentan aparte en vez de mostrarse con cero
-- botones.
--
-- ---------------------------------------------------------------------
-- Y LA COLUMNA CAMBIA DE NOMBRE, PORQUE EL VIEJO YA NO DESCRIBE LO REAL
-- ---------------------------------------------------------------------
--
-- Se llamaba `origen_sin_resolver` cuando los dos motivos eran del
-- documento de origen. «La venta no tiene cliente» no es un problema del
-- origen, así que ese nombre pasaría a mentir. Lo que la columna contesta
-- —y siempre contestó— es **por qué esta fila no se puede mostrar en la
-- pantalla**, así que se llama `no_se_puede_mostrar`.
--
-- Se renombra y no se agrega otra: dos columnas para la misma pregunta es
-- la falta que ya costó caro varias veces. La 317 se aplicó hace minutos
-- y nadie leyó todavía el nombre viejo.
-- =====================================================================

ALTER TABLE mig_pendientes
  RENAME COLUMN origen_sin_resolver TO no_se_puede_mostrar;

ALTER TABLE mig_pendientes
  DROP CONSTRAINT IF EXISTS mig_pendientes_origen_sin_resolver_check;

ALTER TABLE mig_pendientes
  ADD CONSTRAINT mig_pendientes_no_se_puede_mostrar_check
  CHECK (no_se_puede_mostrar IN ('ambiguo', 'sin_documento', 'sin_cliente'));

COMMENT ON COLUMN mig_pendientes.no_se_puede_mostrar IS
  'Por qué esta fila de una cola con documento no se puede resolver desde la pantalla. «ambiguo» = '
  'el número existe en más de un documento y emparejarlo a la fuerza lo pondría en la venta '
  'equivocada. «sin_documento» = no hay ninguna venta con ese número. «sin_cliente» = la venta '
  'existe pero no tiene cliente, y la pregunta de la cola es de cuál mascota DEL CLIENTE es: sin '
  'cliente no hay entre qué elegir. NULL = se puede mostrar, o la cola no tiene documento. Medido '
  'en Medicavet el 17/12/2026: 254 ambiguas, 619 sin cliente, 1 583 mostrables de 2 456.';

-- ---------------------------------------------------------------------
-- LA RESOLUCIÓN, CON EL TERCER MOTIVO
-- ---------------------------------------------------------------------
--
-- Mismo contrato que la 317 —la llaman la migración, la carga, la recarga
-- de ventas y el verificador— con una columna más en lo que devuelve.
DROP FUNCTION IF EXISTS mig_resolver_cuenta_de_pendientes(UUID);

CREATE FUNCTION mig_resolver_cuenta_de_pendientes(p_tenant UUID)
RETURNS TABLE (resueltos INT, ambiguos INT, sin_documento INT, sin_cliente INT)
LANGUAGE plpgsql AS $$
DECLARE
  v_exactos INT;
  v_por_numero INT;
  v_ambiguos INT;
  v_sin INT;
  v_sin_cliente INT;
BEGIN
  -- 1. IGUALDAD EXACTA.
  UPDATE mig_pendientes p
     SET cuenta_id = cu.id, no_se_puede_mostrar = NULL
    FROM vta_cuentas cu
   WHERE p.tenant_id = p_tenant
     AND p.cola = ANY (mig_colas_con_documento())
     AND p.estado = 'pendiente'
     AND p.cuenta_id IS NULL
     AND p.origen_id IS NOT NULL
     AND cu.tenant_id = p.tenant_id
     AND cu.origen_sistema = 'digital_vet'
     AND cu.origen_id = p.origen_id;
  GET DIAGNOSTICS v_exactos = ROW_COUNT;

  -- 2. EL NÚMERO, SOLO SI ES INEQUÍVOCO.
  WITH por_numero AS (
    SELECT split_part(origen_id, '|', 3) AS numero,
           (array_agg(id))[1] AS cuenta_id,
           count(*) AS cuantos
      FROM vta_cuentas
     WHERE tenant_id = p_tenant AND origen_sistema = 'digital_vet'
     GROUP BY 1
  )
  UPDATE mig_pendientes p
     SET cuenta_id = n.cuenta_id, no_se_puede_mostrar = NULL
    FROM por_numero n
   WHERE p.tenant_id = p_tenant
     AND p.cola = ANY (mig_colas_con_documento())
     AND p.estado = 'pendiente'
     AND p.cuenta_id IS NULL
     AND p.origen_id IS NOT NULL
     AND n.numero = p.origen_id
     AND n.cuantos = 1;
  GET DIAGNOSTICS v_por_numero = ROW_COUNT;

  -- 3. LO QUE NO TIENE DOCUMENTO, CON SU MOTIVO.
  WITH por_numero AS (
    SELECT split_part(origen_id, '|', 3) AS numero, count(*) AS cuantos
      FROM vta_cuentas
     WHERE tenant_id = p_tenant AND origen_sistema = 'digital_vet'
     GROUP BY 1
  )
  UPDATE mig_pendientes p
     SET no_se_puede_mostrar =
           CASE WHEN (SELECT cuantos FROM por_numero n WHERE n.numero = p.origen_id) > 1
                THEN 'ambiguo' ELSE 'sin_documento' END
   WHERE p.tenant_id = p_tenant
     AND p.cola = ANY (mig_colas_con_documento())
     AND p.estado = 'pendiente'
     AND p.cuenta_id IS NULL;

  -- 4. Y LO QUE TIENE DOCUMENTO PERO NO CLIENTE.
  --
  -- Estas SÍ tienen `cuenta_id`: el documento se encontró. Lo que falta es
  -- el cliente de esa venta, que es otro trabajo y otra pantalla.
  UPDATE mig_pendientes p
     SET no_se_puede_mostrar = 'sin_cliente'
    FROM vta_cuentas cu
   WHERE p.tenant_id = p_tenant
     AND p.cola = ANY (mig_colas_con_documento())
     AND p.estado = 'pendiente'
     AND cu.id = p.cuenta_id
     AND cu.propietario_id IS NULL;

  -- Y LA VUELTA: una venta a la que alguien le asignó el cliente deja de
  -- estar marcada. Sin esto, resolver el cliente en Caja no destrabaría
  -- la fila y nadie sabría por qué sigue afuera.
  UPDATE mig_pendientes p
     SET no_se_puede_mostrar = NULL
    FROM vta_cuentas cu
   WHERE p.tenant_id = p_tenant
     AND p.cola = ANY (mig_colas_con_documento())
     AND p.estado = 'pendiente'
     AND p.no_se_puede_mostrar = 'sin_cliente'
     AND cu.id = p.cuenta_id
     AND cu.propietario_id IS NOT NULL;

  SELECT count(*) FILTER (WHERE no_se_puede_mostrar = 'ambiguo')::INT,
         count(*) FILTER (WHERE no_se_puede_mostrar = 'sin_documento')::INT,
         count(*) FILTER (WHERE no_se_puede_mostrar = 'sin_cliente')::INT
    INTO v_ambiguos, v_sin, v_sin_cliente
    FROM mig_pendientes
   WHERE tenant_id = p_tenant
     AND cola = ANY (mig_colas_con_documento())
     AND estado = 'pendiente';

  RETURN QUERY SELECT v_exactos + v_por_numero, v_ambiguos, v_sin, v_sin_cliente;
END $$;

COMMENT ON FUNCTION mig_resolver_cuenta_de_pendientes(UUID) IS
  'Pone mig_pendientes.cuenta_id en las colas con documento y marca con su motivo lo que no se puede '
  'mostrar: número ambiguo, sin documento, o venta sin cliente. Es idempotente y reversible: una '
  'venta a la que después se le asigna el cliente deja de estar marcada. La llaman la migración, el '
  'final de la carga de ventas, la recarga de ventas y el verificador.';

-- ---------------------------------------------------------------------
-- Y SE VUELVE A CORRER, para que las 619 queden dichas
-- ---------------------------------------------------------------------
DO $$
DECLARE
  t RECORD;
  r RECORD;
BEGIN
  FOR t IN
    SELECT DISTINCT p.tenant_id, COALESCE(te.nombre, '(sin nombre)') AS nombre
      FROM mig_pendientes p
      LEFT JOIN tenants te ON te.id = p.tenant_id
     WHERE p.cola = ANY (mig_colas_con_documento())
       AND p.estado = 'pendiente'
  LOOP
    SELECT * INTO r FROM mig_resolver_cuenta_de_pendientes(t.tenant_id);
    RAISE NOTICE '318 · % — resueltos %, ambiguos %, sin documento %, sin cliente %',
      t.nombre, r.resueltos, r.ambiguos, r.sin_documento, r.sin_cliente;
  END LOOP;
END $$;
