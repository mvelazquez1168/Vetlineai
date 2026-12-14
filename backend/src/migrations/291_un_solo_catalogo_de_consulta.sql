-- ---------------------------------------------------------------------
-- EL TIPO Y EL MOTIVO DE CONSULTA SALEN DE UN SOLO CATÁLOGO
-- ---------------------------------------------------------------------
--
-- Reporte de Medicavet: «al abrir una atención, la lista de tipos de
-- consulta y la de motivos de consulta no usan el mismo catálogo».
-- Es cierto, y las dos listas existen de verdad:
--
--   · «Tipo de consulta», en la atención, sale de los CÓDIGOS de
--     `exp_plantillas_atencion` —consulta_general, vacunacion, control,
--     urgencia—, que son plantillas de examen.
--   · «Motivo de consulta» es el catálogo `motivo_consulta` de
--     `exp_catalogos_clinicos` —control, vacunacion, desparasitacion,
--     enfermedad, herida, cirugia, emergencia, certificado, grooming—,
--     editable por clínica… y hasta hoy SIN UN SOLO LECTOR.
--
-- Dos listas que nombran lo mismo y ya divergieron: la plantilla llama
-- `urgencia` a lo que el catálogo llama `emergencia`. No hace falta
-- esperar a que la divergencia rompa algo; la divergencia ES el defecto.
--
-- ---------------------------------------------------------------------
-- CUÁL GANA, Y POR QUÉ ÉSE
-- ---------------------------------------------------------------------
--
-- Gana el catálogo (`exp_catalogos_clinicos.motivo_consulta`), porque
-- es el que la clínica puede editar desde Administración. Las plantillas
-- siguen existiendo y siguen haciendo lo suyo —qué sistemas se examinan,
-- con qué texto arranca cada sección, qué servicios se sugieren—, pero
-- dejan de ser quienes definen la lista: se enganchan al código del
-- catálogo. Un motivo sin plantilla es perfectamente válido; abre la
-- atención sin precargar nada, que es lo que `aplicarPlantilla` ya hace
-- cuando no encuentra plantilla.
--
-- Esta migración NO borra ni renombra `atenciones.tipo_consulta` de
-- ninguna atención existente: lo que hace es asegurar que todo código
-- que ya está en uso TENGA su entrada en el catálogo, para que el
-- historial se siga leyendo con su nombre y no con el código crudo.
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 1. LA DIVERGENCIA QUE YA EXISTE: urgencia = emergencia
-- ---------------------------------------------------------------------
--
-- `urgencia` es el código que tiene plantilla y el que quedó escrito en
-- las atenciones; `emergencia` es el del catálogo, sin lectores. Gana el
-- que está en uso, y la etiqueta se queda con las dos palabras para que
-- nadie busque «emergencia» y no la encuentre.
UPDATE exp_catalogos_clinicos c
   SET codigo = 'urgencia', etiqueta = 'Urgencia o emergencia'
 WHERE c.tipo = 'motivo_consulta'
   AND c.codigo = 'emergencia'
   AND NOT EXISTS (
     SELECT 1 FROM exp_catalogos_clinicos otro
      WHERE otro.tipo = 'motivo_consulta'
        AND otro.codigo = 'urgencia'
        AND otro.tenant_id IS NOT DISTINCT FROM c.tenant_id
   );

-- Si alguna clínica ya tenía las dos, la de «emergencia» se apaga en vez
-- de borrarse: puede estar escrita en una atención vieja.
UPDATE exp_catalogos_clinicos
   SET activo = false
 WHERE tipo = 'motivo_consulta' AND codigo = 'emergencia' AND activo;

-- ---------------------------------------------------------------------
-- 2. TODO CÓDIGO CON PLANTILLA TIENE SU ENTRADA EN EL CATÁLOGO
-- ---------------------------------------------------------------------
--
-- `consulta_general` es el tipo por omisión de toda atención que se abre
-- sin elegir nada, y no estaba en el catálogo. Sin esta fila, el
-- selector unificado no podría ofrecer lo que el sistema usa por
-- omisión.
INSERT INTO exp_catalogos_clinicos (tenant_id, tipo, codigo, etiqueta, orden)
SELECT DISTINCT p.tenant_id, 'motivo_consulta', p.tipo_consulta,
       p.nombre, 5
  FROM exp_plantillas_atencion p
 WHERE p.activo
   AND NOT EXISTS (
     SELECT 1 FROM exp_catalogos_clinicos c
      WHERE c.tipo = 'motivo_consulta'
        AND c.codigo = p.tipo_consulta
        AND c.tenant_id IS NOT DISTINCT FROM p.tenant_id
   )
ON CONFLICT DO NOTHING;

-- Las plantillas de la plataforma (tenant_id NULL) necesitan su entrada
-- en el catálogo DE CADA CLÍNICA, porque el catálogo de una clínica que
-- ya tiene filas propias tapa al de la plataforma (así lo resuelve
-- `todosLosCatalogos`). Sin esto, una clínica con catálogo propio
-- perdería «consulta general» de la lista.
INSERT INTO exp_catalogos_clinicos (tenant_id, tipo, codigo, etiqueta, orden)
SELECT t.id, 'motivo_consulta', p.tipo_consulta, p.nombre, 5
  FROM tenants t
 CROSS JOIN (
   SELECT DISTINCT tipo_consulta, min(nombre) AS nombre
     FROM exp_plantillas_atencion
    WHERE activo AND tenant_id IS NULL
    GROUP BY tipo_consulta
 ) p
 WHERE EXISTS (
   SELECT 1 FROM exp_catalogos_clinicos propio
    WHERE propio.tipo = 'motivo_consulta' AND propio.tenant_id = t.id AND propio.activo
 )
   AND NOT EXISTS (
     SELECT 1 FROM exp_catalogos_clinicos c
      WHERE c.tipo = 'motivo_consulta' AND c.codigo = p.tipo_consulta AND c.tenant_id = t.id
   )
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- 3. TODO CÓDIGO YA ESCRITO EN UNA ATENCIÓN TAMBIÉN
-- ---------------------------------------------------------------------
--
-- Si una atención vieja quedó con un tipo que nadie mantiene, el
-- historial tiene que seguir diciendo qué fue. Se da de alta APAGADO:
-- vale para leer lo viejo, no para elegirlo de nuevo.
INSERT INTO exp_catalogos_clinicos (tenant_id, tipo, codigo, etiqueta, orden, activo)
SELECT DISTINCT a.tenant_id, 'motivo_consulta', a.tipo_consulta,
       initcap(replace(a.tipo_consulta, '_', ' ')), 900, false
  FROM atenciones a
 WHERE a.tipo_consulta IS NOT NULL
   AND btrim(a.tipo_consulta) <> ''
   AND NOT EXISTS (
     SELECT 1 FROM exp_catalogos_clinicos c
      WHERE c.tipo = 'motivo_consulta'
        AND c.codigo = a.tipo_consulta
        AND (c.tenant_id = a.tenant_id OR c.tenant_id IS NULL)
   )
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- 4. LA SEMILLA DE LAS CLÍNICAS NUEVAS DEJA DE SEMBRAR LA DIVERGENCIA
-- ---------------------------------------------------------------------
--
-- `exp_catalogos_11()` sembraba «emergencia». Se reescribe con el código
-- unificado y con `consulta_general`, para que una clínica creada mañana
-- no nazca con las dos listas separadas otra vez.
CREATE OR REPLACE FUNCTION exp_catalogos_11(p_tenant UUID) RETURNS void AS $$
  INSERT INTO exp_catalogos_clinicos (tenant_id, tipo, codigo, etiqueta, orden)
  SELECT p_tenant, v.tipo, v.codigo, v.etiqueta, v.orden
    FROM (VALUES
      ('motivo_consulta', 'consulta_general','Consulta general',             5),
      ('motivo_consulta', 'control',        'Control',                      10),
      ('motivo_consulta', 'vacunacion',     'Vacunación',                   20),
      ('motivo_consulta', 'desparasitacion','Desparasitación',              30),
      ('motivo_consulta', 'enfermedad',     'Enfermedad o malestar',        40),
      ('motivo_consulta', 'herida',         'Herida o traumatismo',         50),
      ('motivo_consulta', 'cirugia',        'Cirugía programada',           60),
      ('motivo_consulta', 'urgencia',       'Urgencia o emergencia',        70),
      ('motivo_consulta', 'certificado',    'Certificado o trámite',        80),
      ('motivo_consulta', 'grooming',       'Estética',                     90),
      ('duracion_receta', '3_dias',         '3 días',                       10),
      ('duracion_receta', '5_dias',         '5 días',                       20),
      ('duracion_receta', '7_dias',         '7 días',                       30),
      ('duracion_receta', '10_dias',        '10 días',                      40),
      ('duracion_receta', '14_dias',        '14 días',                      50),
      ('duracion_receta', '21_dias',        '21 días',                      60),
      ('duracion_receta', '1_mes',          '1 mes',                        70),
      ('duracion_receta', 'permanente',     'Permanente',                   80),
      ('corte_grooming',  'higienico',      'Corte higiénico',              10),
      ('corte_grooming',  'raza',           'Corte de raza',                20),
      ('corte_grooming',  'verano',         'Corte de verano',              30),
      ('corte_grooming',  'tijera',         'Corte a tijera',               40),
      ('corte_grooming',  'bano_cepillado', 'Baño y cepillado, sin corte',  50)
    ) AS v(tipo, codigo, etiqueta, orden)
  -- El indice unico de esa tabla es PARCIAL (solo donde tenant_id no es
  -- nulo), asi que el ON CONFLICT tiene que repetir su predicado. Es la
  -- misma nota que dejo la 155, y vale igual aca.
  ON CONFLICT (tenant_id, tipo, codigo) WHERE tenant_id IS NOT NULL DO NOTHING;
$$ LANGUAGE sql;

COMMENT ON FUNCTION exp_catalogos_11(UUID) IS
  'Siembra los catalogos del prompt 11 para una clinica. Desde la 291, '
  'motivo_consulta es TAMBIEN la lista de tipos de consulta: un solo '
  'catalogo para las dos cosas.';
