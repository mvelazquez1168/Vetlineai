-- ---------------------------------------------------------------------
-- LA FACTURA DE PROVEEDOR DIGITADA, CON SUS LÍNEAS — 20 de diciembre
-- ---------------------------------------------------------------------
--
-- LO QUE PASABA. Desde el 16/12 se puede digitar una factura de
-- proveedor que llega en papel, pero se digita como un **monto suelto**:
-- total e IVA tecleados a mano, sin decir qué se compró. Entonces:
--
--   · el inventario no se mueve --`lineasParaVincular` lee las líneas
--     del XML, y una digitada no tiene XML: revienta--;
--   · el costo de los productos no se actualiza, que es la mitad de para
--     qué sirve registrar una compra;
--   · el IVA es el que alguien calculó en una calculadora.
--
-- ---------------------------------------------------------------------
-- POR QUÉ `emisor_id` DEJA DE SER OBLIGATORIO
-- ---------------------------------------------------------------------
--
-- `fact_recibidos.emisor_id` apunta a `fact_emisores`, que es **la
-- clínica como emisora de comprobantes electrónicos**. Medido en
-- producción el 20/12: Medicavet NO TIENE fila en `fact_emisores`
-- --tiene la facturación electrónica apagada hasta enero--, así que hoy
-- no puede digitar ni una factura de proveedor: la columna es NOT NULL.
--
-- Y la dependencia no es real: recibir la factura de un proveedor no
-- requiere que uno emita comprobantes. Una clínica que compra y no
-- factura electrónicamente existe, y es justamente la que tenemos.
--
-- El UNIQUE (emisor_id, clave) sigue valiendo para las que SÍ tienen
-- XML; con `emisor_id` nulo, Postgres no lo aplica --dos nulos no son
-- iguales-- y las digitadas las cubre el índice parcial de la 312.
-- ---------------------------------------------------------------------

SET CONSTRAINTS ALL IMMEDIATE;

ALTER TABLE fact_recibidos ALTER COLUMN emisor_id DROP NOT NULL;

COMMENT ON COLUMN fact_recibidos.emisor_id IS
  'La clínica como emisora de comprobantes electrónicos. NULO en las facturas '
  'digitadas de una clínica que no emite: recibir del proveedor no depende de emitir.';

-- ---------------------------------------------------------------------
-- LAS LÍNEAS
-- ---------------------------------------------------------------------
--
-- UNA TABLA Y NO UN JSONB, por lo de siempre: las líneas se cruzan con
-- el inventario (`producto_id`, `presentacion_id`) y se suman por tarifa
-- de IVA. Eso en un jsonb es una consulta que nadie escribe dos veces
-- igual.
--
-- `origen` y `vigente`, y por qué las dos:
--
--   · cuando llega el XML del proveedor, **las líneas del XML mandan**
--     --lo pidió Miguel el 20/12--. Pero las digitadas no se borran: con
--     ellas se movió el inventario, y borrarlas dejaría un movimiento
--     sin la línea que lo explica. Se marcan `vigente = false` y quedan
--     para poder comparar qué decía el papel y qué dice el XML.
CREATE TABLE IF NOT EXISTS fact_recibidos_lineas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  recibido_id UUID NOT NULL REFERENCES fact_recibidos(id) ON DELETE CASCADE,

  numero_linea INTEGER NOT NULL,
  -- QUÉ ES LO QUE SE COMPRÓ. Solo «producto» entra al inventario; un
  -- servicio o un «otro» son gasto y nada más.
  tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('producto', 'servicio', 'otro')),
  descripcion TEXT NOT NULL,
  cantidad NUMERIC(14,3) NOT NULL CHECK (cantidad > 0),
  precio_unitario NUMERIC(18,5) NOT NULL CHECK (precio_unitario >= 0),
  -- La tarifa del catálogo de Hacienda, la MISMA que usan las ventas.
  -- Por omisión la general (13 %), que es el caso normal de una clínica.
  codigo_tarifa_iva VARCHAR(2) NOT NULL DEFAULT '08'
    REFERENCES fact_cat_tarifa_iva(codigo),

  -- El cruce con el catálogo, cuando la línea es un producto. Nulo
  -- mientras nadie la haya vinculado: no se adivina por nombre parecido.
  producto_id UUID REFERENCES inv_productos(id) ON DELETE SET NULL,
  presentacion_id UUID REFERENCES inv_presentaciones(id) ON DELETE SET NULL,
  codigo_proveedor TEXT,

  origen VARCHAR(10) NOT NULL DEFAULT 'digitado'
    CHECK (origen IN ('digitado', 'xml')),
  vigente BOOLEAN NOT NULL DEFAULT true,

  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fact_recibidos_lineas_recibido
  ON fact_recibidos_lineas(recibido_id, vigente, numero_linea);

ALTER TABLE fact_recibidos_lineas ENABLE ROW LEVEL SECURITY;
ALTER TABLE fact_recibidos_lineas FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE tablename = 'fact_recibidos_lineas' AND policyname = 'fact_recibidos_lineas_isolation'
  ) THEN
    CREATE POLICY fact_recibidos_lineas_isolation ON fact_recibidos_lineas
      USING (tenant_id::text = current_setting('app.tenant_id', true));
  END IF;
END $$;

COMMENT ON TABLE fact_recibidos_lineas IS
  'El detalle de una factura de proveedor: el digitado a mano y el que trae el XML. '
  'El total y el IVA del comprobante se CALCULAN de acá, no se digitan.';
COMMENT ON COLUMN fact_recibidos_lineas.vigente IS
  'false en las líneas digitadas que el XML del proveedor reemplazó. No se borran: con '
  'ellas se movió el inventario, y hacen falta para comparar el papel contra el XML.';
