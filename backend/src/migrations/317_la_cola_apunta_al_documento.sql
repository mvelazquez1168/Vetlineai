-- =====================================================================
-- Migración 317 — D-023: la cola vuelve a apuntar al documento
-- =====================================================================
--
-- «Estudios por asignar» dice 2 456 arriba y muestra 0 en la lista.
--
-- ---------------------------------------------------------------------
-- LO QUE SE MIDIÓ EN PRODUCCIÓN, CON LECTURAS DE SOLO CONSULTA
-- ---------------------------------------------------------------------
--
--   mig_pendientes.origen_id (cola de estudios):  7451 | 7455 | 4829 …
--   vta_cuentas.origen_id:   factura electrónica|2026|2350 | …
--
--   Cuentas de digital_vet con clave compuesta:  21 416 de 21 416
--
-- La recarga de ventas del punto 29 cambió la clave del documento —de
-- «el número solo» a «tipo + año + número», porque 1 024 números existían
-- con más de un tipo o más de un año— **y no reescribió
-- `mig_pendientes.origen_id`**. La cola quedó apuntando a una clave que
-- ya no identifica a ningún documento, y por eso el `JOIN` de la pantalla
-- se cae en la primera línea: 2 456 filas, 0 cruces.
--
-- ---------------------------------------------------------------------
-- POR QUÉ NO SE ARREGLA PEGANDO EL TEXTO
-- ---------------------------------------------------------------------
--
-- Unir por `split_part(cu.origen_id,'|',3) = p.origen_id` sería volver al
-- problema que motivó el cambio. Medido, de las 2 456 filas de la cola de
-- estudios de Medicavet:
--
--   2 202  el número identifica a UN solo documento   → se puede resolver
--     254  el mismo número existe en dos o tres       → NO se puede
--       0  el número no existe en ningún documento
--
-- Ejemplo real de los ambiguos: el número 413 es a la vez
-- `factura electrónica|2025|413`, `tiquete electrónico|2025|413` y
-- `tiquete electrónico|2026|413`. Emparejar a la fuerza pondría el estudio
-- en la venta equivocada —y una vez asignado, nadie lo vuelve a mirar—.
--
-- LA CAUSA DE FONDO ES EL TIPO DE LA CLAVE, no el valor: una columna de
-- texto que guarda la identidad de otra fila se rompe el día que esa
-- identidad cambia de forma, y se rompe en silencio. Por eso acá aparece
-- `cuenta_id`: una clave foránea de verdad, que la base no deja quedar
-- apuntando a nada.
--
-- ---------------------------------------------------------------------
-- QUÉ COLAS TOCA, Y POR QUÉ SOLO ESAS DOS
-- ---------------------------------------------------------------------
--
-- Solo `estudio_por_asignar` y `aplicacion_por_asignar` guardan en
-- `origen_id` un documento de venta: se ve en el código que las encola
-- (`etapa2Clinico.ts` y `etapa2Ventas.ts` ponen ahí `l.documento`).
--
-- Las demás guardan otra cosa —el código del ítem, el número de
-- expediente, el nombre del servicio— y **cruzaban por casualidad**:
-- medido, `item_sin_catalogo` tenía 131 «coincidencias» por número, con
-- ejemplos como el código de barras `052742001210`. Reescribir esas
-- habría sido inventar un vínculo donde no hay ninguno. Ese es el motivo
-- de que la lista de colas con documento viva en una función y no
-- desparramada en cada consulta.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. LA CLAVE FORÁNEA QUE FALTABA
-- ---------------------------------------------------------------------
ALTER TABLE mig_pendientes
  ADD COLUMN IF NOT EXISTS cuenta_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'mig_pendientes_cuenta_fk'
  ) THEN
    ALTER TABLE mig_pendientes
      ADD CONSTRAINT mig_pendientes_cuenta_fk
      FOREIGN KEY (cuenta_id) REFERENCES vta_cuentas(id) ON DELETE SET NULL
      DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;

-- POR QUÉ UN TEXTO Y NO UN BOOLEANO: «no se pudo» tiene dos motivos
-- distintos —el número es ambiguo, o no existe ningún documento con él— y
-- la pantalla tiene que poder decir cuál, porque lo que hay que hacer
-- después no es lo mismo.
ALTER TABLE mig_pendientes
  ADD COLUMN IF NOT EXISTS origen_sin_resolver TEXT
    CHECK (origen_sin_resolver IN ('ambiguo', 'sin_documento'));

CREATE INDEX IF NOT EXISTS idx_mig_pendientes_cuenta
  ON mig_pendientes (cuenta_id) WHERE cuenta_id IS NOT NULL;

COMMENT ON COLUMN mig_pendientes.cuenta_id IS
  'El documento de venta del que salió esta fila, cuando la cola es una de las que tienen documento '
  '(ver mig_colas_con_documento()). Reemplaza al cruce por texto contra vta_cuentas.origen_id, que '
  'se rompió en silencio el 13/12/2026 cuando la recarga de ventas cambió esa clave de «el número» a '
  '«tipo|año|número»: 2 456 filas en la cola y 0 en la pantalla. NULL con origen_sin_resolver '
  'puesto = no se pudo resolver y se dice por qué; NULL con origen_sin_resolver en NULL = esta cola '
  'no tiene documento.';

COMMENT ON COLUMN mig_pendientes.origen_sin_resolver IS
  'Por qué esta fila de una cola con documento no tiene cuenta_id. «ambiguo» = el número existe en '
  'más de un documento (tipo o año distintos) y emparejarlo a la fuerza lo pondría en la venta '
  'equivocada. «sin_documento» = no hay ninguna cuenta con ese número. NULL = resuelta, o la cola no '
  'tiene documento.';

-- ---------------------------------------------------------------------
-- 2. QUÉ COLAS TIENEN DOCUMENTO — EN UN SOLO LUGAR
-- ---------------------------------------------------------------------
--
-- Está acá y no repetida en cada consulta porque el día que una cola
-- nueva guarde un documento, el verificador tiene que fallar en un solo
-- punto y no dejar una lista vieja en otro archivo.
CREATE OR REPLACE FUNCTION mig_colas_con_documento()
RETURNS TEXT[]
LANGUAGE SQL IMMUTABLE AS $$
  SELECT ARRAY['estudio_por_asignar', 'aplicacion_por_asignar']::TEXT[];
$$;

COMMENT ON FUNCTION mig_colas_con_documento() IS
  'Las colas de mig_pendientes cuyo origen_id es un documento de venta de Digital Vet y que por lo '
  'tanto deben tener cuenta_id resuelto. Las demás guardan otra cosa —código de ítem, número de '
  'expediente, nombre del servicio— y cruzarían con una cuenta por pura casualidad del número.';

-- ---------------------------------------------------------------------
-- 3. LA RESOLUCIÓN, TAMBIÉN EN UN SOLO LUGAR
-- ---------------------------------------------------------------------
--
-- La usan tres: esta migración (para arreglar lo que ya está), la carga
-- (al terminar de escribir las ventas) y el verificador. Si fuera una
-- copia en cada una, la próxima vez que cambie el criterio dos de las
-- tres dirían otra cosa.
--
-- EL ORDEN IMPORTA Y NO ES CAPRICHOSO:
--   1. La igualdad exacta primero. Las 78 filas que `limpiezasDentales`
--      encoló anoche ya traen la clave compuesta y no hay nada que
--      adivinar en ellas.
--   2. El número solo, y **únicamente cuando identifica a un documento**.
--   3. Lo que queda, marcado con su motivo. No se empareja a la fuerza.
CREATE OR REPLACE FUNCTION mig_resolver_cuenta_de_pendientes(p_tenant UUID)
RETURNS TABLE (resueltos INT, ambiguos INT, sin_documento INT)
LANGUAGE plpgsql AS $$
DECLARE
  v_exactos INT;
  v_por_numero INT;
  v_ambiguos INT;
  v_sin INT;
BEGIN
  -- 1. IGUALDAD EXACTA.
  UPDATE mig_pendientes p
     SET cuenta_id = cu.id, origen_sin_resolver = NULL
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
           -- `min(uuid)` no existe en Postgres. Da igual cuál se tome:
           -- esta rama solo usa los grupos con `cuantos = 1`.
           (array_agg(id))[1] AS cuenta_id,
           count(*) AS cuantos
      FROM vta_cuentas
     WHERE tenant_id = p_tenant AND origen_sistema = 'digital_vet'
     GROUP BY 1
  )
  UPDATE mig_pendientes p
     SET cuenta_id = n.cuenta_id, origen_sin_resolver = NULL
    FROM por_numero n
   WHERE p.tenant_id = p_tenant
     AND p.cola = ANY (mig_colas_con_documento())
     AND p.estado = 'pendiente'
     AND p.cuenta_id IS NULL
     AND p.origen_id IS NOT NULL
     AND n.numero = p.origen_id
     AND n.cuantos = 1;
  GET DIAGNOSTICS v_por_numero = ROW_COUNT;

  -- 3. LO QUE NO SE PUDO, CON SU MOTIVO.
  WITH por_numero AS (
    SELECT split_part(origen_id, '|', 3) AS numero, count(*) AS cuantos
      FROM vta_cuentas
     WHERE tenant_id = p_tenant AND origen_sistema = 'digital_vet'
     GROUP BY 1
  )
  UPDATE mig_pendientes p
     SET origen_sin_resolver =
           CASE WHEN (SELECT cuantos FROM por_numero n WHERE n.numero = p.origen_id) > 1
                THEN 'ambiguo' ELSE 'sin_documento' END
   WHERE p.tenant_id = p_tenant
     AND p.cola = ANY (mig_colas_con_documento())
     AND p.estado = 'pendiente'
     AND p.cuenta_id IS NULL;

  SELECT count(*) FILTER (WHERE origen_sin_resolver = 'ambiguo')::INT,
         count(*) FILTER (WHERE origen_sin_resolver = 'sin_documento')::INT
    INTO v_ambiguos, v_sin
    FROM mig_pendientes
   WHERE tenant_id = p_tenant
     AND cola = ANY (mig_colas_con_documento())
     AND estado = 'pendiente';

  RETURN QUERY SELECT v_exactos + v_por_numero, v_ambiguos, v_sin;
END $$;

COMMENT ON FUNCTION mig_resolver_cuenta_de_pendientes(UUID) IS
  'Pone mig_pendientes.cuenta_id en las colas con documento: igualdad exacta primero, después el '
  'número solo cuando identifica a UN documento, y lo que queda marcado con su motivo en vez de '
  'emparejado a la fuerza. La llaman la migración 317, el final de la carga de ventas y el '
  'verificador: una sola definición, para que no haya dos criterios.';

-- ---------------------------------------------------------------------
-- 4. ARREGLAR LO QUE YA ESTÁ, CLÍNICA POR CLÍNICA
-- ---------------------------------------------------------------------
--
-- Se avisa el resultado en la salida de la migración: el número es la
-- prueba de que esto hizo algo, y el día que una clínica quede con
-- ambiguos hay que poder verlo sin ir a buscarlo.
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
    RAISE NOTICE '317 · % — resueltos %, ambiguos %, sin documento %',
      t.nombre, r.resueltos, r.ambiguos, r.sin_documento;
  END LOOP;
END $$;
