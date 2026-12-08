-- ---------------------------------------------------------------------
-- LOS NOMBRES DE LOS AGENTES, BIEN ESCRITOS
-- ---------------------------------------------------------------------
--
-- El área de trabajo del médico muestra una tarjeta por especialidad, y
-- cuatro de las nueve estaban sin tildes: «Endocrinologia», «Urologia»,
-- «Reproduccion y Andrologia», y «Neuro» a secas para el agente que
-- cubre neurología y ortopedia. Al lado, «Cardiología» y «Dermatología»
-- sí las tenían. Es la primera pantalla que ve un médico al entrar y la
-- que se muestra en una demostración.
--
-- Las descripciones venían igual: «especializado en cardiologia
-- veterinaria». Se corrigen las nueve.
--
-- Los nombres son del catálogo de plataforma (`tenant_id IS NULL`), así
-- que esto vale para todas las clínicas.
-- ---------------------------------------------------------------------

UPDATE agentes SET nombre = 'Endocrinología'
 WHERE nombre = 'Endocrinologia';

UPDATE agentes SET nombre = 'Urología'
 WHERE nombre = 'Urologia';

UPDATE agentes SET nombre = 'Reproducción y Andrología'
 WHERE nombre = 'Reproduccion y Andrologia';

-- «Neuro» no es una especialidad: es una abreviatura. El agente cubre
-- neurología y ortopedia, y así lo dice su propia descripción.
UPDATE agentes SET nombre = 'Neurología y Ortopedia'
 WHERE nombre = 'Neuro';

-- Las descripciones, con las mismas tildes que el nombre.
UPDATE agentes
   SET descripcion = replace(
         replace(
           replace(
             replace(
               replace(
                 replace(descripcion, 'cardiologia', 'cardiología'),
                 'dermatologia', 'dermatología'),
               'endocrinologia', 'endocrinología'),
             'neurologia', 'neurología'),
           'oncologia', 'oncología'),
         'urologia', 'urología')
 WHERE descripcion IS NOT NULL;

UPDATE agentes
   SET descripcion = replace(
         replace(descripcion, 'reproduccion', 'reproducción'),
         'andrologia', 'andrología')
 WHERE descripcion IS NOT NULL;

UPDATE agentes
   SET descripcion = replace(descripcion, 'nefrologia', 'nefrología')
 WHERE descripcion IS NOT NULL;
