-- ---------------------------------------------------------------------
-- CAJA, INVENTARIO Y FACTURACIÓN LISTOS PARA ENERO (punto 24)
--
-- Tres cosas, en una migración porque las tres son del mismo paso: que
-- en enero el cambio de Medicavet sea encender módulos y contar, no
-- programar.
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 1. EL ARQUEO CIEGO
-- ---------------------------------------------------------------------
--
-- Hoy el cierre de caja muestra el esperado al lado del campo donde se
-- escribe lo contado, y así está desde el prompt 08b —con su motivo
-- escrito: «no es un examen sorpresa»—. El arqueo CIEGO es lo contrario:
-- la persona cuenta sin ver el esperado, y recién al confirmar el conteo
-- el sistema le muestra la comparación.
--
-- POR QUÉ ES UNA POLÍTICA Y NO EL NUEVO COMPORTAMIENTO DE TODOS.
--
-- Medido en producción el 2026-12-05: **Medicavet tiene `ventas`
-- habilitado** —el texto de la cola suponía que estaba apagado, y no lo
-- está; la que los tiene apagados es la clínica de demostración—. Si
-- esto cambiara el cierre para todos, el próximo cierre de caja de una
-- clínica que opera hoy se haría distinto sin que nadie lo decidiera.
--
-- Por omisión APAGADO, entonces: el despliegue no le cambia el cierre a
-- nadie, y se enciende cuando la clínica quiera —en enero, para
-- Medicavet—.
INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, modulo, orden)
VALUES (
  'arqueo.ciego',
  'Contar la caja sin ver el esperado',
  'Al cerrar la sesión, quien cuenta no ve cuánto debería haber hasta que confirma su conteo. '
  'Después el sistema muestra el esperado, la diferencia y pide el motivo. Es el control que '
  'convierte el arqueo en una medición y no en una copia.',
  'booleano',
  'false',
  'caja',
  21
)
ON CONFLICT (clave) DO NOTHING;

-- Cuándo se confirmó el conteo, y quién. Mientras esté en NULL y la
-- sesión esté abierta, la pantalla NO recibe el esperado.
ALTER TABLE vta_sesiones_caja
  ADD COLUMN IF NOT EXISTS conteo_confirmado_en TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS conteo_confirmado_por UUID REFERENCES personas(id) ON DELETE SET NULL;

COMMENT ON COLUMN vta_sesiones_caja.conteo_confirmado_en IS
  'Cuándo se confirmó el conteo a ciegas. Antes de eso el esperado no se devuelve; después, lo '
  'declarado ya no se puede cambiar: eso es lo que hace que el conteo sea una medición.';

-- LA CLAVE FORÁNEA VA DIFERIDA (D-006). Sin esto, la purga de una
-- clínica se traba: borrar `personas` y `vta_sesiones_caja` en la misma
-- transacción falla por el orden de las sentencias, y el error no dice
-- qué pasó. Lo encontró `fk-diferidas` en esta misma entrega.
ALTER TABLE vta_sesiones_caja
  ALTER CONSTRAINT vta_sesiones_caja_conteo_confirmado_por_fkey DEFERRABLE INITIALLY DEFERRED;

-- `declarado_en` sella cada línea del arqueo. Sirve para dos cosas: el
-- reporte dice a qué hora se contó, y el cierre puede comprobar que lo
-- que llega es lo mismo que se confirmó.
ALTER TABLE vta_arqueo_lineas
  ADD COLUMN IF NOT EXISTS declarado_en TIMESTAMPTZ;

-- ---------------------------------------------------------------------
-- 2. LA TOMA INICIAL DEL INVENTARIO
-- ---------------------------------------------------------------------
--
-- El conteo físico ya existe y ya congela la existencia lote por lote.
-- Lo que falta es distinguir la PRIMERA toma: la que fija la existencia
-- de partida de una bodega, que hoy puede estar en negativo porque las
-- ventas de Digital Vet se importaron sin su inventario.
--
-- POR QUÉ UN TIPO Y NO UNA BANDERA: `inv_conteos.tipo` ya dice qué clase
-- de conteo es (total, cíclico, por grupo), y «inicial» es otra clase.
-- Una bandera aparte podría convivir con `tipo = 'ciclico'` y entonces
-- nadie sabría qué es.
ALTER TABLE inv_conteos DROP CONSTRAINT IF EXISTS inv_conteos_tipo_check;
ALTER TABLE inv_conteos
  ADD CONSTRAINT inv_conteos_tipo_check
  CHECK (tipo IN ('total', 'ciclico', 'grupo', 'inicial'));

-- El motivo de la toma inicial, que el historial muestra. Obligatorio
-- para ese tipo: una toma que fija existencias sin decir por qué es
-- exactamente lo que después nadie puede explicar.
ALTER TABLE inv_conteos
  ADD COLUMN IF NOT EXISTS motivo TEXT;

ALTER TABLE inv_conteos DROP CONSTRAINT IF EXISTS inv_conteos_inicial_con_motivo;
ALTER TABLE inv_conteos
  ADD CONSTRAINT inv_conteos_inicial_con_motivo
  CHECK (tipo <> 'inicial' OR motivo IS NOT NULL);

COMMENT ON COLUMN inv_conteos.motivo IS
  'Por qué se hizo este conteo. Obligatorio en la toma inicial: fija la existencia de partida de '
  'una bodega y sus diferencias NO son mermas, así que los reportes las separan.';

-- UNA SOLA TOMA INICIAL POR BODEGA, y solo mientras no haya otra
-- cerrada: la existencia de partida se fija una vez. Un índice parcial y
-- no un CHECK porque la regla cruza filas.
CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_conteos_una_inicial_por_bodega
  ON inv_conteos (tenant_id, bodega_id)
  WHERE tipo = 'inicial' AND estado <> 'cancelado';

-- ---------------------------------------------------------------------
-- 3. LA COLA DE TARIFAS DE IVA QUE NO CUADRAN CON SU CABYS
-- ---------------------------------------------------------------------
--
-- El catálogo CABYS trae la tarifa de impuesto sugerida de cada código.
-- Un servicio con CABYS de tarifa 1 % y tarifa 13 % cargada emite un
-- comprobante que Hacienda puede rechazar, y el rechazo llega días
-- después.
--
-- NO SE CORRIGE SOLO: la tarifa es una decisión fiscal de la clínica
-- —hay excepciones legítimas, como los servicios exentos—. Lo que hace
-- falta es la cola que los junta y la corrección en bloque.
--
-- Vive en `mig_hallazgos`... que NO EXISTE: la cola de calidad de datos
-- se arma leyendo las propias tablas (`inv_servicios` sin CABYS, etc.).
-- Así que esto tampoco crea una tabla: la cola se calcula. Lo único que
-- hace falta en la base es que la tarifa sugerida del CABYS se pueda
-- leer, y para eso ya está `fact_cat_cabys`.
--
-- Queda esta nota para que nadie busque una tabla que no hay.
COMMENT ON TABLE fact_cat_cabys IS
  'Catálogo CABYS del BCCR con su tarifa de impuesto sugerida. La cola «Tarifas que no cuadran» de '
  'Calidad de datos se CALCULA cruzando esta tabla con inv_servicios e inv_productos: no hay tabla '
  'de hallazgos, los hallazgos son el resultado de la consulta.';

-- ---------------------------------------------------------------------
-- 4. EL MOTIVO DE LA TOMA INICIAL
--
-- El ajuste que cierra una toma inicial NO es una diferencia de conteo:
-- es la existencia de partida. Con el mismo motivo que las periódicas
-- (`diferencia_conteo`), la toma inicial de Medicavet —que puede mover
-- cientos de líneas y arrancar de existencias negativas— aparecería en
-- el reporte de mermas como la peor merma del año.
--
-- `exige_detalle = false` porque el detalle ya está en el conteo: su
-- motivo es obligatorio por el CHECK de arriba.
INSERT INTO inv_motivos (codigo, nombre, exige_detalle, orden, activo)
VALUES ('toma_inicial', 'Toma inicial de inventario', false, 5, true)
ON CONFLICT (codigo) DO NOTHING;
