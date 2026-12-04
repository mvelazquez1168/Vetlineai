-- =====================================================================
-- 237 — LA COLA «PACIENTES POR ASIGNAR DUEÑO» MUESTRA LO QUE DE VERDAD
--       FALTA
--
-- Punto 3 de la cola del 3 de diciembre, aprobado por Miguel con los
-- números del informe `cambiar-de-dueno-2026-12-04.md`.
--
-- ---------------------------------------------------------------------
-- LO QUE LA CLÍNICA VEÍA
-- ---------------------------------------------------------------------
--
-- 964 filas pendientes. Desglosadas contra producción:
--
--   · **105** apuntan a una mascota que de verdad está en la ficha de
--     paso «Dueño por identificar (importado)». Es el trabajo real.
--   · **691** apuntan a una mascota que YA TIENE SU DUEÑO REAL.
--   · **168** no apuntan a ninguna mascota.
--
-- La clínica abría la cola, veía 964 y el trabajo eran 105. Para el
-- piloto del 9 eso no sirve: nadie encuentra ciento cinco entre
-- novecientas.
--
-- ---------------------------------------------------------------------
-- QUÉ SON LAS 691, QUE NO ES LO QUE PARECÍA
-- ---------------------------------------------------------------------
--
-- No son filas que «quedaron viejas». Se leyó una muestra: dicen
--
--     «Bonny» no estaba en el reporte de pacientes: se creó desde su
--     expediente. Le falta la especie, la raza y el sexo.
--
-- y su dueño es CARLOS VARGAS BENAVIDES, un cliente de verdad. Es decir:
-- **estaban en la cola equivocada desde el primer día**. La mascota tiene
-- dueño; lo que falta es especie, raza y sexo, que es otra cosa.
--
-- ---------------------------------------------------------------------
-- Y POR ESO CERRARLAS NO PIERDE NADA
-- ---------------------------------------------------------------------
--
-- Esa información **ya está en otro lado y mejor puesta**: esas mascotas
-- nacen con la ficha incompleta y aparecen en el filtro «Ficha por
-- completar» del listado de pacientes, con la insignia que dice qué dato
-- falta (`pacientes_datos_basicos_faltantes`, migración 121). El
-- comentario de `etapa2Carga.ts` ya lo decía al crearlas.
--
-- Si esa información no viviera en ningún otro lugar, esto no se podría
-- cerrar: sería borrar trabajo pendiente.
--
-- ---------------------------------------------------------------------
-- LAS 168 NO SE TOCAN
-- ---------------------------------------------------------------------
--
-- Miguel lo pidió así, y además son otra cosa: 168 consultas de 37
-- expedientes que Digital Vet no trae en su reporte de pacientes y que
-- tampoco traen nombre de mascota, así que **no se cargaron**. Ninguno
-- de esos 37 expedientes existe hoy como paciente. El informe las
-- describe y propone qué hacer.
--
-- ---------------------------------------------------------------------
-- NO TOCA PACIENTES NI CLIENTES
-- ---------------------------------------------------------------------
--
-- Solo `mig_pendientes`. Ninguna mascota cambia de dueño, ningún cliente
-- se modifica, nada se borra: las filas quedan en estado «resuelto» con
-- su motivo, y el `detalle` original —el que dice por qué estaba
-- pendiente— no se pisa.
-- =====================================================================

-- ---------------------------------------------------------------------
-- EL MOTIVO, EN SU PROPIA COLUMNA
-- ---------------------------------------------------------------------
--
-- No se mete en `detalle`. `detalle` cuenta POR QUÉ la fila estaba
-- pendiente, y pisarlo destruiría la única explicación que la fila
-- tiene. El motivo de la resolución es otro dato y va en otra columna.
--
-- Sirve además para lo que viene: cuando alguien cierre una fila a mano
-- desde la pantalla, el motivo se guarda acá.
ALTER TABLE mig_pendientes
  ADD COLUMN IF NOT EXISTS motivo_resolucion TEXT;

COMMENT ON COLUMN mig_pendientes.motivo_resolucion IS
  'Por qué se cerró esta fila. Separado de «detalle», que dice por qué estaba pendiente: pisarlo destruiría la única explicación de la fila.';

-- ---------------------------------------------------------------------
-- EL CIERRE
-- ---------------------------------------------------------------------
--
-- La condición es exactamente «la mascota ya tiene un dueño que no es la
-- ficha de paso». Se escribe por el NOMBRE de la ficha de paso porque es
-- lo único que la distingue: no hay columna que diga «esta es la ficha de
-- paso», y el nombre es el mismo que usa `pacientes/fichaDePaso.ts`.
--
-- `resuelto_por` queda NULL a propósito: nadie la cerró a mano. La
-- pantalla lo muestra como «resuelto automáticamente», que es la verdad.
UPDATE mig_pendientes p
   SET estado = 'resuelto',
       resuelto_en = now(),
       motivo_resolucion =
         'Resuelta en la etapa 2 de la migración: la mascota ya tiene su dueño real. ' ||
         'Lo que falta de su ficha —especie, raza o sexo— se ve en Pacientes, ' ||
         'con el filtro «Ficha por completar».'
  FROM pacientes pa
  JOIN propietarios pr ON pr.id = pa.propietario_id
 WHERE pa.id = p.destino_id
   AND p.cola = 'paciente_sin_dueno'
   AND p.estado = 'pendiente'
   AND pr.nombre <> 'Dueño por identificar (importado)';
