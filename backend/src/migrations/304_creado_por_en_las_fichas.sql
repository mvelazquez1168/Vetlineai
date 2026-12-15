-- ---------------------------------------------------------------------
-- QUIÉN CREÓ LA FICHA — pedido de Miguel del 15 de diciembre
-- ---------------------------------------------------------------------
--
-- «"Creado por" en propietarios (y revisa pacientes y atenciones):
-- agrega la columna, que se llene en cada alta, y complétala para las
-- fichas existentes desde la bitácora cuando se pueda.»
--
-- Vino de un caso real: una ficha de propietario que nadie sabía si
-- existía ni quién la había intentado crear. `creado_en` ya estaba; el
-- «quién» no.
--
-- ---------------------------------------------------------------------
-- ATENCIONES NO LLEVA LA COLUMNA, Y ES A PROPÓSITO
-- ---------------------------------------------------------------------
--
-- `atenciones.medico_id` ya dice quién la creó: la atención la abre el
-- médico que atiende, y ese id es justamente el suyo. Una columna
-- `creado_por` al lado sería la misma verdad escrita dos veces, y el día
-- que las dos no coincidan nadie va a saber cuál creer. Es la revisión
-- que Miguel pidió, con su respuesta: no hace falta.
--
-- Queda la salvedad de las 30 atenciones importadas de Digital Vet, que
-- tienen `medico_nombre_origen` y `medico_id` nulo porque el médico no
-- existe como persona de la clínica. Ese caso no lo arregla una columna.
-- ---------------------------------------------------------------------

ALTER TABLE propietarios
  ADD COLUMN IF NOT EXISTS creado_por UUID REFERENCES personas(id) ON DELETE SET NULL;
ALTER TABLE pacientes
  ADD COLUMN IF NOT EXISTS creado_por UUID REFERENCES personas(id) ON DELETE SET NULL;

COMMENT ON COLUMN propietarios.creado_por IS
  'La persona de la clínica que dio de alta la ficha. NULL cuando se importó de otro sistema '
  '(ver origen_sistema) o cuando el alta es anterior al 15/12/2026 y la bitácora no la registró.';
COMMENT ON COLUMN pacientes.creado_por IS
  'La persona de la clínica que dio de alta la ficha. NULL cuando se importó de otro sistema '
  '(ver origen_sistema) o cuando el alta es anterior al 15/12/2026 y la bitácora no la registró.';

-- `ON DELETE SET NULL` y no `RESTRICT`: que una persona deje la clínica
-- no puede bloquear el borrado de su usuario ni, peor, el de la ficha.
-- Se pierde el dato de quién, que es menos malo que no poder dar de baja
-- a nadie. El nombre, si hace falta para siempre, está en la bitácora.

-- ---------------------------------------------------------------------
-- LO QUE SE PUEDE RECUPERAR DE LA BITÁCORA
-- ---------------------------------------------------------------------
--
-- `bitacora_auditoria` guarda `persona_id`, `accion` ("POST /api/…") y
-- `entidad_id` (el id que devolvió la respuesta). Con eso se reconstruye
-- el alta de las fichas creadas desde que el middleware de auditoría
-- existe.
--
-- SE TOMA LA PRIMERA FILA, no la última: la primera es el alta; las
-- siguientes del mismo id son ediciones, y quien editó no es quien creó.
--
-- NO SE INVENTA NADA. Lo que la bitácora no registró queda NULL, y el
-- comentario de la columna dice por qué. Poner «el administrador de la
-- clínica» como valor por omisión sería escribir un dato falso que
-- después nadie puede distinguir de uno real.
WITH primera_alta AS (
  SELECT DISTINCT ON (b.entidad_id)
         b.entidad_id, b.persona_id, b.tenant_id
    FROM bitacora_auditoria b
   WHERE b.persona_id IS NOT NULL
     AND b.entidad_id IS NOT NULL
     AND b.accion LIKE 'POST %'
     AND b.accion LIKE '%propietarios%'
   ORDER BY b.entidad_id, b.creado_en
)
UPDATE propietarios p
   SET creado_por = a.persona_id
  FROM primera_alta a
 WHERE p.id = a.entidad_id
   AND p.tenant_id = a.tenant_id
   AND p.creado_por IS NULL;

WITH primera_alta AS (
  SELECT DISTINCT ON (b.entidad_id)
         b.entidad_id, b.persona_id, b.tenant_id
    FROM bitacora_auditoria b
   WHERE b.persona_id IS NOT NULL
     AND b.entidad_id IS NOT NULL
     AND b.accion LIKE 'POST %'
     AND b.accion LIKE '%pacientes%'
   ORDER BY b.entidad_id, b.creado_en
)
UPDATE pacientes p
   SET creado_por = a.persona_id
  FROM primera_alta a
 WHERE p.id = a.entidad_id
   AND p.tenant_id = a.tenant_id
   AND p.creado_por IS NULL;

-- Sin índice: nadie busca «las fichas que creó Fiorela». Se lee de a una,
-- desde la ficha abierta, y para eso alcanza la clave primaria. Un índice
-- que nadie usa es espacio y escrituras más lentas en cada alta.
