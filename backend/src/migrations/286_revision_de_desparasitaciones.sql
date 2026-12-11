-- ---------------------------------------------------------------------
-- LAS DESPARASITACIONES ENTRAN A LA LISTA CON REVISIÓN
-- Pedido de Miguel del 10 de diciembre, para encenderlas con las vacunas.
-- ---------------------------------------------------------------------
--
-- NO HAY TABLA NUEVA, Y ESO ES LO BUENO. `preventivos_revision` (285)
-- cuelga de `cuidado_id`, que es la fila de `cuidados_preventivos`
-- cualquiera sea su tipo. Una desparasitaciónacept­ada o quitada se
-- guarda igual que una vacuna, con el mismo motivo y el mismo autor.
--
-- LO ÚNICO QUE HACE FALTA ES EL CORTE, Y HACE FALTA UNO PROPIO.
--
-- El de vacunas son 90 días, y tiene sentido ahí porque la lista de
-- vacunas mira hacia atrás sin límite: una vacuna vencida en 2021 sigue
-- apareciendo, y los 90 días separan «venció hace poco, avisá» de
-- «lleva años, que alguien lo mire».
--
-- La de desparasitaciones mira un tramo de 60 días hacia atrás y 15
-- hacia adelante, que es lo que pidió Miguel y lo que corresponde a un
-- producto que se repite cada mes o cada tres. Con el corte de 90 días
-- NADA caería en «por revisar» —el tramo entero es más corto que el
-- corte—, la tarjeta diría siempre cero y la revisión no existiría en
-- los hechos.
--
-- Treinta días es la mitad del tramo vencido: lo de este mes se avisa
-- solo, lo del mes anterior lo mira Fiorela.
--
-- MEDIDO EN PRODUCCIÓN ANTES DE ELEGIRLO (10 de diciembre, Medicavet):
--
--     desparasitaciones importadas ............... 1 024
--     con fecha de próxima dosis de Digital Vet .. 1 024  (el 100 %)
--     en el tramo (15 adelante, 60 atrás) ........ 18, de 14 pacientes
--     clientes distintos ......................... 14, 12 con correo
--
-- Y los intervalos reales que usa la clínica, sacados de la diferencia
-- entre aplicación y próxima dosis:
--
--     ENDOGARD / DRONTAL / OVISTOP (internos) .... 91 días
--     SIMPARICA / BRAVECTO (externos) ............ 30 a 31 días
-- ---------------------------------------------------------------------

INSERT INTO politicas (clave, nombre, descripcion, tipo, valor_por_omision, minimo, maximo, modulo, orden)
VALUES (
  'recordatorios.dias_para_revision_desparasitacion',
  'Desde cuándo una desparasitación atrasada necesita revisión',
  'Lo mismo que el corte de los preventivos, pero para desparasitaciones, que se repiten mucho más seguido. Hasta este número de días vencida se da por aceptada y el recordatorio sale; más vieja que esto queda «por revisar» y no sale hasta que alguien de la clínica la acepte. Se separa del corte de las vacunas porque la lista de desparasitaciones mira solo 60 días hacia atrás: con el corte de 90 nunca habría nada que revisar.',
  'numero',
  '30',
  '0',
  '3650',
  'recordatorios',
  41
)
ON CONFLICT (clave) DO NOTHING;

-- ---------------------------------------------------------------------
-- EL INTERVALO DEL PRODUCTO, PARA CUANDO LA FECHA NO VENGA
-- ---------------------------------------------------------------------
--
-- Hoy no hace falta para nada de lo que hay: las 1 024 desparasitaciones
-- importadas traen su fecha de próxima dosis. Hace falta para lo que la
-- clínica registre de acá en adelante sin ponerla.
--
-- VA EN EL PRODUCTO, no en una tabla nueva: el intervalo es una
-- propiedad del producto —ENDOGARD cada tres meses, SIMPARICA cada mes—
-- y `inv_productos` ya tiene las siete columnas de posología desde el
-- anexo 07-03. Esta es la octava, y es del mismo tipo de dato.
--
-- NO SE ESCRIBE NINGUNA FILA DE MEDICAVET CON ESTO. La fecha que falte
-- se calcula al mostrarla, no se guarda: una fecha calculada que se
-- guarda se vuelve indistinguible de una que el médico escribió.
ALTER TABLE inv_productos
  ADD COLUMN IF NOT EXISTS dias_hasta_proxima_dosis INTEGER;

COMMENT ON COLUMN inv_productos.dias_hasta_proxima_dosis IS
  'Cada cuántos días se repite este producto, para sugerir la próxima dosis cuando no la trae el dato. '
  'Vacío = se usa el valor por omisión del tipo (90 días para desparasitación interna). '
  'Nunca se guarda la fecha calculada: se calcula al mostrarla.';

ALTER TABLE inv_productos
  ADD CONSTRAINT inv_productos_dias_proxima_dosis_razonable
  CHECK (dias_hasta_proxima_dosis IS NULL
         OR (dias_hasta_proxima_dosis > 0 AND dias_hasta_proxima_dosis <= 3650))
  NOT VALID;
