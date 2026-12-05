-- =====================================================================
-- 245 — BANNERS DE LA APP DEL CLIENTE (prompt 17)
--
-- ---------------------------------------------------------------------
-- QUÉ SE REUSA, Y POR ESO NO ESTÁ ACÁ
-- ---------------------------------------------------------------------
--
--   · el MÓDULO `app_cliente` ya existe (migración 249). El prompt 17
--     decía que lo creaba él; cuando se escribió, la fase 1 de la app
--     todavía no existía. Se usa el que hay;
--   · la SEGMENTACIÓN por segmento guardado es `crm_segmentos` y su
--     compilador de reglas (`crm/segmentos.ts`). Acá solo se guarda a
--     cuál apunta el banner;
--   · el CÓDIGO DE REFERIDO de cada cliente es `fid_codigos_referido`
--     (migración 191) y su página pública ya existe. Un banner
--     compartible no inventa ningún código: usa el que el cliente ya
--     tiene;
--   · las INICIATIVAS son las del asesor (`iniciativas`, migración
--     190). «Crear iniciativa con estos clientes» llama a la misma
--     función que ya usa el CRM.
--
-- ---------------------------------------------------------------------
-- LO QUE SÍ SE CREA, Y POR QUÉ ASÍ
-- ---------------------------------------------------------------------
--
-- UNA TABLA PARA EL BANNER, con el destino adentro y no en una tabla
-- aparte. Los cuatro tipos de destino son excluyentes —o es un texto, o
-- un PDF, o una URL, o una acción— y una tabla hija por tipo haría
-- cuatro joins para dibujar una tarjeta. El CHECK `destino_coherente`
-- es el que impide que un banner diga «PDF» sin PDF.
--
-- UNA TABLA PARA LOS EVENTOS, y nada de contadores desnormalizados. Un
-- `vistas` en `app_banners` que alguien olvide incrementar es un número
-- que miente; contar filas es exacto y, con los índices de abajo,
-- barato para el tamaño de una clínica.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. EL BANNER
--
-- EL ESTADO NO SE GUARDA: SE CALCULA. `borrador`, `programado`,
-- `activo` y `finalizado` salen de las fechas, y `pausado` de un
-- booleano. Guardar el estado obligaría a un trabajo que lo mueva a
-- medianoche y a vivir con la ventana en que la base dice «programado»
-- de un banner que ya empezó.
--
-- Lo único que se guarda es lo que una fecha no puede deducir:
-- `publicado` (salió de borrador) y `pausado`.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_banners (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
              DEFERRABLE INITIALLY DEFERRED,

  titulo      VARCHAR(40) NOT NULL CHECK (btrim(titulo) <> ''),
  texto_corto VARCHAR(80),
  etiqueta    VARCHAR(30),
  boton       VARCHAR(30) NOT NULL DEFAULT 'Ver más',

  /* El diseño: una imagen subida o la plantilla de color de la marca.
     `imagen_clave` es la clave en el almacenamiento, no una URL: la URL
     la arma quien sirve, y así mudarse de bucket no toca ninguna fila. */
  imagen_clave VARCHAR(300),
  /* Cuando no hay imagen, el ícono de la plantilla. */
  icono        VARCHAR(30),

  /* ------------------------------------------------------------------
     EL DESTINO. Un tipo y los campos de ese tipo.
     ------------------------------------------------------------------ */
  destino_tipo VARCHAR(20) NOT NULL
    CHECK (destino_tipo IN ('contenido', 'pdf', 'url', 'accion')),
  /* tipo `contenido` */
  contenido_titulo VARCHAR(120),
  contenido_cuerpo TEXT,
  contenido_imagen_clave VARCHAR(300),
  /* tipo `pdf` */
  pdf_clave  VARCHAR(300),
  pdf_nombre VARCHAR(160),
  /* tipo `url` — solo https, lo impone el CHECK */
  url_externa VARCHAR(500) CHECK (url_externa IS NULL OR url_externa LIKE 'https://%'),
  /* tipo `accion`, y también el botón final de `contenido` y `pdf` */
  accion       VARCHAR(30)
    CHECK (accion IS NULL OR accion IN ('reservar', 'paquete', 'invitar', 'comparte_y_gana')),
  accion_ref   UUID,

  /* ------------------------------------------------------------------
     CUÁNDO Y DÓNDE
     ------------------------------------------------------------------ */
  desde TIMESTAMPTZ NOT NULL,
  hasta TIMESTAMPTZ NOT NULL,
  CONSTRAINT banner_fin_posterior CHECK (hasta > desde),

  en_inicio      BOOLEAN NOT NULL DEFAULT true,
  en_promociones BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT banner_en_alguna_parte CHECK (en_inicio OR en_promociones),
  orden SMALLINT NOT NULL DEFAULT 100,

  /* ------------------------------------------------------------------
     A QUIÉN
     ------------------------------------------------------------------
     Cuatro formas, excluyentes. `todos` es lo que vale cuando no se
     elige nada: un banner sin público no se le muestra a nadie, y eso
     sería un banner invisible sin decirlo. */
  publico VARCHAR(20) NOT NULL DEFAULT 'todos'
    CHECK (publico IN ('todos', 'especie', 'edad', 'nuevos', 'segmento')),
  especie       VARCHAR(40),
  edad_min_anios SMALLINT CHECK (edad_min_anios IS NULL OR edad_min_anios >= 0),
  edad_max_anios SMALLINT CHECK (edad_max_anios IS NULL OR edad_max_anios >= 0),
  nuevos_dias   SMALLINT CHECK (nuevos_dias IS NULL OR nuevos_dias BETWEEN 1 AND 3650),
  segmento_id   UUID REFERENCES crm_segmentos(id) ON DELETE SET NULL
                  DEFERRABLE INITIALLY DEFERRED,

  compartible BOOLEAN NOT NULL DEFAULT false,

  /* ------------------------------------------------------------------
     LA CONVERSIÓN
     ------------------------------------------------------------------
     Qué cuenta como «funcionó». Si el destino es una acción de
     reservar, sale de ahí; si no, la clínica lo elige. Sin esto, la
     métrica de conversión no tiene qué medir y la pantalla lo dice en
     vez de mostrar un cero que parece un fracaso. */
  conversion_servicio_id UUID REFERENCES inv_servicios(id) ON DELETE SET NULL
                           DEFERRABLE INITIALLY DEFERRED,
  conversion_dias SMALLINT NOT NULL DEFAULT 7
    CHECK (conversion_dias BETWEEN 1 AND 90),

  publicado BOOLEAN NOT NULL DEFAULT false,
  pausado   BOOLEAN NOT NULL DEFAULT false,

  creado_por UUID REFERENCES personas(id) ON DELETE SET NULL
               DEFERRABLE INITIALLY DEFERRED,
  creado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(),

  /* CADA TIPO DE DESTINO CON LO SUYO. Un banner que dice «PDF» sin PDF
     es un botón que no hace nada, y el cliente se queda mirando. */
  CONSTRAINT destino_coherente CHECK (
    (destino_tipo = 'contenido' AND contenido_cuerpo IS NOT NULL
       AND btrim(contenido_cuerpo) <> '')
 OR (destino_tipo = 'pdf' AND pdf_clave IS NOT NULL)
 OR (destino_tipo = 'url' AND url_externa IS NOT NULL)
 OR (destino_tipo = 'accion' AND accion IS NOT NULL)
  ),
  /* Y CADA PÚBLICO CON SU DATO. */
  CONSTRAINT publico_coherente CHECK (
    (publico = 'todos')
 OR (publico = 'especie' AND especie IS NOT NULL)
 OR (publico = 'edad' AND (edad_min_anios IS NOT NULL OR edad_max_anios IS NOT NULL))
 OR (publico = 'nuevos' AND nuevos_dias IS NOT NULL)
 OR (publico = 'segmento' AND segmento_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_banners_vigentes
  ON app_banners (tenant_id, desde, hasta) WHERE publicado AND NOT pausado;

COMMENT ON TABLE app_banners IS
  'Promociones que la clínica publica en la app del cliente (prompt 17). El estado no se guarda: sale de las fechas y de `pausado`.';
COMMENT ON COLUMN app_banners.imagen_clave IS
  'La clave en el almacenamiento, no una URL: la URL la arma quien sirve.';
COMMENT ON COLUMN app_banners.conversion_servicio_id IS
  'Qué venta cuenta como conversión de este banner. Sin esto la métrica no tiene qué medir, y la pantalla lo dice en vez de mostrar un cero.';

ALTER TABLE app_banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_banners FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_aislado ON app_banners;
CREATE POLICY tenant_aislado ON app_banners
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);


-- ---------------------------------------------------------------------
-- 2. LOS EVENTOS
--
-- SIEMPRE A NOMBRE DEL CLIENTE, salvo `visita_enlace`: esa la genera
-- quien abre el enlace compartido, que **no es cliente de la clínica**
-- —todavía—. De esa visita se guarda lo mínimo que sirve para contarla
-- sin saber quién es: de dónde vino (Instagram, WhatsApp…) y una huella
-- anónima para no contar diez veces a la misma persona.
--
-- `es_prueba` separa lo que genera «Ver como cliente» de lo real. No se
-- guarda en otra tabla: son los mismos eventos y la diferencia es una
-- columna; con dos tablas, cada consulta de métricas tendría que
-- acordarse de mirar solo una.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_banner_eventos (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE
              DEFERRABLE INITIALLY DEFERRED,
  banner_id UUID NOT NULL REFERENCES app_banners(id) ON DELETE CASCADE
              DEFERRABLE INITIALLY DEFERRED,
  /* Nulo SOLO en `visita_enlace`: lo impone el CHECK de abajo. */
  propietario_id UUID REFERENCES propietarios(id) ON DELETE CASCADE
                   DEFERRABLE INITIALLY DEFERRED,
  tipo VARCHAR(20) NOT NULL
    CHECK (tipo IN ('vista', 'clic', 'contenido_abierto', 'compartido', 'visita_enlace')),
  ubicacion VARCHAR(20) CHECK (ubicacion IS NULL OR ubicacion IN ('inicio', 'promociones')),
  /* La sesión de la app, para deduplicar vistas. */
  sesion_id UUID REFERENCES app_cli_sesiones(id) ON DELETE SET NULL
              DEFERRABLE INITIALLY DEFERRED,
  /* Solo en `visita_enlace`. */
  origen    VARCHAR(20),
  visitante VARCHAR(64),
  es_prueba BOOLEAN NOT NULL DEFAULT false,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT evento_con_cliente CHECK (
    tipo = 'visita_enlace' OR propietario_id IS NOT NULL
  )
);

-- UNA VISTA POR CLIENTE, BANNER Y SESIÓN. El índice único es lo que lo
-- impone: hacerlo en la aplicación sería una comprobación que algún día
-- corre dos veces a la vez y mete dos filas.
CREATE UNIQUE INDEX IF NOT EXISTS app_banner_una_vista_por_sesion
  ON app_banner_eventos (banner_id, propietario_id, sesion_id)
  WHERE tipo = 'vista';

CREATE INDEX IF NOT EXISTS idx_banner_eventos_metricas
  ON app_banner_eventos (banner_id, tipo) WHERE NOT es_prueba;
CREATE INDEX IF NOT EXISTS idx_banner_eventos_cliente
  ON app_banner_eventos (propietario_id, creado_en);

COMMENT ON COLUMN app_banner_eventos.visitante IS
  'Huella anónima de quien abrió un enlace compartido: un hash, nunca un dato personal. Sirve para no contar diez veces a la misma persona.';
COMMENT ON COLUMN app_banner_eventos.es_prueba IS
  'Lo generó «Ver como cliente». No cuenta en ninguna métrica.';

ALTER TABLE app_banner_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_banner_eventos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_aislado ON app_banner_eventos;
CREATE POLICY tenant_aislado ON app_banner_eventos
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);


-- ---------------------------------------------------------------------
-- 3. EL PERMISO
--
-- Uno nuevo y no `clinica.configurar`: publicar una promoción es
-- trabajo comercial y configurar la clínica es otra cosa. Quien lleva
-- el mercadeo tiene que poder publicar sin ser administrador.
--
-- Y SE LE DA A QUIEN YA PUEDE CREAR CAMPAÑAS, no a una lista escrita a
-- mano: publicar una promoción en la app y mandar una campaña son la
-- misma decisión comercial, y una lista copiada se desactualiza el día
-- que la clínica cambie quién hace mercadeo. Hoy eso es solo
-- `admin_clinica`; el día que haya un rol de mercadeo, lo hereda sin
-- tocar nada.
-- ---------------------------------------------------------------------
INSERT INTO permisos (codigo, nombre, modulo, configurable, orden)
VALUES ('app_cliente.banners', 'Publicar promociones en la app del cliente', 'crm', true, 60)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO rol_permisos (rol, permiso)
SELECT rp.rol, 'app_cliente.banners'
  FROM rol_permisos rp
 WHERE rp.permiso = 'crm.campanas.crear'
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- EL EVENTO EN LA FICHA DEL CLIENTE
-- ---------------------------------------------------------------------
--
-- El prompt pide que el nombre de quien tocó un banner abra su ficha
-- del CRM «donde también aparece el evento». Esa línea de tiempo la
-- arma `crm_tipos_evento`, y ese catálogo y la unión `TipoInteraccion`
-- de `crm/interacciones.ts` son el MISMO dato en dos lugares: se tocan
-- juntos, en el mismo cambio, como ya dicen las migraciones 236, 239 y
-- 243.
--
-- NO ES CLÍNICO: no cuenta nada de la salud de la mascota. Va con los
-- demás eventos de `clientes`.
-- ---------------------------------------------------------------------
INSERT INTO crm_tipos_evento (codigo, etiqueta, modulo, clinico, orden)
VALUES ('banner_tocado', 'Tocó una promoción de la app', 'clientes', false, 47)
ON CONFLICT (codigo) DO NOTHING;
