-- ---------------------------------------------------------------------
-- 182 — LA BASE DEL ANÁLISIS: USO DE LÍNEAS POR CLIENTE (prompt 13, §1)
--
-- UNA SOLA FUENTE PARA LAS TRES MIRADAS —afinidad, gasto posterior y
-- correlación temporal—: por cada cliente, línea de negocio y día,
-- cuánto gastó. Sin esto, cada mirada escribiría su propia versión de
-- «cuánto gastó este cliente en grooming», y tres versiones del mismo
-- número terminan dando tres respuestas.
--
-- ES UNA TABLA MATERIALIZADA Y NO UNA VISTA, por dos motivos medidos
-- sobre lo que estas consultas hacen:
--
--   · la afinidad cruza cada par de líneas contra cada cliente, y con
--     10 líneas son 90 pares sobre el total de clientes. Recalcularlo en
--     cada carga de pantalla es volver a leer `vta_cargos` noventa
--     veces;
--   · el prompt pide que cada resultado muestre su FECHA DE CÁLCULO, y
--     una vista no tiene fecha de cálculo: se calcula siempre ahora.
--     Decir «calculado el martes» es parte de lo que hace honesto un
--     número de una sola clínica.
--
-- EL CLIENTE ES EL CANÓNICO. `propietarios.unificado_hacia_id` (anexo
-- B1) encadena los duplicados fusionados, y acá se resuelve la cadena
-- entera: si no, un cliente unificado contaría dos veces y la afinidad
-- lo vería como dos personas que usaron una línea cada una.
--
-- LAS VENTAS ANÓNIMAS NO ENTRAN —no tienen cliente al que atribuirlas—
-- pero SE CUENTAN aparte, en `analisis_calculos`. Un total que excluye
-- el 30 % de las ventas sin decirlo es un total falso.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS analisis_uso_linea (
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  -- El cliente CANÓNICO, no el de la fila del cargo.
  cliente_id    UUID NOT NULL REFERENCES propietarios(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  linea         VARCHAR(40) NOT NULL,
  dia           DATE NOT NULL,
  -- Sin IVA: es el criterio del diccionario del 12, y acá se respeta en
  -- vez de inventar otro. `vta_cargos.precio_unitario` ya es sin IVA.
  monto         NUMERIC(14,2) NOT NULL,
  cargos        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, cliente_id, linea, dia)
);

CREATE INDEX IF NOT EXISTS analisis_uso_linea_linea_idx
  ON analisis_uso_linea (tenant_id, linea, dia);
CREATE INDEX IF NOT EXISTS analisis_uso_linea_cliente_idx
  ON analisis_uso_linea (tenant_id, cliente_id, dia);

ALTER TABLE analisis_uso_linea ENABLE ROW LEVEL SECURITY;
ALTER TABLE analisis_uso_linea FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS analisis_uso_linea_tenant ON analisis_uso_linea;
CREATE POLICY analisis_uso_linea_tenant ON analisis_uso_linea
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- CUÁNDO SE CALCULÓ, Y QUÉ QUEDÓ AFUERA
--
-- El prompt lo pide en dos lugares: «cada resultado muestra la fecha de
-- cálculo» y «la pantalla dice cuántas ventas anónimas fueron y cuánto
-- sumaron». Las dos cosas son del cálculo, no de un resultado, así que
-- viven en una fila por clínica.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS analisis_calculos (
  tenant_id          UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE
                       DEFERRABLE INITIALLY DEFERRED,
  calculado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
  /** Hasta qué día llegan los datos cargados. */
  hasta_dia          DATE,
  clientes           INTEGER NOT NULL DEFAULT 0,
  cargos             INTEGER NOT NULL DEFAULT 0,
  /** Las ventas sin cliente, que no entran en el análisis. */
  anonimos_cargos    INTEGER NOT NULL DEFAULT 0,
  anonimos_monto     NUMERIC(14,2) NOT NULL DEFAULT 0
);

ALTER TABLE analisis_calculos ENABLE ROW LEVEL SECURITY;
ALTER TABLE analisis_calculos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS analisis_calculos_tenant ON analisis_calculos;
CREATE POLICY analisis_calculos_tenant ON analisis_calculos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- EL ARRASTRE MEDIDO ENTRE LÍNEAS (prompt 13, §3)
--
-- Lo que el simulador del 10b y el asesor del 16 pueden aplicar COMO
-- SUPUESTO. Se guarda con todo lo que hace falta para discutirlo
-- —valor, intervalo, n de los dos grupos, ventana, método y fecha—,
-- porque un número de arrastre sin su n es una opinión con decimales.
--
-- NO SE GUARDA SI NO HAY EVIDENCIA SUFICIENTE. La política del mínimo
-- vive en el 04; acá solo se escribe lo que la pasó.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS analisis_arrastre (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  linea_origen   VARCHAR(40) NOT NULL,
  linea_destino  VARCHAR(40) NOT NULL,
  ventana_dias   SMALLINT NOT NULL,
  /** La diferencia de gasto promedio, en la moneda de la clínica. */
  diferencia     NUMERIC(14,2) NOT NULL,
  ic_bajo        NUMERIC(14,2),
  ic_alto        NUMERIC(14,2),
  n_expuestos    INTEGER NOT NULL,
  n_comparables  INTEGER NOT NULL,
  /** `debil` | `moderada` | `fuerte`, con el criterio del código. */
  evidencia      VARCHAR(12) NOT NULL,
  metodo         TEXT NOT NULL,
  periodo_desde  DATE NOT NULL,
  periodo_hasta  DATE NOT NULL,
  calculado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, linea_origen, linea_destino, ventana_dias)
);

ALTER TABLE analisis_arrastre ENABLE ROW LEVEL SECURITY;
ALTER TABLE analisis_arrastre FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS analisis_arrastre_tenant ON analisis_arrastre;
CREATE POLICY analisis_arrastre_tenant ON analisis_arrastre
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- LA POLÍTICA DEL MÍNIMO (prompt 13, §6) — configurable, del 04.
--
-- «Por debajo del mínimo se muestra DATOS INSUFICIENTES y qué haría
-- falta. No se muestra un número.» Los valores por defecto son los del
-- prompt: 30 clientes o 12 semanas.
--
-- VAN AL CATÁLOGO DE POLÍTICAS, que es el mecanismo que el 04 construyó
-- para esto: `politicas` declara qué políticas existen —con su tipo, su
-- valor por omisión y sus topes— y `tenant_politicas` guarda el valor
-- que cada clínica eligió. Registrándolas acá se vuelven editables
-- desde la pantalla de políticas sin escribir una línea de pantalla, y
-- el valor por omisión vive en un solo lugar.
--
-- NO se siembra una fila por clínica en `tenant_politicas`: el catálogo
-- ya trae el valor por omisión, y sembrar una copia por clínica crearía
-- dos lugares donde vive el mismo default —el día que cambie, cambiaría
-- en uno—.
--
-- El tipo es `numero` y no `dias`: son clientes y semanas. Y llevan
-- mínimo, porque un mínimo de 1 cliente convierte la pantalla en un
-- generador de coincidencias.
-- ---------------------------------------------------------------------
INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES
  (
    'analisis.min_clientes',
    'Mínimo de clientes para mostrar un análisis',
    'Cuántos clientes hacen falta para que una afinidad o un gasto asociado se muestre con un número. Por debajo, la pantalla dice «datos insuficientes» y cuántos faltan. Con pocos clientes, cualquier porcentaje parece una tendencia.',
    'numero',
    '30',
    '10',
    '500',
    'analisis',
    70
  ),
  (
    'analisis.min_semanas',
    'Mínimo de semanas para una correlación',
    'Cuántas semanas de historia hacen falta para calcular una correlación entre dos líneas de negocio. Con pocas semanas, dos series cualesquiera se parecen.',
    'numero',
    '12',
    '8',
    '104',
    'analisis',
    71
  )
ON CONFLICT (clave) DO NOTHING;

-- ---------------------------------------------------------------------
-- EL PERMISO (prompt 13, §7): `analisis.ver`, solo administrador.
-- ---------------------------------------------------------------------
INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
VALUES ('analisis.ver', 'Ver análisis y correlaciones', 'admin', true, 56)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO rol_permisos (rol, permiso)
VALUES ('admin_clinica', 'analisis.ver')
ON CONFLICT DO NOTHING;
