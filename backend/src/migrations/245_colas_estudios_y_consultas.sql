-- =====================================================================
-- DOS COLAS QUE ESTABAN ESCONDIDAS EN OTRAS — punto 16 de la cola
-- =====================================================================
--
-- ---------------------------------------------------------------------
-- 1. LOS ESTUDIOS DE LABORATORIO VIVÍAN EN LA COLA DE LAS VACUNAS
-- ---------------------------------------------------------------------
--
-- `aplicacion_por_asignar` tiene, en Medicavet, **2 755 filas**: 299 son
-- vacunas y desparasitaciones —las que la pantalla sabe resolver— y
-- **2 456 son estudios de laboratorio** cuya muestra no se pudo ligar a
-- una mascota. El módulo las distinguía leyendo el texto del detalle
-- (`LIKE 'Estudio %'`), que es exactamente el tipo de cosa que un día se
-- rompe porque alguien cambió una frase.
--
-- Peor: el número de la cola nunca cuadraba con lo que la pantalla
-- mostraba. «2 755 pendientes» y 97 filas para resolver.
--
-- Desde acá los estudios tienen su cola, y el discriminante pasa a ser
-- **la columna `cola`** y no la prosa del detalle.
--
-- ---------------------------------------------------------------------
-- 2. LAS 168 CONSULTAS QUE NO SE PUDIERON CARGAR
-- ---------------------------------------------------------------------
--
-- Estaban en «Pacientes por asignar dueño», y no son eso: son consultas
-- de Digital Vet cuyo expediente no aparece en el reporte de pacientes y
-- que tampoco traen el nombre de la mascota, así que no había con qué
-- crearla. Medido el 4 de diciembre: **168 filas, 37 expedientes
-- distintos, 0 de esos expedientes existe hoy como paciente**, todas de
-- consultas de 2020.
--
-- No hay nada que asignar —no hay mascota ni cliente al que ligarlas— y
-- por eso nacen **cerradas como «no aplica»**, con el motivo escrito.
-- Lo que sí queda es el dato: el número de expediente del sistema
-- anterior y la fecha, que es lo que haría falta el día que la clínica
-- decida recuperarlas creando esas 37 mascotas a mano.
--
-- NO SE BORRA NINGUNA FILA. Ni acá ni en la pantalla: una cola que borra
-- lo que no sabe resolver es una cola que miente.
-- =====================================================================

-- ---------------------------------------------------------------------
-- LAS DOS COLAS NUEVAS EN EL CHECK
-- ---------------------------------------------------------------------
ALTER TABLE mig_pendientes DROP CONSTRAINT IF EXISTS mig_pendientes_cola_check;
ALTER TABLE mig_pendientes
  ADD CONSTRAINT mig_pendientes_cola_check CHECK (cola IN (
    'identificacion_por_revisar',
    'posible_duplicado',
    'paciente_sin_dueno',
    'servicio_sin_cabys',
    'precio_por_revisar',
    'raza_sin_mapear',
    'telefono_invalido',
    'aplicacion_por_asignar',
    'estudio_por_asignar',
    'consulta_sin_cargar',
    'item_sin_catalogo',
    'conflicto_editado'
  ));

-- ---------------------------------------------------------------------
-- LOS ESTUDIOS SE MUDAN
-- ---------------------------------------------------------------------
--
-- El `LIKE` se usa UNA VEZ, acá, para mudar lo que ya está escrito; el
-- código deja de usarlo. Es la misma forma del detalle que escribe
-- `cargarEstudios`: «Estudio «X» del 2025-03-02: no se pudo saber de
-- cuál mascota es la muestra.»
UPDATE mig_pendientes
   SET cola = 'estudio_por_asignar'
 WHERE cola = 'aplicacion_por_asignar'
   AND detalle LIKE 'Estudio %';

-- ---------------------------------------------------------------------
-- LAS CONSULTAS SE MUDAN Y SE CIERRAN
-- ---------------------------------------------------------------------
UPDATE mig_pendientes
   SET cola = 'consulta_sin_cargar'
 WHERE cola = 'paciente_sin_dueno'
   AND detalle LIKE 'La consulta del %no está entre los pacientes importados. No se cargó.';

-- CERRADAS CON SU MOTIVO, y solo las que siguen pendientes: si alguien
-- ya resolvió una a mano, su motivo no se pisa.
--
-- `resuelto_por` queda en NULL a propósito: no lo cerró una persona.
-- La pantalla ya sabe mostrar eso como «automático» —es lo mismo que
-- hizo la limpieza de la cola de dueños del 4 de diciembre—.
UPDATE mig_pendientes
   SET estado = 'descartado',
       resuelto_en = now(),
       motivo_resolucion =
         'No aplica: expediente del sistema anterior sin paciente en Digital Vet; ' ||
         'no volvió a aparecer. La consulta no se pudo cargar y no hay mascota a la que ligarla.'
 WHERE cola = 'consulta_sin_cargar'
   AND estado = 'pendiente';
