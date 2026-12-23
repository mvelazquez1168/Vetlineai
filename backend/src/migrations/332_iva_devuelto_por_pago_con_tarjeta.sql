-- ---------------------------------------------------------------------
-- DEVOLUCIÓN DEL IVA EN SERVICIOS DE SALUD PAGADOS CON TARJETA
--
-- Ley 9635, artículo 11, y Reglamento del IVA, artículo 39: cuando un
-- servicio de salud —la tarifa 04 del catálogo de Hacienda dice
-- «servicios de salud o veterinarios»— se paga con tarjeta de crédito o
-- débito, su IVA **se documenta y no se le cobra al cliente**. La
-- clínica lo declara igual y después lo recupera ante Hacienda.
--
-- NO ES UN DESCUENTO. La línea conserva su base imponible y su impuesto;
-- lo que baja es el total a pagar. Por eso tiene columna propia y no se
-- mezcla con `total_descuentos`: un descuento reduce la base y este no.
--
-- Hasta hoy el sistema lo dejaba en cero a propósito, con esta nota en
-- `facturacion/calculo.ts`: «el régimen aplica a servicios de salud
-- HUMANA, y los CABYS de medicina veterinaria no están en ese
-- supuesto». La decisión cambió el 2026-12-21.
--
-- ---------------------------------------------------------------------
-- 1. DÓNDE SE GUARDA LO QUE NO SE COBRÓ
-- ---------------------------------------------------------------------
--
-- `fact_comprobantes.total_iva_devuelto` ya existía desde la 091 —el
-- esquema v4.4 tiene `TotalIVADevuelto` en el resumen— y se escribía
-- siempre en cero.
--
-- Lo que falta es el lado de CAJA, que es el que existe cuando la
-- clínica no factura: Medicavet cobra hoy con el envío a Hacienda
-- apagado, así que si el dato viviera solo en el comprobante, en la
-- marcha blanca no habría dónde verlo.
-- ---------------------------------------------------------------------
ALTER TABLE vta_cobros
  ADD COLUMN IF NOT EXISTS iva_devuelto NUMERIC(14,2) NOT NULL DEFAULT 0
    CHECK (iva_devuelto >= 0);

COMMENT ON COLUMN vta_cobros.iva_devuelto IS
  'IVA de las líneas al 4 % que no se le cobró al cliente por pagar con tarjeta (Ley 9635 art. 11). La cuenta se da por saldada con total + iva_devuelto, y el cierre de caja lo muestra aparte porque no es plata que entró.';

-- El arqueo NO cambia: `vta_cobro_medios.monto` guarda lo que el
-- datáfono cobró de verdad, ya con la devolución restada. Si guardara el
-- reparto de antes, el esperado de la sesión pediría más plata de la que
-- entró y el cierre saldría descuadrado todos los días.

-- ---------------------------------------------------------------------
-- 2. LAS TRES DECISIONES QUE EL CONTADOR TIENE QUE CONFIRMAR
--
-- Son políticas y no constantes porque son interpretación, no texto de
-- la ley. Los valores de omisión son los conservadores:
--
--   * el régimen aplica (la tarifa 04 lo dice);
--   * en pago mixto, proporcional a lo pagado con tarjeta;
--   * SINPE Móvil NO devuelve —la ley habla de «tarjeta de crédito o
--     débito» y el catálogo de Hacienda lo lista como medio aparte—.
-- ---------------------------------------------------------------------
INSERT INTO politicas
  (clave, nombre, descripcion, tipo, valor_por_omision, modulo, columna_anterior, orden)
SELECT * FROM (VALUES
  ('iva.devolucion_tarjeta',
   'Devolver el IVA de salud pagado con tarjeta',
   'Las líneas con tarifa 4 % (servicios de salud o veterinarios) pagadas con tarjeta documentan su IVA pero no se lo cobran al cliente: el total a pagar baja en ese monto y la clínica lo recupera ante Hacienda (Ley 9635 art. 11). No aplica al 13 % ni en efectivo.',
   'booleano', 'true', 'caja', NULL, 61),

  ('iva.devolucion_en_pago_mixto',
   'Devolución cuando el pago es mixto',
   'Qué hacer cuando una parte se paga con tarjeta y otra no. Proporcional devuelve la parte del IVA que corresponde a lo pagado con tarjeta.',
   'texto', 'proporcional', 'caja', NULL, 62),

  ('iva.devolucion_sinpe',
   'SINPE Móvil también devuelve',
   'Si un pago por SINPE Móvil cuenta como medio electrónico con derecho a la devolución. Por omisión no: la ley nombra la tarjeta de crédito o débito, y Hacienda lista SINPE como un medio distinto. Pendiente de que lo confirme el contador.',
   'booleano', 'false', 'caja', NULL, 63)
) AS v(clave, nombre, descripcion, tipo, valor_por_omision, modulo, columna_anterior, orden)
WHERE NOT EXISTS (
  SELECT 1 FROM politicas p WHERE p.clave = v.clave
);
