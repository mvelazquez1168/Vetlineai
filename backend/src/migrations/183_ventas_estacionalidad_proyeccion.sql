-- ---------------------------------------------------------------------
-- 183 — VENTAS, ESTACIONALIDAD Y PROYECCIÓN (prompt 13b)
--
-- La única fuente de índices estacionales y de proyecciones para todo el
-- sistema. Hasta hoy la estacionalidad aparecía de paso: el control de
-- las correlaciones del 13 usa el volumen de visitas de la semana, y el
-- 10b —que todavía no existe— iba a traer su propio ajuste. Esta
-- migración pone el modelo para que haya UN cálculo y no tres.
--
-- ---------------------------------------------------------------------
-- DE DÓNDE SALEN LAS VENTAS, Y POR QUÉ NO DE «fact_comprobantes»
-- ---------------------------------------------------------------------
--
-- El diccionario del 12 define «ingresos» sobre `fact_comprobantes`:
-- comprobantes de venta sin IVA menos notas de crédito, por fecha de
-- emisión. Es la definición contable y es la correcta PARA ESE NÚMERO.
--
-- Pero este módulo necesita la venta por LÍNEA DE NEGOCIO, por producto,
-- por servicio, por médico y por HORA, y ninguna de esas cosas existe en
-- el comprobante electrónico: `fact_comprobante_lineas` guarda CABYS,
-- detalle y montos, y nada más. La línea de negocio vive en
-- `vta_cargos.linea_negocio`, que es además de donde el 12 saca su
-- propio corte por línea (`dashboards.ts`).
--
-- Así que la serie sale de `vta_cargos`, CON LAS MISMAS EXCLUSIONES que
-- el 12 usa para su corte por línea:
--
--   · `anulado_en IS NULL` —una devolución deja de ser venta—;
--   · el monto es «cantidad × precio unitario − descuento», sin IVA;
--   · la fecha es `creado_en::date`, el día en que se hizo el cargo.
--
-- LA DIFERENCIA CONTRA «ingresos» DEL 12 NO SE ESCONDE: se mide y se
-- muestra en la pantalla (ver `reconciliacion()` en
-- `estacionalidad/serie.ts`). Las dos cifras no tienen por qué coincidir
-- —un cargo de fin de mes facturado el día 2 del siguiente cae en meses
-- distintos, y lo que se cobró de contado sin comprobante no está en
-- `fact_comprobantes`— y decir «cuadran» cuando no cuadran es peor que
-- mostrar la diferencia con su motivo.
--
-- ---------------------------------------------------------------------
-- QUÉ NO ESTÁ EN EL MODELO, Y POR QUÉ NO SE INVENTA ACÁ
-- ---------------------------------------------------------------------
--
-- EL PROMPT PIDE CORTES «POR SEDE». No hay sedes en este esquema: la
-- migración 017 ya dejó anotado que el soporte multi-sede está fuera de
-- alcance y que un tenant es una clínica. No se agrega una columna
-- `sede_id` que siempre valdría lo mismo: una columna que nunca varía no
-- es un corte, es un adorno que hay que mantener. Cuando exista la
-- sede, se agrega acá y a la serie.
--
-- ANULADO REESCRIBE EL PASADO. Un cargo de enero devuelto en marzo sale
-- de la serie de enero al recalcularla. Es exactamente lo que hace el
-- 12, y mantenerlo igual es la regla de «una sola definición por
-- número». La alternativa —fotografiar la serie y no volver a tocarla—
-- daría un índice estacional construido sobre ventas que la clínica ya
-- no tiene.
-- ---------------------------------------------------------------------

-- =====================================================================
-- 1. LA SERIE DE VENTAS (§1)
-- =====================================================================

-- ---------------------------------------------------------------------
-- EL DETALLE DIARIO.
--
-- NO TIENE LLAVE PRIMARIA, a propósito y como `analisis_uso_linea`: el
-- recálculo borra las filas de la clínica y las vuelve a insertar desde
-- un GROUP BY, que ya garantiza una fila por combinación. Una llave
-- sobre seis columnas, tres de ellas NULL —producto, servicio y médico
-- lo son casi siempre a la vez—, obligaría a centinelas tipo
-- «uuid cero» y a un ON CONFLICT que nadie usa.
--
-- `producto_id` y `servicio_id` guardan el ítem, NO su categoría ni su
-- nombre: eso se resuelve uniendo con `inv_productos` / `inv_servicios`
-- al leer. Guardar la categoría acá sería una copia que diverge el día
-- que alguien reclasifica un producto, y entonces el histórico diría una
-- cosa y el catálogo otra.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vta_serie_dia (
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  dia           DATE NOT NULL,
  linea         VARCHAR(40) NOT NULL,
  producto_id   UUID REFERENCES inv_productos(id) ON DELETE SET NULL
                  DEFERRABLE INITIALLY DEFERRED,
  servicio_id   UUID REFERENCES inv_servicios(id) ON DELETE SET NULL
                  DEFERRABLE INITIALLY DEFERRED,
  medico_id     UUID REFERENCES personas(id) ON DELETE SET NULL
                  DEFERRABLE INITIALLY DEFERRED,
  -- Unidades y dinero SEPARADOS (§5): un aumento de precios no es más
  -- volumen, y mirar solo el monto los confunde.
  unidades      NUMERIC(14,3) NOT NULL DEFAULT 0,
  monto         NUMERIC(14,2) NOT NULL DEFAULT 0,
  costo         NUMERIC(14,2) NOT NULL DEFAULT 0,
  cargos        INTEGER NOT NULL DEFAULT 0,
  -- Cuántos de esos cargos salieron de inventario SIN costo cargado. El
  -- margen de esa fila no es confiable, y el número lo dice en vez de
  -- hacer pasar el ingreso entero por margen.
  sin_costo     INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS vta_serie_dia_dia_idx
  ON vta_serie_dia (tenant_id, dia);
CREATE INDEX IF NOT EXISTS vta_serie_dia_linea_idx
  ON vta_serie_dia (tenant_id, linea, dia);
CREATE INDEX IF NOT EXISTS vta_serie_dia_producto_idx
  ON vta_serie_dia (tenant_id, producto_id, dia) WHERE producto_id IS NOT NULL;

ALTER TABLE vta_serie_dia ENABLE ROW LEVEL SECURITY;
ALTER TABLE vta_serie_dia FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vta_serie_dia_tenant ON vta_serie_dia;
CREATE POLICY vta_serie_dia_tenant ON vta_serie_dia
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- LA SERIE POR HORA, SIN LA DIMENSIÓN DEL ÍTEM.
--
-- El mapa de calor día × hora (§3.2) necesita la hora, y el detalle por
-- producto no: cruzar las dos cosas multiplicaría las filas por doce sin
-- que ninguna pantalla lo pida. Con ocho años de historia, esta tabla
-- son unas 35 000 filas por clínica y la del detalle unas 90 000.
--
-- LA HORA ES LA DE LA ZONA DE LA CLÍNICA, no la del servidor: un cargo
-- de las 19:30 en Costa Rica no es «de las 01:30» porque el contenedor
-- corra en UTC. Se convierte al escribir, usando `tenants.zona_horaria`.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vta_serie_hora (
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  dia           DATE NOT NULL,
  hora          SMALLINT NOT NULL CHECK (hora BETWEEN 0 AND 23),
  linea         VARCHAR(40) NOT NULL,
  monto         NUMERIC(14,2) NOT NULL DEFAULT 0,
  cargos        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, dia, hora, linea)
);

ALTER TABLE vta_serie_hora ENABLE ROW LEVEL SECURITY;
ALTER TABLE vta_serie_hora FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vta_serie_hora_tenant ON vta_serie_hora;
CREATE POLICY vta_serie_hora_tenant ON vta_serie_hora
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- CUÁNDO SE CALCULÓ LA SERIE, DESDE CUÁNDO HAY DATOS Y QUÉ QUEDÓ AFUERA.
--
-- Una fila por clínica. Es lo que la pantalla muestra al pie: «calculado
-- el martes a las 3:00, con datos desde marzo de 2019, 96 meses». Sin
-- esto, un índice estacional es un número sin fecha.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vta_serie_calculo (
  tenant_id       UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  calculado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
  primer_dia      DATE,
  ultimo_dia      DATE,
  meses           INTEGER NOT NULL DEFAULT 0,
  cargos          INTEGER NOT NULL DEFAULT 0,
  monto           NUMERIC(14,2) NOT NULL DEFAULT 0,
  -- La diferencia medida contra «ingresos» del 12, con su motivo. No es
  -- un error: son dos definiciones distintas del mismo período.
  ingresos_12     NUMERIC(14,2),
  diferencia_12   NUMERIC(14,2)
);

ALTER TABLE vta_serie_calculo ENABLE ROW LEVEL SECURITY;
ALTER TABLE vta_serie_calculo FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vta_serie_calculo_tenant ON vta_serie_calculo;
CREATE POLICY vta_serie_calculo_tenant ON vta_serie_calculo
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 2. EL CALENDARIO DE EVENTOS (§3.1)
-- =====================================================================

-- ---------------------------------------------------------------------
-- LOS EVENTOS QUE MUEVEN LA VENTA.
--
-- Dos clases en la misma tabla, distinguidas por `tenant_id`:
--
--   · `tenant_id IS NULL` → semilla de plataforma por país. Es el mismo
--     molde de `exp_catalogos_clinicos`: la plataforma siembra, la
--     clínica agrega lo suyo y nadie copia nada hasta que hace falta.
--   · `tenant_id` con valor → evento propio de esa clínica: una
--     campaña, una remodelación, el cierre por vacaciones.
--
-- POR QUÉ CADA EVENTO LLEVA AÑO Y FECHAS EXPLÍCITAS en vez de una regla:
-- Semana Santa se mueve, las vacaciones escolares las fija el
-- Ministerio cada año, y la época lluviosa de un año seco no es la del
-- siguiente. El código calcula la Pascua para sembrar, pero lo que vale
-- es la fila: así la clínica puede corregirla cuando el calendario real
-- no coincidió con la fórmula.
--
-- `revisar` marca lo sembrado por fórmula, para que la pantalla de
-- Administración pida confirmarlo una vez al año en vez de dar por buena
-- una fecha que nadie miró.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS est_eventos (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  pais          CHAR(2) NOT NULL DEFAULT 'CR',
  clave         VARCHAR(40) NOT NULL,
  nombre        VARCHAR(120) NOT NULL,
  tipo          VARCHAR(20) NOT NULL
                  CHECK (tipo IN ('feriado', 'temporada', 'pago', 'propio')),
  anio          SMALLINT NOT NULL,
  desde         DATE NOT NULL,
  hasta         DATE NOT NULL,
  -- Si la clínica cierra o atiende menos: el efecto no es «más venta».
  cierra        BOOLEAN NOT NULL DEFAULT false,
  revisar       BOOLEAN NOT NULL DEFAULT false,
  nota          TEXT,
  creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (hasta >= desde)
);

-- Una clave por año y por dueño. Dos filas «semana_santa 2027» serían
-- dos efectos sobre las mismas semanas.
CREATE UNIQUE INDEX IF NOT EXISTS est_eventos_plataforma_uq
  ON est_eventos (pais, clave, anio) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS est_eventos_tenant_uq
  ON est_eventos (tenant_id, clave, anio) WHERE tenant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS est_eventos_fechas_idx
  ON est_eventos (desde, hasta);

ALTER TABLE est_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE est_eventos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS est_eventos_tenant ON est_eventos;
-- LA SEMILLA DE PLATAFORMA SE LEE DESDE CUALQUIER CLÍNICA Y NO SE
-- ESCRIBE DESDE NINGUNA: `USING` deja ver las filas sin tenant, y
-- `WITH CHECK` exige que lo que se escriba lleve el tenant propio. Es el
-- mismo criterio que `exp_catalogos_clinicos`.
CREATE POLICY est_eventos_tenant ON est_eventos
  USING (tenant_id IS NULL OR tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 3. LOS CÁLCULOS GUARDADOS (§9)
-- =====================================================================

-- ---------------------------------------------------------------------
-- ÍNDICES ESTACIONALES (§3.2).
--
-- «alcance» dice sobre qué serie se calculó —el total de la clínica, una
-- línea, una categoría o un producto— y «periodicidad» qué eje:
--
--   mes (1..12) · quincena (1..2) · dia_semana (0..6) · hora (0..23)
--   evento (la clave del evento)
--
-- EL ÍNDICE ES UN MULTIPLICADOR respecto de un período promedio: 1,28 es
-- «28 % sobre un mes normal». Guardarlo así y no como porcentaje de
-- diferencia evita el error de signo al aplicarlo en la proyección y en
-- el presupuesto estacionalizado del 10b.
--
-- «confianza» y «n» viajan SIEMPRE con el índice. Un índice de diciembre
-- calculado sobre dos diciembres no es comparable con uno calculado
-- sobre ocho, y la pantalla no puede distinguirlos si el número viene
-- solo. Por debajo de los mínimos de la §5 la fila NO SE ESCRIBE: lo que
-- no existe no se puede mostrar por error.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS est_indices (
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  alcance       VARCHAR(12) NOT NULL
                  CHECK (alcance IN ('total', 'linea', 'categoria', 'producto')),
  -- Vacío para «total»; la línea, la categoría o el id del producto.
  alcance_clave VARCHAR(64) NOT NULL DEFAULT '',
  periodicidad  VARCHAR(12) NOT NULL
                  CHECK (periodicidad IN ('mes', 'quincena', 'dia_semana', 'hora', 'evento')),
  periodo       VARCHAR(40) NOT NULL,
  indice        NUMERIC(8,4) NOT NULL,
  -- Cuántos períodos entraron en el promedio (ocho diciembres = 8).
  n             INTEGER NOT NULL,
  -- Dispersión entre esos períodos: un diciembre que a veces es 1,6 y a
  -- veces 0,9 tiene un índice promedio inútil, y esto lo delata.
  variacion     NUMERIC(8,4),
  confianza     VARCHAR(10) NOT NULL CHECK (confianza IN ('baja', 'media', 'alta')),
  calculado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, alcance, alcance_clave, periodicidad, periodo)
);

ALTER TABLE est_indices ENABLE ROW LEVEL SECURITY;
ALTER TABLE est_indices FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS est_indices_tenant ON est_indices;
CREATE POLICY est_indices_tenant ON est_indices
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- DESCOMPOSICIÓN TENDENCIA + ESTACIONALIDAD + IRREGULAR (§3.3).
--
-- Una fila por mes y por serie. `desestacionalizado` es la métrica que
-- el diccionario del 12 expone para cualquier dashboard: es la venta del
-- mes dividida por su índice, o sea «cuánto habría vendido ese mes si
-- hubiera sido un mes promedio». Es la única forma de contestar «¿crece
-- de verdad o solo tuvo un buen diciembre?».
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS est_descomposicion (
  tenant_id            UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                         DEFERRABLE INITIALLY DEFERRED,
  alcance              VARCHAR(12) NOT NULL
                         CHECK (alcance IN ('total', 'linea', 'categoria', 'producto')),
  alcance_clave        VARCHAR(64) NOT NULL DEFAULT '',
  mes                  DATE NOT NULL,
  observado            NUMERIC(14,2) NOT NULL,
  tendencia            NUMERIC(14,2),
  estacional           NUMERIC(8,4),
  irregular            NUMERIC(14,2),
  desestacionalizado   NUMERIC(14,2),
  calculado_en         TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, alcance, alcance_clave, mes)
);

ALTER TABLE est_descomposicion ENABLE ROW LEVEL SECURITY;
ALTER TABLE est_descomposicion FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS est_descomposicion_tenant ON est_descomposicion;
CREATE POLICY est_descomposicion_tenant ON est_descomposicion
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- QUIEBRES DE NIVEL O DE PATRÓN (§3.3).
--
-- «un producto que perdió su pico estacional porque los clientes lo
-- compran en otro lado». Se detectan y se AVISAN; no se corrigen solos
-- ni se excluyen del cálculo: el que decide qué pasó es quien conoce la
-- clínica.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS est_quiebres (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  alcance       VARCHAR(12) NOT NULL,
  alcance_clave VARCHAR(64) NOT NULL DEFAULT '',
  clase         VARCHAR(12) NOT NULL CHECK (clase IN ('nivel', 'patron')),
  mes           DATE NOT NULL,
  -- Cuánto cambió: un nivel que cae a la mitad es -0,5.
  magnitud      NUMERIC(8,4) NOT NULL,
  lectura       TEXT NOT NULL,
  calculado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS est_quiebres_uq
  ON est_quiebres (tenant_id, alcance, alcance_clave, clase, mes);

ALTER TABLE est_quiebres ENABLE ROW LEVEL SECURITY;
ALTER TABLE est_quiebres FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS est_quiebres_tenant ON est_quiebres;
CREATE POLICY est_quiebres_tenant ON est_quiebres
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- PERÍODOS ATÍPICOS (§5).
--
-- «Por defecto se PROPONEN, no se excluyen solos; la dirección
-- confirma.» De ahí las dos columnas: `propuesto_en` lo escribe el
-- cálculo, `excluido` lo pone una persona. Mientras `excluido` sea
-- falso, el mes entra en todos los cálculos como cualquier otro.
--
-- Es la diferencia entre una herramienta y una que decide por uno: la
-- pandemia de 2020 hay que sacarla, pero el mes flojo de setiembre es
-- información, no un error de medición.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS est_atipicos (
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  mes           DATE NOT NULL,
  -- Cuántas desviaciones robustas se apartó del nivel esperado.
  desvio        NUMERIC(8,4) NOT NULL,
  motivo        TEXT,
  propuesto_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  excluido      BOOLEAN NOT NULL DEFAULT false,
  excluido_por  UUID REFERENCES personas(id) ON DELETE SET NULL
                  DEFERRABLE INITIALLY DEFERRED,
  excluido_en   TIMESTAMPTZ,
  PRIMARY KEY (tenant_id, mes)
);

ALTER TABLE est_atipicos ENABLE ROW LEVEL SECURITY;
ALTER TABLE est_atipicos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS est_atipicos_tenant ON est_atipicos;
CREATE POLICY est_atipicos_tenant ON est_atipicos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 4. LA PROYECCIÓN (§4)
-- =====================================================================

-- ---------------------------------------------------------------------
-- PRONÓSTICOS, SIEMPRE CON RANGO.
--
-- `p50` es lo más probable; `p10`/`p90` son el intervalo del 80 % y
-- `p025`/`p975` el del 95 %. Las cinco columnas son NOT NULL a
-- propósito: NO EXISTE UN PRONÓSTICO SIN RANGO. Si una columna pudiera
-- ser nula, alguna pantalla mostraría «diciembre: ₡8,6 millones» como si
-- fuera un dato, y eso es justo lo que el prompt prohíbe.
--
-- `metodo` y `error_wape` dicen de dónde salió y cuánto se equivocó en
-- la validación hacia atrás. Se guardan con el pronóstico porque es lo
-- que permite contestar «¿cuánto le creo?»: un WAPE del 7 % y uno del
-- 40 % son dos documentos distintos con la misma forma.
--
-- `real` se llena cuando el mes ya pasó, para medir el error de verdad y
-- no solo el de la validación. Es lo que el prompt llama «en los últimos
-- 6 meses la proyección acertó con un error promedio del 7 %».
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS est_pronosticos (
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  alcance        VARCHAR(12) NOT NULL
                   CHECK (alcance IN ('total', 'linea', 'categoria', 'producto')),
  alcance_clave  VARCHAR(64) NOT NULL DEFAULT '',
  -- 'mes' para los 3 a 12 meses; 'semana' para las 4 a 13 semanas que
  -- el flujo proyectado del 10b necesita.
  paso           VARCHAR(8) NOT NULL CHECK (paso IN ('mes', 'semana')),
  periodo        DATE NOT NULL,
  p50            NUMERIC(14,2) NOT NULL,
  p10            NUMERIC(14,2) NOT NULL,
  p90            NUMERIC(14,2) NOT NULL,
  p025           NUMERIC(14,2) NOT NULL,
  p975           NUMERIC(14,2) NOT NULL,
  metodo         VARCHAR(24) NOT NULL,
  error_wape     NUMERIC(8,4),
  -- La versión del código que lo calculó: dos pronósticos del mismo mes
  -- hechos por versiones distintas no son comparables, y sin esta
  -- columna no habría forma de saberlo.
  version        SMALLINT NOT NULL DEFAULT 1,
  calculado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  real_monto     NUMERIC(14,2),
  real_en        TIMESTAMPTZ,
  PRIMARY KEY (tenant_id, alcance, alcance_clave, paso, periodo)
);

ALTER TABLE est_pronosticos ENABLE ROW LEVEL SECURITY;
ALTER TABLE est_pronosticos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS est_pronosticos_tenant ON est_pronosticos;
CREATE POLICY est_pronosticos_tenant ON est_pronosticos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- LA VALIDACIÓN HACIA ATRÁS (§4).
--
-- Una fila por serie y por método candidato, con su error. Es lo que
-- justifica la elección: «se eligió Holt-Winters multiplicativo porque
-- su WAPE fue 7,2 % contra 11,8 % del estacional ingenuo».
--
-- SE GUARDAN TODOS LOS CANDIDATOS, NO SOLO EL GANADOR. Guardar solo el
-- ganador deja la elección sin auditoría: no habría forma de ver que el
-- segundo estaba a dos décimas, ni de notar que el ganador cambia de mes
-- a mes porque ninguno sirve.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS est_backtest (
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  alcance        VARCHAR(12) NOT NULL,
  alcance_clave  VARCHAR(64) NOT NULL DEFAULT '',
  metodo         VARCHAR(24) NOT NULL,
  -- Cuántos orígenes móviles se evaluaron.
  origenes       INTEGER NOT NULL,
  wape           NUMERIC(8,4) NOT NULL,
  mape           NUMERIC(8,4),
  -- Qué proporción de los meses reales cayó dentro del intervalo del
  -- 80 %. Debería ser cerca de 0,8: muy por debajo, el rango es
  -- demasiado angosto y la pantalla promete más precisión de la que hay.
  cobertura80    NUMERIC(6,4),
  elegido        BOOLEAN NOT NULL DEFAULT false,
  calculado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, alcance, alcance_clave, metodo)
);

ALTER TABLE est_backtest ENABLE ROW LEVEL SECURITY;
ALTER TABLE est_backtest FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS est_backtest_tenant ON est_backtest;
CREATE POLICY est_backtest_tenant ON est_backtest
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- SUPUESTOS MANUALES (§4).
--
-- «abrimos los sábados desde marzo», «subimos precios 5 % en enero».
-- Ajustan la proyección, QUEDAN VISIBLES como supuesto y se pueden
-- quitar. El motivo es obligatorio: un ajuste del 15 % sin motivo es
-- indistinguible de un error de tipeo seis meses después.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS est_supuestos (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  alcance        VARCHAR(12) NOT NULL,
  alcance_clave  VARCHAR(64) NOT NULL DEFAULT '',
  desde          DATE NOT NULL,
  hasta          DATE,
  -- Multiplicador: 1,05 es «5 % más». Igual que los índices, para que
  -- aplicarlos sea una multiplicación y no una suma con signo.
  factor         NUMERIC(8,4) NOT NULL CHECK (factor > 0),
  motivo         TEXT NOT NULL,
  creado_por     UUID REFERENCES personas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  activo         BOOLEAN NOT NULL DEFAULT true,
  CHECK (hasta IS NULL OR hasta >= desde)
);

CREATE INDEX IF NOT EXISTS est_supuestos_tenant_idx
  ON est_supuestos (tenant_id, activo, desde);

ALTER TABLE est_supuestos ENABLE ROW LEVEL SECURITY;
ALTER TABLE est_supuestos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS est_supuestos_tenant ON est_supuestos;
CREATE POLICY est_supuestos_tenant ON est_supuestos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 5. LAS POLÍTICAS DE LOS MÍNIMOS (§5)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Los mínimos del prompt, en el catálogo de políticas del 04. Mismo
-- criterio que el 13: el valor por omisión vive en el catálogo y NO se
-- siembra una copia por clínica.
--
-- El mínimo de meses tiene piso 12 y no 1: con menos de un año no hay
-- un «mismo mes del año anterior» contra el que comparar, y un índice
-- mensual calculado sobre una sola observación es esa observación.
-- ---------------------------------------------------------------------
INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES
  (
    'estacionalidad.min_meses',
    'Mínimo de meses de historia para la estacionalidad',
    'Cuántos meses de ventas hacen falta para calcular índices por mes y una proyección estacional. Por debajo, la pantalla dice cuántos meses hay y cuántos faltan, y no muestra índices. Con menos de dos años, el «índice de diciembre» es el diciembre que tocó.',
    'numero',
    '24',
    '12',
    '120',
    'estacionalidad',
    80
  ),
  (
    'estacionalidad.min_semanas_dia',
    'Mínimo de semanas para el índice por día de la semana',
    'Cuántas semanas de ventas hacen falta para decir que los martes son flojos. Con pocas semanas, un martes de feriado alcanza para inventar un patrón.',
    'numero',
    '8',
    '4',
    '104',
    'estacionalidad',
    81
  ),
  (
    'estacionalidad.min_monto_producto',
    'Venta mínima anual para modelar un producto solo',
    'Por debajo de este monto anual, el producto se analiza dentro de su categoría y no por separado. Un producto que se vendió seis veces en el año no tiene estacionalidad: tiene seis ventas.',
    'numero',
    '500000',
    '0',
    '100000000',
    'estacionalidad',
    82
  ),
  (
    'estacionalidad.desvio_atipico',
    'Desvíos para proponer un mes como atípico',
    'Cuántas desviaciones robustas tiene que apartarse un mes del nivel esperado para que el sistema lo PROPONGA como atípico. Proponer no es excluir: el mes sigue contando hasta que alguien lo confirme.',
    'numero',
    '3',
    '2',
    '10',
    'estacionalidad',
    83
  )
ON CONFLICT (clave) DO NOTHING;

-- =====================================================================
-- 6. LOS PERMISOS (§11)
-- =====================================================================

-- ---------------------------------------------------------------------
-- `ventas.analisis_ver` — dirección y contador por omisión.
-- `ventas.proyeccion_ajustar` — solo dirección: un supuesto manual
--   cambia el número que la clínica usa para comprar y para presupuestar.
-- `calendario_eventos.editar` — quién corrige las fechas del año.
--
-- «Dirección» en este esquema es `admin_clinica`: no hay un rol
-- «direccion», y el 04 dejó los ocho roles reales. El contador es
-- `contador`, que ya existe.
-- ---------------------------------------------------------------------
INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
VALUES
  ('ventas.analisis_ver', 'Ver ventas, estacionalidad y proyección', 'admin', true, 57),
  ('ventas.proyeccion_ajustar', 'Ajustar la proyección con supuestos', 'admin', true, 58),
  ('calendario_eventos.editar', 'Editar el calendario de eventos', 'admin', true, 59)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO rol_permisos (rol, permiso)
VALUES
  ('admin_clinica', 'ventas.analisis_ver'),
  ('admin_clinica', 'ventas.proyeccion_ajustar'),
  ('admin_clinica', 'calendario_eventos.editar'),
  ('contador', 'ventas.analisis_ver')
ON CONFLICT DO NOTHING;

-- =====================================================================
-- 7. LA MÉTRICA NUEVA DEL DICCIONARIO (§3.3) — NO VA EN LA BASE
-- =====================================================================
--
-- «Ventas desestacionalizadas» tiene que entrar al diccionario del 12
-- para que cualquier dashboard pueda mostrarla. ACÁ NO SE INSERTA NADA:
-- el diccionario NO es una tabla.
--
-- Lo busqué antes de escribir esta sección —no hay ninguna tabla cuyo
-- nombre contenga «metrica»— y lo confirmé leyendo `diccionario.ts`: el
-- catálogo es un arreglo tipado en código (`METRICAS`), y
-- `docs/metricas/diccionario.md` se genera desde ahí. Es la decisión del
-- 12 y es la correcta: una métrica en una tabla podría existir sin
-- función que la calcule, y una fila sin cálculo es una promesa vacía en
-- una pantalla.
--
-- Así que la métrica se agrega en `metricas/diccionario.ts`, con su
-- `ClaveMetrica`, su definición y su función. Esta nota queda para que la
-- próxima búsqueda de «metricas_catalogo» encuentre por qué no existe.
