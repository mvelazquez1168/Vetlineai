-- ---------------------------------------------------------------------
-- 189 — RESULTADOS, RENTABILIDAD, FLUJO, PRESUPUESTO Y SIMULADOR
--       (prompt 10b)
--
-- La regla de la §8.2 de la guía manda sobre toda esta migración:
-- **finanzas consolida, no recaptura.** Por eso acá NO hay ninguna tabla
-- de ingresos, ni de costos, ni de márgenes: cada cifra sale de donde ya
-- vive —los cargos del 08, los movimientos de inventario del 06, los
-- gastos del 10a, las comisiones liquidadas del 11 y los comprobantes
-- del 09a—. Lo único que se guarda acá es lo que NO se puede derivar:
--
--   1. el CRITERIO con que la clínica reparte sus gastos generales;
--   2. el COSTO POR MINUTO de un rol y de una sala, que nadie factura
--      y por lo tanto no está en ninguna tabla;
--   3. el PRESUPUESTO, que es una decisión y no un hecho;
--   4. los ESCENARIOS guardados del simulador;
--   5. qué alerta de erosión ya miró alguien.
--
-- ---------------------------------------------------------------------
-- UN CHOQUE DE NOMBRES QUE CONVIENE SABER
-- ---------------------------------------------------------------------
--
-- Ya existen `vta_presupuestos` y `vta_presupuesto_lineas`: ésos son los
-- PRESUPUESTOS AL CLIENTE del 08 —la cotización que se le pasa al dueño
-- de la mascota antes de la cirugía—, no el presupuesto anual de la
-- clínica. Son dos cosas distintas con la misma palabra en español, y
-- por eso el presupuesto de gestión se llama `fin_presupuestos`: el
-- prefijo dice de qué módulo es y evita que alguien una las dos tablas
-- creyendo que hablan de lo mismo.
--
-- ---------------------------------------------------------------------
-- LO QUE NO SE CREA, Y POR QUÉ
-- ---------------------------------------------------------------------
--
-- · NINGUNA TABLA DE MÉTRICAS. El diccionario del 12 es un arreglo de
--   código tipado, no una tabla. Las definiciones que agrega el 10b se
--   agregan AHÍ.
-- · NINGUNA TABLA DE EROSIÓN. La alerta se calcula comparando la última
--   compra contra la anterior y contra `inv_precios_historial`, que ya
--   guarda cada cambio de precio con su fecha. Guardar la alerta sería
--   guardar una conclusión que puede quedar vieja.
-- · NINGUNA TABLA DE FLUJO PROYECTADO. La proyección se recalcula: lo
--   contrario es mostrarle a la dueña una proyección de la semana pasada
--   con los datos de la semana pasada.
-- ---------------------------------------------------------------------

-- =====================================================================
-- 1. EL REPARTO DE GASTOS GENERALES (§1)
-- =====================================================================

-- ---------------------------------------------------------------------
-- EL CRITERIO ES UNA DECISIÓN DE LA CLÍNICA, Y SE VE.
--
-- Repartir el alquiler entre las líneas cambia cuál «parece» rentable, y
-- no cambia ni un colón del margen de contribución. Por eso el criterio
-- se guarda, se muestra en la pantalla y el reparto se puede apagar: el
-- estado de resultados tiene que poder leerse sin él.
--
-- UNA FILA POR CLÍNICA. El criterio no es histórico a propósito: si
-- cambia, cambian todos los períodos, porque de lo contrario dos meses
-- del mismo año no serían comparables.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_reparto (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  -- `por_ingresos` es el único que no necesita que nadie cargue nada, y
  -- por eso es el que viene por omisión.
  criterio        VARCHAR(16) NOT NULL DEFAULT 'por_ingresos'
                    CHECK (criterio IN ('por_ingresos', 'por_horas', 'por_metros')),
  activo          BOOLEAN NOT NULL DEFAULT false,
  actualizado_por UUID REFERENCES personas(id) ON DELETE SET NULL
                    DEFERRABLE INITIALLY DEFERRED,
  actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE fin_reparto ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_reparto FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fin_reparto_tenant ON fin_reparto;
CREATE POLICY fin_reparto_tenant ON fin_reparto
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- Los metros de cada línea. Solo hacen falta con el criterio
-- `por_metros`, y la pantalla dice qué líneas faltan antes de dejar
-- elegirlo: un reparto por metros con la mitad de los metros en cero
-- le carga todo el alquiler a tres líneas.
CREATE TABLE IF NOT EXISTS fin_reparto_metros (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  linea_negocio VARCHAR(32) NOT NULL REFERENCES lineas_negocio(codigo)
                  DEFERRABLE INITIALLY DEFERRED,
  metros        NUMERIC(10, 2) NOT NULL CHECK (metros >= 0),
  UNIQUE (tenant_id, linea_negocio)
);
ALTER TABLE fin_reparto_metros ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_reparto_metros FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fin_reparto_metros_tenant ON fin_reparto_metros;
CREATE POLICY fin_reparto_metros_tenant ON fin_reparto_metros
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 2. EL COSTO POR MINUTO DE UN ROL Y DE UNA SALA (§2)
-- =====================================================================

-- ---------------------------------------------------------------------
-- POR QUÉ ESTO NO SE PUEDE DERIVAR.
--
-- El costo de un servicio es sus insumos MÁS el tiempo que ocupó a una
-- persona y a una sala. Los insumos están en `inv_servicio_insumos`. El
-- tiempo no: la clínica paga un salario mensual, no un minuto de
-- quirófano, y nadie asienta «este cirujano costó ₡X en esta cirugía».
-- Por eso el costo por minuto se CONFIGURA, y la pantalla dice que es un
-- supuesto de la clínica y no un hecho medido.
--
-- UNA FILA POR ROL Y UNA POR SALA, CON VIGENCIA. Cuando sube el salario
-- sube el costo por minuto, y los meses anteriores tienen que seguir
-- calculándose con el costo que regía entonces: si no, el margen
-- histórico de una cirugía cambia cada vez que alguien aumenta un
-- sueldo, y la tendencia deja de significar nada.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_costo_minuto (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  ambito         VARCHAR(8) NOT NULL CHECK (ambito IN ('rol', 'sala')),
  -- El código del rol (`roles.codigo`) o el id de la sala, como texto.
  -- No es una FK a dos tablas distintas a propósito: una columna que
  -- apunta a dos tablas según el valor de otra no es una FK, es una
  -- promesa, y la promesa se verifica en el código que escribe.
  clave          VARCHAR(64) NOT NULL,
  costo_minuto   NUMERIC(12, 4) NOT NULL CHECK (costo_minuto >= 0),
  vigente_desde  DATE NOT NULL,
  nota           VARCHAR(200),
  creado_por     UUID REFERENCES personas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, ambito, clave, vigente_desde)
);
ALTER TABLE fin_costo_minuto ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_costo_minuto FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fin_costo_minuto_tenant ON fin_costo_minuto;
CREATE POLICY fin_costo_minuto_tenant ON fin_costo_minuto
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 3. EL PRESUPUESTO (§4)
-- =====================================================================

-- ---------------------------------------------------------------------
-- VARIAS VERSIONES, UNA VIGENTE.
--
-- «El original de enero» y «el revisado de julio» son los dos datos que
-- importan: comparar el real contra el revisado esconde que la clínica
-- bajó la meta a mitad de año. Por eso las versiones no se sobrescriben
-- y el índice parcial garantiza que haya a lo sumo UNA vigente por año.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_presupuestos (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
               DEFERRABLE INITIALLY DEFERRED,
  anio       SMALLINT NOT NULL CHECK (anio BETWEEN 2020 AND 2100),
  nombre     VARCHAR(60) NOT NULL,
  vigente    BOOLEAN NOT NULL DEFAULT false,
  nota       TEXT,
  creado_por UUID REFERENCES personas(id) ON DELETE SET NULL
               DEFERRABLE INITIALLY DEFERRED,
  creado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, anio, nombre)
);
CREATE UNIQUE INDEX IF NOT EXISTS fin_presupuestos_una_vigente
  ON fin_presupuestos (tenant_id, anio) WHERE vigente;
ALTER TABLE fin_presupuestos ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_presupuestos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fin_presupuestos_tenant ON fin_presupuestos;
CREATE POLICY fin_presupuestos_tenant ON fin_presupuestos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- UNA FILA POR MES, LÍNEA Y TIPO.
--
-- `linea_negocio` acepta NULL y eso significa «toda la clínica»: los
-- gastos generales no son de ninguna línea, y forzarlos a una sería
-- exactamente el error que el reparto de la §1 trata con cuidado.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_presupuesto_lineas (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  presupuesto_id  UUID NOT NULL REFERENCES fin_presupuestos(id) ON DELETE CASCADE
                    DEFERRABLE INITIALLY DEFERRED,
  mes             SMALLINT NOT NULL CHECK (mes BETWEEN 1 AND 12),
  linea_negocio   VARCHAR(32) REFERENCES lineas_negocio(codigo)
                    DEFERRABLE INITIALLY DEFERRED,
  tipo            VARCHAR(8) NOT NULL CHECK (tipo IN ('ingreso', 'gasto')),
  monto           NUMERIC(14, 2) NOT NULL CHECK (monto >= 0),
  UNIQUE (presupuesto_id, mes, linea_negocio, tipo)
);
ALTER TABLE fin_presupuesto_lineas ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_presupuesto_lineas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fin_presupuesto_lineas_tenant ON fin_presupuesto_lineas;
CREATE POLICY fin_presupuesto_lineas_tenant ON fin_presupuesto_lineas
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- El UNIQUE de arriba NO alcanza con `linea_negocio` NULL —en Postgres
-- dos NULL no son iguales—, así que la fila «toda la clínica» se podría
-- duplicar. Este índice parcial es el que lo impide de verdad.
CREATE UNIQUE INDEX IF NOT EXISTS fin_presupuesto_lineas_general
  ON fin_presupuesto_lineas (presupuesto_id, mes, tipo)
  WHERE linea_negocio IS NULL;

-- =====================================================================
-- 4. LOS ESCENARIOS DEL SIMULADOR (§7)
-- =====================================================================

-- ---------------------------------------------------------------------
-- SE GUARDA LA PREGUNTA, NO LA RESPUESTA.
--
-- `base` y `palancas` son el escenario; `resultado` se guarda solo para
-- poder mostrar la lista sin recalcular doce escenarios, y la pantalla
-- recalcula al abrir uno. Si se guardara únicamente el resultado, un
-- escenario de marzo mostraría para siempre números de marzo sin decir
-- con qué datos se hicieron.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_escenarios (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                DEFERRABLE INITIALLY DEFERRED,
  nombre      VARCHAR(80) NOT NULL,
  base        JSONB NOT NULL,
  palancas    JSONB NOT NULL DEFAULT '[]'::jsonb,
  supuestos   JSONB NOT NULL DEFAULT '{}'::jsonb,
  resultado   JSONB,
  calculado_en TIMESTAMPTZ,
  creado_por  UUID REFERENCES personas(id) ON DELETE SET NULL
                DEFERRABLE INITIALLY DEFERRED,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, nombre)
);
ALTER TABLE fin_escenarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_escenarios FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fin_escenarios_tenant ON fin_escenarios;
CREATE POLICY fin_escenarios_tenant ON fin_escenarios
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 5. LA EROSIÓN YA MIRADA (§2)
-- =====================================================================

-- ---------------------------------------------------------------------
-- NO SE GUARDA LA ALERTA; SE GUARDA QUE ALGUIEN LA MIRÓ.
--
-- La alerta se recalcula siempre. Lo que se guarda es «vi que este
-- producto subió a ₡X y decidí no mover el precio», con el costo que
-- vio: si después sube otra vez, la alerta vuelve, porque la decisión
-- fue sobre el costo anterior y no sobre éste.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fin_erosion_atendida (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                 DEFERRABLE INITIALLY DEFERRED,
  producto_id  UUID NOT NULL REFERENCES inv_productos(id) ON DELETE CASCADE
                 DEFERRABLE INITIALLY DEFERRED,
  costo_visto  NUMERIC(14, 4) NOT NULL,
  decision     VARCHAR(24) NOT NULL
                 CHECK (decision IN ('no_mover_precio', 'precio_ajustado', 'revisar_despues')),
  nota         VARCHAR(200),
  atendido_por UUID REFERENCES personas(id) ON DELETE SET NULL
                 DEFERRABLE INITIALLY DEFERRED,
  atendido_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, producto_id, costo_visto)
);
ALTER TABLE fin_erosion_atendida ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_erosion_atendida FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fin_erosion_atendida_tenant ON fin_erosion_atendida;
CREATE POLICY fin_erosion_atendida_tenant ON fin_erosion_atendida
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- =====================================================================
-- 6. LOS PERMISOS (§«Permisos» del prompt)
-- =====================================================================

-- ---------------------------------------------------------------------
-- CUATRO PERMISOS, Y NINGUNO POR OMISIÓN FUERA DE DIRECCIÓN.
--
--   * `finanzas.resultados.ver` — el estado de resultados y el IVA del
--     período. El contador lo tiene: es su trabajo.
--   * `finanzas.rentabilidad.ver` — márgenes por línea, por médico, por
--     producto y por cliente. ADEMÁS exige `catalogo.ver_costos`, que es
--     configurable desde el 04: el margen de un producto es su costo, y
--     quien no puede ver costos no puede ver márgenes por la ventana de
--     al lado.
--   * `finanzas.presupuesto.editar` — fijar la meta del año.
--   * `finanzas.simulador.usar` — correr escenarios. No cambia ningún
--     dato, pero muestra costos y márgenes.
-- ---------------------------------------------------------------------
INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
SELECT * FROM (VALUES
  ('finanzas.resultados.ver',    'Ver el estado de resultados y el IVA del período', 'finanzas', false, 84),
  ('finanzas.rentabilidad.ver',  'Ver rentabilidad y márgenes',                      'finanzas', true,  85),
  ('finanzas.presupuesto.editar','Cargar y editar el presupuesto anual',             'finanzas', false, 86),
  ('finanzas.simulador.usar',    'Correr escenarios en el simulador',                'finanzas', true,  87)
) AS v(codigo, nombre, modulo, configurable, orden)
WHERE NOT EXISTS (SELECT 1 FROM permisos p WHERE p.codigo = v.codigo);

INSERT INTO rol_permisos (rol, permiso)
SELECT * FROM (VALUES
  ('admin_clinica', 'finanzas.resultados.ver'),
  ('admin_clinica', 'finanzas.rentabilidad.ver'),
  ('admin_clinica', 'finanzas.presupuesto.editar'),
  ('admin_clinica', 'finanzas.simulador.usar'),
  -- El contador ve resultados e IVA, y nada más: la rentabilidad por
  -- médico no es información que la clínica le entregue a su contador
  -- sin decidirlo.
  ('contador',      'finanzas.resultados.ver')
) AS v(rol, permiso)
WHERE NOT EXISTS (
  SELECT 1 FROM rol_permisos rp WHERE rp.rol = v.rol AND rp.permiso = v.permiso
);

-- =====================================================================
-- 7. LAS POLÍTICAS DEL FLUJO DE CAJA (§3)
-- =====================================================================

INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES
  (
    'flujo.saldo_minimo',
    'Saldo mínimo de caja y bancos',
    'Debajo de cuánto la clínica se considera en riesgo. La proyección marca en rojo la primera semana en que el saldo estimado baja de este monto, que es la única pregunta que importa: cuándo, no cuánto.',
    'numero', '500000', '0', '100000000', 'finanzas', 110
  ),
  (
    'flujo.semanas',
    'Semanas de proyección del flujo',
    'Cuántas semanas hacia adelante proyecta el flujo de caja. Más de trece semanas es adivinar: a esa distancia la venta proyectada pesa más que lo comprometido.',
    'numero', '8', '4', '13', 'finanzas', 111
  ),
  (
    'flujo.semanas_promedio',
    'Semanas de historia para la venta proyectada',
    'Sobre cuántas semanas pasadas se promedia la venta para proyectar la que viene. Ese promedio se ajusta después por el índice estacional de la semana que se proyecta.',
    'numero', '8', '4', '52', 'finanzas', 112
  )
ON CONFLICT (clave) DO NOTHING;
