-- ---------------------------------------------------------------------
-- LO COBRADO ES NETO DEL VUELTO — 19 de diciembre de 2026
-- ---------------------------------------------------------------------
--
-- EL DEFECTO, con los números que lo mostraron (Clínica Demo): dos
-- cobros de ₡1 356 en efectivo, cada uno pagado con un billete de
-- ₡2 000, vuelto ₡644. Las tarjetas «Cobrado en esta sesión», «Cobrado
-- hoy» y «Efectivo» decían **₡4 000** --lo que el cliente entregó-- en
-- vez de **₡2 712** --lo que se cobró--. «Lo que debería haber» sí
-- estaba bien (₡52 712 = fondo + ₡2 712), porque `esperadoDeSesion` sí
-- resta el vuelto.
--
-- O sea: la misma pantalla mostraba dos verdades distintas del mismo
-- dinero. Y no era un descuido, era un criterio escrito: la consulta de
-- las tarjetas decía «el VUELTO no se resta acá, esto es cuánto entró
-- por cada medio». Miguel lo corrigió: lo que la tarjeta tiene que decir
-- es **lo cobrado**.
--
-- ---------------------------------------------------------------------
-- POR QUÉ UNA VISTA Y NO TRES CONSULTAS ARREGLADAS
-- ---------------------------------------------------------------------
--
-- El cálculo ya existía, bien hecho, en TRES lugares distintos y con
-- criterios distintos:
--
--   · `esperadoDeSesion` (caja.ts): resta el vuelto del efectivo en
--     colones. **Correcto.**
--   · el reporte de ventas (reportes.ts): se lo carga a una línea de
--     efectivo del mismo cobro, prefiriendo colones. **Correcto**, y con
--     el comentario que explica el caso de la venta en dólares con
--     vuelto en colones.
--   · las tarjetas de la caja del día (ventas.routes.ts): **no lo
--     restaba**, a propósito.
--
-- Arreglar la tercera copiando la segunda dejaría tres copias de una
-- regla de dinero, y la próxima vez divergen de nuevo. La regla pasa a
-- la base, que es donde ya vive `fin_recurrente_toca_en` por la misma
-- razón.
--
-- ---------------------------------------------------------------------
-- A QUÉ LÍNEA SE LE CARGA EL VUELTO
-- ---------------------------------------------------------------------
--
-- El vuelto es del COBRO, no de un medio: la tabla lo guarda en
-- `vta_cobros.vuelto_crc`. Pero el dinero sale del efectivo, así que se
-- le carga a UNA línea de efectivo del mismo cobro, en este orden:
--
--   1. efectivo en colones --el caso normal--;
--   2. efectivo en dólares --una venta pagada con dólares y vuelto en
--      colones es un caso real de esta caja--;
--   3. la de mayor monto, como último recurso: un cobro con vuelto y
--      sin ninguna línea de efectivo no debería existir --el vuelto nace
--      de que el efectivo entregado supera el saldo--, pero si existiera,
--      el total neto tiene que seguir cuadrando.
--
-- `monto_crc` SIEMPRE se netea, porque está en colones y el vuelto
-- también. `monto` --el monto en su propia moneda-- se netea SOLO si esa
-- moneda es el colón: restarle ₡644 a un monto en dólares diría que se
-- recibieron 644 dólares menos.
-- ---------------------------------------------------------------------

CREATE OR REPLACE VIEW vta_cobro_medios_neto
  WITH (security_invoker = true) AS
WITH ordenadas AS (
  SELECT cm.tenant_id,
         cm.cobro_id,
         cm.medio,
         cm.moneda,
         cm.es_fiscal,
         cm.monto,
         cm.monto_crc,
         cm.banco,
         cm.tipo_tarjeta,
         cm.marca_tarjeta,
         co.sesion_id,
         co.cobrado_por,
         co.creado_en,
         co.estado,
         co.cuenta_id,
         co.vuelto_crc,
         row_number() OVER (
           PARTITION BY cm.cobro_id
           ORDER BY (cm.medio = '01' AND cm.moneda = 'CRC') DESC,
                    (cm.medio = '01') DESC,
                    cm.monto_crc DESC
         ) AS orden
    FROM vta_cobro_medios cm
    JOIN vta_cobros co ON co.id = cm.cobro_id
)
SELECT tenant_id,
       cobro_id,
       sesion_id,
       cuenta_id,
       cobrado_por,
       creado_en,
       estado,
       medio,
       moneda,
       es_fiscal,
       banco,
       tipo_tarjeta,
       marca_tarjeta,
       -- EL BRUTO SE CONSERVA: hay preguntas legítimas que lo necesitan
       -- --cuánto efectivo pasó por la gaveta-- y borrarlo obligaría a
       -- volver a la tabla, que es como nacen las copias.
       monto_crc AS monto_crc_bruto,
       CASE WHEN orden = 1 AND moneda = 'CRC' THEN monto - vuelto_crc ELSE monto END
         AS monto,
       CASE WHEN orden = 1 THEN monto_crc - vuelto_crc ELSE monto_crc END
         AS monto_crc,
       CASE WHEN orden = 1 THEN vuelto_crc ELSE 0 END AS vuelto_aplicado
  FROM ordenadas;

COMMENT ON VIEW vta_cobro_medios_neto IS
  'Los medios de cada cobro con el vuelto ya descontado del efectivo. Es la única '
  'definición de «lo cobrado» por medio: la usan las tarjetas de la caja del día, el '
  '«cobrado hoy» y el reporte de ventas. `monto_crc_bruto` conserva lo entregado.';
