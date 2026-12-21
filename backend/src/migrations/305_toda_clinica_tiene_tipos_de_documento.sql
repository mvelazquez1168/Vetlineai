-- ---------------------------------------------------------------------
-- TODA CLÍNICA TIENE TIPOS DE DOCUMENTO
-- Defecto urgente del 15/12: en Medicavet no se podían subir documentos.
-- ---------------------------------------------------------------------
--
-- «Agregar un documento» no ofrecía NINGÚN tipo en la ficha de Sammy, y
-- sin tipo no se puede subir nada.
--
-- LA CAUSA NO ERA LA PANTALLA. La migración 167 sembró el catálogo con
-- `CROSS JOIN tenants`, es decir **para las clínicas que existían el día
-- que corrió**. Las dos creadas después nacieron con cero tipos. Medido
-- en producción antes de tocar nada:
--
--     VetGlobal ................ 7 tipos
--     GastroCare Vet ........... 7 tipos
--     Medicavet ................ 0   ← no podía subir documentos
--     Clínica Demo Vetline ..... 0   ← tampoco
--
-- ---------------------------------------------------------------------
-- ESTA MIGRACIÓN NO ES EL ARREGLO DE FONDO
-- ---------------------------------------------------------------------
--
-- Es la mitad que hace falta YA: Medicavet tiene que poder subir
-- documentos esta noche, sin depender de que alguien abra la pantalla.
--
-- La otra mitad está en `expediente/documentos.ts`
-- (`asegurarTiposDeDocumento`), y es la que impide que esto vuelva a
-- pasar con la quinta clínica: hay TRES caminos que crean clínicas y
-- ninguno siembra catálogos, así que el catálogo se asegura en el único
-- punto por el que se lee.
--
-- Si esta migración fuera lo único, estaríamos repitiendo exactamente el
-- error de la 167: arreglar las clínicas de hoy y dejar el agujero para
-- las de mañana.
-- ---------------------------------------------------------------------

INSERT INTO exp_tipos_documento (tenant_id, codigo, nombre, administrativo, orden)
SELECT t.id, v.codigo, v.nombre, v.administrativo, v.orden
  FROM tenants t
  CROSS JOIN (VALUES
    ('radiografia',     'Radiografía',     false, 10),
    ('ecografia',       'Ecografía',       false, 20),
    ('foto_clinica',    'Foto clínica',    false, 30),
    ('informe_externo', 'Informe externo', true,  40),
    ('historial_previo','Historial previo',true,  50),
    ('certificado',     'Certificado',     true,  60),
    ('otro',            'Otro',            false, 70)
  ) AS v(codigo, nombre, administrativo, orden)
 -- SOLO A LAS QUE NO TIENEN NINGUNO. Una clínica que desactivó seis de
 -- los siete a propósito no los recibe de vuelta: eso sería deshacerle
 -- una decisión. Por eso la condición mira si tiene ALGUNA fila, no si
 -- tiene alguna activa.
 WHERE NOT EXISTS (
   SELECT 1 FROM exp_tipos_documento td WHERE td.tenant_id = t.id
 )
ON CONFLICT (tenant_id, codigo) DO NOTHING;
