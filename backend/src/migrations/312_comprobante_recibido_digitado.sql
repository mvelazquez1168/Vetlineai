-- =====================================================================
-- Migración 312 — EL COMPROBANTE RECIBIDO QUE SE DIGITA A MANO
-- =====================================================================
--
-- Miguel, 15/12 a las 21:53: hoy las facturas de proveedores solo entran
-- con el XML, y hay casos reales sin XML — régimen simplificado, compras
-- en el exterior, gastos sin comprobante electrónico, y el XML que el
-- proveedor nunca mandó.
--
-- LO QUE EL RELEVAMIENTO DEJÓ CLARO (ver
-- `docs/reportes/comprobante-digitado-relevamiento-2026-12-16.md`): esto
-- **no es un tercer camino**. `gastoDesdeComprobante` ya existe y
-- `registrarCompraDesdeXml` ya hace comprobante → orden de compra →
-- inventario. Lo único que falta es de dónde salen las líneas cuando no
-- hay XML. Así que acá no se crea una tabla: se le saca el XML
-- obligatorio a la que ya está.
--
-- Dos columnas eran NOT NULL y un digitado no tiene ninguna de las dos.
-- =====================================================================

-- 1. LA CLAVE PUEDE FALTAR.
--
-- Y **no se inventa una clave interna**: una clave de 50 caracteres
-- inventada se parece demasiado a una real, y el día menos pensado
-- alguien la manda a Hacienda o la usa para conciliar. Un comprobante sin
-- clave es un comprobante sin clave, y eso es exactamente lo que hay que
-- poder decir.
ALTER TABLE fact_recibidos
  ALTER COLUMN clave DROP NOT NULL;

ALTER TABLE fact_recibidos
  DROP CONSTRAINT IF EXISTS fact_recibidos_clave_check;
ALTER TABLE fact_recibidos
  ADD CONSTRAINT fact_recibidos_clave_check
  CHECK (clave IS NULL OR clave ~ '^[a-zA-Z0-9]{50}$');

-- 2. EL XML TAMBIÉN.
ALTER TABLE fact_recibidos
  ALTER COLUMN xml_recibido DROP NOT NULL;

-- 3. LA MARCA, con el nombre de lo que es.
--
-- No es «sin_xml» ni «manual»: es **digitado**, que es la palabra que usa
-- la clínica y la que va a estar en la pantalla. Y decide algo concreto:
-- de un digitado no se puede emitir el mensaje receptor, porque no hay
-- comprobante electrónico al que responderle.
ALTER TABLE fact_recibidos
  ADD COLUMN IF NOT EXISTS digitado BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN fact_recibidos.digitado IS
  'La factura del proveedor se cargó a mano, sin XML: régimen simplificado, compra en el '
  'exterior, gasto sin comprobante electrónico o XML que nunca llegó. Sin clave y sin XML, así '
  'que no se le puede emitir mensaje receptor. Si después llega el XML de esa misma factura, la '
  'fila se concilia —le entra la clave y deja de ser digitada— en vez de crear una segunda.';

-- 4. Y EL ÚNICO, QUE PASA A SER PARCIAL.
--
-- La tabla tiene `UNIQUE (emisor_id, clave)` desde la 091, con el
-- comentario «el mismo comprobante de proveedor no se carga dos veces».
-- Eso sigue valiendo **para los que tienen clave**; con varios digitados
-- —todos con clave nula— la restricción se vuelve ambigua y es mejor no
-- depender de cómo trata Postgres los NULL en un único compuesto: se
-- reemplaza por un índice parcial que dice exactamente lo que se quiere.
ALTER TABLE fact_recibidos DROP CONSTRAINT IF EXISTS fact_recibidos_emisor_id_clave_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_fact_recibidos_emisor_clave
  ON fact_recibidos (emisor_id, clave)
  WHERE clave IS NOT NULL;

-- 5. LO QUE LA CONCILIACIÓN NECESITA YA ESTABA.
--
-- La terna que definió Miguel —proveedor, número y monto— vive en
-- `emisor_identificacion`, `consecutivo` y `total_comprobante`, que ya
-- existen desde la migración 091. No hace falta ninguna columna nueva;
-- lo que falta es el índice para buscar por ahí sin recorrer la tabla.
CREATE INDEX IF NOT EXISTS idx_fact_recibidos_conciliacion
  ON fact_recibidos (tenant_id, emisor_identificacion, consecutivo);

-- 6. CUÁNDO Y CON QUÉ SE CONCILIÓ.
--
-- Sin esto, una factura digitada a la que después le llegó el XML es
-- indistinguible de una que entró con XML desde el principio — y no es lo
-- mismo: en la digitada, las líneas las escribió una persona y pueden no
-- coincidir con las del XML.
ALTER TABLE fact_recibidos
  ADD COLUMN IF NOT EXISTS conciliado_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS conciliado_por UUID REFERENCES personas(id) ON DELETE SET NULL
    DEFERRABLE INITIALLY DEFERRED;

COMMENT ON COLUMN fact_recibidos.conciliado_en IS
  'Cuándo llegó el XML de una factura que ya estaba digitada. NULL en las que entraron con XML '
  'desde el principio y en las que siguen sin él. Importa porque en una digitada las líneas las '
  'escribió una persona y pueden no coincidir con las del XML que llegó después.';
