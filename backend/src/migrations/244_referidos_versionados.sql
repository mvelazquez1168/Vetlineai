-- =====================================================================
-- REFERIDOS VERSIONADOS Y POR LÍNEA DE NEGOCIO — punto 15 de la cola
-- =====================================================================
--
-- ---------------------------------------------------------------------
-- QUÉ PASABA
-- ---------------------------------------------------------------------
--
-- `fid_referidos_config` es UNA fila por clínica (`PRIMARY KEY
-- (tenant_id)`): el programa de referidos se **sobrescribe**. Los
-- beneficios ya otorgados se conservan —viven en `fid_beneficios` con su
-- tipo y su monto—, pero:
--
--   · no se puede saber **con qué promesa entró** un referido que está
--     pendiente: su beneficio todavía no existe, y la configuración que
--     se lo prometió ya se pisó;
--   · no se pueden **comparar** dos programas («año 1: 10 % a ambos»
--     contra «año 2: grooming gratis»), porque del primero no quedó
--     nada.
--
-- ---------------------------------------------------------------------
-- LA FORMA: VERSIONES, Y EL REFERIDO ATADO A LA SUYA
-- ---------------------------------------------------------------------
--
-- Cambiar el programa **cierra** la versión vigente y abre una nueva.
-- Cada referido guarda `version_id` **al registrarse**, y su promesa se
-- lee de ahí: aunque el programa cambie tres veces, el referido que
-- entró en marzo califica por lo que decía marzo.
--
-- `fid_referidos_config` NO SE BORRA. Sigue siendo la fila que la
-- pantalla edita y que el código lee hoy; la versión es su **copia
-- congelada** en el momento del cambio. Dos razones:
--
--   1. la migración no toca el código que ya anda —`configuracion()`,
--      `registrar()`, `calificarYOtorgar()` siguen funcionando igual—;
--   2. si la versión fuera la única fuente, «la configuración vigente»
--      pasaría a ser una consulta con `ORDER BY` y un `LIMIT`, y eso es
--      exactamente el tipo de cosa que un día devuelve la versión
--      equivocada.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. LAS VERSIONES
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fid_programa_versiones (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  /* 1, 2, 3… Para hablar de ellas: «la versión 2 del programa». */
  version        INTEGER NOT NULL,
  nombre         VARCHAR(80),
  vigente_desde  TIMESTAMPTZ NOT NULL DEFAULT now(),
  /* NULL = es la vigente. Al abrir otra, acá se escribe la fecha. */
  vigente_hasta  TIMESTAMPTZ,
  /* Si el programa estaba encendido en esta versión. */
  activo         BOOLEAN NOT NULL DEFAULT false,
  /* La copia congelada de las condiciones. Son las mismas columnas que
     `fid_referidos_config`, y a propósito: lo que se compara entre
     versiones tiene que ser lo mismo que se configuró. */
  beneficio_refiere  JSONB NOT NULL,
  beneficio_referido JSONB NOT NULL,
  monto_minimo       NUMERIC(14, 2),
  dias_para_calificar INTEGER NOT NULL,
  beneficio_vence_dias INTEGER NOT NULL,
  tope_anual         INTEGER NOT NULL,
  rechazar_mismo_contacto BOOLEAN NOT NULL,
  texto_para_compartir TEXT,
  creado_por     UUID REFERENCES personas(id) ON DELETE SET NULL
                   DEFERRABLE INITIALLY DEFERRED,
  creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, version)
);

-- UNA SOLA VERSIÓN VIGENTE POR CLÍNICA, impuesto por la base y no por el
-- código: con dos vigentes, «la promesa de hoy» sería ambigua y el
-- referido que entra ahora quedaría atado a cualquiera de las dos.
CREATE UNIQUE INDEX IF NOT EXISTS fid_programa_una_vigente
  ON fid_programa_versiones (tenant_id) WHERE vigente_hasta IS NULL;

ALTER TABLE fid_programa_versiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_programa_versiones FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_programa_versiones_tenant ON fid_programa_versiones;
-- LECTURA SIN ALCANCE PARA LA PÁGINA PÚBLICA, igual que
-- `fid_codigos_referido`: el enlace del referido se abre sin sesión y
-- tiene que poder decir qué promete el programa.
CREATE POLICY fid_programa_versiones_tenant ON fid_programa_versiones
  USING (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)::uuid
  )
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 2. LAS REGLAS POR LÍNEA DE NEGOCIO
-- ---------------------------------------------------------------------
--
-- «Grooming → un grooming gratis; clínica → descuento». La regla con
-- `linea_negocio` NULL es la **por defecto** de esa versión, que es la
-- que se aplica cuando la línea de la primera compra no tiene regla
-- propia.
--
-- `NULLS NOT DISTINCT` en el UNIQUE: sin eso, Postgres permitiría dos
-- reglas por defecto para el mismo rol —dos filas con NULL no chocan— y
-- el programa tendría dos promesas por defecto.
CREATE TABLE IF NOT EXISTS fid_programa_reglas (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  version_id    UUID NOT NULL REFERENCES fid_programa_versiones(id) ON DELETE CASCADE
                  DEFERRABLE INITIALLY DEFERRED,
  /* NULL = la regla por defecto de esta versión. */
  linea_negocio VARCHAR(32) REFERENCES lineas_negocio(codigo)
                  DEFERRABLE INITIALLY DEFERRED,
  /* A quién: los dos tienen su regla, y pueden ser distintas. */
  rol           VARCHAR(16) NOT NULL CHECK (rol IN ('refiere', 'referido')),
  /* El beneficio completo. Los tipos y sus campos están en
     `fidelizacion/beneficioDeReferido.ts`, que es el único lugar que lo
     valida — un CHECK sobre JSONB se escribiría dos veces. */
  beneficio     JSONB NOT NULL,
  creado_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (version_id, linea_negocio, rol)
);

ALTER TABLE fid_programa_reglas ENABLE ROW LEVEL SECURITY;
ALTER TABLE fid_programa_reglas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS fid_programa_reglas_tenant ON fid_programa_reglas;
CREATE POLICY fid_programa_reglas_tenant ON fid_programa_reglas
  USING (
    current_setting('app.tenant_id', true) IS NULL
    OR current_setting('app.tenant_id', true) = ''
    OR tenant_id = current_setting('app.tenant_id', true)::uuid
  )
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- ---------------------------------------------------------------------
-- 3. EL REFERIDO Y EL BENEFICIO, ATADOS A SU VERSIÓN
-- ---------------------------------------------------------------------
ALTER TABLE fid_referidos
  ADD COLUMN IF NOT EXISTS version_id UUID REFERENCES fid_programa_versiones(id)
    ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE fid_beneficios
  ADD COLUMN IF NOT EXISTS version_id UUID REFERENCES fid_programa_versiones(id)
    ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  /*
   * EL BENEFICIO COMPLETO, tal como lo prometió la regla.
   *
   * Las columnas sueltas (`tipo`, `monto`, `porcentaje`, `servicio_id`)
   * se quedan: las lee la caja y las muestra la pantalla. Lo que no
   * cabía en ellas son los límites del punto 15 —tope en colones,
   * protección de margen, a qué aplica y qué excluye, valor máximo,
   * unidades— y eso vive acá, con la forma que valida
   * `beneficioDeReferido.ts`.
   *
   * NULL en los beneficios ya otorgados: la caja los sigue aplicando
   * como siempre. Un beneficio viejo no gana límites nuevos
   * retroactivamente, que es justamente la regla de este prompt.
   */
  ADD COLUMN IF NOT EXISTS detalle JSONB,
  /*
   * QUÉ LÍNEA DE NEGOCIO LO DISPARÓ. `fid_beneficios.linea_negocio` ya
   * existía pero significa otra cosa —a qué línea aplica el beneficio—,
   * así que la línea que lo *motivó* necesita su propia columna. Dos
   * cosas distintas en una columna es el defecto, no el ahorro.
   */
  ADD COLUMN IF NOT EXISTS linea_origen VARCHAR(32)
    REFERENCES lineas_negocio(codigo) DEFERRABLE INITIALLY DEFERRED,
  /*
   * QUIÉN LO PAGA. Hoy siempre la clínica. El producto gratis aportado
   * por un patrocinador lo define el 17b, que se construye en la rama de
   * la app del cliente: esta columna existe para que el tablero pueda
   * separar los dos desde el primer día, y para que al unir esa rama no
   * haya que migrar los beneficios ya otorgados.
   */
  ADD COLUMN IF NOT EXISTS aportado_por VARCHAR(16) NOT NULL DEFAULT 'clinica'
    CHECK (aportado_por IN ('clinica', 'patrocinador')),
  /*
   * CUÁNTO LE COSTÓ A LA CLÍNICA. Se escribe al APLICARLO, no al
   * prometerlo: el costo de un beneficio es lo que se descontó de
   * verdad, y un beneficio que vence no costó nada.
   */
  ADD COLUMN IF NOT EXISTS costo NUMERIC(14, 2);

ALTER TABLE fid_beneficios DROP CONSTRAINT IF EXISTS fid_beneficios_tipo_check;
ALTER TABLE fid_beneficios
  ADD CONSTRAINT fid_beneficios_tipo_check CHECK (tipo IN (
    'credito', 'descuento', 'servicio_gratis', 'sesion_extra', 'producto_gratis'
  ));

CREATE INDEX IF NOT EXISTS fid_beneficios_por_version
  ON fid_beneficios (tenant_id, version_id);
CREATE INDEX IF NOT EXISTS fid_referidos_por_version
  ON fid_referidos (tenant_id, version_id);

-- El producto del beneficio «producto gratis»: del inventario, no texto.
ALTER TABLE fid_beneficios
  ADD COLUMN IF NOT EXISTS producto_id UUID REFERENCES inv_productos(id)
    ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN IF NOT EXISTS unidades NUMERIC(14, 4);

-- ---------------------------------------------------------------------
-- 4. LA MIGRACIÓN DE LO QUE YA HAY: TODO PASA A LA VERSIÓN 1
-- ---------------------------------------------------------------------
--
-- Cada clínica que tenga configuración de referidos —encendida o no—
-- recibe su versión 1 con esas mismas condiciones, vigente desde cuando
-- se configuró. Y los referidos y beneficios que ya existen quedan
-- atados a ella: así nada queda sin versión, que es la forma en que el
-- tablero por versión podría mentir.
INSERT INTO fid_programa_versiones (
  tenant_id, version, nombre, vigente_desde, activo,
  beneficio_refiere, beneficio_referido, monto_minimo, dias_para_calificar,
  beneficio_vence_dias, tope_anual, rechazar_mismo_contacto, texto_para_compartir,
  creado_por, creado_en
)
SELECT c.tenant_id, 1, 'Versión 1', c.actualizado_en, c.activo,
       c.beneficio_refiere, c.beneficio_referido, c.monto_minimo, c.dias_para_calificar,
       c.beneficio_vence_dias, c.tope_anual, c.rechazar_mismo_contacto, c.texto_para_compartir,
       c.actualizado_por, c.actualizado_en
  FROM fid_referidos_config c
 WHERE NOT EXISTS (
   SELECT 1 FROM fid_programa_versiones v WHERE v.tenant_id = c.tenant_id
 );

-- LAS REGLAS POR DEFECTO DE LA VERSIÓN 1 son los dos beneficios que la
-- clínica ya tenía. Sin esto, la versión 1 tendría condiciones pero
-- ninguna regla, y la resolución por línea caería en el camino de
-- compatibilidad en vez de en una regla de verdad.
INSERT INTO fid_programa_reglas (tenant_id, version_id, linea_negocio, rol, beneficio)
SELECT v.tenant_id, v.id, NULL, 'refiere', v.beneficio_refiere
  FROM fid_programa_versiones v
 WHERE v.version = 1
   AND NOT EXISTS (
     SELECT 1 FROM fid_programa_reglas r
      WHERE r.version_id = v.id AND r.rol = 'refiere' AND r.linea_negocio IS NULL
   );

INSERT INTO fid_programa_reglas (tenant_id, version_id, linea_negocio, rol, beneficio)
SELECT v.tenant_id, v.id, NULL, 'referido', v.beneficio_referido
  FROM fid_programa_versiones v
 WHERE v.version = 1
   AND NOT EXISTS (
     SELECT 1 FROM fid_programa_reglas r
      WHERE r.version_id = v.id AND r.rol = 'referido' AND r.linea_negocio IS NULL
   );

UPDATE fid_referidos r
   SET version_id = v.id
  FROM fid_programa_versiones v
 WHERE v.tenant_id = r.tenant_id AND v.version = 1 AND r.version_id IS NULL;

UPDATE fid_beneficios b
   SET version_id = v.id
  FROM fid_programa_versiones v
 WHERE v.tenant_id = b.tenant_id AND v.version = 1 AND b.version_id IS NULL;
