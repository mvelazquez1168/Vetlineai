-- ---------------------------------------------------------------------
-- 218 — El guardia de sobrecobro usa la MISMA tarifa por omisión
-- ---------------------------------------------------------------------
--
-- Tercer lugar con el mismo criterio escrito aparte, y lo encontró el
-- verificador del cliente de la cuenta en cuanto se corrigieron los dos
-- primeros (2026-12-01).
--
-- El trigger `vta_no_sobrecobrar` calcula el total de la cuenta con
-- `COALESCE(t.tarifa, 0)`: una línea sin tarifa declarada vale su neto.
-- Desde hoy `totalDeCuenta` y `lineasParaFacturar` usan la tarifa
-- GENERAL para ese caso —ver `TARIFA_IVA_POR_OMISION`—, así que el
-- trigger quedó diciendo que la cuenta suma 50 000 mientras la pantalla
-- cobra 56 500, y **rechazaba el cobro**:
--
--   «La cuenta suma 50000.00 y ya tiene cobrado 0.00; este cobro de
--    56500.00 la pasaría. Un cargo no se cobra dos veces.»
--
-- Un cobro legítimo bloqueado por el guardia que existe para que no se
-- cobre dos veces. El guardia está bien; lo que estaba mal era que
-- supiera calcular el total por su cuenta.
--
-- NO SE RELAJA EL GUARDIA: se le da el mismo criterio. El margen de un
-- colón que ya tenía se mantiene —es para el redondeo del cálculo del
-- Anexo, no para esto—.
--
-- POR QUÉ SIGUE SIENDO SQL Y NO UNA LLAMADA AL BACKEND: es un invariante
-- de dinero y tiene que valer aunque el cobro entre por otro camino
-- —un script, una corrección a mano—. La guía rectora pide las reglas de
-- plata impuestas en la base. Lo que se arregla acá es que el valor por
-- omisión sea uno solo, no dónde vive la regla.
CREATE OR REPLACE FUNCTION vta_no_sobrecobrar()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  total_cuenta NUMERIC(14,2);
  ya_cobrado   NUMERIC(14,2);
BEGIN
  IF NEW.cuenta_id IS NULL OR NEW.estado <> 'aplicado' THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(sum(
           (c.cantidad * c.precio_unitario - c.descuento)
           * (1 + COALESCE(t.tarifa, 0) / 100)
         ), 0)
    INTO total_cuenta
    FROM vta_cargos c
    -- LA TARIFA POR OMISIÓN ES LA GENERAL ('08'), la misma que usan
    -- `totalDeCuenta` y `lineasParaFacturar`. Antes el join era contra
    -- la columna pelada y una línea sin tarifa valía su neto, mientras
    -- la caja cobraba el neto más el impuesto.
    LEFT JOIN fact_cat_tarifa_iva t
           ON t.codigo = COALESCE(c.codigo_tarifa_iva, '08')
   WHERE c.cuenta_id = NEW.cuenta_id AND c.anulado_en IS NULL;

  SELECT COALESCE(sum(co.total), 0) INTO ya_cobrado
    FROM vta_cobros co
   WHERE co.cuenta_id = NEW.cuenta_id
     AND co.estado = 'aplicado'
     AND co.id <> NEW.id;

  IF ya_cobrado + NEW.total > total_cuenta + 1 THEN
    RAISE EXCEPTION
      'La cuenta suma % y ya tiene cobrado %; este cobro de % la pasaría. Un cargo no se cobra dos veces.',
      total_cuenta, ya_cobrado, NEW.total
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;
