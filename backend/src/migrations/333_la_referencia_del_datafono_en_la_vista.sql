-- LA REFERENCIA DEL DATÁFONO VUELVE A LA VISTA DE COBROS
-- 27 de diciembre de 2026
--
-- ---------------------------------------------------------------------
-- QUÉ ESTABA ROTO
-- ---------------------------------------------------------------------
--
-- El cuaderno «Cobros» de la exportación contable pide
-- `cm.referencia` —el número de autorización del datáfono, que es con
-- lo que el contador concilia contra el cierre del banco—, pero la
-- vista `vta_cobro_medios_neto` nunca expuso esa columna.
--
-- La consulta es de `982a5a2`; la vista se creó después, en la
-- migración 323, con la lista de columnas que esa migración necesitaba.
-- Desde entonces **Finanzas › Exportación contable › Cobros responde
-- con un error de Postgres** —«column cm.referencia does not exist»— y
-- no exporta nada.
--
-- Nadie lo notó porque ningún verificador abría ese cuaderno: se
-- descubrió el 27 de diciembre al escribir
-- `verificar_tarifa_del_catalogo.ts`, que lo abre para comprobar que el
-- IVA llega igual hasta la contabilidad.
--
-- Es el mismo patrón que ya costó caro: una vista que se reescribe
-- pensando en quien la pidió, sin mirar quién más la estaba usando.
--
-- ---------------------------------------------------------------------
-- LA CORRECCIÓN
-- ---------------------------------------------------------------------
--
-- Se agrega `referencia`. La columna existe en `vta_cobro_medios` desde
-- siempre y es dato del medio, no del cobro: en un pago mixto cada
-- tarjeta trae su propio número de autorización, así que va por fila y
-- no una vez por cobro.
--
-- El resto de la vista queda igual, letra por letra.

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
         cm.referencia,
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
       CASE WHEN orden = 1 THEN vuelto_crc ELSE 0 END AS vuelto_aplicado,
       -- EL NÚMERO DE AUTORIZACIÓN DEL DATÁFONO. Es lo que concilia el
       -- cobro con el lote que imprime el banco, y lo que el cuaderno
       -- contable de cobros venía pidiendo sin poder leerlo.
       --
       -- VA AL FINAL, no junto a `marca_tarjeta` donde correspondería
       -- por tema: `CREATE OR REPLACE VIEW` solo deja AGREGAR columnas
       -- al final. Meterla en el medio renombra las que siguen y
       -- Postgres lo rechaza —«cannot change name of view column
       -- monto_crc_bruto to referencia»—. La alternativa era DROP y
       -- CREATE, que obliga a recrear todo lo que depende de la vista.
       referencia
  FROM ordenadas;

COMMENT ON VIEW vta_cobro_medios_neto IS
  'Los medios de cada cobro con el vuelto ya descontado del efectivo. Es la única '
  'definición de «lo cobrado» por medio: la usan las tarjetas de la caja del día, el '
  '«cobrado hoy», el reporte de ventas y la exportación contable. `monto_crc_bruto` '
  'conserva lo entregado y `referencia` trae el número de autorización del datáfono.';
