-- =====================================================================
-- Migración 309 — LO QUE EL CATÁLOGO NECESITA PARA RECIBIR DIGITAL VET
-- =====================================================================
--
-- El catálogo de Medicavet se cargó desde Digital Vet pero sin CABYS ni
-- tarifa de IVA: hoy les falta el CABYS a 194 de 196 servicios y a 600 de
-- 1 409 productos, y los 197 servicios tienen `precio_por_revisar`
-- porque su precio salió de promediar lo vendido. Eso frena la caja, la
-- facturación de enero y la marcha blanca.
--
-- Los archivos bajados el 15/12 traen el dato bueno. Lo que falta es
-- dónde ponerlo, y un camino para volver a cruzar sin adivinar.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. EL PRODUCTO NO SABE DE DÓNDE VINO
-- ---------------------------------------------------------------------
--
-- `inv_servicios` tiene `origen_sistema`/`origen_id` desde la migración
-- 228; **`inv_productos` no**. Sin eso, cada cruce con Digital Vet hay
-- que hacerlo por nombre o por código, que es exactamente lo que produjo
-- los «80 faltantes» que después resultaron ser cero: el código viaja con
-- ceros a la izquierda, como `DV-<id>`, o como código de barras, y cada
-- forma pide su propia normalización.
--
-- Con el Id de Digital Vet guardado, el próximo cruce es directo.
ALTER TABLE inv_productos
  ADD COLUMN IF NOT EXISTS origen_sistema VARCHAR(40),
  ADD COLUMN IF NOT EXISTS origen_codigo VARCHAR(40),
  ADD COLUMN IF NOT EXISTS importado_en TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_productos_origen
  ON inv_productos (tenant_id, origen_sistema, origen_codigo)
  WHERE origen_codigo IS NOT NULL;

COMMENT ON COLUMN inv_productos.origen_codigo IS
  'El Id del producto en el sistema de origen (el de Digital Vet, para Medicavet). Es lo que '
  'permite volver a cruzar el catálogo sin adivinar: el código viaja con ceros a la izquierda, '
  'como «DV-<id>» o como código de barras, y cada forma pide su propia normalización.';

-- ---------------------------------------------------------------------
-- 1b. Y EL SERVICIO TAMPOCO, AUNQUE PAREZCA QUE SÍ
-- ---------------------------------------------------------------------
--
-- `inv_servicios.origen_id` existe desde la 228 y **no guarda un id**:
-- guarda el NOMBRE del servicio, cortado a 60 caracteres. Lo descubrí el
-- 16/12 con la corrida en seco contra producción, y por poco cuesta caro:
-- yo había escrito el cruce por el número final del código sintético
-- (`DV-2RXIMAGENESD-1`) creyendo que ese número era el Id de Digital Vet.
-- **No lo es: es un consecutivo alfabético de la propia importación.**
--
-- Con ese cruce, «2 RX IMAGENES DIAGNOSTICAS» (consecutivo 1) emparejaba
-- con el servicio Id 1 de Digital Vet, que es GROOMING COMPLETO: la carga
-- le habría puesto a cada servicio el precio, el CABYS y la tarifa de
-- otro. Los «157 precios distintos de 159» que reportó la corrida eran
-- eso, no precios por corregir.
--
-- `origen_id` NO se renombra ni se reusa: la importación diaria la usa
-- como clave de reejecución con el nombre adentro, y cambiarle el
-- contenido haría que la próxima corrida vuelva a crear los 197
-- servicios. Se agrega la columna que faltaba, con el nombre de lo que
-- de verdad guarda.
ALTER TABLE inv_servicios
  ADD COLUMN IF NOT EXISTS origen_codigo VARCHAR(40);

CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_servicios_origen_codigo
  ON inv_servicios (tenant_id, origen_sistema, origen_codigo)
  WHERE origen_codigo IS NOT NULL;

COMMENT ON COLUMN inv_servicios.origen_codigo IS
  'El Id del servicio en el sistema de origen. Es una columna aparte de origen_id porque esa, '
  'pese al nombre, guarda el NOMBRE del servicio cortado a 60 caracteres: es la clave de '
  'reejecución de la importación diaria y cambiarle el contenido haría que vuelva a crear los '
  'servicios que ya existen.';

-- ---------------------------------------------------------------------
-- 2. EL SERVICIO NO TIENE UNIDAD DE MEDIDA FISCAL
-- ---------------------------------------------------------------------
--
-- Cada línea del comprobante lleva `UnidadMedida` del catálogo de
-- Hacienda. Para un producto sale de la presentación
-- (`inv_presentaciones.unidad_medida`); para un servicio **no había de
-- dónde sacarla**. Digital Vet manda «Sp» (servicios profesionales) en
-- los 470.
--
-- Por omisión «Sp»: es lo que corresponde a un servicio y lo que trae el
-- origen. Con FK al catálogo, igual que la presentación: una unidad
-- inventada hace que Hacienda rechace el comprobante.
ALTER TABLE inv_servicios
  ADD COLUMN IF NOT EXISTS unidad_medida VARCHAR(20)
    REFERENCES fact_cat_unidad_medida(codigo) DEFERRABLE INITIALLY DEFERRED;

COMMENT ON COLUMN inv_servicios.unidad_medida IS
  'La unidad de medida de Hacienda que viaja en la línea del comprobante. «Sp» (servicios '
  'profesionales) para casi todo. Antes se deducía en el momento de emitir, que es como una '
  'clínica terminaba con dos unidades distintas para el mismo servicio.';

-- ---------------------------------------------------------------------
-- 3. «SERVICIO MÉDICO»: NO ES UNA ETIQUETA, DECIDE EL IVA
-- ---------------------------------------------------------------------
--
-- Digital Vet marca 'si'/'no' en cada servicio, y el dato NO es
-- decorativo: los servicios médicos veterinarios van con **tarifa 04
-- (4 %)** y el resto con la 08 (13 %). En los archivos bajados,
-- «CONSULTA GENERAL» sale con tarifa 04 y «GROOMING COMPLETO» con la 08.
--
-- Se guarda aparte de la tarifa a propósito: la tarifa es lo que se
-- declara y la marca es POR QUÉ. El día que Hacienda cambie el
-- porcentaje, lo que hay que repasar es el conjunto de los marcados,
-- y sin la marca habría que volver a decidir servicio por servicio.
ALTER TABLE inv_servicios
  ADD COLUMN IF NOT EXISTS es_servicio_medico BOOLEAN;

COMMENT ON COLUMN inv_servicios.es_servicio_medico IS
  'Si es un servicio médico veterinario, que es lo que justifica la tarifa reducida de IVA '
  '(código 04, 4 %) frente al 13 % del resto. NULL = nadie lo declaró todavía. Se guarda '
  'aparte de codigo_tarifa_iva porque la tarifa es lo que se declara y esto es por qué.';

-- ---------------------------------------------------------------------
-- 4. LA AUDITORÍA DE LA CARGA
-- ---------------------------------------------------------------------
--
-- Condición de Miguel: «una tabla con el valor anterior y el nuevo de
-- cada campo cambiado, por corrida, para poder deshacerla completa».
--
-- Una fila por campo y no por producto: lo que se deshace es un campo
-- —«devolvé los precios, dejá los CABYS»— y con una fila por producto
-- habría que abrir un jsonb para saber qué cambió.
CREATE TABLE IF NOT EXISTS mig_catalogo_cambios (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                 DEFERRABLE INITIALLY DEFERRED,
  /* La corrida. Todas las filas de una misma carga comparten este id, que
     es lo que permite deshacer UNA carga y no todas. */
  corrida_id   UUID NOT NULL,
  entidad      VARCHAR(20) NOT NULL CHECK (entidad IN ('producto', 'presentacion', 'servicio')),
  entidad_id   UUID NOT NULL,
  /* Para leer la auditoría sin ir a buscar el nombre a otra tabla. */
  nombre       TEXT NOT NULL,
  campo        VARCHAR(40) NOT NULL,
  valor_antes  TEXT,
  valor_despues TEXT,
  /* 'creado' cuando la fila no existía: el campo viene de la nada. */
  accion       VARCHAR(12) NOT NULL DEFAULT 'actualizado'
                 CHECK (accion IN ('actualizado', 'creado')),
  hecho_por    UUID REFERENCES personas(id) ON DELETE SET NULL
                 DEFERRABLE INITIALLY DEFERRED,
  hecho_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mig_catalogo_cambios_corrida
  ON mig_catalogo_cambios (tenant_id, corrida_id);
CREATE INDEX IF NOT EXISTS idx_mig_catalogo_cambios_entidad
  ON mig_catalogo_cambios (entidad, entidad_id);

ALTER TABLE mig_catalogo_cambios ENABLE ROW LEVEL SECURITY;
ALTER TABLE mig_catalogo_cambios FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mig_catalogo_cambios_tenant ON mig_catalogo_cambios;
CREATE POLICY mig_catalogo_cambios_tenant ON mig_catalogo_cambios
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

COMMENT ON TABLE mig_catalogo_cambios IS
  'Cada campo que una carga de catálogo cambió, con su valor anterior y el nuevo, agrupado por '
  'corrida. Existe para poder deshacer una carga completa: la carga toca precios y códigos '
  'fiscales de 1 400 productos y 470 servicios, y sin el valor anterior no hay vuelta atrás.';

-- ---------------------------------------------------------------------
-- 5. Y RECIÉN AHORA EL RELLENO DE LA UNIDAD
-- ---------------------------------------------------------------------
--
-- VA AL FINAL Y NO JUNTO A SU `ALTER TABLE`, y el motivo lo encontró esta
-- misma migración al correrla: Postgres rechaza un `ALTER TABLE` sobre una
-- tabla que **ya tiene eventos de disparador pendientes** en la misma
-- transacción, y este `UPDATE` los deja —`inv_servicios` tiene claves
-- foráneas diferidas—. El error era «cannot ALTER TABLE "inv_servicios"
-- because it has pending trigger events», y aparecía en el ALTER de
-- `es_servicio_medico`, dos bloques más abajo: no donde estaba la causa.
--
-- Regla, entonces: en una misma migración, **todos los ALTER de una tabla
-- antes que cualquier UPDATE sobre ella**.
UPDATE inv_servicios SET unidad_medida = 'Sp'
 WHERE unidad_medida IS NULL
   AND EXISTS (SELECT 1 FROM fact_cat_unidad_medida WHERE codigo = 'Sp');
